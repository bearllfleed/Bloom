/**
 * 热门模板（由 project 语言包动态生成名称、摘要、单位与寄语）。
 */
import type { FrequencyRule } from '@/domain/types';
import { translate } from '@/i18n/core';

export interface ProjectTemplate {
  id: string;
  readonly name: string;
  readonly summary: string;
  iconId: string;
  colorId: string;
  rule: FrequencyRule;
  readonly unit: string;
  readonly motto: string;
  /** 模板自带的提醒时间，仅显式选择时启用 */
  reminderTimes?: readonly string[];
}

interface TemplateMeta {
  id: string;
  iconId: string;
  colorId: string;
  rule: FrequencyRule;
  reminderTimes?: readonly string[];
}

const TEMPLATE_META: readonly TemplateMeta[] = [
  {
    id: 'water',
    iconId: 'health/water-cup',
    colorId: 'soda',
    rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
  },
  {
    id: 'reading',
    iconId: 'study/book',
    colorId: 'lemon',
    rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'duration', precision: 0 } },
  },
  {
    id: 'walk',
    iconId: 'sport/sneaker',
    colorId: 'mint',
    rule: { kind: 'daily', timesPerDay: 1 },
  },
  {
    id: 'sleep',
    iconId: 'health/moon',
    colorId: 'blueberry',
    rule: { kind: 'daily', timesPerDay: 1 },
  },
  {
    id: 'words',
    iconId: 'study/word-card',
    colorId: 'lemon',
    rule: { kind: 'daily', timesPerDay: 1 },
  },
  {
    id: 'sport',
    iconId: 'sport/dumbbell',
    colorId: 'peach',
    rule: { kind: 'weeklyDays', days: 3, timesPerDay: 1 },
  },
  {
    id: 'early',
    iconId: 'health/alarm',
    colorId: 'soda',
    rule: { kind: 'daily', timesPerDay: 1 },
  },
  {
    id: 'meditate',
    iconId: 'mind/lotus',
    colorId: 'mint',
    rule: { kind: 'daily', timesPerDay: 1 },
  },
  {
    id: 'phone',
    iconId: 'habit/phone-off',
    colorId: 'blueberry',
    rule: { kind: 'daily', timesPerDay: 1 },
  },
  {
    id: 'run',
    iconId: 'sport/sneaker',
    colorId: 'peach',
    rule: { kind: 'weekdays', weekdays: [1, 3, 5], timesPerDay: 1 },
  },
];

export const templates: readonly ProjectTemplate[] = TEMPLATE_META.map((meta) => ({
  ...meta,
  get name() {
    return translate(`templates.${meta.id}.name`, { ns: 'project' });
  },
  get summary() {
    return translate(`templates.${meta.id}.summary`, { ns: 'project' });
  },
  get unit() {
    return translate(`templates.${meta.id}.unit`, { ns: 'project' });
  },
  get motto() {
    return translate(`templates.${meta.id}.motto`, { ns: 'project' });
  },
}));

/** 今日页首次空状态展示的 4 个手绘物件模板 */
export const EMPTY_STATE_TEMPLATE_IDS = ['water', 'reading', 'walk', 'sleep'] as const;

export function templateById(id: string | undefined): ProjectTemplate | undefined {
  return templates.find((t) => t.id === id);
}
