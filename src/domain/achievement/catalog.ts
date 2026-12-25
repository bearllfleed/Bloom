/**
 * 72 枚徽章的定义表（保留全部 id/key/tier/metric/threshold 向后兼容，文案由 achievement 语言包提供）。
 * 负责：编号、标识、系列、等级、图案说明，以及判定用的指标和阈值。
 */
import { translate } from '@/i18n/core';
import type { AppLocale } from '@/i18n/locale';

import type { MetricKey } from './metrics';

/** 启程（铜）、进阶（银）、精通（金）与典藏四个等级 */
export type BadgeTier = 'bud' | 'floret' | 'bloom' | 'rainbow';

export function tierLabelOf(tier: BadgeTier, locale?: AppLocale): string {
  return translate(`tiers.${tier}`, { ns: 'achievement', lng: locale });
}

export const TIER_LABEL: Record<BadgeTier, string> = {
  get bud() {
    return tierLabelOf('bud');
  },
  get floret() {
    return tierLabelOf('floret');
  },
  get bloom() {
    return tierLabelOf('bloom');
  },
  get rainbow() {
    return tierLabelOf('rainbow');
  },
};

export type SeriesId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7' | 'S8' | 'S9' | 'S10' | 'S11' | 'S12';

/** 每个系列一种底座 */
export type BadgeBase =
  | 'sticker'
  | 'wreath'
  | 'calendar'
  | 'star'
  | 'ribbon'
  | 'heart'
  | 'clock'
  | 'hexWindow'
  | 'shield'
  | 'memo'
  | 'cloud'
  | 'giftBox';

export interface SeriesDef {
  id: SeriesId;
  readonly name: string;
  base: BadgeBase;
}

export function seriesNameOf(id: SeriesId, locale?: AppLocale): string {
  return translate(`series.${id}`, { ns: 'achievement', lng: locale });
}

const SERIES_META: readonly { id: SeriesId; base: BadgeBase }[] = [
  { id: 'S1', base: 'sticker' },
  { id: 'S2', base: 'wreath' },
  { id: 'S3', base: 'calendar' },
  { id: 'S4', base: 'star' },
  { id: 'S5', base: 'ribbon' },
  { id: 'S6', base: 'heart' },
  { id: 'S7', base: 'clock' },
  { id: 'S8', base: 'hexWindow' },
  { id: 'S9', base: 'shield' },
  { id: 'S10', base: 'memo' },
  { id: 'S11', base: 'cloud' },
  { id: 'S12', base: 'giftBox' },
];

export const SERIES: readonly SeriesDef[] = SERIES_META.map(({ id, base }) => ({
  id,
  base,
  get name() {
    return seriesNameOf(id);
  },
}));

export interface AchievementDef {
  /** A01–A72 */
  id: string;
  /** 稳定标识，如 first_project */
  key: string;
  readonly name: string;
  series: SeriesId;
  tier: BadgeTier;
  /** 条件文案；隐藏徽章未获得时不显示 */
  readonly condition: string;
  /** 图案说明，给设计和徽章引擎对照 */
  motif: string;
  /** 未获得时显示为“神秘徽章” */
  hidden: boolean;
  metric: MetricKey;
  /** 指标 ≥ 阈值即解锁 */
  threshold: number;
}

export function achievementNameOf(id: string, locale?: AppLocale): string {
  return translate(`badges.${id}.name`, { ns: 'achievement', lng: locale });
}

export function achievementConditionOf(id: string, locale?: AppLocale): string {
  return translate(`badges.${id}.condition`, { ns: 'achievement', lng: locale });
}

type Row = [id: string, key: string, tier: BadgeTier, metric: MetricKey, threshold: number, motif: string];

