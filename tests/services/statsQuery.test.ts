import { makeProject } from '../domain/helpers';

const mockListEntities = jest.fn(() => ['one', 'two'].map((id) => ({ ...makeProject(), id })));
const mockCountsByProject = jest.fn(() => new Map());
const mockListInstants = jest.fn(() => []);
const mockListUnlocks = jest.fn(() => []);
const mockRevisions = {
  projects: 0,
  checkins: 0,
  moods: 0,
  achievements: 0,
  backup: 0,
  clock: 0,
};

jest.mock('@/data/repositories/projectRepo', () => ({
  projectRepo: { listEntities: mockListEntities },
}));
jest.mock('@/data/repositories/checkinRepo', () => ({
  checkinRepo: {
    countsByProject: mockCountsByProject,
    listInstants: mockListInstants,
    listUnlocks: mockListUnlocks,
    listNotes: jest.fn(() => []),
    noteCount: jest.fn(() => 0),
  },
}));
jest.mock('@/data/repositories/achievementRepo', () => ({
  achievementRepo: { listUnlocks: mockListUnlocks },
}));
jest.mock('@/platform/clock', () => ({
  clock: { today: jest.fn(() => '2026-11-22') },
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
    stats = require('@/services/statsQuery') as typeof import('@/services/statsQuery');
  });
  return stats;
}

describe('统计共享快照缓存', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockRevisions, {
      projects: 0,
      checkins: 0,
      moods: 0,
      achievements: 0,
      backup: 0,
      clock: 0,
    });
  });

  it('同一修订周期的三个页面只加载一次 projects 和 counts，并按需加载 instants/unlocks', () => {
    mockCountsByProject.mockReturnValueOnce(new Map([['one', new Map([['2026-11-21', 14]])]]));
    const { getStatsMonth, getStatsOverview, getStatsYear } = loadStatsQuery();

    getStatsOverview();
    expect(mockListEntities).toHaveBeenCalledTimes(1);
    expect(mockCountsByProject).toHaveBeenCalledTimes(1);
    expect(mockListInstants).toHaveBeenCalledTimes(1);
    expect(mockListUnlocks).not.toHaveBeenCalled();

    getStatsMonth('2026-11-01');
    expect(mockListEntities).toHaveBeenCalledTimes(1);
    expect(mockCountsByProject).toHaveBeenCalledTimes(1);
    expect(mockListInstants).toHaveBeenCalledTimes(1);
    expect(mockListUnlocks).not.toHaveBeenCalled();

    getStatsYear(2026);
    getStatsYear(2026);
    expect(mockListEntities).toHaveBeenCalledTimes(1);
    expect(mockCountsByProject).toHaveBeenCalledTimes(1);
    expect(mockListUnlocks).toHaveBeenCalledTimes(1);
  });

  it('checkins 修订只重载次数，achievements 修订只重载 unlocks', () => {
    const { getStatsMonth, getStatsOverview, getStatsYear } = loadStatsQuery();

    getStatsMonth('2026-11-01');
    mockRevisions.checkins += 1;
    getStatsMonth('2026-11-01');
    expect(mockListEntities).toHaveBeenCalledTimes(1);
    expect(mockCountsByProject).toHaveBeenCalledTimes(2);
    expect(mockListInstants).not.toHaveBeenCalled();

    getStatsOverview();
    expect(mockListInstants).not.toHaveBeenCalled();

    getStatsYear(2026);
    expect(mockListUnlocks).toHaveBeenCalledTimes(1);
    mockRevisions.achievements += 1;
    getStatsYear(2026);
    expect(mockListEntities).toHaveBeenCalledTimes(1);
    expect(mockCountsByProject).toHaveBeenCalledTimes(2);
    expect(mockListUnlocks).toHaveBeenCalledTimes(2);
  });

  it('近 12 周与年度按日期汇总，跨项目去重天数，排除未来记录', () => {
    mockCountsByProject.mockReturnValueOnce(
      new Map([
        [
          'one',
          new Map([
            ['2025-12-31', 4],
            ['2026-09-07', 2],
            ['2026-11-22', 1],
            ['2026-11-23', 1],
          ]),
        ],
        ['two', new Map([['2026-11-22', 3]])],
      ]),
    );
    const stats = loadStatsQuery();
    const overview = stats.getOverview();
    expect(overview.total).toBe(10);
    expect(overview.weeks.map((week) => week.count)).toEqual([0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4]);
    const year = stats.getYearStats(2026);
    expect(year).toMatchObject({ recordDays: 2, total: 6 });
    expect(year.months.map((month) => month.days)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0]);
  });
});
