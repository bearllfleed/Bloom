/**
 * 统计页与项目详情要用的汇总。口径与领域层的完成率、热力分级一致。
 */
import {
  addDays,
  daysInMonth,
  diffDays,
  eachDay,
  endOfMonth,
  endOfWeek,
  isoWeekNumber,
  makeLocalDate,
  maxDate,
  minDate,
  parseLocalDate,
  startOfMonth,
  startOfWeek,
  weekdayOf,
} from '@/domain/date';
import { displayStatusOf } from '@/domain/project';
import { isDayCompleted, isRequiredKind, ruleOn, visibilityOn } from '@/domain/rule';
import { completionRateOf, monthCompletedBetween, streakUnitOf, type HeatLevel } from '@/domain/stats';
import type { DailyCounts, LocalDate, ProjectEntity, ProjectSnapshot } from '@/domain/types';
import { achievementRepo, type StoredUnlock } from '@/data/repositories/achievementRepo';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { getCurrentLocale, translate } from '@/i18n';
import { clock } from '@/platform/clock';
import { getDataRevisions } from '@/stores/dataVersion';
import { usePrefs } from '@/stores/prefsStore';

import { progressData, projectStreak } from './projectData';
import { waterBinding } from './healthWaterService';

export interface HeatCell {
  date: LocalDate;
  level: HeatLevel | null;
  perfect: boolean;
  planned: number;
  completed: number;
}

export interface RankItem {
  id: string;
  name: string;
  iconId: string;
  colorId: string;
  rate: number;
}

export interface WeekPoint {
  start: LocalDate;
  week: number;
  count: number;
}

export interface Habit {
  /** 1–7，出现次数最多的星期 */
  peakWeekday: number;
  weekdayCounts: number[];
  peakHourLabel: string;
  hourCounts: number[];
}

interface StatsSnapshot {
  key: string;
  entities: ProjectEntity[];
  counts: Map<string, DailyCounts>;
  settings: { weekStart: 1 | 7 };
  today: LocalDate;
  overviewOn: ReturnType<typeof progressData>['overview'];
  unlocks: { revision: number; value: StoredUnlock[] } | null;
  week?: CurrentWeekSummary;
  heatByYear: Map<number, (HeatCell | null)[][]>;
  overview: ReturnType<typeof computeOverview> | null;
  monthBundle: Map<LocalDate, { stats: ReturnType<typeof getMonthStats>; cells: ReturnType<typeof monthCells> }>;
  yearBundle: Map<string, { stats: ReturnType<typeof getYearStats>; heat: (HeatCell | null)[][] }>;
  bounds: { min: LocalDate; max: LocalDate; today: LocalDate; hasRecords: boolean } | null;
}

let snapshotCache: StatsSnapshot | null = null;

function bundle(): StatsSnapshot {
  const revisions = getDataRevisions();
  const weekStart = usePrefs.getState().weekStart;
  const key = [revisions.projects, revisions.checkins, revisions.clock, weekStart, getCurrentLocale()].join(':');
  if (!snapshotCache || snapshotCache.key !== key) {
    const { entities, counts, overview } = progressData();
    snapshotCache = {
      key,
      entities,
      counts,
      settings: { weekStart },
      today: clock.today(),
      overviewOn: overview,
      unlocks: null,
      heatByYear: new Map(),
      overview: null,
      monthBundle: new Map(),
      yearBundle: new Map(),
      bounds: null,
    };
  }
  return snapshotCache;
}

function unlocksOf(snapshot: StatsSnapshot): StoredUnlock[] {
  const revision = getDataRevisions().achievements;
  if (!snapshot.unlocks || snapshot.unlocks.revision !== revision) {
    snapshot.unlocks = { revision, value: achievementRepo.listUnlocks() };
  }
  return snapshot.unlocks.value;
}

function emptyCounts(): DailyCounts {
  return new Map();
}

function scoped(project: ProjectSnapshot, from: LocalDate, to: LocalDate): ProjectSnapshot | null {
  const end = minDate(project.endDate ?? to, to);
  const start = maxDate(project.startDate, from);
  if (start > end) return null;
  return { ...project, startDate: start, endDate: end };
}

function rateBetween(
  project: ProjectEntity,
  counts: DailyCounts,
  from: LocalDate,
  to: LocalDate,
  today: LocalDate,
  settings: { weekStart: 1 | 7 },
) {
  const view = scoped(project, from, minDate(to, today));
  if (!view) return null;
  return completionRateOf(view, counts, minDate(to, today), settings).rate;
}

