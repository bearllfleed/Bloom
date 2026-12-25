import { translate } from '../../i18n/core';
import type { Pet } from './contract';
import { isValidDate, mondayOf, shiftDay, stageOf } from './rules';

export type StageName = string;

export type StageDefinition = {
  index: number;
  readonly name: StageName;
  minFootprints: number;
  maxFootprints: number | null;
};

const STAGE_META: readonly { index: number; minFootprints: number; maxFootprints: number | null }[] = [
  { index: 0, minFootprints: 0, maxFootprints: 2 },
  { index: 1, minFootprints: 3, maxFootprints: 9 },
  { index: 2, minFootprints: 10, maxFootprints: 29 },
  { index: 3, minFootprints: 30, maxFootprints: 89 },
  { index: 4, minFootprints: 90, maxFootprints: null },
];

export const PET_STAGES: readonly StageDefinition[] = STAGE_META.map(({ index, minFootprints, maxFootprints }) => ({
  index,
  minFootprints,
  maxFootprints,
  get name() {
    return translate(`stages.${index}`, { ns: 'dazi' });
  },
}));

export const OLD_FRIEND_SLICE_STEP = 30;
export const FREE_KEEPSAKE_WEEKS = 1;
export const PRO_KEEPSAKE_WEEKS = 12;

export type StageInfo = StageDefinition & {
  footprints: number;
  nextStageAt: number | null;
  remainingToNext: number;
  /** 90 枚及以后每满 30 枚新增一张生活片段（90->1, 120->2, ...），未满 90 为 0。 */
  lifeSliceCount: number;
};

function sanitizeFootprints(footprints: number): number {
  if (typeof footprints !== 'number' || !Number.isFinite(footprints) || footprints <= 0) {
    return 0;
  }
  return Math.floor(footprints);
}

/** 返回成长阶段序号（0..4）。 */
export function stageIndexOf(footprints: number): number {
  const safe = sanitizeFootprints(footprints);
  for (let i = PET_STAGES.length - 1; i >= 0; i -= 1) {
    if (safe >= PET_STAGES[i].minFootprints) {
      return i;
    }
  }
  return 0;
}

/** 返回当前阶段完整信息与距下一阶段所需脚印数。 */
export function stageInfoOf(footprints: number): StageInfo {
  const safe = sanitizeFootprints(footprints);
  const def = PET_STAGES[stageIndexOf(safe)];
  const next = PET_STAGES[def.index + 1];
  const nextStageAt = next ? next.minFootprints : null;
  const remainingToNext = nextStageAt === null ? 0 : Math.max(0, nextStageAt - safe);
  const lifeSliceCount = safe >= 90 ? Math.floor((safe - 90) / OLD_FRIEND_SLICE_STEP) + 1 : 0;
  return {
    index: def.index,
    name: def.name,
    minFootprints: def.minFootprints,
    maxFootprints: def.maxFootprints,
    footprints: safe,
    nextStageAt,
    remainingToNext,
    lifeSliceCount,
  };
}

export type FootprintBatchResult = {
  beforeFootprints: number;
  afterFootprints: number;
  addedDates: string[];
  previousStage: StageName;
  currentStage: StageName;
  /** 本次批次按顺序跨越的所有新阶段（静态写入纪念册）。 */
  crossedStages: StageName[];
  /** 动效仅播最高新阶段一次；未跨阶段为 null。 */
  announceStage: StageName | null;
};

/**
 * 合并一批合法贡献日期产生的新成长脚印：
 * - 一队一天最多 1 枚，按合法 YYYY-MM-DD 去重，不以人数或次数倍增；
 * - 已确认的脚印永不倒退；
 * - 跨多阶段补记时，crossedStages 记录全部新阶段，announceStage 仅返回最高新阶段一次。
 */
export function applyFootprintBatch(
  beforeFootprints: number,
  existingDates: readonly string[],
  incomingDates: readonly string[],
): FootprintBatchResult {
  const base = sanitizeFootprints(beforeFootprints);
  const known = new Set<string>();
  for (const d of existingDates) {
    if (isValidDate(d)) {
      known.add(d);
    }
  }

  const addedDates: string[] = [];
  for (const d of incomingDates) {
    if (isValidDate(d) && !known.has(d)) {
      known.add(d);
      addedDates.push(d);
    }
  }
  addedDates.sort();

  const afterFootprints = base + addedDates.length;
  const prevIdx = stageIndexOf(base);
  const currIdx = stageIndexOf(afterFootprints);
  const crossedStages: StageName[] = [];
  for (let i = prevIdx + 1; i <= currIdx; i += 1) {
    crossedStages.push(PET_STAGES[i].name);
  }

  return {
    beforeFootprints: base,
    afterFootprints,
    addedDates,
    previousStage: stageOf(base) as StageName,
    currentStage: stageOf(afterFootprints) as StageName,
    crossedStages,
    announceStage: crossedStages.length > 0 ? crossedStages[crossedStages.length - 1] : null,
  };
}

