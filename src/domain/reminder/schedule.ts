/**
 * 提醒排期（技术方案第 10 节）：纯计算，不碰系统通知。
 * 进行中的项目、未来若干天里每个计划日的每个开启时间，排成单次通知；
 * 当天已完成、周期已达标、暂停、非计划日都跳过。结果按时间排序后截断。
 */
import { translate } from '@/i18n/core';
import type { AppLocale } from '@/i18n/locale';

import type { ProjectOptions } from '../project/options';
import { addDays, diffDays } from '../date';
import { isDayCompleted, isPeriodMet, periodContaining, periodTypeOf, ruleOn, visibilityOn } from '../rule';
import type { DailyCounts, LocalDate, ProjectSnapshot, RuleSettings } from '../types';

export interface ReminderSlotInput {
  id: string;
  /** HH:mm */
  time: string;
  enabled: boolean;
}

export interface SchedulableProject {
  snapshot: ProjectSnapshot;
  name: string;
  reminders: readonly ReminderSlotInput[];
  options?: ProjectOptions;
  skipDone: boolean;
  skipPeriodMet: boolean;
}

export interface PlannedNotice {
  /** 项目:提醒:日期，或 evening:日期 */
  id: string;
  projectId: string | null;
  /** 点开通知后要定位的项目 */
  focusId: string | null;
  date: LocalDate;
  wallDate?: LocalDate;
  repeat?: boolean;
  sound?: ProjectOptions['reminderSound'];
  time: string;
  title: string;
  body: string;
}

export interface PlanInput {
  /** 墙上时钟的日期与当天分钟数，用来丢掉已经过去的时间 */
  nowDate: LocalDate;
  nowMinutes: number;
  /** 逻辑今天：完成后不再提醒只看这一天 */
  logicalToday: LocalDate;
  projects: readonly SchedulableProject[];
  counts: ReadonlyMap<string, DailyCounts>;
  settings: RuleSettings;
  evening: { enabled: boolean; time: string };
  dayEndHour?: number;
  horizonDays?: number;
  cap?: number;
  locale?: AppLocale;
}

export interface PlanResult {
  notices: PlannedNotice[];
  /** 60 条不够覆盖未来 3 天 */
  coverageShort: boolean;
}

const DEFAULT_HORIZON = 14;
const DEFAULT_CAP = 60;

export function minutesOf(time: string): number {
  const [h, m] = time.split(':');
  return Number(h) * 60 + Number(m);
}

export function isUpcoming(date: LocalDate, time: string, nowDate: LocalDate, nowMinutes: number): boolean {
  if (date > nowDate) return true;
  if (date < nowDate) return false;
  return minutesOf(time) > nowMinutes;
}

const emptyCounts: DailyCounts = new Map();

function countsOf(counts: ReadonlyMap<string, DailyCounts>, projectId: string): DailyCounts {
  return counts.get(projectId) ?? emptyCounts;
}

function dayFinished(project: SchedulableProject, date: LocalDate, counts: DailyCounts): boolean {
  const rule = ruleOn(project.snapshot.ruleVersions, date);
  return isDayCompleted(rule, counts.get(date) ?? 0);
}

/** 周期型项目本周期是否已经达标；按天计数的项目没有"周期达标" */
function periodMet(
  project: SchedulableProject,
  date: LocalDate,
  counts: DailyCounts,
  settings: RuleSettings,
  logicalToday: LocalDate,
): boolean {
  const rule = ruleOn(project.snapshot.ruleVersions, date);
  const type = periodTypeOf(rule);
  if (type === 'day') return false;
  const period = periodContaining(type, date, settings);
  return isPeriodMet(project.snapshot, period, counts, logicalToday) === true;
}

function unfinished(
  projects: readonly SchedulableProject[],
  date: LocalDate,
  counts: ReadonlyMap<string, DailyCounts>,
  settings: RuleSettings,
  logicalToday: LocalDate,
): { id: string; name: string }[] {
  const waiting: { id: string; name: string }[] = [];
  for (const project of projects) {
    if (project.snapshot.status !== 'active') continue;
    if (!visibilityOn(project.snapshot, date).visible) continue;
    const daily = countsOf(counts, project.snapshot.id);
    const rule = ruleOn(project.snapshot.ruleVersions, date);
    const done =
      periodTypeOf(rule) === 'day'
        ? dayFinished(project, date, daily)
        : periodMet(project, date, daily, settings, logicalToday);
    if (!done) waiting.push({ id: project.snapshot.id, name: project.name });
  }
  return waiting;
}

function eveningBody(names: readonly string[], locale?: AppLocale): string {
  const sep = translate('notifications.listSeparator', { ns: 'common', lng: locale });
  const shown = names.slice(0, 6).join(sep);
  const tail = names.length > 6 ? translate('notifications.eveningTail', { ns: 'common', lng: locale }) : '';
  return translate('notifications.eveningBody', {
    ns: 'common',
    lng: locale,
    count: names.length,
    names: shown,
    tail,
  });
}

