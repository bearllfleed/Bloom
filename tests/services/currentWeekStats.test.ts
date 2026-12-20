import type { ProjectEntity } from '@/domain/types';

import { makeProject } from '../domain/helpers';

const mockListEntities = jest.fn<ProjectEntity[], []>();
const mockCountsByProject = jest.fn<Map<string, Map<string, number>>, []>();
const mockRevisions = {
  projects: 1,
  checkins: 1,
  moods: 1,
  achievements: 1,
  backup: 1,
  clock: 1,
};

jest.mock('@/data/repositories/projectRepo', () => ({
  projectRepo: { listEntities: mockListEntities },
}));
jest.mock('@/data/repositories/checkinRepo', () => ({
  checkinRepo: {
    countsByProject: mockCountsByProject,
    listInstants: jest.fn(() => []),
    listNotes: jest.fn(() => []),
    noteCount: jest.fn(() => 0),
    entryCounts: jest.fn(() => new Map()),
  },
}));
jest.mock('@/data/repositories/achievementRepo', () => ({
  achievementRepo: { listUnlocks: jest.fn(() => []) },
}));
jest.mock('@/platform/clock', () => ({
  clock: { today: jest.fn(() => '2026-12-17') }, // 周四（周一=12-14 .. 周日=12-20）
}));
jest.mock('@/stores/prefsStore', () => ({
  usePrefs: { getState: jest.fn(() => ({ weekStart: 1 })) },
}));
jest.mock('@/stores/dataVersion', () => ({
  getDataRevisions: jest.fn(() => mockRevisions),
  checkinChangeAt: jest.fn(() => null),
}));

function loadStatsQuery() {
  let stats!: typeof import('@/services/statsQuery');
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    stats = require('@/services/statsQuery') as typeof import('@/services/statsQuery');
  });
  return stats;
}

describe('getStatsCurrentWeek', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRevisions.projects += 1;
  });

  it('单项目同日多笔打卡（如喝 8 杯水）最多计一次达标，且正确汇总各项目达标天数', () => {
    const water: ProjectEntity = {
      ...(makeProject({
        startDate: '2026-12-01',
        rule: { kind: 'daily', timesPerDay: 8 },
      }) as unknown as ProjectEntity),
      id: 'p-water',
      name: '多喝水',
      unit: '杯',
      iconId: 'water',
      colorId: 'sage',
    };
    const read: ProjectEntity = {
      ...(makeProject({
        startDate: '2026-12-01',
        rule: { kind: 'daily', timesPerDay: 1 },
      }) as unknown as ProjectEntity),
      id: 'p-read',
      name: '阅读',
      unit: '次',
      iconId: 'book',
      colorId: 'sage',
    };

    mockListEntities.mockReturnValue([water, read]);
    mockCountsByProject.mockReturnValue(
      new Map([
        [
          'p-water',
          new Map([
            ['2026-12-14', 8], // 周一达标（喝满 8 杯 -> 只算 1 次达标）
            ['2026-12-15', 3], // 周二未达标（有记录但未达标）
            ['2026-12-16', 10], // 周三超额达标（只算 1 次达标）
            ['2026-12-17', 8], // 周四达标
          ]),
        ],
        [
          'p-read',
          new Map([
            ['2026-12-14', 1], // 周一达标
            ['2026-12-17', 1], // 周四达标
          ]),
        ],
      ]),
    );

    const { getStatsCurrentWeek } = loadStatsQuery();
    const summary = getStatsCurrentWeek();

    expect(summary.start).toBe('2026-12-14');
    expect(summary.end).toBe('2026-12-20');
    expect(summary.days).toHaveLength(7);

    // 周一两项都达标 -> completed=2；周二有记录但均未达标 -> completed=0；周三水达标 -> 1；周四两项达标 -> 2
    expect(summary.days.map((d) => d.completed)).toEqual([2, 0, 1, 2, 0, 0, 0]);
    expect(summary.days.map((d) => d.isFuture)).toEqual([false, false, false, false, true, true, true]);
    expect(summary.totalCompleted).toBe(5);
    expect(summary.recordedDays).toBe(4);

    // 截至周四共 4 天计划：水达标 3/4 天，阅读达标 2/4 天
    expect(summary.projects).toEqual([
      expect.objectContaining({ id: 'p-water', doneDays: 3, plannedDays: 4 }),
      expect.objectContaining({ id: 'p-read', doneDays: 2, plannedDays: 4 }),
    ]);
  });
});
