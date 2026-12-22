import { parseValue, formatValue } from '@/domain/quantity';
import { performance } from 'node:perf_hooks';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { MIGRATIONS } from '@/data/db/migrations';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { metaRepo, PENDING_CHECKINS } from '@/data/repositories/metaRepo';
import { achievementService } from '@/services/achievementService';
import { focusService, useFocusSession } from '@/services/focusService';
import { checkinService } from '@/services/checkinService';
import { getDayView, getProjectGroups, getHistoryMonths, getHistoryMonth } from '@/services/queries';
import { projectData } from '@/services/projectData';
import { getAnnualReview } from '@/services/annualReviewQuery';
import { moodService } from '@/services/moodService';
import { getStatsCurrentWeek, getMonthStats, getStatsOverview } from '@/services/statsQuery';
import { scheduleTabWarmup, tabWarmup } from '@/services/tabWarmup';
import { invalidateDataDomains } from '@/stores/dataVersion';

import { buildPayload } from '../../scripts/create-perf-fixture';

const today = '2024-01-01';
let mockDatabase: DatabaseSync;
let mockId = 0;
let mockTime = Date.parse('2024-01-01T10:00:00+08:00');

jest.mock('@/data/db/client', () => ({
  getDatabase: () => ({
    getAllSync: (sql: string, args: SQLInputValue[] = []) => mockDatabase.prepare(sql).all(...args),
    getFirstSync: (sql: string, args: SQLInputValue[] = []) => mockDatabase.prepare(sql).get(...args),
    runSync: (sql: string, args: SQLInputValue[] = []) => mockDatabase.prepare(sql).run(...args),
    withTransactionSync: (task: () => void) => {
      mockDatabase.exec('BEGIN');
      try {
        task();
        mockDatabase.exec('COMMIT');
      } catch (error) {
        mockDatabase.exec('ROLLBACK');
        throw error;
      }
    },
  }),
}));
jest.mock('@/platform/media', () => ({ media: {} }));
jest.mock('@/platform/kv', () => ({ kv: {} }));
jest.mock('@/platform/notifications', () => ({ notifications: { focusEnd: jest.fn() } }));
jest.mock('@/platform/clock', () => ({
  clock: { today: () => '2024-01-01', now: () => mockTime, subscribe: jest.fn() },
}));
jest.mock('@/utils/id', () => ({ newId: () => `record-${++mockId}` }));
jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));
jest.mock('@/stores/prefsStore', () => ({ usePrefs: { getState: () => ({ weekStart: 1, dayEndHour: 0 }) } }));

