import { AppState } from 'react-native';
import { create } from 'zustand';

import { deadline, elapsedMs, focusContributions, freeze, type FocusSession } from '@/domain/focus';
import { ruleOn, visibilityOn } from '@/domain/rule';
import type { LocalDate } from '@/domain/types';
import { getDatabase } from '@/data/db/client';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { metaRepo, PENDING_CHECKINS } from '@/data/repositories/metaRepo';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import * as notificationsModule from '@/platform/notifications';
import { usePrefs } from '@/stores/prefsStore';
import { newId } from '@/utils/id';

import { events } from './events';
import { projectEntities } from './projectData';

export interface FocusCompletedSummary {
  sessionId: string;
  projectId: string;
  totalSeconds: number;
  rows: { date: LocalDate; seconds: number; eligible: boolean }[];
  source: 'auto' | 'manual';
}

export const useFocusSession = create<{
  session: FocusSession | null;
  error: string | null;
  lastCompleted: FocusCompletedSummary | null;
}>(() => ({
  session: null,
  error: null,
  lastCompleted: null,
}));

const active = () => useFocusSession.getState().session;
let timer: ReturnType<typeof setTimeout> | undefined;
let notices = Promise.resolve();

function scheduleFocusNotification(session: FocusSession | null) {
  const running = session?.status === 'running';
  const due = session ? deadline(session) : null;
  notificationsModule.setActiveFocusNotificationSession?.(running && session ? session.id : null);
  notices = notices
    .then(() =>
      notificationsModule.notifications.focusEnd(due ? clock.toSystemTime(due) : null, session?.projectId, session?.id),
    )
    .catch(() => {});
}

function publish(session: FocusSession | null, lastCompleted?: FocusCompletedSummary | null) {
  useFocusSession.setState((prev) => ({
    session,
    error: null,
    lastCompleted: lastCompleted === undefined ? prev.lastCompleted : lastCompleted,
  }));
  const running = session?.status === 'running';
  feedback.setFocusRunning(running);
  clearTimeout(timer);
  const due = session ? deadline(session) : null;
  if (due !== null) timer = setTimeout(() => focusService.refresh(), Math.max(100, due - clock.now()));
  scheduleFocusNotification(session);
}

function write(session: FocusSession) {
  getDatabase().runSync(
    'INSERT INTO focus_sessions(id,project_id,active,state_json) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=excluded.active,state_json=excluded.state_json',
    [session.id, session.projectId, session.status === 'saved' ? 0 : 1, JSON.stringify(session)],
  );
}

const fail = (message = translate('focus.saveFailed', { ns: 'today' })) => {
  useFocusSession.setState({ error: message });
  feedback.error('focus-write');
};

function update(session: FocusSession) {
  try {
    write(session);
    publish(session, null);
    return true;
  } catch {
    fail();
    return false;
  }
}

