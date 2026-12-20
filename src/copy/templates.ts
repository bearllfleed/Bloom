/**
 * 热门模板（docs/window-journal/interaction.md 3.1）：
 * 首次打开展示 喝水 / 阅读 / 散步 / 早睡 四个手绘物件模板，点一下预填进入新建页。
 */
import type { FrequencyRule } from '@/domain/types';

export interface ProjectTemplate {
  id: string;
  name: string;
  summary: string;
  iconId: string;
  colorId: string;
  rule: FrequencyRule;
  unit: string;
  motto: string;
  /** 模板自带的提醒时间，仅显式选择时启用 */
  reminderTimes?: readonly string[];
}

export const templates: readonly ProjectTemplate[] = [
  {
    id: 'water',
    name: '喝水',
    summary: '每天 2,000 ml，每次 250 ml',
    iconId: 'health/water-cup',
    colorId: 'soda',
    rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
    unit: 'ml',
    motto: '一天一点，不慌不忙',
  },
  {
    id: 'reading',
    name: '阅读',
    summary: '每天专注 25 分钟',
    iconId: 'study/book',
    colorId: 'lemon',
    rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'duration', precision: 0 } },
    unit: '分钟',
    motto: '每天都是新的一页',
  },
  {
    id: 'walk',
    name: '散步',
    summary: '每天 1 次',
    iconId: 'sport/sneaker',
    colorId: 'mint',
    rule: { kind: 'daily', timesPerDay: 1 },
    unit: '次',
    motto: '出门透透气，走几步就好',
  },
  {
    id: 'sleep',
    name: '早睡',
    summary: '每天 1 次',
    iconId: 'health/moon',
    colorId: 'blueberry',
    rule: { kind: 'daily', timesPerDay: 1 },
    unit: '次',
    motto: '好好吃饭，好好睡觉',
  },
  {
    id: 'words',
    name: '背单词',
    summary: '每天 1 次',
    iconId: 'study/word-card',
    colorId: 'lemon',
    rule: { kind: 'daily', timesPerDay: 1 },
    unit: '次',
    motto: '日拱一卒，功不唐捐',
  },
  {
    id: 'sport',
    name: '运动',
    summary: '每周任选 3 天',
    iconId: 'sport/dumbbell',
    colorId: 'peach',
    rule: { kind: 'weeklyDays', days: 3, timesPerDay: 1 },
    unit: '次',
    motto: '今天的汗水是明天的勋章',
  },
  {
    id: 'early',
    name: '早起',
    summary: '每天 1 次',
    iconId: 'health/alarm',
    colorId: 'soda',
    rule: { kind: 'daily', timesPerDay: 1 },
    unit: '次',
    motto: '和更好的自己见面',
  },
  {
    id: 'meditate',
    name: '冥想',
    summary: '每天 1 次',
    iconId: 'mind/lotus',
    colorId: 'mint',
    rule: { kind: 'daily', timesPerDay: 1 },
    unit: '次',
    motto: '慢慢来，比较快',
  },
  {
    id: 'phone',
    name: '少玩手机',
    summary: '每天 1 次',
    iconId: 'habit/phone-off',
    colorId: 'blueberry',
    rule: { kind: 'daily', timesPerDay: 1 },
    unit: '次',
    motto: '自律给我自由',
  },
  {
    id: 'run',
    name: '跑步',
    summary: '每周一、三、五',
    iconId: 'sport/sneaker',
    colorId: 'peach',
    rule: { kind: 'weekdays', weekdays: [1, 3, 5], timesPerDay: 1 },
    unit: '次',
    motto: '一步一个小脚印',
  },
];

/** 今日页首次空状态展示的 4 个手绘物件模板 */
export const EMPTY_STATE_TEMPLATE_IDS = ['water', 'reading', 'walk', 'sleep'] as const;

export function templateById(id: string | undefined): ProjectTemplate | undefined {
  return templates.find((t) => t.id === id);
}
