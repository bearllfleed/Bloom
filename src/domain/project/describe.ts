/**
 * 打卡频率与时长的一句话描述（创建页预览句、项目详情副标题）。
 * 负责：把规则翻译成多语言自然句，以及时长预设的截止日期计算。
 */
import { getCurrentLocale, translate } from '@/i18n/core';
import { isChineseLocale, type AppLocale } from '@/i18n/locale';

import { addDays, addMonths, diffDays, formatMonthDay, weekdayChar, weekdayShortLabel } from '../date';
import { formatValue } from '../quantity';
import type { FrequencyRule, LocalDate, Weekday } from '../types';

const DEFAULT_COUNT_UNITS = new Set(['', '次', 'time', 'times']);

/** 英文序数：1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st... */
export function formatEnglishOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

/** 解析当前语言下的默认计数单位（含单复数）。 */
export function defaultCountUnit(count = 1, locale?: AppLocale): string {
  return translate('units.defaultCount', { ns: 'project', lng: locale, count });
}

/** 显示单位：默认计数单位自动随语言与单复数切换，用户自定义单位原样保留。 */
export function formatUnit(unit: string, count = 1, locale?: AppLocale): string {
  const trimmed = unit.trim();
  if (DEFAULT_COUNT_UNITS.has(trimmed.toLowerCase())) {
    return defaultCountUnit(count, locale);
  }
  return trimmed;
}

/** 每天次数的写法：1 次时固定写“每天 1 次 / Once a day”，多次时带单位 */
function perDay(times: number, unit: string, locale: AppLocale): string {
  if (times > 1) {
    return translate('rule.perDayMulti', {
      ns: 'project',
      lng: locale,
      times,
      unit: formatUnit(unit, times, locale),
    });
  }
  return translate('rule.perDayOnce', { ns: 'project', lng: locale });
}

/** 周几列表：中文“一、三、五”，英文“Mon, Wed, Fri” */
export function describeWeekdays(weekdays: readonly Weekday[], locale?: AppLocale): string {
  const lng = locale ?? getCurrentLocale();
  const sep = translate('rule.listSeparator', { ns: 'project', lng });
  const formatter = isChineseLocale(lng)
    ? (w: Weekday) => weekdayChar(w, lng)
    : (w: Weekday) => weekdayShortLabel(w, lng);
  return [...weekdays]
    .sort((a, b) => a - b)
    .map(formatter)
    .join(sep);
}

/** 几号列表：中文“1 号、15 号”，英文“1st, 15th” */
export function describeMonthDates(dates: readonly number[], locale?: AppLocale): string {
  const lng = locale ?? getCurrentLocale();
  const sep = translate('rule.listSeparator', { ns: 'project', lng });
  return [...dates]
    .sort((a, b) => a - b)
    .map((day) =>
      translate('rule.monthDate', {
        ns: 'project',
        lng,
        day: lng === 'en' ? formatEnglishOrdinal(day) : day,
      }),
    )
    .join(sep);
}

/** 频率的完整一句话 */
export function describeRule(rule: FrequencyRule, unit: string, locale?: AppLocale): string {
  const lng = locale ?? getCurrentLocale();
  if (rule.measure && 'times' in rule) {
    const value = formatValue(rule.times, rule.measure);
    const key = rule.kind === 'weeklyTimes' ? 'rule.measureWeeklyTotal' : 'rule.measureMonthlyTotal';
    return translate(key, { ns: 'project', lng, value, unit: formatUnit(unit, rule.times, lng) });
  }
  if (rule.measure && 'timesPerDay' in rule) {
    const value = formatValue(rule.timesPerDay, rule.measure);
    const displayUnit = formatUnit(unit, rule.timesPerDay, lng);
    if (rule.kind === 'weekdays' && rule.weekdays.length !== 7) {
      return translate('rule.measureWeekdays', {
        ns: 'project',
        lng,
        weekdays: describeWeekdays(rule.weekdays, lng),
        value,
        unit: displayUnit,
      });
    }
    return translate('rule.measureDaily', { ns: 'project', lng, value, unit: displayUnit });
  }
  switch (rule.kind) {
    case 'daily':
      return perDay(rule.timesPerDay, unit, lng);
    case 'weekdays':
      if (rule.weekdays.length === 7) return perDay(rule.timesPerDay, unit, lng);
      return translate('rule.weekdays', {
        ns: 'project',
        lng,
        weekdays: describeWeekdays(rule.weekdays, lng),
        perDay: perDay(rule.timesPerDay, unit, lng),
      });
    case 'weeklyDays':
      return translate('rule.weeklyDays', {
        ns: 'project',
        lng,
        count: rule.days,
        perDay: perDay(rule.timesPerDay, unit, lng),
      });
    case 'weeklyTimes':
      return translate('rule.weeklyTimes', {
        ns: 'project',
        lng,
        times: rule.times,
        unit: formatUnit(unit, rule.times, lng),
      });
    case 'monthDates':
      return translate('rule.monthDates', {
        ns: 'project',
        lng,
        dates: describeMonthDates(rule.dates, lng),
        perDay: perDay(rule.timesPerDay, unit, lng),
      });
    case 'monthlyDays':
      return translate('rule.monthlyDays', {
        ns: 'project',
        lng,
        count: rule.days,
        perDay: perDay(rule.timesPerDay, unit, lng),
      });
    case 'monthlyTimes':
      return translate('rule.monthlyTimes', {
        ns: 'project',
        lng,
        times: rule.times,
        unit: formatUnit(unit, rule.times, lng),
      });
  }
}

