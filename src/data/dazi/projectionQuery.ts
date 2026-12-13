/**
 * 搭子专用 SQLite 投影查询（只读个人库）：
 * - 仅查询 id / 归属日 / created_at / value_minor 四个必要字段，绝不读取私人备注 note 或无关历史
 * - 在 SQL 层直接限定 project_id、可写日期窗口与基线创建时间，不做任何全表回退
 */
import { getDatabase } from '@/data/db/client';
import type { Rule } from '@/domain/dazi/contract';
import { beijingDate, endDate, mondayOf, shiftDay } from '@/domain/dazi/rules';
import type { LocalDate } from '@/domain/types';

export interface DaziProjectedRecord {
  id: string;
  date: LocalDate;
  createdAt: number;
  valueMinor: number;
}

function maxDateStr(a: string, b: string): string {
  return a >= b ? a : b;
}

function minDateStr(a: string, b: string): string {
  return a <= b ? a : b;
}

/** 计算给定规则与时刻下，SQLite 查询所需的最小/最大归属日界限。 */
export function openWindowBounds(rule: Rule, roundStart: string, now: number): { minDate: string; maxDate: string } {
  const todayBj = beijingDate(now);
  if (rule.mode === 'challenge') {
    const end = endDate(rule, roundStart) ?? todayBj;
    return {
      minDate: roundStart,
      maxDate: minDateStr(end, todayBj),
    };
  }
  const earliestOpenMonday = shiftDay(mondayOf(todayBj), -7);
  return {
    minDate: maxDateStr(roundStart, earliestOpenMonday),
    maxDate: todayBj,
  };
}

export function queryDaziOpenCheckins(params: {
  projectId: string;
  minDate: string;
  maxDate: string;
  baselineAt: number;
}): DaziProjectedRecord[] {
  const { projectId, minDate, maxDate, baselineAt } = params;
  if (maxDate < minDate) return [];
  return getDatabase().getAllSync<DaziProjectedRecord>(
    `SELECT id, date, created_at AS createdAt, value_minor AS valueMinor
     FROM checkins
     WHERE project_id = ? AND date >= ? AND date <= ? AND created_at >= ? AND value_minor > 0`,
    [projectId, minDate, maxDate, baselineAt],
  );
}

export function queryDaziBaselineIds(params: { projectId: string; minDate: string }): string[] {
  const { projectId, minDate } = params;
  return getDatabase()
    .getAllSync<{ id: string }>('SELECT id FROM checkins WHERE project_id = ? AND date >= ?', [projectId, minDate])
    .map((row) => row.id);
}