export function heatOfYear(year: number): (HeatCell | null)[][] {
  const snapshot = bundle();
  const cached = snapshot.heatByYear.get(year);
  if (cached) return cached;
  const { overviewOn, today } = snapshot;
  const rows: (HeatCell | null)[][] = [];
  for (let month = 1; month <= 12; month++) {
    const length = daysInMonth(year, month);
    const days = Array.from({ length: 31 }, (_, index) => {
      const day = index + 1;
      if (day > length) return null;
      const date = makeLocalDate(year, month, day);
      if (date > today) return { date, level: null, perfect: false, planned: 0, completed: 0 };
      const overview = overviewOn(date);
      return {
        date,
        level: overview.level,
        perfect: overview.isPerfect,
        planned: overview.planned,
        completed: overview.completed,
      };
    });
    rows.push(days);
  }
  snapshot.heatByYear.set(year, rows);
  return rows;
}

const habits = new WeakMap<DailyCounts, { key: string; weekdayCounts: number[]; hourCounts: number[] }>();

const entryCache = new WeakMap<DailyCounts, DailyCounts>();
function entriesFor(projectId: string, daily: DailyCounts) {
  if (!bundle().entities.find((project) => project.id === projectId)?.ruleVersions[0]?.rule.measure) return daily;
  let result = entryCache.get(daily);
  if (!result) {
    result = checkinRepo.entryCounts(projectId);
    entryCache.set(daily, result);
  }
  return result;
}
export function projectHabit(projectId: string, counts: DailyCounts, today: string) {
  const key = `${today}:${getDataRevisions().clock}`;
  const cached = habits.get(counts);
  if (cached?.key === key) return cached;
  const weekdayCounts = Array<number>(7).fill(0);
  const hourCounts = Array<number>(12).fill(0);
  entriesFor(projectId, counts).forEach((count, date) => {
    if (date <= today) weekdayCounts[weekdayOf(date) - 1] += count;
  });
  for (const row of checkinRepo.listInstants(projectId)) {
    if (row.date > today) continue;
    const actual = new Date(row.checkedAt);
    if (makeLocalDate(actual.getFullYear(), actual.getMonth() + 1, actual.getDate()) === row.date)
      hourCounts[Math.floor(actual.getHours() / 2)]++;
  }
  const result = { key, weekdayCounts, hourCounts };
  habits.set(counts, result);
  return result;
}

function computeOverview() {
  const { entities, counts, settings, today } = bundle();
  const recordDays = new Set<string>();
  const weekCount = 12;
  const firstWeek = addDays(startOfWeek(today, settings.weekStart), -7 * (weekCount - 1));
  const weeks: WeekPoint[] = Array.from({ length: weekCount }, (_, index) => {
    const start = addDays(firstWeek, index * 7);
    return { start, week: isoWeekNumber(start), count: 0 };
  });
  const weeklyTotals = new Map<LocalDate, number>();
  let total = 0;
  counts.forEach((daily, projectId) => {
    daily.forEach((value, date) => {
      if (value > 0 && date <= today) recordDays.add(date);
    });
    entriesFor(projectId, daily).forEach((n, date) => {
      if (date <= today) {
        total += n;
        if (date >= firstWeek) weeklyTotals.set(date, (weeklyTotals.get(date) ?? 0) + n);
      }
    });
  });
  weeklyTotals.forEach((count, date) => {
    weeks[Math.floor(diffDays(firstWeek, date) / 7)].count += count;
  });
  let best = 0;
  for (const project of entities) {
    if (streakUnitOf(project, today) !== 'day') continue;
    const streak = projectStreak(project, today, settings);
    best = Math.max(best, streak.best);
  }
  const active = entities.filter((project) => displayStatusOf(project, today) === 'active').length;
  let habit: Habit | null = null;
  if (total >= 14) {
    const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
    const hourCounts = Array.from({ length: 12 }, () => 0);
    counts.forEach((daily, projectId) => {
      const habit = projectHabit(projectId, daily, today);
      habit.weekdayCounts.forEach((count, index) => (weekdayCounts[index] += count));
      habit.hourCounts.forEach((count, index) => (hourCounts[index] += count));
    });
    const peakWeekday = weekdayCounts.indexOf(Math.max(...weekdayCounts)) + 1;
    const peakBucket = hourCounts.indexOf(Math.max(...hourCounts));
    const startHour = peakBucket * 2;
    habit = {
      peakWeekday,
      weekdayCounts,
      hourCounts,
      peakHourLabel: translate('partOfDay.peakRange', {
        ns: 'stats',
        part: partOfDay(startHour),
        start: startHour,
        end: startHour + 2,
      }),
    };
  }
  return { active, recordDays: recordDays.size, total, best, weeks, habit, today, hasRecords: recordDays.size > 0 };
}