export function planReminders(input: PlanInput): PlanResult {
  const horizon = input.horizonDays ?? DEFAULT_HORIZON;
  const cap = input.cap ?? DEFAULT_CAP;
  const candidates: PlannedNotice[] = [];
  const lastDay = addDays(input.nowDate, horizon - 1);

  const cutoff = (input.dayEndHour ?? 0) * 60;
  const scheduled = input.projects
    .filter((project) => project.snapshot.status === 'active')
    .map((project) => ({
      project,
      daily: countsOf(input.counts, project.snapshot.id),
      slots: project.reminders
        .filter((slot) => slot.enabled)
        .map((slot) => ({ ...slot, minutes: minutesOf(slot.time) }))
        .sort((a, b) => a.minutes - b.minutes),
    }))
    .filter(({ slots }) => slots.length);
  if (!scheduled.length && !input.evening.enabled) return { notices: [], coverageShort: false };

  for (let date = input.nowDate; date <= lastDay; date = addDays(date, 1)) {
    for (const { project, daily, slots } of scheduled) {
      for (const [index, slot] of slots.entries()) {
        const minutes = slot.minutes;
        const assigned = minutes < cutoff ? addDays(date, -1) : date;
        if (!visibilityOn(project.snapshot, assigned).visible) continue;
        const rule = ruleOn(project.snapshot.ruleVersions, assigned);
        const dailyDone = periodTypeOf(rule) === 'day' && dayFinished(project, assigned, daily);
        const cycleDone =
          (project.skipPeriodMet || !!project.options?.repeatMinutes) &&
          periodTypeOf(rule) !== 'day' &&
          periodMet(project, assigned, daily, input.settings, input.logicalToday);
        if ((project.skipDone && dailyDone) || (project.skipPeriodMet && cycleDone)) continue;
        const main: PlannedNotice = {
          id: 'next:' + project.snapshot.id + ':' + slot.id + ':' + assigned,
          projectId: project.snapshot.id,
          focusId: project.snapshot.id,
          date: assigned,
          wallDate: date,
          time: slot.time,
          title: project.name,
          body:
            project.options?.reminderText ||
            translate('notifications.projectReminder', { ns: 'common', lng: input.locale, name: project.name }),
          sound: project.options?.reminderSound,
        };
        if (isUpcoming(date, slot.time, input.nowDate, input.nowMinutes)) candidates.push(main);
        const repeat = project.options?.repeatMinutes;
        if (!repeat || dailyDone || cycleDone) continue;
        const due = minutes + repeat;
        const nextSlot = slots[index + 1]?.minutes ?? slots[0].minutes + 1440;
        const wall = due >= 1440 ? addDays(date, 1) : date;
        const minute = due % 1440;
        const logical = minute < cutoff ? addDays(wall, -1) : wall;
        const time = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
        if (due < nextSlot && logical === assigned && isUpcoming(wall, time, input.nowDate, input.nowMinutes))
          candidates.push({
            ...main,
            id: main.id + ':repeat',
            repeat: true,
            time,
            wallDate: wall,
            body: translate('notifications.repeatReminder', {
              ns: 'common',
              lng: input.locale,
              name: project.name,
            }),
          });
      }
    }
    if (input.evening.enabled && isUpcoming(date, input.evening.time, input.nowDate, input.nowMinutes)) {
      const waiting = unfinished(input.projects, date, input.counts, input.settings, input.logicalToday);
      const anyVisible = input.projects.some(
        (p) => p.snapshot.status === 'active' && visibilityOn(p.snapshot, date).visible,
      );
      if (date === input.logicalToday ? waiting.length > 0 : anyVisible) {
        candidates.push({
          id: `next:evening:${date}`,
          projectId: null,
          focusId: waiting[0]?.id ?? null,
          date,
          time: input.evening.time,
          title: translate('notifications.eveningTitle', { ns: 'common', lng: input.locale }),
          body:
            date === input.logicalToday
              ? eveningBody(
                  waiting.map((item) => item.name),
                  input.locale,
                )
              : translate('notifications.eveningFallback', { ns: 'common', lng: input.locale }),
        });
      }
    }
  }

  candidates.sort(
    (a, b) =>
      (a.wallDate ?? a.date).localeCompare(b.wallDate ?? b.date) ||
      minutesOf(a.time) - minutesOf(b.time) ||
      a.id.localeCompare(b.id),
  );
  const notices = [...candidates.filter((entry) => !entry.repeat), ...candidates.filter((entry) => entry.repeat)]
    .slice(0, cap)
    .sort(
      (left, right) =>
        (left.wallDate ?? left.date).localeCompare(right.wallDate ?? right.date) || left.time.localeCompare(right.time),
    );
  const dropped = candidates.length > cap;
  const coverageShort = dropped && notices.length > 0 && diffDays(input.nowDate, notices[notices.length - 1].date) < 3;
  return { notices, coverageShort };
}
