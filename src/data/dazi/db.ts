/**
 * 搭子本机独立数据库（每账号隔离，排除在个人备份、CSV 和诊断外）。
 * 仅在连接成功获得 subject 后按需打开；模块导入阶段没有任何数据库或文件副作用。
 */
import { Directory, File, Paths } from 'expo-file-system';
import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import { sha256Hex } from '@/data/backup/sha256';

export type DaziBindValue = string | number | null;

export interface DaziDb {
  execSync(sql: string): void;
  runSync(sql: string, params?: DaziBindValue[]): { changes: number };
  getFirstSync<T>(sql: string, params?: DaziBindValue[]): T | null;
  getAllSync<T>(sql: string, params?: DaziBindValue[]): T[];
  withTransactionSync(task: () => void): void;
  closeSync(): void;
}

const SCHEMA_SQL = `
  PRAGMA secure_delete = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS account_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS team_bindings (
    team_id TEXT PRIMARY KEY NOT NULL,
    dataset_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    weekly_days INTEGER,
    confirmed_version INTEGER NOT NULL,
    round_start TEXT,
    rule_json TEXT NOT NULL,
    me_id TEXT NOT NULL,
    baseline_established INTEGER NOT NULL DEFAULT 0,
    baseline_at INTEGER,
    stopped INTEGER NOT NULL DEFAULT 0,
    pending INTEGER NOT NULL DEFAULT 0,
    last_revision INTEGER NOT NULL DEFAULT 0,
    frozen_days_json TEXT NOT NULL DEFAULT '{}',
    confirmed_days_json TEXT NOT NULL DEFAULT '{}',
    confirmed_percentages_json TEXT NOT NULL DEFAULT '{}',
    attempted_days_json TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE IF NOT EXISTS baseline_excluded (
    team_id TEXT NOT NULL,
    checkin_id TEXT NOT NULL,
    PRIMARY KEY (team_id, checkin_id)
  );
  CREATE TABLE IF NOT EXISTS team_prefs (
    team_id TEXT PRIMARY KEY NOT NULL,
    resting_date TEXT,
    collapsed INTEGER NOT NULL DEFAULT 0,
    reminder INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS pending_outbox (
    team_id TEXT PRIMARY KEY NOT NULL,
    version INTEGER NOT NULL,
    request_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    progress_json TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pending_revocations (
    id TEXT PRIMARY KEY NOT NULL,
    team_id TEXT,
    command_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS hidden_teams (
    team_id TEXT PRIMARY KEY NOT NULL,
    reason TEXT NOT NULL
  );
`;

const textEncoder = new TextEncoder();

export function subjectDbName(subject: string): string {
  const hash = sha256Hex(textEncoder.encode(subject)).slice(0, 24);
  return `dazi-${hash}.db`;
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

export function initDaziSchema(db: DaziDb): void {
  db.execSync(SCHEMA_SQL);
  const cols = db.getAllSync<{ name: string }>('PRAGMA table_info(team_bindings)');
  if (!cols.some((c) => c.name === 'attempted_days_json')) {
    db.execSync("ALTER TABLE team_bindings ADD COLUMN attempted_days_json TEXT NOT NULL DEFAULT '{}'");
  }
}

export interface DaziStorageProvider {
  open(subject: string): DaziDb;
  remove(subject: string): void;
}

export const defaultDaziStorage: DaziStorageProvider = {
  open(subject: string): DaziDb {
    const dir = privateDirectory();
    const db = openDatabaseSync(subjectDbName(subject), { useNewConnection: true }, dir);
    try {
      const wrapped = wrapSqlite(db);
      initDaziSchema(wrapped);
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
    const name = subjectDbName(subject);
    try {
      deleteDatabaseSync(name, dir);
    } catch {
      const file = new File(new Directory(Paths.document, 'dazi-private'), name);
      if (file.exists) file.delete();
    }
  },
};