export const focusService = {
  load() {
    try {
      const row = getDatabase().getFirstSync<{ state_json: string }>(
        'SELECT state_json FROM focus_sessions WHERE active=1',
      );
      publish(row ? JSON.parse(row.state_json) : null, null);
      this.refresh(false);
    } catch {
      fail();
    }
  },
  clearCompleted() {
    useFocusSession.setState({ lastCompleted: null });
  },
  rescheduleNotification() {
    scheduleFocusNotification(active());
  },
  start(projectId: string, mode: FocusSession['mode'], minutes: number) {
    const project = projectEntities().find((item) => item.id === projectId);
    const today = clock.today();
    if (
      active() ||
      !project ||
      project.status !== 'active' ||
      !visibilityOn(project, today).visible ||
      ruleOn(project.ruleVersions, today).measure?.mode !== 'duration' ||
      (mode === 'timer' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 180))
    )
      return false;
    const ok = update({
      id: newId(),
      projectId,
      mode,
      target: mode === 'timer' ? minutes * 60 : 0,
      cutoff: usePrefs.getState().dayEndHour,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
      intervals: [{ start: clock.now(), end: null }],
      status: 'running',
    });
    if (ok) feedback.focusStart();
    return ok;
  },
  pause() {
    this.refresh();
    const session = active();
    if (session?.status === 'running' && update(freeze(session, clock.now(), 'paused'))) {
      feedback.softState();
    }
  },
  resume() {
    const session = active();
    if (
      session?.status === 'paused' &&
      update({
        ...session,
        status: 'running',
        intervals: [...session.intervals, { start: Math.max(clock.now(), session.endedAt ?? 0), end: null }],
      })
    ) {
      feedback.focusStart();
    }
  },
  addMinutes() {
    const session = active();
    if (
      session?.mode === 'timer' &&
      (session.status === 'running' || session.status === 'paused') &&
      session.target <= 10500 &&
      update({ ...session, target: session.target + 300 })
    ) {
      feedback.focusAddTime();
    }
  },
  review() {
    const session = active();
    if (session && session.status !== 'review')
      update(freeze(session, Math.min(deadline(session) ?? clock.now(), clock.now()), 'review'));
  },
  refresh(allowForegroundAutoSound = true) {
    const session = active();
    if (session?.status !== 'running') return;
    const now = clock.now();
    const end = deadline(session);
    const start = session.intervals.at(-1)?.start ?? now;
    if (now < start || (end === null && now - start > 21600000)) {
      update(freeze(session, now < start ? start : start + 21600000, 'review'));
      return;
    }
    if (end !== null && now >= end) {
      // 仅当在前台且刚刚到点（非锁屏/后台恢复延迟 > 3.5 秒）时播放前台灯息音
      const foregroundNow =
        allowForegroundAutoSound && (!AppState.currentState || AppState.currentState === 'active') && now - end < 3500;
      if (foregroundNow) {
        notificationsModule.markForegroundFocusHandled?.(session.id);
      }
      if (update(freeze(session, end, 'review'))) {
        const saved = this.save('auto', foregroundNow);
        if (!saved && !foregroundNow) {
          useFocusSession.setState({ error: translate('focus.autoSaveFailed', { ns: 'today' }) });
        }
      }
    }
  },
  contributions(session: FocusSession) {
    const project = projectEntities().find((item) => item.id === session.projectId);
    return focusContributions(session).map((row) => ({
      ...row,
      eligible:
        !!project &&
        visibilityOn(project, row.date).visible &&
        ruleOn(project.ruleVersions, row.date).measure?.mode === 'duration',
    }));
  },
  save(source: 'auto' | 'manual' = 'manual', playAutoSound = false) {
    const session = active();
    if (session?.status !== 'review') return false;
    const rows = this.contributions(session);
    if (!rows.length) return false;
    try {
      getDatabase().withTransactionSync(() => {
        for (const row of rows) {
          if (!row.eligible) continue;
          checkinRepo.restore({
            id: session.id + ':' + row.date,
            projectId: session.projectId,
            date: row.date,
            checkedAt: session.endedAt ?? clock.now(),
            createdAt: clock.now(),
            source: 'app',
            note: null,
            valueMinor: row.seconds,
            sessionId: session.id,
          });
        }
        write({ ...session, status: 'saved' });
        if (rows.some((row) => row.eligible)) metaRepo.set(PENDING_CHECKINS, String(clock.now()));
      });
    } catch {
      fail(
        source === 'auto'
          ? translate('focus.autoSaveFailed', { ns: 'today' })
          : translate('focus.saveFailed', { ns: 'today' }),
      );
      return false;
    }
    const totalSeconds = rows.reduce((sum, r) => sum + r.seconds, 0);
    const summary: FocusCompletedSummary = {
      sessionId: session.id,
      projectId: session.projectId,
      totalSeconds,
      rows,
      source,
    };
    publish(null, summary);
    if (source === 'auto') {
      if (playAutoSound) feedback.focusAutoFinish(session.id);
    } else {
      feedback.focusEarlySave();
    }
    for (const row of rows)
      if (row.eligible)
        events.emit({ type: 'checkinChanged', projectId: session.projectId, date: row.date, insertedAt: clock.now() });
    return true;
  },
  discard() {
    const session = active();
    if (session)
      try {
        getDatabase().runSync('DELETE FROM focus_sessions WHERE id=? AND active=1', [session.id]);
        publish(null, null);
        feedback.softState();
      } catch {
        fail();
      }
  },
  list(projectId: string) {
    return getDatabase()
      .getAllSync<{ state_json: string }>(
        'SELECT state_json FROM focus_sessions WHERE project_id=? AND active=0 ORDER BY rowid DESC LIMIT 30',
        [projectId],
      )
      .map((row) => JSON.parse(row.state_json) as FocusSession);
  },
  remove(session: FocusSession) {
    if (session.status !== 'saved') return false;
    try {
      getDatabase().runSync('DELETE FROM focus_sessions WHERE id=? AND active=0', [session.id]);
    } catch {
      return false;
    }
    feedback.softState();
    for (const row of focusContributions(session))
      events.emit({ type: 'checkinChanged', projectId: session.projectId, date: row.date });
    return true;
  },
  elapsed(session: FocusSession, now: number) {
    return Math.floor(elapsedMs(session.intervals, Math.min(deadline(session) ?? now, now)) / 1000);
  },
};

events.subscribe((event) => {
  if (event.type === 'localeChanged') {
    focusService.rescheduleNotification();
  }
});
