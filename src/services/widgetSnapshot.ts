import {
  addDays,
  eachDay,
  endOfMonth,
  formatMonthDay,
  formatWidgetMonthTitle,
  logicalDateOf,
  nextDayBoundary,
  startOfMonth,
  startOfWeek,
  weekdayHeaderChars,
  weekdayLabel,
  weekdayOf,
  type DayEndHour,
} from '@/domain/date';
import { formatUnit } from '@/domain/project';
import { dayCardState, dayCapOf, isDayCompleted, isRequiredKind, ruleOn, visibilityOn } from '@/domain/rule';
import { flowerMarkOf, type DayOverview } from '@/domain/stats/overview';
import type { DailyCounts, ProjectEntity, WeekStart } from '@/domain/types';
import { getCurrentLocale, translate } from '@/i18n/core';
import type { AppLocale } from '@/i18n/locale';

type WidgetSource = {
  items: readonly { project: ProjectEntity; counts: DailyCounts }[];
  overview: (date: string) => DayOverview;
  health: (project: ProjectEntity, date: string) => boolean;
  art: (project: ProjectEntity) => string;
};

export interface WidgetStringsSnapshot {
  openToRefresh: string;
  reselectProject: string;
  reselectShort: string;
  chooseTitle: string;
  chooseEmpty: string;
  todayHeader: string;
  recent12Weeks: string;
  checkIn: string;
  focus: string;
  done: string;
  log: string;
  rest: string;
  minExact: string;
  minSec: string;
  inlineSummary: string;
  completedSub: string;
  plannedSuffix: string;
  perfectDays: string;
  totalDays: string;
  streakDays: string;
  a11yRing: string;
  a11yGarden: string;
  a11yHeat: string;
}

export function buildWidgetStrings(locale?: AppLocale): WidgetStringsSnapshot {
  const lng = locale ?? getCurrentLocale();
  const tw = (key: string) => translate(key, { ns: 'widget', lng, skipInterpolation: true });
  return {
    openToRefresh: tw('openToRefresh'),
    reselectProject: tw('reselectProject'),
    reselectShort: tw('reselectShort'),
    chooseTitle: tw('chooseTitle'),
    chooseEmpty: tw('chooseEmpty'),
    todayHeader: tw('todayHeader'),
    recent12Weeks: tw('recent12Weeks'),
    checkIn: tw('actions.checkIn'),
    focus: tw('actions.focus'),
    done: tw('actions.done'),
    log: tw('actions.log'),
    rest: tw('actions.rest'),
    minExact: tw('units.minExact'),
    minSec: tw('units.minSec'),
    inlineSummary: tw('formats.inlineSummary'),
    completedSub: tw('formats.completedSub'),
    plannedSuffix: tw('formats.plannedSuffix'),
    perfectDays: tw('formats.perfectDays'),
    totalDays: tw('formats.totalDays'),
    streakDays: tw('formats.streakDays'),
    a11yRing: tw('formats.a11yRing'),
    a11yGarden: tw('formats.a11yGarden'),
    a11yHeat: tw('formats.a11yHeat'),
  };
}

// The native processes only apply increments to this projection. All schedule,
// units, cutoff, localization strings and historical eligibility decisions originate in the app.
export function buildWidgetDays(
  source: WidgetSource,
  now: number,
  hour: DayEndHour,
  weekStart: WeekStart,
  offset: number,
  locale?: AppLocale,
) {
  const lng = locale ?? getCurrentLocale();
  let time = now;
  const periodMonthPrefix = translate('periodMonthPrefix', { ns: 'widget', lng });
  const periodWeekPrefix = translate('periodWeekPrefix', { ns: 'widget', lng });
  const emptyText = translate(source.items.length ? 'emptyRest' : 'emptyAdd', { ns: 'widget', lng });
  const weekdays = weekdayHeaderChars(weekStart, lng);

  return Array.from({ length: 2 }, () => {
    const date = logicalDateOf(time, hour);
    const start = time - offset;
    time = nextDayBoundary(time, hour);
    const end = time - offset;
    const first = startOfMonth(date);
    const leading = (weekdayOf(first) - weekStart + 7) % 7;
    const month = eachDay(first, endOfMonth(date)).map((d) => {
      if (d > date) return -1;
      const mark = flowerMarkOf(source.overview(d), d, date);
      return { none: -1, dot: 0, bud: 1, bloom: 2 }[mark];
    });
    const historyDays = eachDay(addDays(startOfWeek(date, weekStart), -77), date);
    const items = source.items
      .filter(({ project }) => project.status === 'active' || visibilityOn(project, date).visible)
      .map(({ project, counts }) => {
        const visible = visibilityOn(project, date).visible;
        const { count, rule, target, period } = dayCardState(project, date, date, counts, { weekStart });
        const { measure } = rule;
        const cumulative = target === null;
        const step = measure ? (measure.quick ?? 0) : 1;
        const goal = target ?? period?.target ?? 1;
        const action = !visible
          ? 'rest'
          : measure?.mode === 'duration'
            ? 'focus'
            : !step || source.health(project, date)
              ? 'input'
              : 'quick';
        const history = historyDays.map((d) => {
          const n = counts.get(d) ?? 0;
          if (!visibilityOn(project, d).visible) return -1;
          const r = ruleOn(project.ruleVersions, d);
          return isDayCompleted(r, n) ? 1 : isRequiredKind(r.kind) ? 0 : -1;
        });
        return {
          id: project.id,
          name: project.name,
          art: source.art(project),
          visible,
          required: isRequiredKind(rule.kind),
          count,
          period: period?.period.start ?? '',
          goal,
          cap: dayCapOf(rule),
          cumulative,
          label: cumulative ? (period?.period.type === 'month' ? periodMonthPrefix : periodWeekPrefix) : '',
          periodBase: cumulative ? (period?.achieved ?? count) - count : 0,
          unit: measure?.mode === 'duration' ? '' : formatUnit(project.unit || '次', goal, lng),
          step,
          scale: 10 ** (measure?.precision ?? 0),
          action,
          history,
        };
      });
    return {
      date,
      title: formatMonthDay(date, lng),
      monthTitle: formatWidgetMonthTitle(date, lng),
      weekday: weekdayLabel(date, lng),
      weekdays,
      start,
      end,
      weekStart,
      leading,
      month,
      index: historyDays.length - 1,
      empty: emptyText,
      items,
    };
  });
}
