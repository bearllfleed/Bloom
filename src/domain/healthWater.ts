import type { DailyCounts } from './types';

export type WaterSource = 'manual' | 'health';

export function effectiveWater(manual: number, health: number, preference?: WaterSource | null) {
  if (health > 0 && (preference === 'health' || (manual === 0 && preference !== 'manual'))) {
    return { source: 'health' as const, value: health };
  }
  return { source: 'manual' as const, value: manual };
}

export function mergeWaterCounts(
  manual: DailyCounts,
  water: readonly { date: string; total: number; preference: WaterSource | null }[],
) {
  const totals = new Map(manual);
  for (const day of water) {
    const { value } = effectiveWater(manual.get(day.date) ?? 0, day.total, day.preference);
    if (value > 0) totals.set(day.date, value);
    else totals.delete(day.date);
  }
  return totals;
}
