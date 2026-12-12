/**
 * 彻底删除项目：用 Node SQLite 真库验证逐项目提交、外键级联与心情软引用保留。
 */
import { DatabaseSync } from 'node:sqlite';

import { MIGRATIONS } from '@/data/db/migrations';
import { runMigrations } from '@/data/db/migrator';
import { projectRepo } from '@/data/repositories/projectRepo';

jest.mock('@/data/db/client', () => ({ getDatabase: () => mockDatabase }));
jest.mock('@/platform/clock', () => ({ clock: { now: () => 1_000, today: () => '2026-11-29' } }));
jest.mock('@/utils/id', () => ({ newId: jest.fn(() => 'generated') }));

interface FakeDatabase {
  execSync(sql: string): void;
  runSync(sql: string, params?: unknown[]): { changes: number };
  getFirstSync<T>(sql: string, params?: unknown[]): T | null;
  getAllSync<T>(sql: string, params?: unknown[]): T[];
  withTransactionSync(task: () => void): void;
}

let raw: DatabaseSync;
let mockDatabase: FakeDatabase;
let runSync: (sql: string, params?: unknown[]) => { changes: number };

/** 把 Node 的 SQLite 包装成仓储层需要的接口 */
function fakeDatabaseFor(target: DatabaseSync): FakeDatabase {
  return {
    execSync: (sql) => target.exec(sql),
    runSync: (sql, params = []) => {
      const result = target.prepare(sql).run(...(params as never[]));
      return { changes: Number(result.changes) };
    },
    getFirstSync: (sql, params = []) => (target.prepare(sql).get(...(params as never[])) as never) ?? null,
    getAllSync: (sql, params = []) => target.prepare(sql).all(...(params as never[])) as never,
    withTransactionSync: (task) => {
      target.exec('BEGIN');
      try {
        task();
        target.exec('COMMIT');
      } catch (error) {
        target.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

beforeEach(() => {
  raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  let generated = 0;
  jest.requireMock('@/utils/id').newId.mockImplementation(() => `generated-${generated++}`);
  mockDatabase = fakeDatabaseFor(raw);
  runSync = mockDatabase.runSync;
  runMigrations(mockDatabase, MIGRATIONS);
  raw.exec(`
    INSERT INTO projects (id, name, icon_id, color_id, start_date, sort_order, deleted_at, created_at, updated_at)
      VALUES ('p1', '早睡', 'health/moon', 'blueberry', '2026-11-01', 1, NULL, 0, 0),
             ('p2', '早起', 'health/sun', 'sunrise', '2026-11-01', 2, 1, 0, 0);
    INSERT INTO project_rules (id, project_id, effective_from, rule_json, created_at)
      VALUES ('r2', 'p2', '2026-11-01', '{}', 0);
    INSERT INTO project_pauses (id, project_id, start_date, end_date) VALUES ('pa2', 'p2', '2026-11-05', NULL);
    INSERT INTO reminders (id, project_id, time, enabled, created_at) VALUES ('rm2', 'p2', '08:00', 1, 0);
    INSERT INTO checkins (id, project_id, date, checked_at, created_at) VALUES ('c2', 'p2', '2026-11-02', 0, 0);
  `);
});

afterEach(() => raw.close());

const count = (table: string) => (raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('彻底删除项目', () => {
  it('只删打了标记的项目，记录、规则、暂停、提醒随外键级联删除', () => {
    expect(projectRepo.purgeDeleted()).toEqual({ removed: 1, failed: [] });
    expect(raw.prepare('SELECT id FROM projects').all()).toEqual([{ id: 'p1' }]);
    expect(count('project_rules')).toBe(0);
    expect(count('project_pauses')).toBe(0);
    expect(count('reminders')).toBe(0);
    expect(count('checkins')).toBe(0);
  });

  it('删除关联项目后，当天心情与照片、项目快照均完好保留', () => {
    raw.exec(`
      INSERT INTO moods (id, date, created_at, updated_at)
        VALUES ('m1', '2026-11-01', 0, 0), ('m2', '2026-11-02', 1, 1);
      INSERT INTO mood_projects (mood_id, project_id, project_name_snapshot, sort_order)
        VALUES ('m2', 'p2', '早起', 0);
      INSERT INTO mood_photos (id, mood_id, file_name, width, height, sort_order)
        VALUES ('ph', 'm2', 'a.jpg', 1200, 800, 0);
    `);

    expect(projectRepo.purgeDeleted()).toEqual({ removed: 1, failed: [] });
    expect(raw.prepare('SELECT id FROM projects').all()).toEqual([{ id: 'p1' }]);
    expect(raw.prepare('SELECT id FROM moods ORDER BY id').all()).toEqual([{ id: 'm1' }, { id: 'm2' }]);
    expect(raw.prepare('SELECT mood_id, project_id, project_name_snapshot FROM mood_projects').all()).toEqual([
      { mood_id: 'm2', project_id: 'p2', project_name_snapshot: '早起' },
    ]);
    expect(raw.prepare('SELECT id FROM mood_photos').all()).toEqual([{ id: 'ph' }]);
  });

  it('单个项目删除失败不影响其余项目，失败项留给下次重试', () => {
    raw.exec(`
      INSERT INTO projects (id, name, icon_id, color_id, start_date, sort_order, deleted_at, created_at, updated_at)
        VALUES ('p3', '冥想', 'mind/lotus', 'mint', '2026-11-01', 3, 1, 0, 0);
    `);
    mockDatabase.runSync = (sql, params) => {
      if (params?.[0] === 'p2') throw new Error('UNIQUE constraint failed');
      return runSync(sql, params);
    };

    expect(projectRepo.purgeDeleted()).toEqual({
      removed: 1,
      failed: [{ id: 'p2', message: 'UNIQUE constraint failed' }],
    });
    // p2 仍是软删除（界面不可见），p3 已经清掉
    expect(raw.prepare('SELECT id FROM projects ORDER BY id').all()).toEqual([{ id: 'p1' }, { id: 'p2' }]);
    expect(raw.prepare('SELECT deleted_at FROM projects WHERE id = ?').get('p2')).toEqual({
      deleted_at: 1,
    });
  });

  it('没有待删项目时不报告任何删除', () => {
    raw.exec('DELETE FROM projects WHERE deleted_at IS NOT NULL');
    expect(projectRepo.purgeDeleted()).toEqual({ removed: 0, failed: [] });
  });
});
