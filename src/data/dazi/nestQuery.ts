/**
 * 搭子小窝 V2 只读个人库投影查询：
 * - 仅按 project_id 与必要日期窗口聚合每天 value_minor 总和，绝不读取备注 note、情绪、健康关联或多余历史。
 */
import { getDatabase } from '@/data/db/client';
import { minDate } from '@/domain/date';
import { isTimesKind, periodContaining, periodTypeOf, ruleOn } from '@/domain/rule';
import type { LocalDate, ProjectEntity, WeekStart } from '@/domain/types';

export function queryNestDailyBounds(
  project: ProjectEntity,
  date: LocalDate,
  weekStart: WeekStart,
): { minDate: LocalDate; maxDate: LocalDate } {
  const effectiveDate = date < project.startDate ? project.startDate : date;
  const rule = ruleOn(project.ruleVersions, effectiveDate);
  const periodType = periodTypeOf(rule);
  if (periodType !== 'day' && (isTimesKind(rule.kind) || rule.kind === 'weeklyDays' || rule.kind === 'monthlyDays')) {
    const period = periodContaining(periodType, date, { weekStart });
    return {
      minDate: period.start,
      maxDate: minDate(period.end, date),
    };
  }
  return { minDate: date, maxDate: date };
}

export function queryNestDailyCounts(
  projectId: string,
  fromDate: LocalDate,
  toDate: LocalDate,
): Map<LocalDate, number> {
  if (toDate < fromDate) return new Map();
  const rows = getDatabase().getAllSync<{ date: string; total: number }>(
    `SELECT date, SUM(value_minor) AS total
     FROM checkins
     WHERE project_id = ? AND date >= ? AND date <= ? AND value_minor > 0
     GROUP BY date`,
    [projectId, fromDate, toDate],
  );
  return new Map(rows.map((row) => [row.date, row.total]));
}
