/**
 * 页面查询：把仓储数据与规则引擎结论组装成页面直接可用的数据。
 * 全部项目与打卡次数按"数据版本"缓存一份，数据变更、时间旅行后自动失效。
 */
import { addMonths, compareDates, eachDay, endOfMonth, endOfWeek, startOfMonth, startOfWeek } from '@/domain/date';
import {
  daysUntilStart,
  describeRule,
  displayStatusOf,
  journeyProgress,
  pausedDays,
  type DisplayStatus,
} from '@/domain/project';
import {
  dayCardState,
  isDayCompleted,
  isInActiveRange,
  isPausedOn,
  ruleOn,
  visibilityOn,
  type DayCardState,
} from '@/domain/rule';
import {
  completionRateOf,
  flowerMarkOf,
  monthCompletedBetween,
  statsEndDate,
  totalCompletedOf,
  type CompletionRate,
  type DayOverview,
  type FlowerMark,
  type StreakResult,
} from '@/domain/stats';
import type { CheckinRecord, DailyCounts, LocalDate, ProjectEntity, RuleSettings } from '@/domain/types';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { clock } from '@/platform/clock';
import { getDataRevisions } from '@/stores/dataVersion';
import { usePrefs } from '@/stores/prefsStore';

import { progressData, projectEntities, projectStreak } from './projectData';

const EMPTY: DailyCounts = new Map();

function countsOf(projectId: string): DailyCounts {
  return progressData().counts.get(projectId) ?? EMPTY;
}

function settings(): RuleSettings {
  return { weekStart: usePrefs.getState().weekStart };
}

// ———————————————————————— 今日页 ————————————————————————

export interface DayItem {
  project: ProjectEntity;
  state: DayCardState;
  /** 当天最后一次打卡时间 */
  lastCheckedAt: number | null;
}

export type DayEmptyReason = 'noProjects' | 'restDay' | 'beforeAll' | null;

export interface DayView {
  date: LocalDate;
  today: LocalDate;
  items: DayItem[];
  overview: DayOverview;
  empty: DayEmptyReason;
}

const dayItems = new WeakMap<ProjectEntity, { key: string; counts: DailyCounts; item: DayItem }>();

const dayViews = new WeakMap<ReturnType<typeof progressData>, { key: string; view: DayView }>();

export function getDayView(date: LocalDate): DayView {
  const today = clock.today();
  const data = progressData();
  const { entities, items: all } = data;
  const rules = settings();
  const key = `${date}:${today}:${rules.weekStart}`;
  const previous = dayViews.get(data);
  if (previous?.key === key) return previous.view;
  const visible = all.filter(({ project }) => visibilityOn(project, date).visible);
  const latest = visible.length > 0 ? checkinRepo.latestTimesOn(date) : new Map<string, number>();
  const items = visible.map(({ project, counts }) => {
    const cached = dayItems.get(project);
    const lastCheckedAt = latest.get(project.id) ?? null;
    if (cached?.key === key && cached.counts === counts && cached.item.lastCheckedAt === lastCheckedAt)
      return cached.item;
    const item = { project, state: dayCardState(project, date, today, counts, rules), lastCheckedAt };
    dayItems.set(project, { key, counts, item });
    return item;
  });
  const overview = data.overview(date);
  let empty: DayEmptyReason = null;
  if (entities.length === 0) empty = 'noProjects';
  else if (items.length === 0) empty = entities.every((p) => date < p.startDate) ? 'beforeAll' : 'restDay';
  const view = { date, today, items, overview, empty };
  dayViews.set(data, { key, view });
  return view;
}

/** 只计算一天的概览，不读取卡片需要的最后打卡时间。 */
export function getDayOverview(date: LocalDate): DayOverview {
  return progressData().overview(date);
}

export function hasAnyProject(): boolean {
  return projectEntities().length > 0;
}

/** 日历区间内每天的花朵标记 */
export function getDayMarks(from: LocalDate, to: LocalDate): Map<LocalDate, FlowerMark> {
  const today = clock.today();
  const { items, overview } = progressData();
  const marks = new Map<LocalDate, FlowerMark>();
  if (items.length === 0) return marks;
  for (const date of eachDay(from, to)) {
    marks.set(date, flowerMarkOf(overview(date), date, today));
  }
  return marks;
}

