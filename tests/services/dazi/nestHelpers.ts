import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { DaziDb, DaziStorageProvider } from '@/data/dazi/db';
import { initNestSchema } from '@/data/dazi/nestDb';

export function wrapNodeSqliteForNest(raw: DatabaseSync): DaziDb {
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

export function createInMemoryNestStorage(): {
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
        const wrapped = wrapNodeSqliteForNest(raw);
        initNestSchema(wrapped);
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
