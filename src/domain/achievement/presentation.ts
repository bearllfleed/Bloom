/**
 * 成就展示分组和心情入口的纯规则，不依赖 React 或数据库。
 */
import { translate } from '@/i18n/core';
import type { AppLocale } from '@/i18n/locale';

import { logicalDateOf, type DayEndHour } from '../date';
import type { LocalDate } from '../types';
import type { AchievementDef, SeriesDef } from './catalog';
import { SERIES } from './catalog';
import type { MetricKey } from './metrics';
import type { OwnedUnlock, UnlockPresentation } from './settle';

/** 展示分组只依赖解锁记录的核心字段，避免领域层反向依赖仓储 */
export type PresentableUnlock = OwnedUnlock & { presentation: UnlockPresentation; seen: boolean };

export interface AchievementPresentationGroup {
  kind: 'popup' | 'reissue';
  ids: string[];
}

/** 普通徽章保持逐枚队列，补发徽章合并成一张卡 */
export function groupAchievementUnlocks(unlocks: readonly PresentableUnlock[]): AchievementPresentationGroup[] {
  const groups: AchievementPresentationGroup[] = [];
  for (const item of unlocks) {
    const last = groups.at(-1);
    if (item.presentation === 'popup' || last?.kind !== item.presentation) {
      groups.push({ kind: item.presentation, ids: [item.id] });
    } else last.ids.push(item.id);
  }
  return groups;
}

/** 隐藏徽章只在获得后展示真实名字 */
export function badgeDisplayName(
  def: { name: string; hidden: boolean },
  unlocked: boolean,
  locale?: AppLocale,
): string {
  return def.hidden && !unlocked ? translate('mystery', { ns: 'achievement', lng: locale }) : def.name;
}

/** 当天入口在非未来日期均可写/查看 */
export function canShowDayMood(input: { future: boolean }): boolean {
  return !input.future;
}

/**
 * 项目起止期间获得的徽章（毕业回顾的“获得徽章”节点）。
 * 按逻辑日期比较，凌晨结束时间之前获得的徽章算前一天。
 */
export function badgesEarnedDuring(
  unlocks: readonly Pick<OwnedUnlock, 'id' | 'unlockedAt'>[],
  from: LocalDate,
  to: LocalDate,
  dayEndHour: DayEndHour = 0,
): string[] {
  return unlocks
    .filter((unlock) => {
      const date = logicalDateOf(unlock.unlockedAt, dayEndHour);
      return date >= from && date <= to;
    })
    .map((unlock) => unlock.id);
}

// ———————————————— 成就馆（3-5） ————————————————

export type GalleryFilter = 'all' | 'owned' | 'locked';

/** 筛选徽章；系列顺序与目录顺序都保持不变 */
export function filterAchievements(
  defs: readonly AchievementDef[],
  owned: ReadonlySet<string>,
  filter: GalleryFilter,
): AchievementDef[] {
  if (filter === 'owned') return defs.filter((def) => owned.has(def.id));
  if (filter === 'locked') return defs.filter((def) => !owned.has(def.id));
  return [...defs];
}

export interface SeriesGroup {
  series: SeriesDef;
  badges: AchievementDef[];
}

/** 按系列分组；筛选后没有徽章的系列不出现，避免大片空标题 */
export function seriesGroups(
  defs: readonly AchievementDef[],
  owned: ReadonlySet<string>,
  filter: GalleryFilter,
): SeriesGroup[] {
  const visible = filterAchievements(defs, owned, filter);
  return SERIES.map((series) => ({ series, badges: visible.filter((def) => def.series === series.id) })).filter(
    (group) => group.badges.length > 0,
  );
}

export interface SeriesProgress {
  owned: number;
  total: number;
}

export function seriesProgress(
  defs: readonly AchievementDef[],
  owned: ReadonlySet<string>,
  series: SeriesDef['id'],
): SeriesProgress {
  const badges = defs.filter((def) => def.series === series);
  return { owned: badges.filter((def) => owned.has(def.id)).length, total: badges.length };
}