export function getOverview() {
  const snapshot = bundle();
  snapshot.overview ??= computeOverview();
  return snapshot.overview;
}

function partOfDay(hour: number): string {
  if (hour < 5) return translate('partOfDay.lateNight', { ns: 'stats' });
  if (hour < 11) return translate('partOfDay.morning', { ns: 'stats' });
  if (hour < 13) return translate('partOfDay.noon', { ns: 'stats' });
  if (hour < 18) return translate('partOfDay.afternoon', { ns: 'stats' });
  return translate('partOfDay.evening', { ns: 'stats' });
}

function monthRange(month: LocalDate, today: LocalDate) {
  const from = startOfMonth(month);
  const to = minDate(endOfMonth(month), today);
  return { from, to, future: from > today };
}

export function monthCells(month: LocalDate) {
  const { overviewOn, today, settings } = bundle();
  const first = startOfMonth(month);
  const last = endOfMonth(month);
  const days = eachDay(startOfWeek(first, settings.weekStart), endOfWeek(last, settings.weekStart));
  return days.map((date) => {
    const future = date > today;
    const overview = future ? null : overviewOn(date);
    return { date, inMonth: date >= first && date <= last, overview, isToday: date === today, isFuture: future };
  });
}

export function getMonthStats(month: LocalDate) {
  const { entities, counts, settings, today, overviewOn } = bundle();
  const linked = waterBinding()?.projectId;
  const linkedDaily = linked ? counts.get(linked) : undefined;
  const { from, to, future } = monthRange(month, today);
  let checkinDays = 0;
  let perfectDays = 0;
  let planned = 0;
  let completed = 0;
  let busiest = { date: from, count: 0 };
  const dates = future ? [] : eachDay(from, to);
  if (!future) {
    const entries = Array.from(counts, ([id, daily]) => entriesFor(id, daily));
    for (const date of dates) {
      const overview = overviewOn(date);
      if (overview.isPerfect) perfectDays += 1;
      planned += overview.planned;
      completed += overview.completed;
      let dayCount = 0;
      for (const daily of entries) dayCount += daily.get(date) ?? 0;
      if (dayCount > 0 || (linkedDaily?.get(date) ?? 0) > 0) checkinDays += 1;
      if (dayCount > busiest.count) busiest = { date, count: dayCount };
    }
  }
  const previousFrom = startOfMonth(addDays(from, -1));
  const previousTo = endOfMonth(previousFrom);
  const rate = planned === 0 ? null : completed / planned;
  const previous = rateOfDays(previousFrom, minDate(previousTo, today));
  const ranking = entities
    .map((project) => ({
      id: project.id,
      name: project.name,
      iconId: project.iconId,
      colorId: project.colorId,
      rate: rateBetween(project, counts.get(project.id) ?? emptyCounts(), from, endOfMonth(month), today, settings),
    }))
    .filter((item): item is RankItem => item.rate !== null)
    .sort((a, b) => b.rate - a.rate);
  let streak: { name: string; length: number; from: LocalDate; to: LocalDate } | null = null;
  if (!future) {
    for (const project of entities) {
      const daily = counts.get(project.id) ?? emptyCounts();
      let run = 0;
      let runFrom = from;
      for (const date of dates) {
        const visible = visibilityOn(project, date);
        if (!visible.visible) {
          if (visible.reason === 'paused' || visible.reason === 'notPlanDay') continue;
          run = 0;
          continue;
        }
        const done = isDayCompleted(ruleOn(project.ruleVersions, date), daily.get(date) ?? 0);
        if (done) {
          if (run === 0) runFrom = date;
          run += 1;
          if (!streak || run > streak.length) streak = { name: project.name, length: run, from: runFrom, to: date };
        } else if (date !== today) {
          run = 0;
        }
      }
    }
  }
  return {
    checkinDays,
    perfectDays,
    rate,
    previousRate: previous,
    ranking,
    streak,
    busiest: busiest.count > 0 ? busiest : null,
    future,
  };
}

