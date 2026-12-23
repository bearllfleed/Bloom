import type { FrequencyRule, ProjectEntity } from '@/domain/types';
import { dayOverview } from '@/domain/stats';
import { buildWidgetDays } from '@/services/widgetSnapshot';

function widget(rule: FrequencyRule, health = false) {
  const project = {
    name: '日芽',
    id: 'one',
    unit: '毫升',
    ruleVersions: [{ effectiveFrom: '2026-01-01', rule }],
    startDate: '2026-01-01',
    status: 'active',
    endDate: null,
    pauses: [],
    graduatedOn: null,
  } as ProjectEntity;
  const items = [
    {
      project,
      counts: new Map([
        ['2026-12-30', 1],
        ['2026-12-31', 2],
      ]),
    },
  ];
  return buildWidgetDays(
    { items, overview: (d) => dayOverview(items, d), health: () => health, art: () => 'water' },
    new Date(2027, 0, 1, 1).getTime(),
    3,
    1,
    0,
  );
}

test('凌晨结算前保持原归属，预排明天，兼顾跨年和星期布局', () => {
  const [day, next] = widget({ kind: 'daily', timesPerDay: 2 });
  expect(day).toMatchObject({ date: '2026-12-31', end: new Date(2027, 0, 1, 3).getTime(), leading: 1 });
  expect(next).toMatchObject({ date: '2027-01-01', start: day.end, leading: 4 });
  expect(day.month.slice(-2)).toEqual([0, 2]);
  expect(next.month[0]).toBe(-1);
  expect(next.month[1]).toBe(-1);
  expect(next.items[0].history.slice(-3)).toEqual([0, 1, 0]);
  expect(day.items[0].history).toHaveLength(day.index + 1);
});

test('按最小单位快记，健康来源、时长和无快捷量按原交互进入应用', () => {
  const rule: FrequencyRule = {
    kind: 'daily',
    timesPerDay: 20000,
    measure: { mode: 'amount', precision: 1, quick: 2500 },
  };
  expect(widget(rule)[0].items[0]).toMatchObject({ action: 'quick', step: 2500, scale: 10, goal: 20000 });
  expect(widget(rule, true)[0].items[0].action).toBe('input');
  expect(widget({ ...rule, measure: { mode: 'amount', precision: 1 } })[0].items[0].action).toBe('input');
  expect(widget({ ...rule, measure: { mode: 'duration', precision: 0 } })[0].items[0].action).toBe('focus');
});

test('月累计跨月归零，非计划日保留绑定但不可快记', () => {
  const [day, next] = widget({ kind: 'monthlyTimes', times: 10 });
  expect(day.items[0]).toMatchObject({ count: 2, periodBase: 1, cumulative: true, label: '本月 ' });
  expect(next.items[0]).toMatchObject({ count: 0, periodBase: 0 });
  expect(widget({ kind: 'weekdays', weekdays: [1], timesPerDay: 1 })[0].items[0]).toMatchObject({
    visible: false,
    action: 'rest',
  });
});
