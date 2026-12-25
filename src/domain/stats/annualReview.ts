import { translate } from '@/i18n/core';
import type { AppLocale } from '@/i18n/locale';

import { eachDay, makeLocalDate, maxDate, minDate } from '../date';
import {
  isDayCompleted,
  lastActiveDate,
  nextPeriod,
  periodContaining,
  periodProgressFor,
  periodTypeOf,
  ruleOn,
  visibilityOn,
} from '../rule';
import type { DailyCounts, LocalDate, ProjectSnapshot, RuleSettings } from '../types';

const units = ['day', 'week', 'month'] as const;
type Unit = (typeof units)[number];

export function annualReview<T extends ProjectSnapshot>(
  year: number,
  today: LocalDate,
  settings: RuleSettings,
  items: readonly { project: T; counts: DailyCounts }[],
  excluded: ReadonlySet<string> = new Set(),
) {
  const from = makeLocalDate(year, 1, 1);
  const to = minDate(makeLocalDate(year, 12, 31), today);
  const recordDates = new Set<LocalDate>();
  const required = new Map<LocalDate, boolean>();
  const projects = items
    .filter(({ project }) => !excluded.has(project.id))
    .map(({ project, counts }) => {
      const rates = { day: { done: 0, planned: 0 }, week: { done: 0, planned: 0 }, month: { done: 0, planned: 0 } };
      const current: { unit: Unit; date: LocalDate; met: boolean }[] = [];
      const dates: LocalDate[] = [];
      const end = minDate(to, lastActiveDate(project) ?? to);
      let total = 0;
      for (const [date, value] of counts) {
        if (date < from || date > to || value <= 0) continue;
        recordDates.add(date);
        dates.push(date);
        total += value;
      }
      for (const date of eachDay(maxDate(from, project.startDate), end)) {
        const rule = ruleOn(project.ruleVersions, date);
        if (periodTypeOf(rule) !== 'day' || !visibilityOn(project, date).visible) continue;
        const done = isDayCompleted(rule, counts.get(date) ?? 0);
        required.set(date, (required.get(date) ?? true) && done);
        if (done || date !== today) rates.day.planned++;
        if (done) rates.day.done++;
      }
      for (const unit of ['week', 'month'] as const) {
        if (project.startDate > end || !project.ruleVersions.some(({ rule }) => periodTypeOf(rule) === unit)) continue;
        for (
          let period = periodContaining(unit, maxDate(from, project.startDate), settings);
          period.start <= end;
          period = nextPeriod(period, settings)
        ) {
          const open = period.end >= today;
          if (open ? today !== to : period.end < from || period.end > to) continue;
          const last = minDate(period.end, today);
          const rule = ruleOn(project.ruleVersions, minDate(last, end));
          if (periodTypeOf(rule) !== unit) continue;
          const activeDays = eachDay(period.start, last).filter(
            (date) => periodTypeOf(ruleOn(project.ruleVersions, date)) === unit && visibilityOn(project, date).visible,
          );
          if (!activeDays.length) continue;
          const activeCounts = new Map(activeDays.map((date) => [date, counts.get(date) ?? 0]));
          const progress = periodProgressFor(project, rule, period, activeCounts);
          if (!progress.target) continue;
          if (open) current.push({ unit, date: last, met: progress.met });
          else {
            rates[unit].planned++;
            if (progress.met) rates[unit].done++;
          }
        }
      }
      return { project, rates, current, total, dates: dates.sort().reverse() };
    })
    .filter(({ total, current, rates }) => total > 0 || current.length || units.some((unit) => rates[unit].planned));
  const perfectDates = [...required]
    .filter(([, perfect]) => perfect)
    .map(([date]) => date)
    .sort()
    .reverse();
  return { from, to, projects, recordDates: [...recordDates].sort().reverse(), perfectDates };
}

export function annualShareText(year: number, days: number, perfect: number, locale?: AppLocale) {
  return translate('annualShareText', { ns: 'stats', lng: locale, year, days, perfect });
}
