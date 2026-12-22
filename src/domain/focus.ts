import type { DayEndHour } from './date';
import type { LocalDate } from './types';
export interface FocusInterval {
  start: number;
  end: number | null;
}
export interface FocusSession {
  id: string;
  projectId: string;
  mode: 'timer' | 'stopwatch';
  target: number;
  intervals: FocusInterval[];
  timezone: string;
  cutoff: DayEndHour;
  status: 'running' | 'paused' | 'review' | 'saved';
  endedAt?: number;
}
export function elapsedMs(intervals: FocusInterval[], now: number) {
  return intervals.reduce((sum, span) => sum + Math.max(0, (span.end ?? now) - span.start), 0);
}
export function deadline(session: FocusSession) {
  if (session.mode !== 'timer' || session.status !== 'running') return null;
  const active = session.intervals.at(-1);
  return active ? active.start + Math.max(0, session.target * 1000 - elapsedMs(session.intervals, active.start)) : null;
}
export function freeze(session: FocusSession, end: number, status: 'paused' | 'review'): FocusSession {
  const intervals = session.intervals.map((span) =>
    span.end === null ? { ...span, end: Math.max(span.start, end) } : span,
  );
  return { ...session, intervals, status, endedAt: end };
}
let focusFormatter: { timezone: string; format: Intl.DateTimeFormat } | undefined;

export function focusDayOf(timestamp: number, timezone: string, cutoff: DayEndHour) {
  if (focusFormatter?.timezone !== timezone)
    focusFormatter = {
      timezone,
      format: new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
    };
  const parts = focusFormatter.format.formatToParts(timestamp - cutoff * 3600000);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  return part('year') + '-' + part('month') + '-' + part('day');
}
export function focusContributions(session: FocusSession): { date: LocalDate; seconds: number }[] {
  const totals = new Map<LocalDate, number>();
  for (const span of session.intervals) {
    let start = span.start;
    const end = span.end ?? start;
    while (start < end) {
      const day = focusDayOf(start, session.timezone, session.cutoff);
      let boundary = end;
      if (focusDayOf(end - 1, session.timezone, session.cutoff) !== day) {
        let left = start + 1;
        let right = end;
        while (left < right) {
          const mid = Math.floor((left + right) / 2);
          if (focusDayOf(mid, session.timezone, session.cutoff) === day) left = mid + 1;
          else right = mid;
        }
        boundary = left;
      }
      totals.set(day, (totals.get(day) ?? 0) + boundary - start);
      start = boundary;
    }
  }
  let remainder = 0;
  return Array.from(totals, ([date, ms]) => {
    const seconds = Math.floor((ms + remainder) / 1000);
    remainder = (ms + remainder) % 1000;
    return { date, seconds };
  }).filter((row) => row.seconds > 0);
}
export function formatFocus(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  const minute = String(Math.floor(value / 60)).padStart(2, '0');
  return minute + ':' + String(value % 60).padStart(2, '0');
}
