/**
 * 日期与时间的本地化格式：
 * - zh-Hans：11月22日、周日、2026年11月、2026.11.18、07:55
 * - zh-Hant：11月22日、週日、2026年11月、2026.11.18、07:55
 * - en：Nov 22、Sun、Nov 2026、2026.11.18、07:55
 */
import { getCurrentLocale, translate, translateArray } from '@/i18n/core';
import type { AppLocale } from '@/i18n/locale';

import type { LocalDate } from '../types';
import { parseLocalDate, weekdayOf } from './localDate';

/** 周几的单字/短名：1 = 一/M … 7 = 日/S */
export function weekdayChar(weekday: number, locale?: AppLocale): string {
  const names = translateArray('date.weekdaysShort', { ns: 'common', lng: locale });
  return names[weekday - 1] ?? '';
}

/** 周几短标签（周日 / 週日 / Sun） */
export function weekdayShortLabel(weekday: number, locale?: AppLocale): string {
  const names = translateArray('date.weekdaysLabel', { ns: 'common', lng: locale });
  return names[weekday - 1] ?? '';
}

/** 周日 / 週日 / Sun */
export function weekdayLabel(date: LocalDate, locale?: AppLocale): string {
  return weekdayShortLabel(weekdayOf(date), locale);
}

/** 短月名（1月 / Jan） */
export function monthShortName(month: number, locale?: AppLocale): string {
  const names = translateArray('date.monthsShort', { ns: 'common', lng: locale });
  return names[month - 1] ?? String(month);
}

/** 11月22日 / Nov 22 */
export function formatMonthDay(date: LocalDate, locale?: AppLocale): string {
  const { month, day } = parseLocalDate(date);
  return translate('date.monthDay', {
    ns: 'common',
    lng: locale,
    month,
    monthName: monthShortName(month, locale),
    day,
  });
}

/** 11月22日 周日 / Sun, Nov 22 */
export function formatMonthDayWeekday(date: LocalDate, locale?: AppLocale): string {
  return translate('date.monthDayWeekday', {
    ns: 'common',
    lng: locale,
    monthDay: formatMonthDay(date, locale),
    weekday: weekdayLabel(date, locale),
  });
}

/** 2026年11月 / Nov 2026 */
export function formatYearMonth(date: LocalDate, locale?: AppLocale): string {
  const { year, month } = parseLocalDate(date);
  return translate('date.yearMonth', {
    ns: 'common',
    lng: locale,
    year,
    month,
    monthName: monthShortName(month, locale),
  });
}

/** 桌面小组件月历标题：12月 · 2026 / Dec 2026 */
export function formatWidgetMonthTitle(date: LocalDate, locale?: AppLocale): string {
  const { year, month } = parseLocalDate(date);
  return translate('date.widgetMonthTitle', {
    ns: 'common',
    lng: locale,
    year,
    month,
    monthName: monthShortName(month, locale),
  });
}

/** 返回按周起始日排序的 7 个短周名数组 */
export function weekdayHeaderChars(weekStart: 1 | 7, locale?: AppLocale): string[] {
  const order = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6];
  const lng = locale ?? getCurrentLocale();
  return order.map((w) => weekdayChar(w, lng));
}

/** 2026.11.18 */
export function formatDotDate(date: LocalDate): string {
  const { year, month, day } = parseLocalDate(date);
  return `${year}.${month}.${day}`;
}

/** 11.21（同一年内的简写） */
export function formatDotMonthDay(date: LocalDate): string {
  const { month, day } = parseLocalDate(date);
  return `${month}.${day}`;
}

/** 时间戳在设备本地时区下的 07:55 */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
