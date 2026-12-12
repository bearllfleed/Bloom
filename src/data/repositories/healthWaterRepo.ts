import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import { getDatabase } from '@/data/db/client';
import type { WaterSource } from '@/domain/healthWater';
import { waterBridge } from '@/platform/healthWater';

export const WATER_DATASET_KEY = 'private_water_dataset';

export interface WaterBinding {
  projectId: string;
  dataset: string;
  fromDate: string;
  fromMs: number;
  timezone: string;
  cutoff: 0 | 1 | 2 | 3 | 4;
  precision: number;
  cursor: string;
  refreshedAt: number;
  enabled: number;
}

export interface StoredWaterSample {
  id: string;
  date: string;
  ml: number;
}

let privateDb: SQLiteDatabase | null | undefined;

function open(create = false) {
  if (privateDb || (!create && privateDb === null)) return privateDb;
  const directory = waterBridge()?.storageDirectory(create);
  if (!directory) return (privateDb = null);
  const db = openDatabaseSync('bloom-water.db', { useNewConnection: true }, directory);
  try {
    db.execSync(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS binding (
        singleton INTEGER PRIMARY KEY CHECK (singleton=1), projectId TEXT NOT NULL, dataset TEXT NOT NULL,
        fromDate TEXT NOT NULL, fromMs INTEGER NOT NULL, timezone TEXT NOT NULL, cutoff INTEGER NOT NULL,
        precision INTEGER NOT NULL, cursor TEXT NOT NULL, refreshedAt INTEGER NOT NULL, enabled INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS samples (id TEXT PRIMARY KEY NOT NULL, date TEXT NOT NULL, ml REAL NOT NULL CHECK (ml>0));
      CREATE INDEX IF NOT EXISTS water_date ON samples(date);
      CREATE TABLE IF NOT EXISTS sources (date TEXT PRIMARY KEY NOT NULL, source TEXT NOT NULL CHECK (source IN ('manual','health')));
    `);
    privateDb = db;
    return db;
  } catch (error) {
    db.closeSync();
    throw error;
  }
}

function clear(db: SQLiteDatabase) {
  db.execSync('DELETE FROM samples; DELETE FROM sources; DELETE FROM binding;');
}

function bindingFor(db: SQLiteDatabase) {
  const binding = db.getFirstSync<WaterBinding>('SELECT * FROM binding WHERE singleton=1');
  if (!binding) return null;
  if (
    binding.dataset !== waterDataset() ||
    !getDatabase().getFirstSync('SELECT id FROM projects WHERE id=?', [binding.projectId])
  ) {
    db.withTransactionSync(() => clear(db));
    return null;
  }
  return binding;
}

export function waterDataset() {
  return (
    getDatabase().getFirstSync<{ value: string }>('SELECT value FROM meta WHERE key=?', [WATER_DATASET_KEY])?.value ??
    ''
  );
}

export const healthWaterRepo = {
  binding() {
    const db = open();
    return db ? bindingFor(db) : null;
  },
  days(precision: number, date?: string) {
    return (
      open()?.getAllSync<{ date: string; total: number; preference: WaterSource | null }>(
        `SELECT samples.date AS date, ROUND(SUM(ml)*?) AS total, sources.source AS preference
       FROM samples LEFT JOIN sources ON sources.date=samples.date ${date ? 'WHERE samples.date=?' : ''}
       GROUP BY samples.date, sources.source ORDER BY samples.date DESC`,
        date ? [10 ** precision, date] : [10 ** precision],
      ) ?? []
    );
  },
  save(binding: WaterBinding, samples: readonly StoredWaterSample[], deleted: ReadonlySet<string>, first: boolean) {
    const db = open(true);
    if (!db) return false;
    db.withTransactionSync(() => {
      if (first) clear(db);
      db.runSync('INSERT OR REPLACE INTO binding VALUES(1,?,?,?,?,?,?,?,?,?,?)', [
        binding.projectId,
        binding.dataset,
        binding.fromDate,
        binding.fromMs,
        binding.timezone,
        binding.cutoff,
        binding.precision,
        binding.cursor,
        binding.refreshedAt,
        binding.enabled,
      ]);
      for (const sample of samples) {
        db.runSync('INSERT OR REPLACE INTO samples VALUES(?,?,?)', [sample.id, sample.date, sample.ml]);
      }
      for (const id of deleted) db.runSync('DELETE FROM samples WHERE id=?', [id]);
      db.execSync(
        "DELETE FROM sources WHERE source='health' AND NOT EXISTS (SELECT 1 FROM samples WHERE samples.date=sources.date)",
      );
    });
    return true;
  },
  choose(date: string, source: WaterSource) {
    open()?.runSync('INSERT OR REPLACE INTO sources VALUES(?,?)', [date, source]);
  },
  stop(remove: boolean) {
    const db = open();
    if (!db) return;
    if (remove) db.withTransactionSync(() => clear(db));
    else db.runSync('UPDATE binding SET enabled=0');
  },
  prune() {
    const db = open();
    if (db) bindingFor(db);
  },
};