const ROWS: Record<SeriesId, Row[]> = {
  S1: [
    ['A01', 'first_project', 'bud', 'projectsCreated', 1, 'flag'],
    ['A02', 'first_checkin', 'bud', 'totalCheckins', 1, 'check-mark'],
    ['A03', 'first_note', 'bud', 'notesWritten', 1, 'pencil-note'],
    ['A04', 'first_reminder', 'bud', 'remindersSet', 1, 'alarm'],
    ['A05', 'first_mood', 'bud', 'moodCount', 1, 'envelope-note'],
    ['A06', 'first_photo', 'bud', 'moodPhotos', 1, 'polaroid'],
    ['A07', 'first_backup', 'bud', 'backupExports', 1, 'archive-box'],
    ['A08', 'first_widget', 'bud', 'widgetCheckins', 1, 'widget-card'],
  ],
  S2: [
    ['A09', 'streak_3', 'bud', 'bestDayStreak', 3, 'three-stars'],
    ['A10', 'streak_5', 'bud', 'bestDayStreak', 5, 'five-dots'],
    ['A11', 'streak_7', 'floret', 'bestDayStreak', 7, 'seven-grid'],
    ['A12', 'streak_10', 'floret', 'bestDayStreak', 10, 'number-10'],
    ['A13', 'streak_14', 'floret', 'bestDayStreak', 14, 'fortnight-ring'],
    ['A14', 'streak_21', 'bloom', 'bestDayStreak', 21, 'milestone-21'],
    ['A15', 'streak_30', 'bloom', 'bestDayStreak', 30, 'full-moon-wreath'],
    ['A16', 'streak_60', 'bloom', 'bestDayStreak', 60, 'two-moons'],
    ['A17', 'streak_90', 'rainbow', 'bestDayStreak', 90, 'season-wheel'],
  ],
  S3: [
    ['A18', 'week_2', 'bud', 'bestWeekStreak', 2, 'two-week-pages'],
    ['A19', 'week_4', 'floret', 'bestWeekStreak', 4, 'four-week-grid'],
    ['A20', 'week_8', 'bloom', 'bestWeekStreak', 8, 'eight-week-cal'],
    ['A21', 'week_12', 'rainbow', 'bestWeekStreak', 12, 'quarter-cycle'],
    ['A22', 'month_1', 'floret', 'bestMonthStreak', 1, 'moon-calendar'],
    ['A23', 'month_3', 'bloom', 'bestMonthStreak', 3, 'three-star-cal'],
  ],
  S4: [
    ['A24', 'total_10', 'bud', 'totalCheckins', 10, 'medal-10'],
    ['A25', 'total_30', 'bud', 'totalCheckins', 30, 'medal-30'],
    ['A26', 'total_100', 'floret', 'totalCheckins', 100, 'medal-100'],
    ['A27', 'total_200', 'floret', 'totalCheckins', 200, 'twin-star-medal'],
    ['A28', 'total_300', 'bloom', 'totalCheckins', 300, 'sun-medal'],
    ['A29', 'total_520', 'rainbow', 'totalCheckins', 520, 'keepsake-medal'],
  ],
  S5: [
    ['A30', 'days_3', 'bud', 'recordDays', 3, 'tag-3'],
    ['A31', 'days_7', 'bud', 'recordDays', 7, 'week-cal'],
    ['A32', 'days_15', 'floret', 'recordDays', 15, 'half-moon'],
    ['A33', 'days_30', 'floret', 'recordDays', 30, 'thick-journal'],
    ['A34', 'days_50', 'bloom', 'recordDays', 50, 'bookmark-50'],
    ['A35', 'days_100', 'rainbow', 'recordDays', 100, 'bookmark-100'],
  ],
  S6: [
    ['A36', 'perfect_1', 'bud', 'perfectDays', 1, 'full-circle'],
    ['A37', 'perfect_7', 'floret', 'perfectDays', 7, 'seven-stars'],
    ['A38', 'perfect_30', 'bloom', 'perfectDays', 30, 'thirty-ring'],
    ['A39', 'perfect_streak_3', 'floret', 'bestPerfectStreak', 3, 'three-star-ring'],
    ['A40', 'perfect_streak_7', 'bloom', 'bestPerfectStreak', 7, 'seven-star-bridge'],
    ['A41', 'perfect_month', 'rainbow', 'perfectMonths', 1, 'full-moon-perfect'],
  ],
  S7: [
    ['A42', 'early_1', 'bud', 'earlyCheckins', 1, 'morning-bird'],
    ['A43', 'early_20', 'bloom', 'earlyCheckins', 20, 'sunlight-jar'],
    ['A44', 'night_1', 'bud', 'nightCheckins', 1, 'moon-stars'],
    ['A45', 'ontime_10', 'floret', 'onTimeCheckins', 10, 'on-time-clock'],
    ['A46', 'monday_4', 'floret', 'bestMondayStreak', 4, 'sun-dumbbell'],
    ['A47', 'weekend_4', 'bloom', 'bestWeekendStreak', 4, 'sparkle-star'],
  ],
  S8: [
    ['A48', 'projects_3', 'bud', 'maxActiveProjects', 3, 'three-tracks'],
    ['A49', 'day_3', 'bud', 'maxProjectsDoneInDay', 3, 'three-medals'],
    ['A50', 'day_5', 'floret', 'maxProjectsDoneInDay', 5, 'five-point-star'],
    ['A51', 'categories_3', 'floret', 'maxActiveCategories', 3, 'palette'],
    ['A52', 'multi_full_7', 'bloom', 'bestMultiFullStreak', 7, 'full-ring'],
  ],
  S9: [
    ['A53', 'grad_1', 'floret', 'graduations', 1, 'diploma-scroll'],
    ['A54', 'grad_30_80', 'bloom', 'graduations30At80', 1, 'moon-grad-cap'],
    ['A55', 'grad_perfect', 'bloom', 'perfectGraduations', 1, 'gold-grad-cap'],
    ['A56', 'grad_90', 'rainbow', 'graduations90', 1, 'ribbon-grad-cap'],
    ['A57', 'grad_again', 'bud', 'reruns', 1, 'laced-sneaker'],
  ],
  S10: [
    ['A58', 'mood_7', 'floret', 'moodCount', 7, 'seven-notes'],
    ['A59', 'mood_30', 'bloom', 'moodCount', 30, 'stacked-notebooks'],
    ['A60', 'mood_streak_7', 'bloom', 'bestMoodStreak', 7, 'speech-bubble'],
    ['A61', 'mood_long', 'floret', 'longestMoodText', 500, 'long-letter'],
    ['A62', 'mood_photos_20', 'floret', 'moodPhotos', 20, 'mini-album'],
    ['A63', 'mood_palette', 'floret', 'moodFacesUsed', 5, 'five-color-palette'],
  ],
  S11: [
    ['A64', 'comeback', 'bud', 'longestBreak', 7, 'lit-arc'],
    ['A65', 'any_30', 'bloom', 'bestAnyDayStreak', 30, 'umbrella-badge'],
    ['A66', 'pause_resume', 'bud', 'pauseResumes', 1, 'resume-symbol'],
    ['A67', 'makeup', 'bud', 'makeupCheckins', 1, 'makeup-tag'],
  ],
  S12: [
    ['A68', 'new_year', 'bloom', 'newYearCheckins', 1, 'fireworks'],
    ['A69', 'date_520', 'bloom', 'date520Checkins', 1, 'number-520'],
    ['A70', 'undo_5', 'bud', 'maxUndosInDay', 5, 'undo-arrow'],
    ['A71', 'tap_10', 'floret', 'maxTapsInDay', 10, 'rapid-tap'],
    ['A72', 'triple_unlock', 'floret', 'unlocksInDay', 3, 'three-stars-burst'],
  ],
};

/** 隐藏徽章：亡羊补牢和整个彩蛋系列 */
const HIDDEN = new Set(['A67', 'A68', 'A69', 'A70', 'A71', 'A72']);

/** 按编号排列，也是同时解锁时的弹出顺序 */
export const ACHIEVEMENTS: readonly AchievementDef[] = SERIES.flatMap(({ id: series }) =>
  ROWS[series].map(([id, key, tier, metric, threshold, motif]) => ({
    id,
    key,
    series,
    tier,
    motif,
    hidden: HIDDEN.has(id),
    metric,
    threshold,
    get name() {
      return achievementNameOf(id);
    },
    get condition() {
      return achievementConditionOf(id);
    },
  })),
);

const BY_ID = new Map(ACHIEVEMENTS.map((def) => [def.id, def]));

export function achievementById(id: string): AchievementDef | null {
  return BY_ID.get(id) ?? null;
}