/** 两条规则是否完全一样（编辑时判断频率有没有改） */
export function isSameRule(a: FrequencyRule, b: FrequencyRule): boolean {
  const normalize = (r: FrequencyRule) =>
    JSON.stringify(r, (_key, value: unknown) =>
      Array.isArray(value) ? [...(value as number[])].sort((x, y) => x - y) : value,
    );
  return normalize(a) === normalize(b);
}

/** 规则是否可保存：固定几天/几号至少选一个 */
export function isRuleValid(rule: FrequencyRule): boolean {
  if (rule.kind === 'weekdays') return rule.weekdays.length > 0;
  if (rule.kind === 'monthDates') return rule.dates.length > 0;
  return true;
}

/** 选了 29/30/31 号，需要提示“会在当月最后一天顺延” */
export function hasMonthEndDates(rule: FrequencyRule): boolean {
  return rule.kind === 'monthDates' && rule.dates.some((d) => d >= 29);
}

/** 坚持多久的预设 */
export type DurationPreset = 'forever' | 'd7' | 'd21' | 'm1' | 'm3' | 'm6' | 'y1' | 'custom';

const PRESET_IDS: readonly Exclude<DurationPreset, 'custom'>[] = ['forever', 'd7', 'd21', 'm1', 'm3', 'm6', 'y1'];

export function durationPresetLabel(id: Exclude<DurationPreset, 'custom'>, locale?: AppLocale): string {
  return translate(`duration.presets.${id}`, { ns: 'project', lng: locale });
}

export const DURATION_PRESETS: readonly { id: Exclude<DurationPreset, 'custom'>; readonly label: string }[] =
  PRESET_IDS.map((id) => ({
    id,
    get label() {
      return durationPresetLabel(id);
    },
  }));

/** N 天：截止 = 开始 + N − 1；N 个月/年：截止 = 开始加 N 个月再减 1 天 */
export function endDateForPreset(preset: Exclude<DurationPreset, 'custom'>, start: LocalDate): LocalDate | null {
  switch (preset) {
    case 'forever':
      return null;
    case 'd7':
      return addDays(start, 6);
    case 'd21':
      return addDays(start, 20);
    case 'm1':
      return addDays(addMonths(start, 1), -1);
    case 'm3':
      return addDays(addMonths(start, 3), -1);
    case 'm6':
      return addDays(addMonths(start, 6), -1);
    case 'y1':
      return addDays(addMonths(start, 12), -1);
  }
}

/** 预设对应的截止日期已早于今天时不可选 */
export function isPresetAvailable(
  preset: Exclude<DurationPreset, 'custom'>,
  start: LocalDate,
  today: LocalDate,
): boolean {
  const end = endDateForPreset(preset, start);
  return end === null || end >= today;
}

/** "11月22日 到 12月12日，共 21 天" / "从 11月22日 开始，一直坚持" */
export function describeDuration(start: LocalDate, end: LocalDate | null, locale?: AppLocale): string {
  const lng = locale ?? getCurrentLocale();
  if (end === null) {
    return translate('duration.foreverDesc', { ns: 'project', lng, start: formatMonthDay(start, lng) });
  }
  return translate('duration.rangeDesc', {
    ns: 'project',
    lng,
    start: formatMonthDay(start, lng),
    end: formatMonthDay(end, lng),
    count: diffDays(start, end) + 1,
  });
}

/** 表单行里“坚持多久”的简写 */
export function durationLabel(
  preset: DurationPreset | null,
  start: LocalDate,
  end: LocalDate | null,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale();
  if (end === null) return durationPresetLabel('forever', lng);
  if (preset && preset !== 'custom' && endDateForPreset(preset, start) === end) {
    return durationPresetLabel(preset, lng);
  }
  return translate('duration.until', { ns: 'project', lng, end: formatMonthDay(end, lng) });
}
