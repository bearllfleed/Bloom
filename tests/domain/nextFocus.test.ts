import { deadline, focusContributions, freeze, type FocusSession } from '@/domain/focus';
import { moodComparison, moodDistribution } from '@/domain/mood/review';
const time = (value: string) => Date.parse('2026-12-13T' + value + '+08:00');
const session: FocusSession = {
  id: 'session',
  projectId: 'project',
  mode: 'timer',
  target: 1500,
  timezone: 'Asia/Shanghai',
  cutoff: 2,
  status: 'running',
  intervals: [
    { start: time('01:50:00'), end: time('01:55:00') },
    { start: time('02:05:00'), end: null },
  ],
};
test('锁屏超时后只结算到截止点，暂停的时间不入账，跨日拆分', () => {
  const end = deadline(session)!;
  expect(end).toBe(time('02:25:00'));
  expect(focusContributions(freeze(session, end, 'review'))).toEqual([
    { date: '2026-12-12', seconds: 300 },
    { date: '2026-12-13', seconds: 1200 },
  ]);
  expect(focusContributions(freeze(session, time('02:20:00'), 'review'))[1].seconds).toBe(900);
});
test('心情分母不包括纯文字，任一组样本不足七天不比较', () => {
  const entries = Array.from({ length: 14 }, (_, index) => ({
    date: String(index),
    id: String(index),
    face: index === 0 ? null : ('happy' as const),
  }));
  const dates = new Map(entries.map((entry, index) => [entry.date, index < 7]));
  expect(moodDistribution(entries)).toMatchObject({ counts: { happy: 13, calm: 0 }, scored: 13, unscored: 1 });
  expect(moodComparison(entries, dates)).toMatchObject({ enough: false, done: { scored: 6 }, missed: { scored: 7 } });
});
