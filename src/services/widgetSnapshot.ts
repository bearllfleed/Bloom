import {
  addDays,
  eachDay,
  endOfMonth,
  formatMonthDay,
  logicalDateOf,
  nextDayBoundary,
  startOfMonth,
  startOfWeek,
  weekdayLabel,
  weekdayOf,
  type DayEndHour,
} from '@/domain/date';
import { dayCardState, dayCapOf, isDayCompleted, isRequiredKind, ruleOn, visibilityOn } from '@/domain/rule';
import type { DailyCounts, ProjectEntity, WeekStart } from '@/domain/types';
import { flowerMarkOf, type DayOverview } from '@/domain/stats/overview';

type WidgetSource = {
  items: readonly { project: ProjectEntity; counts: DailyCounts }[];
  overview: (date: string) => DayOverview;
  health: (project: ProjectEntity, date: string) => boolean;
  art: (project: ProjectEntity) => string;
};

// The native processes only apply increments to this projection. All schedule,
// units, cutoff and historical eligibility decisions originate in the app.
export function buildWidgetDays(
  source: WidgetSource,
  now: number,
  hour: DayEndHour,
  weekStart: WeekStart,
  offset: number,
) {
  let time = now;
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
          goal: target ?? period?.target ?? 1,
          cap: dayCapOf(rule),
          cumulative,
          label: cumulative ? (period?.period.type === 'month' ? '本月 ' : '本周 ') : '',
          periodBase: cumulative ? (period?.achieved ?? count) - count : 0,
          unit: measure?.mode === 'duration' ? '' : project.unit || '次',
          step,
          scale: 10 ** (measure?.precision ?? 0),
          action,
          history,
        };
      });
    return {
      date,
      title: formatMonthDay(date),
      weekday: weekdayLabel(date),
      start,
      end,
      weekStart,
      leading,
      month,
      index: historyDays.length - 1,
      empty: source.items.length ? '今天休息' : '去添加项目',
      items,
    };
  });
}