function rateOfDays(from: LocalDate, to: LocalDate): number | null {
  if (from > to) return null;
  const { overviewOn } = bundle();
  let planned = 0;
  let completed = 0;
  for (const date of eachDay(from, to)) {
    const overview = overviewOn(date);
    planned += overview.planned;
    completed += overview.completed;
  }
  return planned === 0 ? null : completed / planned;
}

export function getYearStats(year: number) {
  const { entities, counts, settings, today } = bundle();
  const months = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    days: 0,
    date: makeLocalDate(year, index + 1, 1),
  }));
  const from = makeLocalDate(year, 1, 1);
  const to = minDate(makeLocalDate(year, 12, 31), today);
  let recordDays = 0;
  let total = 0;
  let perfect = 0;
  if (from <= today) {
    const seen = new Set<string>();
    counts.forEach((daily, projectId) => {
      daily.forEach((value, date) => {
        if (value > 0 && date >= from && date <= to) seen.add(date);
      });
      entriesFor(projectId, daily).forEach((n, date) => {
        if (date >= from && date <= to) {
          total += n;
        }
      });
    });
    recordDays = seen.size;
    for (const date of seen) months[Number(date.slice(5, 7)) - 1].days++;
  }
  for (const row of heatOfYear(year)) for (const cell of row) if (cell?.perfect) perfect++;
  const graduated = entities.filter((project) => project.graduatedOn?.startsWith(String(year))).length;
  const ranking = entities
    .map((project) => ({
      id: project.id,
      name: project.name,
      iconId: project.iconId,
      colorId: project.colorId,
      rate:
        from > today ? null : rateBetween(project, counts.get(project.id) ?? emptyCounts(), from, to, today, settings),
    }))
    .filter((item): item is RankItem => item.rate !== null)
    .sort((a, b) => b.rate - a.rate);
  return {
    months,
    recordDays,
    total,
    perfect,
    graduated,
    achievements: unlocksOf(bundle()).filter((unlock) => new Date(unlock.unlockedAt).getFullYear() === year).length,
    ranking,
  };
}

export function statsBounds() {
  const snapshot = bundle();
  if (snapshot.bounds) return snapshot.bounds;
  const { counts, today } = snapshot;
  let first: LocalDate | null = null;
  counts.forEach((daily) => {
    daily.forEach((n, date) => {
      if (n > 0 && date <= today && (!first || date < first)) first = date;
    });
  });
  snapshot.bounds = {
    min: first ? startOfMonth(first) : startOfMonth(today),
    max: startOfMonth(today),
    today,
    hasRecords: first !== null,
  };
  return snapshot.bounds;
}

/** 统计页活动面板的单次主查询。共享 snapshot 与结果缓存，同修订周期切换页签零重复计算。 */
export function getStatsOverview() {
  const overview = getOverview();
  return { ...overview, heat: heatOfYear(parseLocalDate(overview.today).year) };
}

export function getStatsMonth(month: LocalDate) {
  const snapshot = bundle();
  const cached = snapshot.monthBundle.get(month);
  if (cached) return cached;
  const result = { stats: getMonthStats(month), cells: monthCells(month) };
  snapshot.monthBundle.set(month, result);
  return result;
}

export function getStatsYear(year: number) {
  const snapshot = bundle();
  const key = `${year}:${getDataRevisions().achievements}`;
  const cached = snapshot.yearBundle.get(key);
  if (cached) return cached;
  const result = { stats: getYearStats(year), heat: heatOfYear(year) };
  snapshot.yearBundle.set(key, result);
  return result;
}

export function projectMonthDone(projectId: string, month: LocalDate): { value: number; unit: 'days' | 'times' } {
  const snapshot = bundle();
  const project = snapshot.entities.find((entity) => entity.id === projectId);
  if (!project) return { value: 0, unit: 'days' };
  const today = snapshot.today;
  const from = startOfMonth(month);
  const to = minDate(endOfMonth(month), today);
  if (from > to) return { value: 0, unit: 'days' };
  const counts = snapshot.counts.get(projectId) ?? emptyCounts();
  return monthCompletedBetween(project, counts, from, to);
}