/** 日历可滑动范围：最早项目开始日期所在月（没有项目时为本月）到 12 个月后 */
export function getCalendarBounds(): { min: LocalDate; max: LocalDate } {
  const today = clock.today();
  const starts = projectEntities().map((p) => p.startDate);
  const earliest = starts.reduce((a, b) => (a < b ? a : b), today);
  return { min: startOfMonth(earliest), max: endOfMonth(addMonths(today, 12)) };
}

// ———————————————————————— 我的项目 ————————————————————————

export interface ProjectSummary {
  project: ProjectEntity;
  status: DisplayStatus;
  streak: StreakResult;
  rate: CompletionRate;
  total: { value: number; unit: 'days' | 'times' };
  monthDone: { value: number; unit: 'days' | 'times' };
  journey: { day: number; total: number } | null;
  pausedDays: number;
  daysUntilStart: number;
  ruleText: string;
}

const summaries = new WeakMap<ProjectEntity, { key: string; counts: DailyCounts; summary: ProjectSummary }>();

export function summarize(project: ProjectEntity): ProjectSummary {
  const today = clock.today();
  const counts = countsOf(project.id);
  const s = settings();
  const key = `${today}:${s.weekStart}`;
  const cached = summaries.get(project);
  if (cached?.key === key && cached.counts === counts) return cached.summary;
  const summary = {
    project,
    status: displayStatusOf(project, today),
    streak: projectStreak(project, today, s),
    rate: completionRateOf(project, counts, today, s),
    total: totalCompletedOf(project, counts, today),
    monthDone: monthCompletedBetween(project, counts, startOfMonth(today), statsEndDate(project, today)),
    journey: journeyProgress(project, today),
    pausedDays: pausedDays(project, today),
    daysUntilStart: daysUntilStart(project, today),
    ruleText: describeRule(ruleOn(project.ruleVersions, statsEndDate(project, today)), project.unit),
  };
  summaries.set(project, { key, counts, summary });
  return summary;
}

export interface ProjectGroups {
  active: ProjectSummary[];
  paused: ProjectSummary[];
  graduated: ProjectSummary[];
}

const groupsByData = new WeakMap<ReturnType<typeof progressData>, { key: string; groups: ProjectGroups }>();

/** 进行中（未开始的排在最后）、已暂停、已毕业 */
export function getProjectGroups(): ProjectGroups {
  const data = progressData();
  const key = clock.today() + ':' + settings().weekStart;
  const previous = groupsByData.get(data);
  if (previous?.key === key) return previous.groups;
  const all = data.entities.map(summarize);
  const active = all.filter((s) => s.status === 'active' || s.status === 'notStarted');
  active.sort((a, b) => Number(a.status === 'notStarted') - Number(b.status === 'notStarted'));
  const groups = {
    active,
    paused: all.filter((s) => s.status === 'paused'),
    graduated: all.filter((s) => s.status === 'graduated'),
  };
  groupsByData.set(data, { key, groups });
  return groups;
}

export function getProjectSummary(projectId: string): ProjectSummary | null {
  const project = getProject(projectId);
  return project ? summarize(project) : null;
}

export function listProjects(): ProjectEntity[] {
  return projectEntities();
}

export function getProject(projectId: string): ProjectEntity | null {
  return projectEntities().find((p) => p.id === projectId) ?? null;
}

// ———————————————————————— 项目详情 ————————————————————————

export interface ProjectDayCell {
  date: LocalDate;
  inMonth: boolean;
  /** 计划日（会出现在列表里） */
  planned: boolean;
  paused: boolean;
  mark: FlowerMark;
  isToday: boolean;
  isFuture: boolean;
}

