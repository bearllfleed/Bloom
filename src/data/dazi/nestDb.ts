/**
 * 搭子小窝 V2 本机独立数据库（与旧版 V1 完全隔离，按账号 subject 分库，排除在个人备份与诊断外）。
 * 仅在连接成功获得 subject 后按需打开；模块导入阶段没有任何数据库或文件副作用。
 */
import { Directory, File, Paths } from 'expo-file-system';
import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import { sha256Hex } from '@/data/backup/sha256';

import type { DaziBindValue, DaziDb, DaziStorageProvider } from './db';

const SCHEMA_SQL = `
  PRAGMA secure_delete = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS nest_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS nest_project_keys (
    project_id TEXT PRIMARY KEY NOT NULL,
    project_key TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS nest_bindings (
    nest_id TEXT NOT NULL,
    row_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    project_key TEXT NOT NULL,
    visibility TEXT NOT NULL,
    shared_name TEXT,
    shared_kind TEXT,
    last_revision INTEGER NOT NULL DEFAULT 0,
    confirmed_date TEXT,
    confirmed_percent INTEGER,
    confirmed_detail_json TEXT,
    attempted_date TEXT,
    attempted_percent INTEGER,
    attempted_detail_json TEXT,
    pending INTEGER NOT NULL DEFAULT 0,
    stopped INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (nest_id, row_id)
  );
  CREATE TABLE IF NOT EXISTS nest_outbox (
    nest_id TEXT NOT NULL,
    row_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    progress_json TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (nest_id, row_id)
  );
  CREATE TABLE IF NOT EXISTS nest_revocations (
    id TEXT PRIMARY KEY NOT NULL,
    nest_id TEXT,
    row_id TEXT,
    command_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS nest_hidden (
    nest_id TEXT NOT NULL,
    row_id TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    PRIMARY KEY (nest_id, row_id)
  );
`;

const textEncoder = new TextEncoder();

export function nestSubjectDbName(subject: string): string {
  const hash = sha256Hex(textEncoder.encode(subject)).slice(0, 24);
  return `nest-${hash}.db`;
}

function privateDirectory(): string {
  const dir = new Directory(Paths.document, 'dazi-private');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir.uri;
}

function wrapSqlite(raw: SQLiteDatabase): DaziDb {
  return {
    execSync: (sql) => raw.execSync(sql),
    runSync: (sql, params = []) => raw.runSync(sql, params as never),
    getFirstSync: <T>(sql: string, params: DaziBindValue[] = []) => raw.getFirstSync<T>(sql, params as never) ?? null,
    getAllSync: <T>(sql: string, params: DaziBindValue[] = []) => raw.getAllSync<T>(sql, params as never),
    withTransactionSync: (task) => raw.withTransactionSync(task),
    closeSync: () => raw.closeSync(),
  };
}

export function initNestSchema(db: DaziDb): void {
  db.execSync(SCHEMA_SQL);
}

export const defaultNestStorage: DaziStorageProvider = {
  open(subject: string): DaziDb {
    const dir = privateDirectory();
    const db = openDatabaseSync(nestSubjectDbName(subject), { useNewConnection: true }, dir);
    try {
      const wrapped = wrapSqlite(db);
      initNestSchema(wrapped);
      return wrapped;
    } catch (error) {
      try {
        db.closeSync();
      } catch {
        // 忽略关闭失败
      }
      throw error;
    }
  },

  remove(subject: string): void {
    const dir = privateDirectory();
    const name = nestSubjectDbName(subject);
    try {
      deleteDatabaseSync(name, dir);
    } catch {
      const file = new File(new Directory(Paths.document, 'dazi-private'), name);
      if (file.exists) file.delete();
    }
  },
};