function insert(table: string, rows: Record<string, unknown>[]) {
  const keys = Object.keys(rows[0]);
  const statement = mockDatabase.prepare(
    `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
  );
  for (const row of rows) statement.run(...(Object.values(row) as SQLInputValue[]));
}

function load(kind: 'standard' | 'stress', empty = false) {
  const fixture = buildPayload(kind);
  mockDatabase.exec('BEGIN');
  insert('projects', fixture.projects);
  insert('project_rules', fixture.rules);
  if (!empty) {
    insert('checkins', fixture.checkins);
    insert('moods', fixture.moods);
  }
  mockDatabase.exec('COMMIT');
  metaRepo.set('achievement_baseline_at', '1');
  return fixture;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockTime += 1000;
  mockDatabase = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS) mockDatabase.exec(migration.sql);
  invalidateDataDomains(['projects', 'checkins', 'achievements', 'moods']);
});

afterEach(() => {
  achievementService.flushPending();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  mockDatabase.close();
});

test('进程中断后按打卡时刻补结算，成功后清理标记', () => {
  const fixture = load('standard', true);
  checkinRepo.insert(String(fixture.projects[0].id), today);
  expect(metaRepo.get(PENDING_CHECKINS)).toBe(String(mockTime));
  mockTime += 1000;
  achievementService.start();
  expect(achievementService.unseen()).toContainEqual(
    expect.objectContaining({ id: 'A02', unlockedAt: mockTime - 1000 }),
  );
  expect(metaRepo.get(PENDING_CHECKINS)).toBe('0');
});

test('连续点击先写库，重复打卡被拦截，立即撤销保留已经达到的徽章', () => {
  const fixture = load('standard', true);
  achievementService.start();
  const project = String(fixture.projects[0].id);
  const result = checkinService.checkIn(project, today);
  expect(result.ok).toBe(true);
  expect(checkinService.checkIn(project, today)).toEqual({ ok: false, reason: 'tooFast' });
  expect(getDayView(today).items[0].state.count).toBe(1);
  expect(achievementService.unlocked()).toEqual([]);
  checkinService.undoLatest(project, today);
  expect(getDayView(today).items[0].state.count).toBe(0);
  expect(achievementService.unlocked().some((unlock) => unlock.id === 'A02')).toBe(true);
  expect(metaRepo.get(PENDING_CHECKINS)).toBe('0');
});

test('多次项目快速连点逐次记入，撤销与恢复仅影响选定日期和项目', () => {
  const fixture = load('standard', true);
  const projectId = String(fixture.projects[0].id);
  const other = String(fixture.projects[1].id);
  const yesterday = '2023-12-31';
  mockDatabase
    .prepare('UPDATE project_rules SET rule_json = ? WHERE project_id = ?')
    .run(JSON.stringify({ kind: 'daily', timesPerDay: 3 }), projectId);
  checkinRepo.insert(projectId, yesterday);
  checkinRepo.insert(other, today);
  achievementService.start();
  for (const count of [1, 2, 3]) {
    mockTime += 60;
    expect(checkinService.checkIn(projectId, today)).toMatchObject({
      ok: true,
      countAfter: count,
      completing: count === 3,
    });
  }
  expect(checkinService.checkIn(projectId, today)).toEqual({ ok: false, reason: 'dailyFull' });
  expect(getDayView(today).items[0].state.tapAction).toBe('menu');
  const latest = checkinRepo.listOnDate(projectId, today)[0];
  expect(checkinService.undoLatest(projectId, today)).toEqual(latest);
  expect(getDayView(today).items[0].state).toMatchObject({ count: 2, tapAction: 'checkIn' });
  expect(checkinService.checkIn(projectId, today).ok).toBe(true);
  checkinService.updateNote(checkinRepo.listOnDate(projectId, today)[0].id, '三杯');
  const before = checkinRepo.listOnDate(projectId, today);
  const records = checkinService.undoDay(projectId, today);
  expect(getDayView(today).items[0].state.count).toBe(0);
  expect(checkinRepo.listOnDate(other, today)).toHaveLength(1);
  expect(checkinRepo.listOnDate(projectId, yesterday)).toHaveLength(1);
  expect(checkinService.restoreDay(records)).toBe(true);
  expect(checkinService.restoreDay(records)).toBe(false);
  expect(checkinRepo.listOnDate(projectId, today)).toEqual(before);
  expect(getDayView(today).items[0].state.count).toBe(3);
});

test('数值用最小单位累计，超额、撤销、恢复不影响笔数统计', () => {
  const fixture = load('standard', true);
  const projectId = String(fixture.projects[0].id);
  const measure = { mode: 'amount', precision: 2 } as const;
  mockDatabase
    .prepare('UPDATE project_rules SET rule_json = ? WHERE project_id = ?')
    .run(JSON.stringify({ kind: 'daily', timesPerDay: 30, measure }), projectId);
  expect(parseValue('0.123', 2)).toBeNull();
  expect(parseValue('0', 2)).toBeNull();
  expect(parseValue('0.5', 0)).toBeNull();
  expect(checkinService.checkIn(projectId, today, parseValue('0.10', 2)!)).toMatchObject({
    ok: true,
    completing: false,
  });
  expect(checkinService.checkIn(projectId, today, parseValue('0.20', 2)!)).toMatchObject({
    ok: true,
    completing: true,
  });
  expect(formatValue(getDayView(today).items[0].state.count, measure)).toBe('0.30');
  expect(checkinService.checkIn(projectId, today, 5)).toMatchObject({ ok: true, completing: false });
  expect(getStatsOverview().total).toBe(3);
  expect(checkinService.undoLatest(projectId, today)?.valueMinor).toBe(5);
  const records = checkinService.undoDay(projectId, today);
  expect(checkinService.restoreDay(records)).toBe(true);
  expect(getDayView(today).items[0].state.count).toBe(30);
});
test('更正数值保留原笔数、日期和目标，只重新结算进度', () => {
  const fixture = load('standard', true);
  const projectId = String(fixture.projects[0].id);
  mockDatabase
    .prepare('UPDATE project_rules SET rule_json = ? WHERE project_id = ?')
    .run(
      JSON.stringify({ kind: 'weeklyTimes', times: 20, weekdays: [1], measure: { mode: 'amount', precision: 0 } }),
      projectId,
    );
  checkinService.checkIn(projectId, today, 8);
  const second = checkinService.checkIn(projectId, today, 12);
  expect(getDayView(today).items[0].state.period).toMatchObject({ met: true, achieved: 20, target: 20 });
  expect(second.ok && checkinService.updateValue(second.checkinId, 9)).toBe(true);
  expect(getDayView(today).items[0].state.period).toMatchObject({ met: false, achieved: 17, target: 20 });
  expect(checkinRepo.countForProject(projectId)).toBe(2);
});
test('已过截止时间的专注重启两次只入账一次', () => {
  const fixture = load('standard', true);
  const id = String(fixture.projects[0].id);
  const start = Date.parse(today + 'T09:00:00Z');
  mockTime = start;
  mockDatabase
    .prepare('UPDATE project_rules SET rule_json=? WHERE project_id=?')
    .run(JSON.stringify({ kind: 'daily', timesPerDay: 60, measure: { mode: 'duration', precision: 0 } }), id);
  expect(focusService.start(id, 'timer', 1)).toBe(true);
  mockTime = start + 180000;
  useFocusSession.setState({ session: null });
  focusService.load();
  focusService.load();
  expect(checkinRepo.listOnDate(id, today)).toMatchObject([{ valueMinor: 60 }]);
  expect(focusService.list(id)).toHaveLength(1);
});
test('写入标记失败时打卡事务回滚，不发出成功反馈', () => {
  const fixture = load('standard', true);
  achievementService.start();
  jest.spyOn(metaRepo, 'set').mockImplementationOnce(() => {
    throw new Error('full');
  });
  expect(checkinService.checkIn(String(fixture.projects[0].id), today)).toEqual({ ok: false, reason: 'writeFailed' });
  expect(checkinRepo.totalCount()).toBe(0);
});

test('切后台取消尚未开始的页签预热，不读历史记录', () => {
  load('standard', true);
  const counts = jest.spyOn(checkinRepo, 'countsByProject');
  const cancel = scheduleTabWarmup();
  cancel();
  jest.advanceTimersByTime(1000);
  expect(counts).not.toHaveBeenCalled();
});

test('结算分批期间再打卡，只补算变化的项目，最终解锁不重复', () => {
  const fixture = load('standard', true);
  achievementService.start();
  const ids = fixture.projects.map((project) => String(project.id));
  getDayView(today);
  expect(checkinService.checkIn(ids[0], today).ok).toBe(true);
  jest.advanceTimersByTime(385);
  expect(achievementService.unlocked()).toHaveLength(0);
  expect(checkinService.checkIn(ids[1], today).ok).toBe(true);
  jest.advanceTimersByTime(1000);
  expect(achievementService.progress().totalCheckins).toBe(2);
  expect(achievementService.unlocked().filter((item) => item.id === 'A02')).toHaveLength(1);
  expect(metaRepo.get(PENDING_CHECKINS)).toBe('0');
});

test.each(['standard', 'stress'] as const)('%s：切页预热、快速打卡与合并结算', (kind) => {
  const fixture = load(kind);
  achievementService.start();
  const times: Record<string, number> = {};
  function measure<Result>(label: string, action: () => Result) {
    const start = performance.now();
    const result = action();
    times[label] = Number((performance.now() - start).toFixed(2));
    return result;
  }
  measure('coldToday', () => getDayView(today));
  const cold = measure('coldStats', getStatsOverview);
  expect(cold.total).toBe(fixture.checkins.length);
  invalidateDataDomains(['projects', 'checkins']);
  getDayView(today);
  const steps = tabWarmup();
  measure('warmupTotal', () => Array.from(steps));
  measure('warmStats', getStatsOverview);
  measure('warmProjects', getProjectGroups);
  measure('warmGallery', () => achievementService.gallerySnapshot());
  const facts = jest.spyOn(checkinRepo, 'achievementFacts');
  const instants = jest.spyOn(checkinRepo, 'listInstants');
  const counts = jest.spyOn(checkinRepo, 'countsByProject');
  const ids = fixture.projects.slice(0, 3).map((project) => String(project.id));
  ids.forEach((id, index) => {
    const result = measure(`writeAndDay${index}`, () => {
      const saved = checkinService.checkIn(id, today);
      getDayView(today);
      return saved;
    });
    expect(result.ok).toBe(true);
  });
  expect(facts).not.toHaveBeenCalled();
  expect(counts.mock.calls.every((args) => args.length === 2)).toBe(true);
  measure('settleTotal', () => jest.advanceTimersByTime(1000));
  expect(facts.mock.calls).toEqual(ids.map((id) => [[id]]));
  expect(metaRepo.get(PENDING_CHECKINS)).toBe('0');
  const refreshed = measure('refreshStats', getStatsOverview);
  expect(refreshed.total).toBe(cold.total + 3);
  expect(instants.mock.calls.flat()).toEqual(ids);
  expect(achievementService.progress().totalCheckins).toBe(refreshed.total);
  expect(refreshed.habit?.hourCounts.reduce((sum, count) => sum + count, 0)).toBe(refreshed.total);
  if (process.env.npm_lifecycle_event === 'perf:check') console.info(kind, 'Node SQLite (ms)', times);
});

test('历史记录：跨页面重复读取最近两个月', () => {
  load('stress');
  const recent = () =>
    getHistoryMonths(null)
      .slice(0, 2)
      .flatMap(({ month }) => getHistoryMonth(month, null));
  const expected = recent();
  expect(expected).toHaveLength(61);
  const times = Array.from({ length: 31 }, () => {
    const start = performance.now();
    const result = recent();
    const elapsed = performance.now() - start;
    expect(result.length).toBe(expected.length);
    return elapsed;
  }).sort((a, b) => a - b);
  expect(recent()).toEqual(expected);
  if (process.env.npm_lifecycle_event === 'perf:check')
    console.info('recent history (ms)', { median: times[15], p95: times[29] });
});

test('历史缓存隔离项目筛选，并在备注、打卡、撤销和软删除后刷新', () => {
  const fixture = load('standard');
  const id = String(fixture.projects[0].id);
  const query = jest.spyOn(checkinRepo, 'listMonth');
  const latest = (filter: string | null) => getHistoryMonth(getHistoryMonths(filter)[0].month, filter);
  const first = latest(null);
  first[0].records.pop();
  expect(latest(null)[0].records).toHaveLength(10);
  expect(query).toHaveBeenCalledTimes(1);
  const filtered = latest(id);
  expect(filtered[0].records).toHaveLength(1);
  checkinService.updateNote(filtered[0].records[0].id, 'updated');
  expect(latest(id)[0].records[0].note).toBe('updated');
  expect(checkinService.checkIn(id, today).ok).toBe(true);
  expect(latest(id)[0].date).toBe(today);
  checkinService.undoLatest(id, today);
  expect(latest(id)[0].date).toBe('2023-12-31');
  mockDatabase.prepare('UPDATE projects SET deleted_at=1 WHERE id=?').run(id);
  invalidateDataDomains(['projects']);
  expect(getHistoryMonths(id)).toEqual([]);
  expect(latest(null)[0].records).toHaveLength(9);
});

test('压力集：跨页面查询结果一致', () => {
  load('stress');
  const measurements: Record<string, number> = {};
  const queries = {
    day: () => getDayView('2023-12-31'),
    projects: getProjectGroups,
    week: getStatsCurrentWeek,
    month: () => getMonthStats('2023-12-01'),
    annual: () => getAnnualReview(2023),
    moods: () => moodService.list(),
  };
  for (const [name, query] of Object.entries(queries)) {
    const expected = query();
    const samples = Array.from({ length: 21 }, () => {
      const start = performance.now();
      query();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    measurements[name] = samples[10];
    expect(query()).toEqual(expected);
  }
  if (process.env.npm_lifecycle_event === 'perf:check') console.info('warm query medians (ms)', measurements);
});

test('今日、周报、项目、年度回顾和心情列表随数据变化刷新', () => {
  const fixture = load('standard');
  const id = String(fixture.projects[0].id);
  const before = getProjectGroups();
  expect(getDayView(today).items[0].state.count).toBe(0);
  expect(getStatsCurrentWeek().recordedDays).toBe(0);
  expect(getAnnualReview(2024).recordDates).toEqual([]);
  expect(checkinService.checkIn(id, today).ok).toBe(true);
  expect(getDayView(today).items[0].state.count).toBe(1);
  expect(getProjectGroups()).not.toBe(before);
  expect(getStatsCurrentWeek().recordedDays).toBe(1);
  expect(getAnnualReview(2024).recordDates).toEqual([today]);
  checkinService.undoLatest(id, today);
  expect(getStatsCurrentWeek().recordedDays).toBe(0);
  expect(getAnnualReview(2024).recordDates).toEqual([]);
  const moods = moodService.list();
  const year = Number(moods[0].date.slice(0, 4));
  const report = getAnnualReview(year);
  expect(moodService.delete(moods[0].id)).toBe(true);
  expect(moodService.list()).toHaveLength(moods.length - 1);
  expect(getAnnualReview(year).moods).toHaveLength(report.moods.length - 1);
});

test('月份缓存隔离新旧打卡快照，未变化的日期仍可复用', () => {
  const fixture = load('standard');
  const previous = projectData();
  const yesterday = previous.overview('2023-12-31');
  const tomorrow = previous.overview('2024-01-02');
  expect(checkinService.checkIn(String(fixture.projects[0].id), today).ok).toBe(true);
  const current = projectData();
  expect(current.overview(today).completed).toBe(1);
  expect(previous.overview(today).completed).toBe(0);
  expect(current.overview('2023-12-31')).toBe(yesterday);
  expect(current.overview('2024-01-02')).toBe(tomorrow);
});
