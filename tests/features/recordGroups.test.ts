import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import { groupAmount, recordGroups } from '@/features/history/recordGroups';

const record = (id: string, projectId: string, date = '2026-12-19'): CheckinRecord => ({
  id,
  projectId,
  date,
  checkedAt: 1,
  createdAt: 1,
  source: 'app',
  note: null,
});

test('连续同项目的打卡可以合并，跨日或中间有其他项目时保留时间顺序', () => {
  const rows = [
    record('a', 'water'),
    record('b', 'water'),
    record('c', 'read'),
    record('d', 'water'),
    record('e', 'water', '2026-12-18'),
  ];
  const groups = recordGroups(rows);
  expect(groups.map((group) => group.map((item) => item.id))).toEqual([['a', 'b'], ['c'], ['d'], ['e']]);
  expect(groups.flat()).toEqual(rows);
  expect(recordGroups([])).toEqual([]);
});

test('合计使用记录当天的单位精度，旧的次数记录按每条一次计算', () => {
  const rows = [record('a', 'water'), record('b', 'water')];
  const project = {
    unit: '升',
    ruleVersions: [
      {
        effectiveFrom: '2026-12-01',
        rule: { kind: 'daily', timesPerDay: 200, measure: { mode: 'amount', precision: 2 } },
      },
      { effectiveFrom: '2026-12-20', rule: { kind: 'daily', timesPerDay: 1 } },
    ],
  } as ProjectEntity;
  expect(
    groupAmount(
      rows.map((row) => ({ ...row, valueMinor: 25 })),
      project,
    ),
  ).toBe('0.50 升');
  expect(
    groupAmount(
      rows.map((row) => ({ ...row, date: '2026-12-20' })),
      { ...project, unit: '次' },
    ),
  ).toBe('2 次');
});