/** 单个项目的月历：花朵三态用项目颜色，非计划日无标记，暂停日加斜线底纹 */
export function getProjectMonth(projectId: string, monthDate: LocalDate): ProjectDayCell[][] {
  const project = getProject(projectId);
  const today = clock.today();
  const weekStart = settings().weekStart;
  const first = startOfMonth(monthDate);
  const last = endOfMonth(monthDate);
  const counts = countsOf(projectId);
  const days = eachDay(startOfWeek(first, weekStart), endOfWeek(last, weekStart));
  const cells = days.map((date): ProjectDayCell => {
    const inMonth = date >= first && date <= last;
    const isFuture = date > today;
    if (!project)
      return { date, inMonth, planned: false, paused: false, mark: 'none', isToday: date === today, isFuture };
    const planned = visibilityOn(project, date).visible;
    const paused = isPausedOn(project.pauses, date) && date >= project.startDate;
    let mark: FlowerMark = 'none';
    if (planned && !isFuture) {
      const n = counts.get(date) ?? 0;
      const rule = ruleOn(project.ruleVersions, date);
      if (isDayCompleted(rule, n)) mark = 'bloom';
      else if (n > 0) mark = 'bud';
      else if (date !== today) mark = 'dot';
    }
    return { date, inMonth, planned, paused, mark, isToday: date === today, isFuture };
  });
  const weeks: ProjectDayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** 项目详情月历可翻的范围：开始月到本月（未开始时到开始月） */
export function getProjectMonthBounds(projectId: string): { min: LocalDate; max: LocalDate } {
  const project = getProject(projectId);
  const today = clock.today();
  if (!project) return { min: startOfMonth(today), max: startOfMonth(today) };
  const max = project.startDate > today ? project.startDate : today;
  return { min: startOfMonth(project.startDate), max: startOfMonth(max) };
}

export interface DayRecordsView {
  project: ProjectEntity;
  date: LocalDate;
  records: CheckinRecord[];
  state: DayCardState;
  /** 当天不在范围内时为隐藏原因 */
  inRange: boolean;
}

export function getDayRecords(projectId: string, date: LocalDate): DayRecordsView | null {
  const project = getProject(projectId);
  if (!project) return null;
  return {
    project,
    date,
    records: checkinRepo.listOnDate(projectId, date),
    state: dayCardState(project, date, clock.today(), countsOf(projectId), settings()),
    inRange: isInActiveRange(project, date).visible,
  };
}

export function getQuantityTrend(project: ProjectEntity, from: LocalDate, to: LocalDate) {
  const counts = countsOf(project.id);
  const today = clock.today();
  return eachDay(from, to).map((date) => {
    const rule = ruleOn(project.ruleVersions, date);
    const planned = date <= today && visibilityOn(project, date).visible;
    return {
      date,
      planned,
      goal: 'timesPerDay' in rule ? rule.timesPerDay : null,
      total: planned ? (counts.get(date) ?? 0) : 0,
    };
  });
}
export function getProjectRecords(projectId: string): CheckinRecord[] {
  return checkinRepo.listForProject(projectId);
}

export function getRecentRecords(projectId: string, limit = 5): CheckinRecord[] {
  return checkinRepo.recent(projectId, limit);
}

// ———————————————————————— 打卡记录 ————————————————————————

export interface HistoryMonth {
  month: string;
  count: number;
}

// Share the first history page with statistics. Searching older months must not
// retain the entire history, and a single unusually dense month bypasses the cache.
let history:
  | {
      projectId: string | null;
      projects: number;
      checkins: number;
      months: HistoryMonth[];
      days: Map<string, HistoryDay[]>;
    }
  | undefined;

function currentHistory(projectId: string | null) {
  const { projects, checkins } = getDataRevisions();
  if (history?.projectId === projectId && history.projects === projects && history.checkins === checkins)
    return history;
}

export function getHistoryMonths(projectId: string | null): HistoryMonth[] {
  const cached = currentHistory(projectId);
  if (cached) return cached.months.map((row) => ({ ...row }));
  const { projects, checkins } = getDataRevisions();
  const months = checkinRepo.monthsWithRecords(projectId);
  history = { projectId, projects, checkins, months, days: new Map() };
  return months.map((row) => ({ ...row }));
}

export interface HistoryDay {
  date: LocalDate;
  records: Readonly<CheckinRecord>[];
}

/** 某月的记录按归属日期分组 */
export function getHistoryMonth(month: string, projectId: string | null): HistoryDay[] {
  const cache = currentHistory(projectId);
  const cached = cache?.days.get(month);
  if (cached) return copyDays(cached);
  const days: HistoryDay[] = [];
  for (const record of checkinRepo.listMonth(month, projectId)) {
    const lastDay = days[days.length - 1];
    if (lastDay && lastDay.date === record.date) lastDay.records.push(record);
    else days.push({ date: record.date, records: [record] });
  }
  if (cache?.months.slice(0, 3).some((row) => row.month === month && row.count <= 1000)) {
    for (const day of days) day.records.forEach(Object.freeze);
    cache.days.set(month, days);
    return copyDays(days);
  }
  return days;
}

function copyDays(days: HistoryDay[]) {
  return days.map(({ date, records }) => ({ date, records: records.slice() }));
}

export function getRecord(checkinId: string): CheckinRecord | null {
  return checkinRepo.getById(checkinId);
}

/** 比较两个日期是否同一天，供界面判断补卡时间写法 */
export function isSameDay(a: LocalDate, b: LocalDate): boolean {
  return compareDates(a, b) === 0;
}
