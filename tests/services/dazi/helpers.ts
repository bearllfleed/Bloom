import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { initDaziSchema, type DaziDb, type DaziStorageProvider } from '@/data/dazi/db';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';

export function createPersonalCheckinsDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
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
    CREATE INDEX idx_checkins_project_date ON checkins (project_id, date);
  `);
  const lists = new Map<string, CheckinRecord[]>();
  let failNextQuery = false;

  const sync = (projectId: string, rows: readonly CheckinRecord[]) => {
    raw.exec('BEGIN');
    try {
      raw.prepare('DELETE FROM checkins WHERE project_id = ?').run(projectId);
      const stmt = raw.prepare(
        'INSERT INTO checkins (id, project_id, date, checked_at, value_minor, note, source, created_at, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const r of rows) {
        stmt.run(
          r.id,
          r.projectId,
          r.date,
          r.checkedAt ?? r.createdAt,
          r.valueMinor ?? 1,
          r.note ?? null,
          r.source ?? 'app',
          r.createdAt,
          r.sessionId ?? null,
        );
      }
      raw.exec('COMMIT');
    } catch (err) {
      raw.exec('ROLLBACK');
      throw err;
    }
  };

  return {
    setFailNextQuery(fail: boolean) {
      failNextQuery = fail;
    },
    db: {
      getAllSync: <T>(sql: string, params: SQLInputValue[] = []) => {
        if (failNextQuery) {
          throw new Error('SQLite disk I/O error');
        }
        return raw.prepare(sql).all(...params) as T[];
      },
    },
    clear() {
      lists.clear();
      failNextQuery = false;
      raw.exec('DELETE FROM checkins');
    },
    set(projectId: string, rows: readonly CheckinRecord[]) {
      lists.set(projectId, [...rows]);
      sync(projectId, rows);
    },
    get(projectId: string): CheckinRecord[] {
      const list = lists.get(projectId) ?? [];
      return {
        push: (...items: CheckinRecord[]) => {
          list.push(...items);
          lists.set(projectId, list);
          sync(projectId, list);
          return list.length;
        },
        filter: list.filter.bind(list),
      } as unknown as CheckinRecord[];
    },
    flush(projectId: string) {
      sync(projectId, lists.get(projectId) ?? []);
    },
    close() {
      raw.close();
    },
  };
}

export function wrapNodeSqlite(raw: DatabaseSync): DaziDb {
  return {
    execSync: (sql) => raw.exec(sql),
    runSync: (sql, params = []) => {
      const res = raw.prepare(sql).run(...(params as SQLInputValue[]));
      return { changes: Number(res.changes) };
    },
    getFirstSync: <T>(sql: string, params = []) =>
      (raw.prepare(sql).get(...(params as SQLInputValue[])) as T | undefined) ?? null,
    getAllSync: <T>(sql: string, params = []) => raw.prepare(sql).all(...(params as SQLInputValue[])) as T[],
    withTransactionSync: (task) => {
      raw.exec('BEGIN');
      try {
        task();
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
    closeSync: () => {},
  };
}

export function createInMemoryStorage(): {
  storage: DaziStorageProvider;
  dbs: Map<string, DatabaseSync>;
  closeAll: () => void;
} {
  const dbs = new Map<string, DatabaseSync>();
  return {
    dbs,
    storage: {
      open(subject: string): DaziDb {
        let raw = dbs.get(subject);
        if (!raw) {
          raw = new DatabaseSync(':memory:');
          dbs.set(subject, raw);
        }
        const wrapped = wrapNodeSqlite(raw);
        initDaziSchema(wrapped);
        return wrapped;
      },
      remove(subject: string): void {
        const raw = dbs.get(subject);
        if (raw) {
          raw.close();
          dbs.delete(subject);
        }
      },
    },
    closeAll() {
      for (const raw of dbs.values()) raw.close();
      dbs.clear();
    },
  };
}

export function makeProject(patch: Partial<ProjectEntity> & { id: string; name: string }): ProjectEntity {
  return {
    startDate: '2026-12-01',
    endDate: null,
    status: 'active',
    graduatedOn: null,
    ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 1 } }],
    pauses: [],
    iconId: 'star',
    colorId: 'sage',
    motto: '',
    unit: '次',
    noteEnabled: false,
    durationPreset: 'forever',
    sortOrder: 1,
    createdAt: 1000,
    reminders: [{ id: 'rem1', time: '09:00', enabled: true }],
    remindSkipDone: true,
    remindSkipPeriodMet: true,
    graduationSeen: false,
    previousProjectId: null,
    ...patch,
  };
}
