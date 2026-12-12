import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { healthWaterRepo, WATER_DATASET_KEY, type WaterBinding } from '@/data/repositories/healthWaterRepo';
import { effectiveWater, mergeWaterCounts } from '@/domain/healthWater';

const mockDatabase = new DatabaseSync(':memory:');
const mockPrivateDatabase = new DatabaseSync(':memory:');
const binding: WaterBinding = {
  projectId: 'water',
  dataset: 'dataset',
  fromDate: '2026-12-01',
  fromMs: 0,
  timezone: 'Asia/Shanghai',
  cutoff: 0,
  precision: 0,
  cursor: 'cursor1',
  refreshedAt: 1,
  enabled: 1,
};

function mockWrap(raw: DatabaseSync) {
  return {
    execSync: (sql: string) => raw.exec(sql),
    runSync: (sql: string, params: SQLInputValue[] = []) => raw.prepare(sql).run(...params),
    getFirstSync: (sql: string, params: SQLInputValue[] = []) => raw.prepare(sql).get(...params) ?? null,
    getAllSync: (sql: string, params: SQLInputValue[] = []) => raw.prepare(sql).all(...params),
    withTransactionSync: (task: () => void) => {
      raw.exec('BEGIN');
      try {
        task();
        raw.exec('COMMIT');
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

jest.mock('expo-sqlite', () => ({ openDatabaseSync: () => mockWrap(mockPrivateDatabase) }));
jest.mock('@/data/db/client', () => ({ getDatabase: () => mockWrap(mockDatabase) }));
jest.mock('@/platform/healthWater', () => ({ waterBridge: () => ({ storageDirectory: () => '/private' }) }));

beforeAll(() => {
  mockDatabase.exec(
    "CREATE TABLE meta (key TEXT, value TEXT); CREATE TABLE projects (id TEXT); INSERT INTO projects VALUES ('water');",
  );
});

beforeEach(() => {
  mockDatabase.exec('DELETE FROM meta');
  mockDatabase.prepare('INSERT INTO meta VALUES (?, ?)').run(WATER_DATASET_KEY, binding.dataset);
});

afterAll(() => {
  mockPrivateDatabase.close();
  mockDatabase.close();
});

test('重复样本去重，冲突默认手动，切换后不叠加，删除后回退手动', () => {
  const date = binding.fromDate;
  const manual = new Map([[date, 250]]);
  const sample = { id: 'sample', date, ml: 500 };
  expect(healthWaterRepo.save(binding, [sample], new Set(), true)).toBe(true);
  expect(healthWaterRepo.save(binding, [sample, sample], new Set(), false)).toBe(true);
  expect(healthWaterRepo.days(0, date)[0].total).toBe(500);
  expect(mergeWaterCounts(manual, healthWaterRepo.days(0)).get(date)).toBe(250);
  healthWaterRepo.choose(date, 'health');
  expect(mergeWaterCounts(manual, healthWaterRepo.days(0)).get(date)).toBe(500);
  healthWaterRepo.save(binding, [], new Set(['sample']), false);
  expect(mergeWaterCounts(manual, healthWaterRepo.days(0)).get(date)).toBe(250);
});

test('隔离库停用保留快照；覆盖数据集时解绑并清理，不自动关联同 ID', () => {
  healthWaterRepo.save(binding, [{ id: 'sample', date: binding.fromDate, ml: 120 }], new Set(), true);
  healthWaterRepo.stop(false);
  expect(healthWaterRepo.binding()?.enabled).toBe(0);
  expect(healthWaterRepo.days(0)[0].total).toBe(120);
  expect(
    mockDatabase.prepare("SELECT name FROM sqlite_master WHERE name IN ('binding','samples','sources')").all(),
  ).toEqual([]);
  mockDatabase.prepare('UPDATE meta SET value=?').run('restore');
  expect(healthWaterRepo.binding()).toBeNull();
  expect(healthWaterRepo.days(0)).toEqual([]);
});

test('只有健康值时自动采用健康，明确选择手动不会偷偷切回', () => {
  expect(effectiveWater(0, 500)).toEqual({ source: 'health', value: 500 });
  expect(effectiveWater(0, 500, 'manual')).toEqual({ source: 'manual', value: 0 });
});

test('写入中断时回滚样本和游标，保留上次成功快照', () => {
  const date = binding.fromDate;
  healthWaterRepo.save(binding, [{ id: 'original', date, ml: 250 }], new Set(), true);
  expect(() =>
    healthWaterRepo.save(
      { ...binding, cursor: 'cursor2' },
      [
        { id: 'valid', date, ml: 500 },
        { id: 'invalid', date, ml: -10 },
      ],
      new Set(['original']),
      false,
    ),
  ).toThrow();
  expect(healthWaterRepo.binding()?.cursor).toBe('cursor1');
  expect(healthWaterRepo.days(0, date)[0].total).toBe(250);
});
