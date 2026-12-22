import { getDatabase } from '@/data/db/client';
import { makeLocalDate, minDate, parseLocalDate } from '@/domain/date';
import { moodDistribution } from '@/domain/mood/review';
import { annualReview, annualShareText } from '@/domain/stats/annualReview';
import { clock } from '@/platform/clock';
import { usePrefs } from '@/stores/prefsStore';
import { moodService } from './moodService';
import { getDataRevisions } from '@/stores/dataVersion';
import { progressData, projectEntities } from './projectData';
import { waterBinding } from './healthWaterService';

export function getAnnualReviewYears() {
  const today = clock.today();
  const mood = getDatabase().getFirstSync<{ date: string | null }>('SELECT MIN(date) AS date FROM moods');
  const first = projectEntities().reduce((date, project) => minDate(date, project.startDate), mood?.date ?? today);
  return { min: parseLocalDate(minDate(first, today)).year, max: parseLocalDate(today).year };
}

const reviews = new WeakMap<ReturnType<typeof progressData>, { key: string; report: ReturnType<typeof buildReview> }>();

export function getAnnualReview(year: number) {
  const data = progressData();
  const key = [year, clock.today(), usePrefs.getState().weekStart, getDataRevisions().moods].join(':');
  const cached = reviews.get(data);
  if (cached?.key === key) return cached.report;
  const report = buildReview(year);
  reviews.set(data, { key, report });
  return report;
}

function buildReview(year: number) {
  const today = clock.today();
  const from = makeLocalDate(year, 1, 1);
  const to = minDate(makeLocalDate(year, 12, 31), today);
  const settings = { weekStart: usePrefs.getState().weekStart };
  const items = progressData().items;
  const habits = annualReview(year, today, settings, items);
  const linked = waterBinding()?.projectId;
  const publicHabits = linked ? annualReview(year, today, settings, items, new Set([linked])) : habits;
  const moods = moodService.reviewRows(from, to);
  const focus = getDatabase().getAllSync<{ date: string; seconds: number }>(
    `SELECT checkins.date, SUM(value_minor) AS seconds FROM checkins
     JOIN projects ON projects.id=checkins.project_id WHERE projects.deleted_at IS NULL
     AND session_id IS NOT NULL AND checkins.date BETWEEN ? AND ? GROUP BY checkins.date ORDER BY checkins.date DESC`,
    [from, to],
  );
  return {
    ...habits,
    moods,
    distribution: moodDistribution(moods),
    focus,
    focusSeconds: focus.reduce((total, day) => total + day.seconds, 0),
    shareDays: publicHabits.recordDates.length,
    sharePerfectDays: publicHabits.perfectDates.length,
    shareText: annualShareText(year, publicHabits.recordDates.length, publicHabits.perfectDates.length),
    shareExcludesHealth: !!linked,
  };
}
