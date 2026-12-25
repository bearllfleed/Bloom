/**
 * 徽章视觉目录：把 72 枚成就映射到图案、底座、等级、数字和可见性。
 * 这里只有纯数据，不依赖 React 或主题，测试和组件共用同一套判断。
 */
import {
  achievementById,
  ACHIEVEMENTS,
  type BadgeBase,
  type BadgeTier,
  type SeriesId,
} from '@/domain/achievement/catalog';
import { translate } from '@/i18n/core';

import { BADGE_DIGIT_PATHS } from './BadgeDigits';
import { BADGE_LOCKED_COLORS, BADGE_TIER_COLORS, type BadgeMode, type BadgeTierColors } from './tokens';

import { BADGE_BASE_PATHS, type BadgeBaseShape } from './baseGeometry';

export { BADGE_BASE_PATHS };
export type { BadgeBaseShape };

/** 每枚成就的图案标识：直接采用领域层的稳定 key，避免第二份清单漂移 */
export const BADGE_MOTIFS: Readonly<Record<string, string>> = Object.fromEntries(
  ACHIEVEMENTS.map(({ id, key }) => [id, key]),
);

export { BADGE_MOTION, BADGE_MOTION_PRESETS, BADGE_PALETTE, badgeMotion } from './tokens';
export type { BadgeMode, BadgeTierColors } from './tokens';

export interface BadgeVisualOptions {
  /** 未获得时使用剪影；默认已获得 */
  locked?: boolean;
  /** 强制隐藏图案；目录内的隐藏徽章传 false 也不会泄露 */
  hidden?: boolean;
}

export interface BadgeVisual {
  id: string;
  key: string;
  base: BadgeBase;
  series: SeriesId;
  tier: BadgeTier;
  motif: string;
  colors: BadgeTierColors;
  locked: boolean;
  hidden: boolean;
  obscured: boolean;
  mode: BadgeMode;
  /** 只有附录 A 明确要求数字的徽章才有路径数字 */
  digits?: string;
}

/** 系列与底座一一对应，徽章图形由底座决定外轮廓 */
const BASE_BY_SERIES: Record<SeriesId, BadgeBase> = {
  S1: 'sticker',
  S2: 'wreath',
  S3: 'calendar',
  S4: 'star',
  S5: 'ribbon',
  S6: 'heart',
  S7: 'clock',
  S8: 'hexWindow',
  S9: 'shield',
  S10: 'memo',
  S11: 'cloud',
  S12: 'giftBox',
};

/** 只有这三枚在设计中写着"数字" */
const DIGITS_BY_ID: Readonly<Record<string, string>> = {
  A12: '10',
  A34: '50',
  A69: '520',
};

/** 把所有成就编号与其稳定 key 都指向同一份定义 */
const BY_ANY_KEY = new Map<string, (typeof ACHIEVEMENTS)[number]>(
  ACHIEVEMENTS.flatMap((badge) => [[badge.id, badge] as const, [badge.key, badge] as const]),
);

function findBadge(idOrKey: string) {
  return BY_ANY_KEY.get(idOrKey) ?? achievementById(idOrKey);
}

/** 将成就编号/稳定 key 解析成底座、配色、图案和可见性 */
export function badgeVisual(
  idOrKey: string,
  mode: BadgeMode = 'static',
  options: BadgeVisualOptions = {},
): BadgeVisual {
  const badge = findBadge(idOrKey);
  if (!badge) throw new Error(`未知徽章：${idOrKey}`);
  const locked = options.locked ?? false;
  // 目录中的隐藏定义优先级最高：显式传 false 也不能泄露
  const hidden = badge.hidden || options.hidden === true;
  // 隐藏徽章在未获得时遮蔽；显式 hidden 时即使已获得也不展示真实图案
  const obscured = hidden && (locked || options.hidden === true);
  return {
    id: badge.id,
    key: badge.key,
    base: BASE_BY_SERIES[badge.series],
    series: badge.series,
    tier: badge.tier,
    motif: obscured ? 'mystery_gift' : badge.key,
    colors: locked ? BADGE_LOCKED_COLORS : BADGE_TIER_COLORS[badge.tier],
    locked,
    hidden,
    obscured,
    mode,
    digits: obscured ? undefined : DIGITS_BY_ID[badge.id],
  };
}

export type BadgeShape = { kind: 'base'; paths: string[] } | { kind: 'digits'; value: string; paths: string[] };

/** 徽章的所有图层路径都可从纯数据读取，供测试和组件共享 */
export function badgeArtwork(idOrKey: string) {
  const badge = findBadge(idOrKey);
  if (!badge) throw new Error(`未知徽章：${idOrKey}`);
  const digits = DIGITS_BY_ID[badge.id];
  const digitPaths = digits ? splitDigits(digits) : [];
  return {
    motif: badge.key,
    base: BASE_BY_SERIES[badge.series],
    signature: `${BASE_BY_SERIES[badge.series]}:${badge.key}:${digits ?? ''}`,
    shapes: [
      ...baseShapes(BASE_BY_SERIES[badge.series]),
      ...(digits && digitPaths.length > 0 ? [{ kind: 'digits' as const, value: digits, paths: digitPaths }] : []),
    ],
  };
}

/** 底座逐层列出，保证每枚在测试里至少能数出外层、内芯、内圈三条路径 */
function baseShapes(base: BadgeBase): BadgeShape[] {
  const paths = [BADGE_BASE_PATHS[base].path, BADGE_BASE_PATHS[base].face, BADGE_BASE_PATHS[base].inner].filter(
    (path) => path.length > 0,
  );
  return paths.map((path) => ({ kind: 'base' as const, paths: [path] }));
}

/** 逐位取字形路径，保证数字徽章不是文字 */
export function splitDigits(value: string): string[] {
  return value
    .split('')
    .filter(Boolean)
    .map((digit) => {
      const path = BADGE_DIGIT_PATHS[digit];
      if (!path) throw new Error(`缺少徽章数字字形：${digit}`);
      return path;
    });
}

/** 未获得的差值文案；隐藏未获得不显示 */
export function badgeRemainingText(visual: BadgeVisual, current: number | null, unit: string): string | null {
  if (!visual.locked || visual.obscured || current === null) return null;
  const threshold = ACHIEVEMENTS.find(({ id }) => id === visual.id)?.threshold ?? 0;
  return current >= threshold
    ? null
    : translate('remaining', { ns: 'achievement', count: threshold - current, unit }).trim();
}

/** 缎带路径：底座绘制层直接使用，Badge 不重复保存 */
export const BADGE_RIBBON_PATHS = {
  band: 'M55 146H145Q152 146 152 153V167Q152 174 145 174H55Q48 174 48 167V153Q48 146 55 146Z',
  tailLeft: 'M60 150H34L43 162L34 174H60Z',
  tailRight: 'M140 150H166L157 162L166 174H140Z',
} as const;

/** 底座的外轮廓、内芯与内圈，交给绘制层 */
export function badgeBasePaths(base: BadgeBase): BadgeBaseShape {
  return BADGE_BASE_PATHS[base];
}