export function galleryCounts(
  defs: readonly AchievementDef[],
  owned: ReadonlySet<string>,
): SeriesProgress & {
  ratio: number;
} {
  const count = defs.filter((def) => owned.has(def.id)).length;
  return { owned: count, total: defs.length, ratio: defs.length === 0 ? 0 : count / defs.length };
}

type MetricUnitKey =
  'times' | 'entries' | 'days' | 'weeks' | 'months' | 'items' | 'kinds' | 'projects' | 'photos' | 'chars' | 'badges';

const METRIC_UNIT_KEY: Partial<Record<MetricKey, MetricUnitKey>> = {
  totalCheckins: 'times',
  notesWritten: 'entries',
  recordDays: 'days',
  bestDayStreak: 'days',
  bestWeekStreak: 'weeks',
  bestMonthStreak: 'months',
  bestAnyDayStreak: 'days',
  bestMultiFullStreak: 'days',
  perfectDays: 'days',
  bestPerfectStreak: 'days',
  perfectMonths: 'months',
  bestMondayStreak: 'weeks',
  bestWeekendStreak: 'weeks',
  maxProjectsDoneInDay: 'items',
  projectsCreated: 'items',
  remindersSet: 'items',
  reruns: 'times',
  maxActiveProjects: 'items',
  maxActiveCategories: 'kinds',
  graduations: 'projects',
  graduations30At80: 'projects',
  perfectGraduations: 'projects',
  graduations90: 'projects',
  moodCount: 'entries',
  moodPhotos: 'photos',
  bestMoodStreak: 'days',
  longestMoodText: 'chars',
  moodFacesUsed: 'kinds',
  maxTapsInDay: 'times',
  unlocksInDay: 'badges',
};

export function metricUnitOf(metric: MetricKey, count = 2, locale?: AppLocale): string {
  const key = METRIC_UNIT_KEY[metric];
  if (!key) return '';
  return translate(`metricUnits.${key}`, { ns: 'achievement', lng: locale, count });
}

/** 指标单位字典（兼容既有直接属性访问，按当前语言动态取值） */
export const METRIC_UNIT: Partial<Record<MetricKey, string>> = new Proxy({} as Partial<Record<MetricKey, string>>, {
  get(_target, prop) {
    if (typeof prop !== 'string' || !(prop in METRIC_UNIT_KEY)) return undefined;
    return metricUnitOf(prop as MetricKey, 2);
  },
  has(_target, prop) {
    return typeof prop === 'string' && prop in METRIC_UNIT_KEY;
  },
  ownKeys() {
    return Object.keys(METRIC_UNIT_KEY);
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (typeof prop !== 'string' || !(prop in METRIC_UNIT_KEY)) return undefined;
    return { enumerable: true, configurable: true, value: metricUnitOf(prop as MetricKey, 2) };
  },
});

/**
 * 未获得徽章的进度文案，例如 "8/10 天" / "8/10 days"。
 * 已获得、隐藏未获得、指标还没算过时返回 null，由界面决定显示条件或提示。
 */
export function badgeProgressLabel(
  def: Pick<AchievementDef, 'hidden' | 'metric' | 'threshold'>,
  current: number | null | undefined,
  unlocked: boolean,
  locale?: AppLocale,
): string | null {
  if (unlocked || def.hidden || current === null || current === undefined) return null;
  const value = Math.max(0, Math.min(def.threshold, Math.floor(current)));
  const unit = metricUnitOf(def.metric, def.threshold, locale);
  return `${value}/${def.threshold} ${unit}`.trim();
}

/**
 * 成就馆卡片副文案：已获得或隐藏未获得不展示；普通未获得优先展示进度，还没算过时退回条件文案。
 */
export function badgeGalleryHint(
  def: Pick<AchievementDef, 'hidden' | 'metric' | 'threshold' | 'condition'>,
  current: number | null,
  unlocked: boolean,
  locale?: AppLocale,
): string | null {
  if (unlocked || def.hidden) return null;
  return badgeProgressLabel(def, current, unlocked, locale) ?? def.condition;
}
