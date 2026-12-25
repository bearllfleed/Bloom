import { checkinRepo } from '@/data/repositories/checkinRepo';
import { metaRepo } from '@/data/repositories/metaRepo';
import { ruleOn } from '@/domain/rule';
import { getCurrentLocale } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { createLogger } from '@/platform/logger';
import { widgetBridge, type WidgetTap } from '@/platform/widgetBridge';
import { dataRevisionKey } from '@/stores/dataVersion';
import { usePrefs } from '@/stores/prefsStore';
import { resolveSpotObject } from '@/ui/windowJournal/assets';
import { newId } from '@/utils/id';
import { checkinService } from './checkinService';
import { events } from './events';
import { healthWaterService, waterBinding } from './healthWaterService';
import { progressData, projectEntities } from './projectData';
import { buildWidgetDays, buildWidgetStrings } from './widgetSnapshot';

const log = createLogger('widgets');
let timer: ReturnType<typeof setTimeout> | undefined;
let syncing = false;
let publishedRevision: string | undefined;
const key = 'private_widget_dataset';

function reconcile(tap: WidgetTap) {
  if (checkinRepo.getById(tap.id)) return;
  const project = projectEntities().find((p) => p.id === tap.projectId);
  if (!project || !/^\d{4}-\d{2}-\d{2}$/.test(tap.date) || !Number.isSafeInteger(tap.at)) return;
  const measure = ruleOn(project.ruleVersions, tap.date).measure;
  if (measure?.mode === 'duration' || tap.value !== (measure ? measure.quick : 1)) return;
  const result = checkinService.checkIn(project.id, tap.date, tap.value, tap);
  if (!result.ok) {
    if (result.reason === 'writeFailed' || result.reason === 'future') throw Error(result.reason);
    log.warn('小组件记录已不符合项目规则', result.reason);
  }
}

export function syncWidgets() {
  if (!widgetBridge || syncing) return;
  syncing = true;
  clearTimeout(timer);
  try {
    let dataset = metaRepo.get(key);
    if (!dataset) {
      dataset = newId();
      metaRepo.set(key, dataset);
    }
    const pending: WidgetTap[] = JSON.parse(widgetBridge.pending());
    if (pending.length && widgetBridge.dataset() === dataset) pending.forEach(reconcile);
    const now = clock.now();
    const offset = now - clock.toSystemTime(now);
    const weekStart = usePrefs.getState().weekStart;
    const locale = getCurrentLocale();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const revision = [
      dataset,
      dataRevisionKey(['projects', 'checkins', 'clock']),
      clock.today(),
      clock.dayEndHour,
      weekStart,
      locale,
      zone,
    ].join('|');
    // Foreground/background transitions without edits don't need a new timeline.
    if (!pending.length && revision === publishedRevision) return;
    const linked = waterBinding()?.projectId;
    const days = buildWidgetDays(
      {
        ...progressData(),
        health: (p, date) => p.id === linked && healthWaterService.day(p, date)?.source === 'health',
        art: (p) => resolveSpotObject(p.iconId, p.name) ?? 'star',
      },
      now,
      clock.dayEndHour,
      weekStart,
      offset,
      locale,
    );
    const json = JSON.stringify({
      dataset,
      locale,
      strings: buildWidgetStrings(locale),
      days,
      pending: [],
      offset,
      zone,
    });
    if (
      !widgetBridge.publish(
        json,
        pending.map((p) => p.id),
      )
    )
      timer = setTimeout(syncWidgets, 40);
    else publishedRevision = revision;
  } catch (error) {
    log.warn('小组件同步失败，保留未确认的记录', error);
  } finally {
    syncing = false;
  }
}

export function startWidgets() {
  if (!widgetBridge) {
    if (__DEV__) log.warn('当前开发包未包含小组件模块');
    return;
  }
  const schedule = () => {
    if (syncing) return;
    clearTimeout(timer);
    timer = setTimeout(syncWidgets, 150);
  };
  const unsub = events.subscribe((e) => {
    if (e.type === 'dataReplaced' || e.type === 'localeChanged') syncWidgets();
    if (['projectChanged', 'projectsChanged', 'checkinChanged', 'waterChanged'].includes(e.type)) schedule();
  });
  const prefs = usePrefs.subscribe((current, previous) => {
    if (current.weekStart !== previous.weekStart || current.dayEndHour !== previous.dayEndHour) schedule();
  });
  const stopClock = clock.subscribe(schedule);
  syncWidgets();
  return () => {
    unsub();
    prefs();
    stopClock();
    clearTimeout(timer);
  };
}
