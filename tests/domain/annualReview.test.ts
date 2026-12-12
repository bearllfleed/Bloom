import { annualReview, annualShareText } from '@/domain/stats/annualReview';
import { makeCounts, makeProject, MONDAY_START } from './helpers';

test('跨年周按结束日归属，逐日记录仍留在原年', () => {
  const project = makeProject({
    startDate: '2024-12-30',
    endDate: '2025-01-05',
    rule: { kind: 'weeklyTimes', times: 500, measure: { mode: 'amount', precision: 0 } },
  });
  const items = [{ project, counts: makeCounts({ '2024-12-31': 250, '2025-01-01': 250 }) }];
  const previous = annualReview(2024, '2025-01-08', MONDAY_START, items);
  const next = annualReview(2025, '2025-01-08', MONDAY_START, items);
  expect(previous.projects[0]).toMatchObject({ total: 250, rates: { week: { done: 0, planned: 0 } } });
  expect(next.projects[0]).toMatchObject({ total: 250, rates: { week: { done: 1, planned: 1 } } });
  expect(previous.recordDates).toEqual(['2024-12-31']);
  expect(next.recordDates).toEqual(['2025-01-01']);
});

test('未结束周期即使已经达标，也不混入已结束周期的达标率', () => {
  const project = makeProject({ startDate: '2024-12-30', rule: { kind: 'weeklyTimes', times: 2 } });
  const result = annualReview(2024, '2024-12-31', MONDAY_START, [{ project, counts: makeCounts({ '2024-12-30': 2 }) }]);
  expect(result.projects[0].rates.week).toEqual({ done: 0, planned: 0 });
  expect(result.projects[0].current).toEqual([{ unit: 'week', date: '2024-12-31', met: true }]);
  expect(result.perfectDates).toEqual([]);
});

test('私有来源项目从分享分母与完美日重新计算，不只隐藏名字', () => {
  const manual = makeProject({ startDate: '2025-03-01' });
  const privateProject = { ...manual, id: 'private' };
  const items = [
    { project: manual, counts: makeCounts(['2025-03-01']) },
    { project: privateProject, counts: makeCounts(['2025-03-02']) },
  ];
  const report = annualReview(2025, '2025-03-03', MONDAY_START, items);
  const share = annualReview(2025, '2025-03-03', MONDAY_START, items, new Set(['private']));
  expect(report.perfectDates).toEqual([]);
  expect(share.perfectDates).toEqual(['2025-03-01']);
  expect(share.recordDates).toEqual(['2025-03-01']);
  expect(share.projects[0].rates.day).toEqual({ done: 1, planned: 2 });
  expect(annualShareText(2025, share.recordDates.length, share.perfectDates.length)).toBe(
    '2025 年 · Bloom 年度回顾\n有打卡记录 1 天\n完美日 1 天',
  );
});