export function projectYearCells(
  projectId: string,
  year: number,
): { date: LocalDate; state: 'done' | 'missed' | 'none' }[] {
  const snapshot = bundle();
  const project = snapshot.entities.find((entity) => entity.id === projectId);
  const today = snapshot.today;
  const counts = project ? (snapshot.counts.get(projectId) ?? emptyCounts()) : emptyCounts();
  const cells: { date: LocalDate; state: 'done' | 'missed' | 'none' }[] = [];
  if (!project) return cells;
  for (const date of eachDay(makeLocalDate(year, 1, 1), makeLocalDate(year, 12, 31))) {
    if (date > today || !visibilityOn(project, date).visible) {
      cells.push({ date, state: 'none' });
      continue;
    }
    const rule = ruleOn(project.ruleVersions, date);
    const done = isDayCompleted(rule, counts.get(date) ?? 0);
    const missed = !done && date !== today && isRequiredKind(rule.kind);
    cells.push({ date, state: done ? 'done' : missed ? 'missed' : 'none' });
  }
  return cells;
}

export function projectNotes(projectId: string, limit: number) {
  return { notes: checkinRepo.listNotes(projectId, limit), total: checkinRepo.noteCount(projectId) };
}

export interface WeekDayBar {
  date: LocalDate;
  weekday: number;
  completed: number;
  planned: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface WeekProjectProgress {
  id: string;
  name: string;
  iconId: string;
  colorId: string;
  doneDays: number;
  plannedDays: number;
}

export interface CurrentWeekSummary {
  start: LocalDate;
  end: LocalDate;
  today: LocalDate;
  days: WeekDayBar[];
  totalCompleted: number;
  recordedDays: number;
  projects: WeekProjectProgress[];
}

/**
 * 本周回顾汇总（docs/window-journal/README.md 04）：
 * 每个项目每个归属日最多计一次达标（喝 8 杯水也只算 1 次达标）；
 * 各项目达标天数进度分母为各自截至今天的计划天数。
 */
export function getStatsCurrentWeek(): CurrentWeekSummary {
  const snapshot = bundle();
  if (snapshot.week) return snapshot.week;
  const { entities, counts, settings, today, overviewOn } = snapshot;
  const start = startOfWeek(today, settings.weekStart);
  const end = endOfWeek(today, settings.weekStart);
  const weekDates = eachDay(start, end);
  let totalCompleted = 0;
  let recordedDays = 0;

  const days: WeekDayBar[] = weekDates.map((date) => {
    const isFuture = date > today;
    const overview = isFuture ? { completed: 0, planned: 0 } : overviewOn(date);
    if (!isFuture) {
      totalCompleted += overview.completed;
      let anyRecord = false;
      counts.forEach((daily) => {
        if ((daily.get(date) ?? 0) > 0) anyRecord = true;
      });
      if (anyRecord) recordedDays += 1;
    }
    return {
      date,
      weekday: weekdayOf(date),
      completed: overview.completed,
      planned: overview.planned,
      isToday: date === today,
      isFuture,
    };
  });

  const upTo = minDate(end, today);
  const elapsedDates = start <= upTo ? eachDay(start, upTo) : [];
  const projects: WeekProjectProgress[] = [];

  for (const project of entities) {
    if (displayStatusOf(project, today) === 'graduated' && (!project.graduatedOn || project.graduatedOn < start)) {
      continue;
    }
    const daily = counts.get(project.id) ?? emptyCounts();
    let plannedDays = 0;
    let doneDays = 0;
    for (const date of elapsedDates) {
      const visible = visibilityOn(project, date);
      if (!visible.visible) continue;
      plannedDays += 1;
      const done = isDayCompleted(ruleOn(project.ruleVersions, date), daily.get(date) ?? 0);
      if (done) doneDays += 1;
    }
    if (plannedDays > 0 || doneDays > 0) {
      projects.push({
        id: project.id,
        name: project.name,
        iconId: project.iconId,
        colorId: project.colorId,
        doneDays,
        plannedDays: Math.max(1, plannedDays),
      });
    }
  }

  snapshot.week = { start, end, today, days, totalCompleted, recordedDays, projects };
  return snapshot.week;
}

export function daysInYearSoFar(today: LocalDate): { day: number; left: number; week: number } {
  const { year } = parseLocalDate(today);
  return {
    day: diffDays(makeLocalDate(year, 1, 1), today) + 1,
    left: diffDays(today, makeLocalDate(year, 12, 31)),
    week: isoWeekNumber(today),
  };
}
