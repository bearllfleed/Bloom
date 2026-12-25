import { formatUnit } from '@/domain/project';
import { formatValue } from '@/domain/quantity';
import { ruleOn } from '@/domain/rule';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';

/** 只合并相邻的同日同项目记录，展开后保持实际打卡顺序。 */
export function recordGroups(records: readonly CheckinRecord[]) {
  const groups: CheckinRecord[][] = [];
  for (const record of records) {
    const last = groups.at(-1);
    if (last?.[0]?.projectId === record.projectId && last[0].date === record.date) last.push(record);
    else groups.push([record]);
  }
  return groups;
}

export function groupAmount(records: readonly CheckinRecord[], project: ProjectEntity) {
  const first = records[0];
  if (!first) return '';
  const measure = ruleOn(project.ruleVersions, first.date).measure;
  const amount = records.reduce((sum, record) => sum + (record.valueMinor ?? 1), 0);
  return (measure ? formatValue(amount, measure) : String(amount)) + ' ' + formatUnit(project.unit, amount);
}
