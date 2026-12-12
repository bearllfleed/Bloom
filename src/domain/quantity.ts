import type { Measurement } from './types';
export function parseValue(raw: string, precision: number) {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!match || (match[2]?.length ?? 0) > precision) return null;
  const result = Number(match[1] + (match[2] ?? '').padEnd(precision, '0'));
  return result > 0 ? result : null;
}
export function formatValue(value: number, measure: Measurement) {
  if (measure.mode === 'duration') return String(Number((value / 60).toFixed(2)));
  const digits = measure.precision;
  const text = String(value).padStart(digits + 1, '0');
  return digits ? text.slice(0, -digits) + '.' + text.slice(-digits) : text;
}
