import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { openWindowBounds, queryDaziBaselineIds, queryDaziOpenCheckins } from '@/data/dazi/projectionQuery';

const mockPersonalDb = new DatabaseSync(':memory:');
const executedSql: string[] = [];

jest.mock('@/platform/kv', () => ({
  kv: {
    getString: jest.fn(() => null),
    setString: jest.fn(),
    getJSON: jest.fn(() => null),
    setJSON: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('@/data/db/client', () => ({
  getDatabase: () => ({
    getAllSync: <T>(sql: string, params: SQLInputValue[] = []) => {
      executedSql.push(sql);
      return mockPersonalDb.prepare(sql).all(...params) as T[];
    },
  }),
}));

describe('搭子专用 SQLite 投影查询（最小列、限制窗口与不读备注）', () => {
  beforeAll(() => {
    mockPersonalDb.exec(`
      CREATE TABLE checkins (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL,
        date TEXT NOT NULL,
        checked_at INTEGER NOT NULL,
        value_minor INTEGER NOT NULL DEFAULT 1,
        note TEXT,
        source TEXT NOT NULL DEFAULT 'app',
        created_at INTEGER NOT NULL,
        session_id TEXT
      );
    `);
  });

  beforeEach(() => {
    mockPersonalDb.exec('DELETE FROM checkins');
    executedSql.length = 0;
  });

  afterAll(() => {
    mockPersonalDb.close();
  });

  it('仅选择 id/date/createdAt/valueMinor，绝不查 note，并在 SQL 层限定窗口、基线与绑定项目', () => {
    const baselineAt = 5000;
    const insert = mockPersonalDb.prepare(
      'INSERT INTO checkins (id, project_id, date, checked_at, value_minor, note, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    // 1. 窗口外旧周记录（已封存）
    insert.run('c-old-week', 'p1', '2026-11-30', 6000, 1, '绝密旧日记', 'app', 6000);
    // 2. 基线前创建（即使处于开放窗口且后来修改，created_at < baselineAt）
    insert.run('c-pre-baseline', 'p1', '2026-12-14', 4000, 3, '旧记录备注', 'app', 4000);
    // 3. 非绑定项目记录
    insert.run('c-other-proj', 'p2', '2026-12-14', 6000, 1, '他项目备注', 'app', 6000);
    // 4. 有效跨日开放窗口内新记录（带有私人备注）
    insert.run('c-valid-sun', 'p1', '2026-12-13', 5500, 120, '私人备注内容不可出库', 'app', 5500);
    insert.run('c-valid-mon', 'p1', '2026-12-14', 6000, 300, '另一条私人备注', 'app', 6000);
    // 5. 未来日期记录
    insert.run('c-future', 'p1', '2026-12-15', 6000, 1, '未来备注', 'app', 6000);

    // 2026-12-14 10:00 北京时间 (周一)
    const now = Date.UTC(2026, 11, 14, 2, 0, 0);
    const bounds = openWindowBounds({ mode: 'private' }, '2026-12-01', now);
    expect(bounds).toEqual({ minDate: '2026-12-07', maxDate: '2026-12-14' });

    const rows = queryDaziOpenCheckins({
      projectId: 'p1',
      minDate: bounds.minDate,
      maxDate: bounds.maxDate,
      baselineAt,
    });

    expect(executedSql).toHaveLength(1);
    expect(executedSql[0]).not.toMatch(/\bnote\b/i);
    expect(executedSql[0]).not.toMatch(/SELECT\s+\*/i);
    expect(rows).toEqual([
      { id: 'c-valid-sun', date: '2026-12-13', createdAt: 5500, valueMinor: 120 },
      { id: 'c-valid-mon', date: '2026-12-14', createdAt: 6000, valueMinor: 300 },
    ]);
    expect(JSON.stringify(rows)).not.toContain('私人备注');

    const baselineIds = queryDaziBaselineIds({ projectId: 'p1', minDate: bounds.minDate });
    expect(baselineIds).toContain('c-pre-baseline');
    expect(baselineIds).not.toContain('c-old-week');
    expect(baselineIds).not.toContain('c-other-proj');
  });
});