export type DayTogetherResult = {
  /** 当日有效贡献的不同成员数（仅去重计数，不含具体顺序或人名）。 */
  activeCount: number;
  /** 当日是否解锁「碰爪」（至少 2 位不同成员同日贡献）。 */
  pawTouch: boolean;
};

/** 判定单日不同成员参与数与碰爪资格（同人多次提交只计 1 人）。 */
export function evaluateDayTogether(contributorIds: readonly string[]): DayTogetherResult {
  const unique = new Set<string>();
  for (const id of contributorIds) {
    if (typeof id === 'string' && id.trim().length > 0) {
      unique.add(id);
    }
  }
  return {
    activeCount: unique.size,
    pawTouch: unique.size >= 2,
  };
}

export type WeekContribution = {
  memberId: string;
  date: string;
  value: number;
};

export type WeekTogetherResult = {
  weekMonday: string;
  /** 本周至少有 2 位不同成员分别贡献（即使日期错开），解锁「这一周，我们都来过」合照。 */
  weekTogether: boolean;
  /** 匿名参与成员数（不含人名）。 */
  participantCount: number;
  /** 本周去重后的共同脚印日数（不含成员归属）。 */
  uniqueDays: number;
};

/** 判定自然周内是否解锁周合照（支持队员错开日期，忽略 <= 0 或越周的记录）。 */
export function evaluateWeekTogether(
  contributions: readonly WeekContribution[],
  weekMonday: string,
): WeekTogetherResult {
  const canonicalMonday = isValidDate(weekMonday) ? mondayOf(weekMonday) : '';
  if (!canonicalMonday) {
    return { weekMonday: '', weekTogether: false, participantCount: 0, uniqueDays: 0 };
  }
  const weekSunday = shiftDay(canonicalMonday, 6);
  const members = new Set<string>();
  const days = new Set<string>();

  for (const item of contributions) {
    if (
      !item ||
      typeof item.memberId !== 'string' ||
      item.memberId.trim().length === 0 ||
      !isValidDate(item.date) ||
      typeof item.value !== 'number' ||
      !Number.isFinite(item.value) ||
      item.value <= 0
    ) {
      continue;
    }
    if (item.date >= canonicalMonday && item.date <= weekSunday) {
      members.add(item.memberId);
      days.add(item.date);
    }
  }

  return {
    weekMonday: canonicalMonday,
    weekTogether: members.size >= 2,
    participantCount: members.size,
    uniqueDays: days.size,
  };
}

export type KeepsakeInput = {
  pet: Pet;
  footprints: number;
  weekTogether: boolean;
  hasPro: boolean;
  /** 历史每周合照的周一日期列表（最新在前或任意顺序，函数内部会去重倒序裁剪）。 */
  recentTogetherMondays: readonly string[];
  /** 是否已离队/解散/归档为单宠无名纪念（离队后仅留无名宠物阶段，不保留他人历史周报）。 */
  detached?: boolean;
};

export type KeepsakeSummary = {
  pet: Pet;
  footprints: number;
  stage: StageName;
  lifeSliceCount: number;
  weekTogether: boolean;
  /** 可回顾的历史周数上限（免费 1 周 / Pro 12 周；离队单宠纪念为 0）。 */
  visibleHistoryLimit: number;
  /** 裁剪后的匿名周合照周一列表（不包含任何成员名、次数或目标）。 */
  visibleTogetherMondays: string[];
  /** 是否解锁额外纪念版式/场景。 */
  extraLayoutsUnlocked: boolean;
  /** 是否为无名纪念（不包含他人归属）。 */
  anonymousOnly: true;
};

/** 生成共同纪念摘要：区分免费/Pro 回顾范围，离队/解散仅保留无名阶段与立绘信息。 */
export function buildKeepsakeSummary(input: KeepsakeInput): KeepsakeSummary {
  const info = stageInfoOf(input.footprints);
  if (input.detached) {
    return {
      pet: input.pet,
      footprints: info.footprints,
      stage: info.name,
      lifeSliceCount: info.lifeSliceCount,
      weekTogether: false,
      visibleHistoryLimit: 0,
      visibleTogetherMondays: [],
      extraLayoutsUnlocked: false,
      anonymousOnly: true,
    };
  }

  const limit = input.hasPro ? PRO_KEEPSAKE_WEEKS : FREE_KEEPSAKE_WEEKS;
  const uniqueMondays = new Set<string>();
  for (const d of input.recentTogetherMondays) {
    if (isValidDate(d)) {
      uniqueMondays.add(mondayOf(d));
    }
  }
  const sortedDesc = Array.from(uniqueMondays).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));

  return {
    pet: input.pet,
    footprints: info.footprints,
    stage: info.name,
    lifeSliceCount: info.lifeSliceCount,
    weekTogether: Boolean(input.weekTogether),
    visibleHistoryLimit: limit,
    visibleTogetherMondays: sortedDesc.slice(0, limit),
    extraLayoutsUnlocked: Boolean(input.hasPro),
    anonymousOnly: true,
  };
}
