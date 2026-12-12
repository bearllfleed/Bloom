import { DatabaseSync } from 'node:sqlite';

import { MIGRATIONS } from '@/data/db/migrations';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { computeMetrics } from '@/domain/achievement';
import { achievementService } from '@/services/achievementService';
import { checkinService } from '@/services/checkinService';
import { events } from '@/services/events';
import { projectData, resetProjectData } from '@/services/projectData';
import { getDayView, getProjectSummary, listProjects } from '@/services/queries';
import { getStatsYear } from '@/services/statsQuery';
import { invalidateDataDomains } from '@/stores/dataVersion';

const today = '2026-11-22';
let mockDatabase: DatabaseSync;

jest.mock('@/data/db/client', () => ({
  getDatabase: () => ({
    getAllSync: (sql: string, args: string[] = []) => mockDatabase.prepare(sql).all(...args),
    getFirstSync: (sql: string, args: string[] = []) => mockDatabase.prepare(sql).get(...args),
    runSync: (sql: string, args: string[] = []) => mockDatabase.prepare(sql).run(...args),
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
jest.mock('@/platform/clock', () => ({
  clock: {
    today: () => '2026-11-22',
    now: () => Date.parse('2026-11-22T10:00:00+08:00'),
    subscribe: jest.fn(),
  },
}));
jest.mock('@/utils/id', () => ({ newId: () => 'new' }));
jest.mock('@/platform/logger', () => ({ createLogger: () => ({ warn: jest.fn(), error: jest.fn() }) }));
jest.mock('@/stores/prefsStore', () => ({ usePrefs: { getState: () => ({ weekStart: 1, dayEndHour: 0 }) } }));

beforeEach(() => {
  resetProjectData();
  invalidateDataDomains(['projects', 'checkins']);
  mockDatabase = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS) mockDatabase.exec(migration.sql);
  mockDatabase.exec(`
    INSERT INTO projects (id, name, icon_id, color_id, start_date, sort_order, created_at, updated_at)
    VALUES ('one', '散步', 'health/apple', 'soda', '2026-11-01', 1, 1, 1),
           ('two', '读书', 'collect/star', 'soda', '2026-11-01', 2, 1, 1);
    INSERT INTO project_rules (id, project_id, effective_from, rule_json, created_at)
    SELECT id, id, start_date, '{"kind":"daily","timesPerDay":1}', 1 FROM projects;
    INSERT INTO checkins (id, project_id, date, checked_at, note, source, created_at)
    VALUES ('a', 'one', '2026-11-20', 1795140000000, '备注', 'app', 1),
           ('b', 'two', '2026-11-21', 1795226400000, NULL, 'widget', 2),
           ('c', 'two', '2026-11-22', 1795312800000, NULL, 'app', 3);
  `);
});

afterEach(() => {
  jest.restoreAllMocks();
  mockDatabase.close();
});

test('打卡只刷新对应项目，今日、统计、成就共享计数，撤销不改写旧快照', () => {
  const loadCounts = jest.spyOn(checkinRepo, 'countsByProject');
  const loadFacts = jest.spyOn(checkinRepo, 'achievementFacts');
  listProjects();
  expect(loadCounts).not.toHaveBeenCalled();
  const before = getDayView(today);
  const summary = getProjectSummary('two');
  const initial = achievementService.gallerySnapshot().progress;
  expect(loadFacts.mock.calls).toEqual([[['one', 'two']]]);
  expect(initial).toMatchObject({
    totalCheckins: 3,
    recordDays: 3,
    bestAnyDayStreak: 3,
    notesWritten: 1,
    widgetCheckins: 1,
  });
  loadFacts.mockClear();
  expect(checkinService.checkIn('one', today)).toMatchObject({ ok: true, perfect: 'today' });
  const after = getDayView(today);
  expect(after.items[1]).toBe(before.items[1]);
  expect(after.items[0]).not.toBe(before.items[0]);
  expect(getProjectSummary('two')).toBe(summary);
  expect(getStatsYear(2026).stats).toMatchObject({ total: 4, recordDays: 3, perfect: 1 });
  const progress = achievementService.gallerySnapshot().progress;
  expect(loadFacts.mock.calls).toEqual([[['one']]]);
  expect(loadCounts.mock.calls.filter((args) => !args.length)).toHaveLength(1);
  const { items } = projectData();
  expect(progress).toEqual(
    computeMetrics({
      today,
      settings: { weekStart: 1 },
      dayEndHour: 0,
      projects: items.map((item) => ({
        ...item,
        iconId: item.project.iconId,
        reminderTimes: [],
        hasReminder: false,
        rerun: false,
      })),
      checkins: checkinRepo.listAll().map((record) => ({ ...record, hasNote: record.note !== null })),
      moods: [],
      counters: { backupExports: 0, pauseResumes: 0, maxUndosInDay: 0 },
    }),
  );
  checkinService.deleteRecord('new');
  expect(getDayView(today).overview.isPerfect).toBe(false);
  expect(items[0].counts.get(today)).toBe(1);
  expect(achievementService.gallerySnapshot().progress).toEqual(initial);
});

test('批量变更、跨天和备份替换不会复用过期数据', () => {
  const initial = projectData();
  invalidateDataDomains(['clock']);
  expect(projectData()).toBe(initial);
  checkinService.deleteRecord('a');
  checkinService.deleteRecord('b');
  expect(projectData().counts.get('one')).toBeUndefined();
  expect(projectData().counts.get('two')?.size).toBe(1);
  mockDatabase.exec('DELETE FROM checkins; DELETE FROM projects;');
  events.emit({ type: 'dataReplaced' });
  expect(getDayView(today).empty).toBe('noProjects');
  expect(achievementService.gallerySnapshot().progress.totalCheckins).toBe(0);
});

test('软删除后统计不保留该项目的次数，恢复项目后重新计入', () => {
  expect(getStatsYear(2026).stats.total).toBe(3);
  mockDatabase.exec("UPDATE projects SET deleted_at = 1 WHERE id = 'two'");
  events.emit({ type: 'projectChanged', projectId: 'two' });
  expect(getStatsYear(2026).stats.total).toBe(1);
  mockDatabase.exec("UPDATE projects SET deleted_at = NULL WHERE id = 'two'");
  events.emit({ type: 'projectChanged', projectId: 'two' });
  expect(getStatsYear(2026).stats.total).toBe(3);
});
