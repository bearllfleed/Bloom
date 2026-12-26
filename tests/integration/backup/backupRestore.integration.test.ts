/* eslint-disable @typescript-eslint/no-require-imports */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { sha256Hex } from '@/data/backup/sha256';
import { unzipStore } from '@/data/backup/zipStore';
import { DAZI_DATASET_KEY } from '@/data/dazi/restoreGate';
import { WATER_DATASET_KEY } from '@/data/repositories/healthWaterRepo';
import { thumbFileName } from '@/domain/mood';

import {
  captureDiskSnapshot,
  disposeBackupTestHarness,
  initBackupTestHarness,
  NodeDirectory,
  NodeFile,
  NodePaths,
  restartRuntime,
  restoreCrashSnapshotAndRestart,
  type BackupTestHarness,
  type DiskSnapshot,
} from './expoFsNodeAdapter';
import {
  buildLegacyV1BloomFixture,
  buildV1BackupFixture,
  expectedHashesForSpecs,
  inspectDbState,
  inspectMediaDisk,
  makePhotoFixture,
  readPersistedPrefs,
  seedWorkspaceData,
} from './fixtures';

jest.mock('expo-file-system', () => require('./expoFsNodeAdapter').createExpoFileSystemModuleMock());
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));
jest.mock('expo-sharing', () => ({
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => globalThis.crypto.getRandomValues(bytes),
}));
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: jest.fn(),
  deleteDatabaseSync: jest.fn(),
}));
jest.mock('expo-application', () => ({
  nativeApplicationVersion: '0.2.0',
  nativeBuildVersion: '1',
}));
jest.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.2.0' } },
}));
jest.mock('@/platform/kv', () => require('./expoFsNodeAdapter').createKvMock());
jest.mock('@/platform/clock', () => require('./expoFsNodeAdapter').createClockMock());
jest.mock('@/data/db/client', () => require('./expoFsNodeAdapter').createDbClientMock());
jest.mock('@/platform/notifications', () => ({
  notifications: { replace: jest.fn(), prepare: jest.fn(), focusEnd: jest.fn(), scheduleIn: jest.fn() },
}));
jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));
jest.mock('@/services/achievementService', () => ({
  achievementService: { flushPending: jest.fn(), settleSilently: jest.fn(), settleCounters: jest.fn() },
}));
jest.mock('@/services/healthWaterService', () => ({
  pruneWaterSnapshots: jest.fn(),
  waterBinding: () => null,
}));

interface RuntimeModules {
  backupService: typeof import('@/services/backupService').backupService;
  parseBackup: typeof import('@/services/backupService').parseBackup;
  files: typeof import('@/platform/files').files;
  daziRestoreGate: typeof import('@/data/dazi/restoreGate').daziRestoreGate;
  usePrefs: typeof import('@/stores/prefsStore').usePrefs;
  events: typeof import('@/services/events').events;
}

function loadRuntimeModules(): RuntimeModules {
  const backupMod = require('@/services/backupService') as typeof import('@/services/backupService');
  const filesMod = require('@/platform/files') as typeof import('@/platform/files');
  const gateMod = require('@/data/dazi/restoreGate') as typeof import('@/data/dazi/restoreGate');
  const prefsMod = require('@/stores/prefsStore') as typeof import('@/stores/prefsStore');
  const eventsMod = require('@/services/events') as typeof import('@/services/events');
  return {
    backupService: backupMod.backupService,
    parseBackup: backupMod.parseBackup,
    files: filesMod.files,
    daziRestoreGate: gateMod.daziRestoreGate,
    usePrefs: prefsMod.usePrefs,
    events: eventsMod.events,
  };
}

function invokeRecoverInterruptedRestore(backupService: RuntimeModules['backupService']): Promise<unknown> {
  const fn = (backupService as { recoverInterruptedRestore?: () => unknown }).recoverInterruptedRestore;
  expect(typeof fn).toBe('function');
  return Promise.resolve(fn!.call(backupService));
}

describe('个人备份与恢复独立集成验收（T01）', () => {
  let harness: BackupTestHarness;

  beforeEach(() => {
    jest.resetModules();
    harness = initBackupTestHarness();
  });

  afterEach(() => {
    disposeBackupTestHarness();
  });

  describe('1. Node Expo FileSystem 与 SQLite 真实事务适配语义', () => {
    it('Directory.moveSync 移动后改变源实例路径，且目标已存在时执行嵌套行为', () => {
      const media = new NodeDirectory(NodePaths.document, 'next-media');
      media.create({ intermediates: true, idempotent: true });

      const current = new NodeDirectory(media, 'mood');
      current.create();
      const oldFile = new NodeFile(current, 'old.jpg');
      oldFile.create();
      oldFile.writeSync(new Uint8Array([1, 2, 3]));

      const previous = new NodeDirectory(media, '.previous-1');
      const previousOriginalUri = previous.uri;
      current.moveSync(previous);

      // 移动后源对象 uri 指向新目录，而非保持原 mood 路径
      expect(current.uri).toBe(previousOriginalUri);
      expect(new NodeDirectory(media, 'mood').exists).toBe(false);
      expect(previous.exists).toBe(true);

      // 目标目录已存在时，moveSync 会嵌套到目标目录下
      const staged = new NodeDirectory(media, '.restore-1');
      staged.create();
      const newFile = new NodeFile(staged, 'new.jpg');
      newFile.create();
      newFile.writeSync(new Uint8Array([4, 5, 6]));

      staged.moveSync(current);
      expect(staged.uri).toBe(new NodeDirectory(previous, '.restore-1').uri);
      expect(new NodeDirectory(previous, '.restore-1').exists).toBe(true);
      expect(new NodeFile(previous, '.restore-1', 'new.jpg').exists).toBe(true);
    });

    it('SQLite 事务在成功时提交，异常时完整回滚', () => {
      const { getDatabase } = require('@/data/db/client') as typeof import('@/data/db/client');
      const db = getDatabase();
      seedWorkspaceData(harness, { datasetId: 'ds-tx-1', projectId: 'proj-tx' });

      expect(() =>
        db.withTransactionSync(() => {
          db.runSync('DELETE FROM projects');
          throw new Error('simulated mid-tx failure');
        }),
      ).toThrow('simulated mid-tx failure');

      expect(inspectDbState(harness).projectIds).toEqual(['proj-tx']);
    });
  });

  describe('2. .bloom v1 旧备份（含无照片）与校验拒绝', () => {
    it('可解析并恢复缺失后期列字段的 .bloom v1 无照片旧备份，保留兼容性并轮换数据集与更新偏好', () => {
      seedWorkspaceData(harness, {
        datasetId: 'old-dazi-v1',
        waterDatasetId: 'old-water-v1',
        projectId: 'old-proj-v1',
        prefs: { nickname: '旧手机昵称', themeColor: 'sage', weekStart: 1, dayEndHour: 0 },
      });

      const legacy = buildLegacyV1BloomFixture({
        projectId: 'legacy-proj-99',
        projectName: '早睡早起',
        forgedDaziDataset: 'old-dazi-v1',
      });

      const { files, parseBackup, backupService, daziRestoreGate, usePrefs, events } = loadRuntimeModules();
      const stored = files.write('legacy-v1.bloom', legacy.zipBytes);
      const parsed = parseBackup(stored.uri);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      expect(parsed.parsed.preview.projects).toBe(1);
      expect(parsed.parsed.preview.checkins).toBe(1);
      expect(parsed.parsed.preview.moods).toBe(1);
      expect(parsed.parsed.preview.photos).toBe(0);
      expect(parsed.parsed.media).toEqual([]);

      const gateEvents: string[] = [];
      const dataEvents: string[] = [];
      const unsubGate = daziRestoreGate.register({
        onBegin: () => {
          expect(daziRestoreGate.isBlocked()).toBe(true);
          gateEvents.push('begin');
        },
        onEnd: (replaced) => {
          expect(daziRestoreGate.isBlocked()).toBe(false);
          gateEvents.push(`end:${String(replaced)}`);
        },
      });
      const unsubData = events.subscribe((e) => dataEvents.push(e.type));

      const res = backupService.restore(parsed.parsed.payload, parsed.parsed.media);
      unsubGate();
      unsubData();

      expect(res).toEqual({ ok: true });
      expect(gateEvents).toEqual(['begin', 'end:true']);
      expect(dataEvents).toContain('backupChanged');
      expect(dataEvents).toContain('dataReplaced');

      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['legacy-proj-99']);
      expect(dbState.checkinIds).toEqual(['legacy-proj-99-chk-1']);
      expect(dbState.moodIds).toEqual(['legacy-mood-1']);
      expect(dbState.moodPhotoRows).toEqual([]);
      expect(dbState.firstUseDate).toBe('2026-11-01');
      expect(dbState.daziDatasetId).toBeTruthy();
      expect(dbState.daziDatasetId).not.toBe('old-dazi-v1');
      expect(dbState.waterDatasetId).toBeTruthy();
      expect(dbState.waterDatasetId).not.toBe('old-water-v1');

      const restoredProject = harness.db
        .prepare('SELECT options_json FROM projects WHERE id = ?')
        .get('legacy-proj-99') as { options_json: string };
      expect(restoredProject.options_json).toBe('{}');
      const restoredCheckin = harness.db
        .prepare('SELECT value_minor, session_id FROM checkins WHERE id = ?')
        .get('legacy-proj-99-chk-1') as { value_minor: number; session_id: string | null };
      expect(restoredCheckin.value_minor).toBe(1);
      expect(restoredCheckin.session_id).toBeNull();

      expect(usePrefs.getState().nickname).toBe('旧版v1用户');
      expect(usePrefs.getState().themeColor).toBe('berry');
      expect(usePrefs.getState().checkinEffect).toBe('classic');
      expect(usePrefs.getState().customTheme).toBe('#FF6B6B');
      expect(usePrefs.getState().weekStart).toBe(0);
      expect(usePrefs.getState().dayEndHour).toBe(2);
      expect(readPersistedPrefs(harness)?.nickname).toBe('旧版v1用户');
    });

    it('parseBackup 拒绝照片哈希被篡改或缺失缩略图的 .bloom 文件', () => {
      const photo = makePhotoFixture('p1', 'm1', 0, 'tamper');
      const fixture = buildV1BackupFixture({ photos: [photo] });
      const { files, parseBackup } = loadRuntimeModules();

      const unzipped = unzipStore(fixture.zipBytes)!;
      const entries = [...unzipped.entries()].map(([name, data]) => {
        if (name === `media/mood/${thumbFileName(photo.fileName)}`) {
          const corrupted = new Uint8Array(data);
          corrupted[corrupted.length - 1] ^= 0xff;
          return { name, data: corrupted };
        }
        return { name, data };
      });
      const { zipStore } = require('@/data/backup/zipStore') as typeof import('@/data/backup/zipStore');
      const tamperedFile = files.write('tampered-thumb.bloom', zipStore(entries));
      expect(parseBackup(tamperedFile.uri)).toEqual({ ok: false, error: 'corrupt' });

      const missingThumbFile = files.write(
        'missing-thumb.bloom',
        zipStore(entries.filter((e) => !e.name.endsWith('.thumb.jpg')).map((e) => ({ name: e.name, data: e.data }))),
      );
      expect(parseBackup(missingThumbFile.uri)).toEqual({ ok: false, error: 'corrupt' });
    });
  });

  describe('3. 有无旧目录 × 有无新照片四组合与原图/缩略图哈希校验', () => {
    it('组合 1：无旧目录 × 无新照片 -> 恢复成功且不产生残留临时目录', () => {
      seedWorkspaceData(harness, { datasetId: 'ds-c1', createEmptyMoodDir: false, photos: [] });
      const fixture = buildV1BackupFixture({ projectId: 'c1-proj', photos: [] });

      const { files, parseBackup, backupService } = loadRuntimeModules();
      const stored = files.write('c1.bloom', fixture.zipBytes);
      const parsed = parseBackup(stored.uri);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const res = backupService.restore(parsed.parsed.payload, parsed.parsed.media);
      expect(res).toEqual({ ok: true });

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(Object.keys(disk.moodFiles)).toEqual([]);
      expect(inspectDbState(harness).projectIds).toEqual(['c1-proj']);
    });

    it('组合 2：无旧目录 × 有新照片 -> 写入原图与缩略图且 SHA-256 哈希完全一致', () => {
      seedWorkspaceData(harness, { datasetId: 'ds-c2', createEmptyMoodDir: false, photos: [] });
      const p1 = makePhotoFixture('c2-p1', 'c2-mood', 0, 'c2-1');
      const p2 = makePhotoFixture('c2-p2', 'c2-mood', 1, 'c2-2');
      const fixture = buildV1BackupFixture({
        projectId: 'c2-proj',
        moodId: 'c2-mood',
        photos: [p1, p2],
      });

      const { files, parseBackup, backupService } = loadRuntimeModules();
      const stored = files.write('c2.bloom', fixture.zipBytes);
      const parsed = parseBackup(stored.uri);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const res = backupService.restore(parsed.parsed.payload, parsed.parsed.media);
      expect(res).toEqual({ ok: true });

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.moodDirExists).toBe(true);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.extraDirsInMediaRoot).toEqual([]);

      const expectedHashes = expectedHashesForSpecs([p1, p2]);
      expect(Object.keys(disk.moodFiles).sort()).toEqual(Object.keys(expectedHashes).sort());
      for (const [fileName, expectedSha] of Object.entries(expectedHashes)) {
        expect(disk.moodFiles[fileName]?.sha256).toBe(expectedSha);
        const viaFiles = files.readMoodPhoto(fileName);
        expect(viaFiles).not.toBeNull();
      }
      expect(inspectDbState(harness).moodPhotoRows.map((r) => r.file_name)).toEqual([p1.fileName, p2.fileName]);

      // 恢复后再次导出并解析，往返哈希保持一致
      harness.nowMs += 60_000;
      const reexported = backupService.exportFile();
      const reparsed = parseBackup(reexported.uri);
      expect(reparsed.ok).toBe(true);
    });

    it('组合 3：有旧目录 × 无新照片 -> 恢复成功且彻底清理旧照片与临时目录', () => {
      const oldPhoto = makePhotoFixture('old-c3', 'old-mood-1', 0, 'old-c3');
      seedWorkspaceData(harness, { datasetId: 'ds-c3', photos: [oldPhoto] });
      const fixture = buildV1BackupFixture({ projectId: 'c3-proj', photos: [] });

      const { files, parseBackup, backupService } = loadRuntimeModules();
      expect(files.readMoodPhoto(oldPhoto.fileName)).not.toBeNull();

      const stored = files.write('c3.bloom', fixture.zipBytes);
      const parsed = parseBackup(stored.uri);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const res = backupService.restore(parsed.parsed.payload, parsed.parsed.media);
      expect(res).toEqual({ ok: true });

      expect(files.readMoodPhoto(oldPhoto.fileName)).toBeNull();
      expect(files.readMoodPhoto(thumbFileName(oldPhoto.fileName))).toBeNull();

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(Object.keys(disk.moodFiles)).toEqual([]);
      expect(inspectDbState(harness).projectIds).toEqual(['c3-proj']);
      expect(inspectDbState(harness).moodPhotoRows).toEqual([]);
    });

    it('组合 4：有旧目录 × 有新照片 -> 新照片及缩略图不随旧目录被删除，无嵌套且哈希一致', () => {
      const oldOnly = makePhotoFixture('old-only', 'old-mood-1', 0, 'old-only-seed');
      const oldShared = makePhotoFixture('shared-photo', 'old-mood-1', 1, 'old-shared-seed');
      seedWorkspaceData(harness, { datasetId: 'ds-c4', photos: [oldOnly, oldShared] });

      const newOnly = makePhotoFixture('new-only', 'c4-mood', 0, 'new-only-seed');
      const newShared = makePhotoFixture('shared-photo', 'c4-mood', 1, 'new-shared-seed');
      const fixture = buildV1BackupFixture({
        projectId: 'c4-proj',
        moodId: 'c4-mood',
        photos: [newOnly, newShared],
      });

      const { files, parseBackup, backupService } = loadRuntimeModules();
      const stored = files.write('c4.bloom', fixture.zipBytes);
      const parsed = parseBackup(stored.uri);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const res = backupService.restore(parsed.parsed.payload, parsed.parsed.media);
      expect(res).toEqual({ ok: true });

      // 旧独有照片必须已清除
      expect(files.readMoodPhoto(oldOnly.fileName)).toBeNull();
      expect(files.readMoodPhoto(thumbFileName(oldOnly.fileName))).toBeNull();

      // 新照片和同名替换照片必须在真实 next-media/mood/ 中，没有被嵌套进 .previous-* 一起删掉
      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.moodDirExists).toBe(true);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.extraDirsInMediaRoot).toEqual([]);

      const expectedHashes = expectedHashesForSpecs([newOnly, newShared]);
      expect(Object.keys(disk.moodFiles).sort()).toEqual(Object.keys(expectedHashes).sort());
      for (const [fileName, expectedSha] of Object.entries(expectedHashes)) {
        expect(disk.moodFiles[fileName]?.sha256).toBe(expectedSha);
      }
      expect(files.readMoodPhoto(newOnly.fileName)).toEqual(newOnly.originalBytes);
      expect(files.readMoodPhoto(thumbFileName(newOnly.fileName))).toEqual(newOnly.thumbBytes);
      expect(files.readMoodPhoto(newShared.fileName)).toEqual(newShared.originalBytes);
      expect(files.readMoodPhoto(thumbFileName(newShared.fileName))).toEqual(newShared.thumbBytes);

      // 恢复后再次导出应能完整读出全部新照片，不抛照片缺失错误
      harness.nowMs += 60_000;
      const reexported = backupService.exportFile();
      const reparsed = parseBackup(reexported.uri);
      expect(reparsed.ok).toBe(true);
    });
  });

  it('跨批次恢复保留顺序和旧格式默认值', () => {
    seedWorkspaceData(harness, { datasetId: 'ds-batches' });
    const { backupService } = loadRuntimeModules();
    const fixture = buildV1BackupFixture();
    const checkins = Array.from({ length: 205 }, (_, i) => ({
      ...fixture.payload.checkins[0],
      value_minor: undefined,
      id: 'row-' + i,
    }));
    let writes = 0;
    harness.onBeforeSql = (kind, sql) => {
      if (kind === 'run' && sql.startsWith('INSERT INTO checkins')) writes++;
    };
    expect(backupService.restore({ ...fixture.payload, checkins }, fixture.media)).toEqual({ ok: true });
    expect(writes).toBe(3);
    expect(harness.db.prepare('SELECT id,value_minor FROM checkins ORDER BY rowid').all()).toEqual(
      checkins.map(({ id }) => ({ id, value_minor: 1 })),
    );
  });

  describe('4. 数据集隔离、偏好更新与恢复门控', () => {
    it('导出排除 private_dazi_dataset 与 private_water_dataset，恢复时强制轮换伪造数据集并更新偏好', () => {
      seedWorkspaceData(harness, {
        datasetId: 'local-dazi-ds-777',
        waterDatasetId: 'local-water-ds-777',
        prefs: { nickname: '原昵称', themeColor: 'sage', backupEveryDays: 30 },
      });

      const { backupService, files, usePrefs } = loadRuntimeModules();
      const exported = backupService.exportFile();
      const unzipped = unzipStore(files.read(exported.uri))!;
      const dataJson = new TextDecoder().decode(unzipped.get('data.json')!);

      expect(dataJson).not.toContain(DAZI_DATASET_KEY);
      expect(dataJson).not.toContain('local-dazi-ds-777');
      expect(dataJson).not.toContain(WATER_DATASET_KEY);
      expect(dataJson).not.toContain('local-water-ds-777');

      const fixture = buildV1BackupFixture({
        forgedDaziDataset: 'local-dazi-ds-777',
        prefs: { nickname: '新昵称', themeColor: 'ocean', checkinEffect: 'leaves', backupEveryDays: 7, dayEndHour: 3 },
      });
      const res = backupService.restore(fixture.payload, fixture.media);
      expect(res).toEqual({ ok: true });

      const dbState = inspectDbState(harness);
      expect(dbState.daziDatasetId).toBeTruthy();
      expect(dbState.daziDatasetId).not.toBe('local-dazi-ds-777');
      expect(dbState.waterDatasetId).toBeTruthy();
      expect(dbState.waterDatasetId).not.toBe('local-water-ds-777');

      expect(usePrefs.getState().nickname).toBe('新昵称');
      expect(usePrefs.getState().themeColor).toBe('ocean');
      expect(usePrefs.getState().checkinEffect).toBe('leaves');
      expect(readPersistedPrefs(harness)?.checkinEffect).toBe('leaves');
      expect(usePrefs.getState().backupEveryDays).toBe(7);
      expect(usePrefs.getState().dayEndHour).toBe(3);
      expect(readPersistedPrefs(harness)?.nickname).toBe('新昵称');
    });

    it('导入前自动快照失败时中止恢复、解除门控并保留原库/照片/偏好/数据集', () => {
      const oldPhoto = makePhotoFixture('snap-old', 'old-mood-1', 0, 'snap-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-before-snap-fail',
        projectId: 'proj-before-snap-fail',
        photos: [oldPhoto],
        prefs: { nickname: '保留昵称', themeColor: 'sage' },
      });

      const newPhoto = makePhotoFixture('snap-new', 'new-mood-1', 0, 'snap-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-should-not-write',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '不应写入的昵称', themeColor: 'berry' },
      });

      const { backupService, daziRestoreGate, usePrefs, events } = loadRuntimeModules();
      const gateOrder: string[] = [];
      const dataEvents: string[] = [];
      const unsubGate = daziRestoreGate.register({
        onBegin: () => gateOrder.push(`begin:${String(daziRestoreGate.isBlocked())}`),
        onEnd: (replaced) => gateOrder.push(`end:${String(replaced)}:${String(daziRestoreGate.isBlocked())}`),
      });
      const unsubEvents = events.subscribe((e) => dataEvents.push(e.type));

      harness.onBeforeWrite = (targetPath) => {
        if (targetPath.includes('导入前自动备份_')) {
          throw new Error('ENOSPC: no space left on device');
        }
      };

      const res = backupService.restore(fixture.payload, fixture.media);
      unsubGate();
      unsubEvents();

      expect(res).toEqual({ ok: false, error: 'space' });
      expect(gateOrder).toEqual(['begin:true', 'end:false:false']);
      expect(dataEvents).not.toContain('dataReplaced');
      expect(daziRestoreGate.isBlocked()).toBe(false);

      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['proj-before-snap-fail']);
      expect(dbState.daziDatasetId).toBe('ds-before-snap-fail');
      expect(usePrefs.getState().nickname).toBe('保留昵称');
      expect(inspectMediaDisk(harness.documentDir).moodFiles[oldPhoto.fileName]?.sha256).toBe(
        expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
      );
    });
  });

  describe('5. 换库失败与媒体切换失败回滚一致性', () => {
    it('SQLite 换库事务中途失败时完整回滚：旧数据、旧照片哈希、旧数据集与旧偏好全部保持不变', () => {
      const oldPhoto = makePhotoFixture('db-fail-old', 'old-mood-1', 0, 'db-fail-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-db-fail',
        projectId: 'proj-db-fail-old',
        photos: [oldPhoto],
        prefs: { nickname: '换库前昵称', themeColor: 'sage', weekStart: 1 },
      });

      const newPhoto = makePhotoFixture('db-fail-new', 'new-mood-1', 0, 'db-fail-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-db-fail-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '换库失败后不应生效', themeColor: 'ocean', weekStart: 0 },
      });

      const { backupService, daziRestoreGate, usePrefs, events } = loadRuntimeModules();
      const gateEvents: string[] = [];
      const emitted: string[] = [];
      const unsubGate = daziRestoreGate.register({
        onBegin: () => gateEvents.push('begin'),
        onEnd: (replaced) => gateEvents.push(`end:${String(replaced)}`),
      });
      const unsubEvents = events.subscribe((e) => emitted.push(e.type));

      // 在 DELETE FROM 已执行之后、INSERT INTO checkins 时触发故障，检验真实事务回滚
      harness.onBeforeSql = (kind, sql) => {
        if (kind === 'run' && sql.startsWith('INSERT INTO checkins')) {
          throw new Error('SQLITE_CORRUPT simulated mid-transaction');
        }
      };

      const res = backupService.restore(fixture.payload, fixture.media);
      unsubGate();
      unsubEvents();

      expect(res).toEqual({ ok: false, error: 'corrupt' });
      expect(gateEvents).toEqual(['begin', 'end:false']);
      expect(daziRestoreGate.isBlocked()).toBe(false);
      expect(emitted).not.toContain('dataReplaced');

      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['proj-db-fail-old']);
      expect(dbState.checkinIds).toEqual(['proj-db-fail-old-chk-1']);
      expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([oldPhoto.fileName]);
      expect(dbState.daziDatasetId).toBe('ds-db-fail');

      expect(usePrefs.getState().nickname).toBe('换库前昵称');
      expect(readPersistedPrefs(harness)?.nickname).toBe('换库前昵称');

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.moodFiles).toEqual({
        [oldPhoto.fileName]: {
          size: oldPhoto.originalBytes.length,
          sha256: expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
        },
        [thumbFileName(oldPhoto.fileName)]: {
          size: oldPhoto.thumbBytes.length,
          sha256: expectedHashesForSpecs([oldPhoto])[thumbFileName(oldPhoto.fileName)],
        },
      });
    });

    it('媒体目录切换失败时不可留下库已换新但照片仍为旧图的分裂状态，且门控恢复正常', () => {
      const oldPhoto = makePhotoFixture('media-fail-old', 'old-mood-1', 0, 'media-fail-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-media-fail',
        projectId: 'proj-media-fail-old',
        photos: [oldPhoto],
        prefs: { nickname: '媒体切换前昵称', themeColor: 'sage' },
      });

      const newPhoto = makePhotoFixture('media-fail-new', 'new-mood-1', 0, 'media-fail-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-media-fail-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '媒体失败不应生效', themeColor: 'berry' },
      });

      const { backupService, daziRestoreGate, usePrefs, events } = loadRuntimeModules();
      const gateEvents: string[] = [];
      const emitted: string[] = [];
      const unsubGate = daziRestoreGate.register({
        onBegin: () => gateEvents.push('begin'),
        onEnd: (replaced) => gateEvents.push(`end:${String(replaced)}`),
      });
      const unsubEvents = events.subscribe((e) => emitted.push(e.type));

      // 注入媒体目录切换失败：当尝试把 .restore-* 移入目标位置时失败
      harness.onBeforeMove = (sourcePath) => {
        if (path.basename(sourcePath).startsWith('.restore-')) {
          throw new Error('EIO: simulated media directory commit failure');
        }
      };

      const res = backupService.restore(fixture.payload, fixture.media);
      unsubGate();
      unsubEvents();

      expect(res.ok).toBe(false);
      expect(gateEvents).toEqual(['begin', 'end:false']);
      expect(daziRestoreGate.isBlocked()).toBe(false);
      expect(emitted).not.toContain('dataReplaced');

      // 严格一致性断言（R13）：恢复失败回滚后，数据库、照片、数据集和偏好必须仍为完整旧数据，禁止库新图旧分裂
      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['proj-media-fail-old']);
      expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([oldPhoto.fileName]);
      expect(dbState.daziDatasetId).toBe('ds-media-fail');
      expect(usePrefs.getState().nickname).toBe('媒体切换前昵称');
      expect(readPersistedPrefs(harness)?.nickname).toBe('媒体切换前昵称');

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.moodDirExists).toBe(true);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.moodFiles[oldPhoto.fileName]?.sha256).toBe(expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName]);
      expect(disk.moodFiles[thumbFileName(oldPhoto.fileName)]?.sha256).toBe(
        expectedHashesForSpecs([oldPhoto])[thumbFileName(oldPhoto.fileName)],
      );
    });
  });

  describe('6. 中断恢复 backupService.recoverInterruptedRestore() 与重启幂等', () => {
    it('无中断记录时多次重启调用 recoverInterruptedRestore() 保持幂等且不破坏现有数据', async () => {
      const oldPhoto = makePhotoFixture('idle-p1', 'old-mood-1', 0, 'idle-p1');
      seedWorkspaceData(harness, {
        datasetId: 'ds-idle',
        projectId: 'proj-idle',
        photos: [oldPhoto],
        prefs: { nickname: '正常用户' },
      });

      const rt1 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt1.backupService);
      expect(rt1.daziRestoreGate.isBlocked()).toBe(false);

      restartRuntime(harness, () => jest.resetModules());
      const rt2 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt2.backupService);

      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['proj-idle']);
      expect(dbState.daziDatasetId).toBe('ds-idle');
      expect(rt2.usePrefs.getState().nickname).toBe('正常用户');
      expect(inspectMediaDisk(harness.documentDir).moodFiles[oldPhoto.fileName]?.sha256).toBe(
        expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
      );
    });

    it('在写入 staging 后、换库前崩溃：重启调用 recoverInterruptedRestore() 清理残留并保持旧数据，二次重启幂等', async () => {
      const oldPhoto = makePhotoFixture('crash-pre-db-old', 'old-mood-1', 0, 'crash-pre-db-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-crash-pre-db',
        projectId: 'proj-crash-pre-db-old',
        photos: [oldPhoto],
        prefs: { nickname: '崩溃前昵称' },
      });

      const newPhoto = makePhotoFixture('crash-pre-db-new', 'new-mood-1', 0, 'crash-pre-db-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-crash-pre-db-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '新昵称' },
      });

      const rt0 = loadRuntimeModules();
      let crashSnapshot: DiskSnapshot | null = null;
      harness.onBeforeSql = (kind, sql) => {
        // 照片已写入 .restore-* staging，准备换库 DELETE 时抓取崩溃现场
        if (!crashSnapshot && kind === 'exec' && sql.includes('DELETE FROM mood_photos')) {
          crashSnapshot = captureDiskSnapshot(harness);
          throw new Error('SIMULATED_PROCESS_KILL_BEFORE_DB_SWAP');
        }
      };

      const failedRes = rt0.backupService.restore(fixture.payload, fixture.media);
      expect(failedRes.ok).toBe(false);
      expect(crashSnapshot).not.toBeNull();

      restoreCrashSnapshotAndRestart(harness, crashSnapshot!, () => jest.resetModules());

      const rt1 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt1.backupService);
      expect(rt1.daziRestoreGate.isBlocked()).toBe(false);

      const stateAfterFirstRecover = inspectDbState(harness);
      const diskAfterFirstRecover = inspectMediaDisk(harness.documentDir);
      expect(stateAfterFirstRecover.projectIds).toEqual(['proj-crash-pre-db-old']);
      expect(stateAfterFirstRecover.daziDatasetId).toBe('ds-crash-pre-db');
      expect(rt1.usePrefs.getState().nickname).toBe('崩溃前昵称');
      expect(diskAfterFirstRecover.extraDirsInMediaRoot).toEqual([]);
      expect(diskAfterFirstRecover.moodFiles[oldPhoto.fileName]?.sha256).toBe(
        expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
      );

      // 再次重启并重复调用，结果必须完全一致（重启幂等）
      restartRuntime(harness, () => jest.resetModules());
      const rt2 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt2.backupService);
      expect(inspectDbState(harness)).toEqual(stateAfterFirstRecover);
      expect(inspectMediaDisk(harness.documentDir)).toEqual(diskAfterFirstRecover);
      expect(rt2.usePrefs.getState().nickname).toBe('崩溃前昵称');
    });

    it('在媒体目录切换中途崩溃（已移走旧目录、尚未移入新目录）：重启恢复为完整一致的旧或新数据且重启幂等', async () => {
      const oldPhoto = makePhotoFixture('crash-mid-old', 'old-mood-1', 0, 'crash-mid-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-crash-mid',
        projectId: 'proj-crash-mid-old',
        photos: [oldPhoto],
        prefs: { nickname: '旧用户-mid' },
      });

      const newPhoto = makePhotoFixture('crash-mid-new', 'new-mood-1', 0, 'crash-mid-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-crash-mid-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '新用户-mid' },
      });

      const rt0 = loadRuntimeModules();
      let crashSnapshot: DiskSnapshot | null = null;
      harness.onBeforeMove = (sourcePath) => {
        if (!crashSnapshot && path.basename(sourcePath).startsWith('.restore-')) {
          // 此时旧目录已挪走（或准备切换），抓取强杀现场
          crashSnapshot = captureDiskSnapshot(harness);
          throw new Error('SIMULATED_PROCESS_KILL_MID_MEDIA_COMMIT');
        }
      };

      const res = rt0.backupService.restore(fixture.payload, fixture.media);
      expect(res.ok).toBe(false);
      expect(crashSnapshot).not.toBeNull();

      restoreCrashSnapshotAndRestart(harness, crashSnapshot!, () => jest.resetModules());

      const rt1 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt1.backupService);
      expect(rt1.daziRestoreGate.isBlocked()).toBe(false);

      const dbState = inspectDbState(harness);
      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.extraDirsInMediaRoot).toEqual([]);

      // R13：重启后只能是完整旧数据或完整新数据，且库记录、数据集、偏好、照片哈希四者必须对应一致
      const isCompleteOld = dbState.projectIds.length === 1 && dbState.projectIds[0] === 'proj-crash-mid-old';
      const isCompleteNew = dbState.projectIds.length === 1 && dbState.projectIds[0] === 'proj-crash-mid-new';
      expect(isCompleteOld || isCompleteNew).toBe(true);

      if (isCompleteOld) {
        expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([oldPhoto.fileName]);
        expect(dbState.daziDatasetId).toBe('ds-crash-mid');
        expect(rt1.usePrefs.getState().nickname).toBe('旧用户-mid');
        expect(disk.moodFiles).toEqual({
          [oldPhoto.fileName]: {
            size: oldPhoto.originalBytes.length,
            sha256: expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
          },
          [thumbFileName(oldPhoto.fileName)]: {
            size: oldPhoto.thumbBytes.length,
            sha256: expectedHashesForSpecs([oldPhoto])[thumbFileName(oldPhoto.fileName)],
          },
        });
      } else {
        expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([newPhoto.fileName]);
        expect(dbState.daziDatasetId).toBeTruthy();
        expect(dbState.daziDatasetId).not.toBe('ds-crash-mid');
        expect(rt1.usePrefs.getState().nickname).toBe('新用户-mid');
        expect(disk.moodFiles).toEqual({
          [newPhoto.fileName]: {
            size: newPhoto.originalBytes.length,
            sha256: expectedHashesForSpecs([newPhoto])[newPhoto.fileName],
          },
          [thumbFileName(newPhoto.fileName)]: {
            size: newPhoto.thumbBytes.length,
            sha256: expectedHashesForSpecs([newPhoto])[thumbFileName(newPhoto.fileName)],
          },
        });
      }

      // 第二次重启再调 recoverInterruptedRestore()，状态必须完全不变（幂等）
      restartRuntime(harness, () => jest.resetModules());
      const rt2 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt2.backupService);
      expect(inspectDbState(harness)).toEqual(dbState);
      expect(inspectMediaDisk(harness.documentDir)).toEqual(disk);
      expect(rt2.usePrefs.getState().nickname).toBe(rt1.usePrefs.getState().nickname);
    });

    it('在媒体切换完成、清理旧目录备份前崩溃：重启完成收尾并保留完整新数据与新照片哈希，重启幂等', async () => {
      const oldPhoto = makePhotoFixture('crash-post-old', 'old-mood-1', 0, 'crash-post-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-crash-post',
        projectId: 'proj-crash-post-old',
        photos: [oldPhoto],
        prefs: { nickname: '旧用户-post' },
      });

      const newPhoto = makePhotoFixture('crash-post-new', 'new-mood-1', 0, 'crash-post-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-crash-post-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '新用户-post' },
      });

      const rt0 = loadRuntimeModules();
      let crashSnapshot: DiskSnapshot | null = null;
      harness.onBeforeDelete = (targetPath) => {
        const moodExists = fs.existsSync(path.join(harness.documentDir, 'next-media', 'mood'));
        if (!crashSnapshot && path.basename(targetPath).startsWith('.previous-') && moodExists) {
          // 新目录已落盘且有照片，即将删 .previous-* 前崩溃
          crashSnapshot = captureDiskSnapshot(harness);
          throw new Error('SIMULATED_PROCESS_KILL_BEFORE_PREVIOUS_CLEANUP');
        }
      };

      rt0.backupService.restore(fixture.payload, fixture.media);
      // 仅当 .previous-* 在新 mood 落盘后被删时触发；若原实现先因嵌套 bug 未走到此处，则先验证该恢复场景失败原因
      if (!crashSnapshot) {
        throw new Error('未能在新目录就位后触发 .previous-* 清理前崩溃点（底层目录切换可能已异常）');
      }

      restoreCrashSnapshotAndRestart(harness, crashSnapshot, () => jest.resetModules());

      const rt1 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt1.backupService);
      expect(rt1.daziRestoreGate.isBlocked()).toBe(false);

      const dbState = inspectDbState(harness);
      const disk = inspectMediaDisk(harness.documentDir);
      expect(dbState.projectIds).toEqual(['proj-crash-post-new']);
      expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([newPhoto.fileName]);
      expect(dbState.daziDatasetId).toBeTruthy();
      expect(dbState.daziDatasetId).not.toBe('ds-crash-post');
      expect(rt1.usePrefs.getState().nickname).toBe('新用户-post');
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.moodFiles).toEqual({
        [newPhoto.fileName]: {
          size: newPhoto.originalBytes.length,
          sha256: expectedHashesForSpecs([newPhoto])[newPhoto.fileName],
        },
        [thumbFileName(newPhoto.fileName)]: {
          size: newPhoto.thumbBytes.length,
          sha256: expectedHashesForSpecs([newPhoto])[thumbFileName(newPhoto.fileName)],
        },
      });

      restartRuntime(harness, () => jest.resetModules());
      const rt2 = loadRuntimeModules();
      await invokeRecoverInterruptedRestore(rt2.backupService);
      expect(inspectDbState(harness)).toEqual(dbState);
      expect(inspectMediaDisk(harness.documentDir)).toEqual(disk);
    });
  });

  describe('7. 媒体已切换且 DB 有 private_restore_commit_id 但日志缺失时的保护与防覆盖', () => {
    it('日志缺失时保留回滚证据并阻断上传，且后续再尝试导入不得覆盖未知状态', () => {
      const oldPhoto = makePhotoFixture('no-journal-old', 'old-mood-1', 0, 'no-journal-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-no-journal',
        projectId: 'proj-no-journal-old',
        photos: [oldPhoto],
        prefs: { nickname: '旧用户-no-journal' },
      });

      const newPhoto = makePhotoFixture('no-journal-new', 'new-mood-1', 0, 'no-journal-new');
      const newFixture = buildV1BackupFixture({
        projectId: 'proj-no-journal-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '新用户-no-journal' },
      });
      const thirdFixture = buildV1BackupFixture({
        projectId: 'proj-should-never-overwrite',
        moodId: 'third-mood',
        photos: [],
        prefs: { nickname: '第三份覆盖备份' },
      });

      const rt0 = loadRuntimeModules();
      let crashSnapshot: DiskSnapshot | null = null;
      let capturedRestoreId: string | null = null;
      harness.onBeforeMove = (_sourcePath, targetPath) => {
        if (!crashSnapshot && path.basename(targetPath).endsWith('-media_committed.flag')) {
          const commitRow = harness.db
            .prepare('SELECT value FROM meta WHERE key = ?')
            .get('private_restore_commit_id') as { value: string } | undefined;
          capturedRestoreId = commitRow?.value ?? null;
          crashSnapshot = captureDiskSnapshot(harness);
          throw new Error('SIMULATED_CRASH_AFTER_MEDIA_SWAP');
        }
      };

      rt0.backupService.restore(newFixture.payload, newFixture.media);
      expect(crashSnapshot).not.toBeNull();
      expect(capturedRestoreId).toBeTruthy();

      restoreCrashSnapshotAndRestart(harness, crashSnapshot!, () => jest.resetModules());

      // 模拟存储故障导致 journal.json 意外缺失，但媒体已切换、DB 有 private_restore_commit_id、.previous-* 与 rollback-* 仍在
      const journalPath = path.join(harness.documentDir, 'next-restore', 'journal.json');
      if (fs.existsSync(journalPath)) fs.rmSync(journalPath);

      const previousDirPath = path.join(harness.documentDir, 'next-media', `.previous-${capturedRestoreId}`);
      const rollbackPath = path.join(harness.documentDir, 'next-restore', `rollback-${capturedRestoreId}.json`);
      expect(fs.existsSync(previousDirPath)).toBe(true);
      expect(fs.existsSync(rollbackPath)).toBe(true);

      const rt1 = loadRuntimeModules();
      const gateEvents: string[] = [];
      const unsub = rt1.daziRestoreGate.register({
        onBegin: () => gateEvents.push('begin'),
        onEnd: (replaced) => gateEvents.push(`end:${String(replaced)}`),
      });
      const recoverRes = rt1.backupService.recoverInterruptedRestore();
      unsub();

      if (recoverRes.status === 'blocked') {
        // 无冗余日志时：必须保留全部回滚证据并阻断上传
        expect(rt1.daziRestoreGate.isBlocked()).toBe(true);
        expect(rt1.backupService.hasPendingRecovery()).toBe(true);
        expect(gateEvents).toContain('begin');

        expect(fs.existsSync(previousDirPath)).toBe(true);
        expect(fs.existsSync(rollbackPath)).toBe(true);
        const oldOrigInPrev = new Uint8Array(fs.readFileSync(path.join(previousDirPath, oldPhoto.fileName)));
        const oldThumbInPrev = new Uint8Array(
          fs.readFileSync(path.join(previousDirPath, thumbFileName(oldPhoto.fileName))),
        );
        expect(sha256Hex(oldOrigInPrev)).toBe(expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName]);
        expect(sha256Hex(oldThumbInPrev)).toBe(expectedHashesForSpecs([oldPhoto])[thumbFileName(oldPhoto.fileName)]);

        const commitRow = harness.db
          .prepare('SELECT value FROM meta WHERE key = ?')
          .get('private_restore_commit_id') as { value: string } | undefined;
        expect(commitRow?.value).toBe(capturedRestoreId);
        expect(inspectMediaDisk(harness.documentDir).moodFiles[newPhoto.fileName]?.sha256).toBe(
          expectedHashesForSpecs([newPhoto])[newPhoto.fileName],
        );

        // 再尝试导入必须被拒绝且不得覆盖未知状态与回滚证据
        const secondAttempt = rt1.backupService.restore(thirdFixture.payload, thirdFixture.media);
        expect(secondAttempt.ok).toBe(false);
        expect(rt1.daziRestoreGate.isBlocked()).toBe(true);
        expect(inspectDbState(harness).projectIds).toEqual(['proj-no-journal-new']);
        expect(fs.existsSync(previousDirPath)).toBe(true);
        expect(fs.existsSync(rollbackPath)).toBe(true);
      } else {
        // 若存在可靠的冗余日志允许一致收尾：必须彻底一致且可正常再导入
        expect(recoverRes.status).toBe('recovered');
        expect(rt1.daziRestoreGate.isBlocked()).toBe(false);
        const dbState = inspectDbState(harness);
        const disk = inspectMediaDisk(harness.documentDir);
        expect(disk.extraDirsInMediaRoot).toEqual([]);
        expect(disk.nestedDirsInMood).toEqual([]);
        if (recoverRes.outcome === 'committed') {
          expect(dbState.projectIds).toEqual(['proj-no-journal-new']);
          expect(disk.moodFiles[newPhoto.fileName]?.sha256).toBe(expectedHashesForSpecs([newPhoto])[newPhoto.fileName]);
        } else {
          expect(dbState.projectIds).toEqual(['proj-no-journal-old']);
          expect(disk.moodFiles[oldPhoto.fileName]?.sha256).toBe(expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName]);
        }
      }
    });

    it('重启后尚未调用 recoverInterruptedRestore() 时，直接再尝试导入也不得覆盖缺失日志的未知状态', () => {
      const oldPhoto = makePhotoFixture('no-j-direct-old', 'old-mood-1', 0, 'no-j-direct-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-no-j-direct',
        projectId: 'proj-no-j-direct-old',
        photos: [oldPhoto],
        prefs: { nickname: '旧用户-direct' },
      });

      const newPhoto = makePhotoFixture('no-j-direct-new', 'new-mood-1', 0, 'no-j-direct-new');
      const newFixture = buildV1BackupFixture({
        projectId: 'proj-no-j-direct-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '新用户-direct' },
      });
      const thirdFixture = buildV1BackupFixture({
        projectId: 'proj-third-overwrite',
        moodId: 'third-mood',
        photos: [],
        prefs: { nickname: '第三份覆盖备份' },
      });

      const rt0 = loadRuntimeModules();
      let crashSnapshot: DiskSnapshot | null = null;
      let capturedRestoreId: string | null = null;
      harness.onBeforeMove = (_sourcePath, targetPath) => {
        if (!crashSnapshot && path.basename(targetPath).endsWith('-media_committed.flag')) {
          const commitRow = harness.db
            .prepare('SELECT value FROM meta WHERE key = ?')
            .get('private_restore_commit_id') as { value: string } | undefined;
          capturedRestoreId = commitRow?.value ?? null;
          crashSnapshot = captureDiskSnapshot(harness);
          throw new Error('SIMULATED_CRASH_AFTER_MEDIA_SWAP');
        }
      };

      rt0.backupService.restore(newFixture.payload, newFixture.media);
      expect(crashSnapshot).not.toBeNull();
      expect(capturedRestoreId).toBeTruthy();

      restoreCrashSnapshotAndRestart(harness, crashSnapshot!, () => jest.resetModules());
      const journalPath = path.join(harness.documentDir, 'next-restore', 'journal.json');
      if (fs.existsSync(journalPath)) fs.rmSync(journalPath);

      const previousDirPath = path.join(harness.documentDir, 'next-media', `.previous-${capturedRestoreId}`);
      const rollbackPath = path.join(harness.documentDir, 'next-restore', `rollback-${capturedRestoreId}.json`);

      // 重启后内存门控已清空，未先调 recoverInterruptedRestore 直接调用 restore 仍必须拦截，禁止覆盖未知现场
      const rt1 = loadRuntimeModules();
      const attempt = rt1.backupService.restore(thirdFixture.payload, thirdFixture.media);
      expect(attempt.ok).toBe(false);
      expect(rt1.daziRestoreGate.isBlocked()).toBe(true);
      expect(inspectDbState(harness).projectIds).toEqual(['proj-no-j-direct-new']);
      expect(fs.existsSync(previousDirPath)).toBe(true);
      expect(fs.existsSync(rollbackPath)).toBe(true);
      const commitRow = harness.db.prepare('SELECT value FROM meta WHERE key = ?').get('private_restore_commit_id') as
        | {
            value: string;
          }
        | undefined;
      expect(commitRow?.value).toBe(capturedRestoreId);
    });
  });

  describe('8. 同秒创建两份导入前快照不互相覆盖', () => {
    it('同一秒内连续调用两次 snapshotBeforeImport() 生成独立文件名并完整保留两份不同快照', () => {
      seedWorkspaceData(harness, {
        datasetId: 'ds-same-sec-1',
        projectId: 'proj-snap-first',
        projectName: '第一份快照项目',
      });

      const { backupService, parseBackup } = loadRuntimeModules();
      // 固定时钟在同秒内创建第一份导入前快照
      const snap1 = backupService.snapshotBeforeImport();

      // 同一秒内修改数据库内容后创建第二份导入前快照
      harness.db
        .prepare(
          `INSERT INTO projects (
            id, name, icon_id, color_id, options_json, motto, unit, start_date, end_date, duration_preset,
            status, graduated_on, graduation_seen, note_enabled, remind_skip_done, remind_skip_period_met,
            sort_order, previous_project_id, deleted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'proj-snap-second',
          '第二份快照项目',
          'star',
          'ocean',
          '{}',
          '',
          '次',
          '2026-12-14',
          null,
          null,
          'active',
          null,
          0,
          0,
          1,
          1,
          2,
          null,
          null,
          harness.nowMs,
          harness.nowMs,
        );

      const snap2 = backupService.snapshotBeforeImport();

      expect(snap1.name).not.toBe(snap2.name);
      expect(snap1.uri).not.toBe(snap2.uri);

      const preimports = backupService.snapshots().filter((item) => item.kind === 'preimport');
      expect(preimports).toHaveLength(2);
      expect(new Set(preimports.map((item) => item.file.name))).toEqual(new Set([snap1.name, snap2.name]));

      const parsed1 = parseBackup(snap1.uri);
      const parsed2 = parseBackup(snap2.uri);
      expect(parsed1.ok).toBe(true);
      expect(parsed2.ok).toBe(true);
      if (!parsed1.ok || !parsed2.ok) return;

      expect(parsed1.parsed.payload.projects.map((p) => p.id)).toEqual(['proj-snap-first']);
      expect(parsed2.parsed.payload.projects.map((p) => p.id).sort()).toEqual(['proj-snap-first', 'proj-snap-second']);
    });

    it('同一秒内连续执行两次 restore() 时，两次生成的导入前自动备份互不覆盖', () => {
      seedWorkspaceData(harness, {
        datasetId: 'ds-same-sec-restore',
        projectId: 'proj-before-restore-1',
      });
      const firstPhoto = makePhotoFixture('same-sec-p1', 'same-sec-m1', 0, 'same-sec-p1');
      const fixture1 = buildV1BackupFixture({
        projectId: 'proj-after-restore-1',
        moodId: 'same-sec-m1',
        photos: [firstPhoto],
      });
      const fixture2 = buildV1BackupFixture({
        projectId: 'proj-after-restore-2',
        moodId: 'same-sec-m2',
        photos: [],
      });

      const { backupService, parseBackup } = loadRuntimeModules();
      expect(backupService.restore(fixture1.payload, fixture1.media)).toEqual({ ok: true });
      expect(backupService.restore(fixture2.payload, fixture2.media)).toEqual({ ok: true });

      const preimports = backupService.snapshots().filter((item) => item.kind === 'preimport');
      expect(preimports).toHaveLength(2);

      const parsedSnaps = preimports.map((item) => parseBackup(item.file.uri));
      expect(parsedSnaps.every((res) => res.ok)).toBe(true);
      const snapProjectIdSets = parsedSnaps
        .filter((res): res is Extract<typeof res, { ok: true }> => res.ok)
        .map((res) => res.parsed.payload.projects.map((p) => p.id));
      expect(snapProjectIdSets).toContainEqual(['proj-before-restore-1']);
      expect(snapProjectIdSets).toContainEqual(['proj-after-restore-1']);
    });
  });

  describe('9. 清理失败/重启恢复与偏好写失败回滚', () => {
    it('阶段 4 清理旧目录失败时保留阻塞状态并报 cleanup，重启后 recoverInterruptedRestore() 完成收尾且二次重启幂等', () => {
      const oldPhoto = makePhotoFixture('cleanup-old', 'old-mood-1', 0, 'cleanup-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-cleanup-fail',
        projectId: 'proj-cleanup-old',
        photos: [oldPhoto],
        prefs: { nickname: '清理前昵称' },
      });

      const newPhoto = makePhotoFixture('cleanup-new', 'new-mood-1', 0, 'cleanup-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-cleanup-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '清理后新昵称', themeColor: 'ocean' },
      });

      const rt0 = loadRuntimeModules();
      const gateEvents: string[] = [];
      const emitted: string[] = [];
      const unsubGate = rt0.daziRestoreGate.register({
        onBegin: () => gateEvents.push('begin'),
        onEnd: (replaced) => gateEvents.push(`end:${String(replaced)}`),
      });
      const unsubEvents = rt0.events.subscribe((e) => emitted.push(e.type));

      harness.onBeforeDelete = (targetPath) => {
        if (path.basename(targetPath).startsWith('.previous-')) {
          throw new Error('EIO: simulated cleanup delete failure');
        }
      };

      const res = rt0.backupService.restore(fixture.payload, fixture.media);
      unsubGate();
      unsubEvents();

      expect(res).toEqual({ ok: false, error: 'cleanup' });
      expect(rt0.daziRestoreGate.isBlocked()).toBe(true);
      expect(rt0.daziRestoreGate.isUncertain()).toBe(true);
      expect(rt0.backupService.hasPendingRecovery()).toBe(true);
      expect(gateEvents).toEqual(['begin', 'begin', 'end:true']);
      expect(emitted).toContain('dataReplaced');

      // 阻断期间再次导入必须被拒绝
      expect(rt0.backupService.restore(fixture.payload, fixture.media)).toEqual({
        ok: false,
        error: 'recoveryPending',
      });

      // 重启且故障解除：先验证未恢复前直接调 restore 仍不覆盖，再执行 recoverInterruptedRestore() 收尾
      restartRuntime(harness, () => jest.resetModules());
      const rt1 = loadRuntimeModules();
      expect(rt1.backupService.hasPendingRecovery()).toBe(true);
      expect(rt1.backupService.restore(fixture.payload, fixture.media).ok).toBe(false);

      const rec1 = rt1.backupService.recoverInterruptedRestore();
      expect(rec1).toEqual({ status: 'recovered', outcome: 'committed' });
      expect(rt1.daziRestoreGate.isBlocked()).toBe(false);
      expect(rt1.daziRestoreGate.isUncertain()).toBe(false);
      expect(rt1.backupService.hasPendingRecovery()).toBe(false);

      const dbState = inspectDbState(harness);
      const disk = inspectMediaDisk(harness.documentDir);
      expect(dbState.projectIds).toEqual(['proj-cleanup-new']);
      expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([newPhoto.fileName]);
      expect(dbState.daziDatasetId).toBeTruthy();
      expect(dbState.daziDatasetId).not.toBe('ds-cleanup-fail');
      expect(
        harness.db.prepare('SELECT value FROM meta WHERE key = ?').get('private_restore_commit_id'),
      ).toBeUndefined();
      expect(rt1.usePrefs.getState().nickname).toBe('清理后新昵称');
      expect(readPersistedPrefs(harness)?.nickname).toBe('清理后新昵称');
      expect(fs.existsSync(path.join(harness.documentDir, 'next-restore'))).toBe(true);
      expect(fs.readdirSync(path.join(harness.documentDir, 'next-restore'))).toEqual([]);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.moodFiles).toEqual({
        [newPhoto.fileName]: {
          size: newPhoto.originalBytes.length,
          sha256: expectedHashesForSpecs([newPhoto])[newPhoto.fileName],
        },
        [thumbFileName(newPhoto.fileName)]: {
          size: newPhoto.thumbBytes.length,
          sha256: expectedHashesForSpecs([newPhoto])[thumbFileName(newPhoto.fileName)],
        },
      });

      // 二次重启幂等
      restartRuntime(harness, () => jest.resetModules());
      const rt2 = loadRuntimeModules();
      expect(rt2.backupService.recoverInterruptedRestore()).toEqual({ status: 'none' });
      expect(inspectDbState(harness)).toEqual(dbState);
      expect(inspectMediaDisk(harness.documentDir)).toEqual(disk);
    });

    it('偏好写入瞬时失败时完整回滚：旧库、旧照片哈希、旧数据集与内存/持久化偏好均恢复原状', () => {
      const oldPhoto = makePhotoFixture('prefs-fail-old', 'old-mood-1', 0, 'prefs-fail-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-prefs-fail',
        projectId: 'proj-prefs-fail-old',
        photos: [oldPhoto],
        prefs: { nickname: '原偏好昵称', themeColor: 'sage', weekStart: 1, dayEndHour: 0 },
      });

      const newPhoto = makePhotoFixture('prefs-fail-new', 'new-mood-1', 0, 'prefs-fail-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-prefs-fail-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '写入失败的新偏好', themeColor: 'berry', weekStart: 0, dayEndHour: 3 },
      });

      const rt0 = loadRuntimeModules();
      const gateEvents: string[] = [];
      const emitted: string[] = [];
      const unsubGate = rt0.daziRestoreGate.register({
        onBegin: () => gateEvents.push('begin'),
        onEnd: (replaced) => gateEvents.push(`end:${String(replaced)}`),
      });
      const unsubEvents = rt0.events.subscribe((e) => emitted.push(e.type));

      let failedOnce = false;
      harness.onBeforeKvWrite = (key, raw) => {
        if (!failedOnce && key === 'prefs' && raw.includes('写入失败的新偏好')) {
          failedOnce = true;
          throw new Error('KV_WRITE_EIO_SIMULATED');
        }
      };

      const res = rt0.backupService.restore(fixture.payload, fixture.media);
      unsubGate();
      unsubEvents();

      expect(failedOnce).toBe(true);
      expect(res).toEqual({ ok: false, error: 'io' });
      expect(gateEvents).toEqual(['begin', 'end:false']);
      expect(rt0.daziRestoreGate.isBlocked()).toBe(false);
      expect(rt0.backupService.hasPendingRecovery()).toBe(false);
      expect(emitted).not.toContain('dataReplaced');

      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['proj-prefs-fail-old']);
      expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([oldPhoto.fileName]);
      expect(dbState.daziDatasetId).toBe('ds-prefs-fail');

      expect(rt0.usePrefs.getState().nickname).toBe('原偏好昵称');
      expect(rt0.usePrefs.getState().themeColor).toBe('sage');
      expect(rt0.usePrefs.getState().weekStart).toBe(1);
      expect(rt0.usePrefs.getState().dayEndHour).toBe(0);
      expect(readPersistedPrefs(harness)?.nickname).toBe('原偏好昵称');

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.moodFiles).toEqual({
        [oldPhoto.fileName]: {
          size: oldPhoto.originalBytes.length,
          sha256: expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
        },
        [thumbFileName(oldPhoto.fileName)]: {
          size: oldPhoto.thumbBytes.length,
          sha256: expectedHashesForSpecs([oldPhoto])[thumbFileName(oldPhoto.fileName)],
        },
      });
    });

    it('偏好写持续失败导致回滚受阻后进入阻断状态，重启恢复写入权限后 recoverInterruptedRestore() 回滚完成且幂等', () => {
      const oldPhoto = makePhotoFixture('prefs-persist-old', 'old-mood-1', 0, 'prefs-persist-old');
      seedWorkspaceData(harness, {
        datasetId: 'ds-prefs-persist',
        projectId: 'proj-prefs-persist-old',
        photos: [oldPhoto],
        prefs: { nickname: '持久旧昵称', themeColor: 'sage' },
      });

      const newPhoto = makePhotoFixture('prefs-persist-new', 'new-mood-1', 0, 'prefs-persist-new');
      const fixture = buildV1BackupFixture({
        projectId: 'proj-prefs-persist-new',
        moodId: 'new-mood-1',
        photos: [newPhoto],
        prefs: { nickname: '持久失败新昵称', themeColor: 'ocean' },
      });

      const rt0 = loadRuntimeModules();
      harness.onBeforeKvWrite = (key) => {
        if (key === 'prefs') {
          throw new Error('KV_READONLY_FS_SIMULATED');
        }
      };

      const res = rt0.backupService.restore(fixture.payload, fixture.media);
      expect(res).toEqual({ ok: false, error: 'uncertain' });
      expect(rt0.daziRestoreGate.isBlocked()).toBe(true);
      expect(rt0.daziRestoreGate.isUncertain()).toBe(true);

      // 重启并恢复 kv 写入能力，执行 recoverInterruptedRestore() 应幂等回到完整旧状态
      restartRuntime(harness, () => jest.resetModules());
      const rt1 = loadRuntimeModules();
      const rec1 = rt1.backupService.recoverInterruptedRestore();
      expect(rec1).toEqual({ status: 'recovered', outcome: 'rolled_back' });
      expect(rt1.daziRestoreGate.isBlocked()).toBe(false);
      expect(rt1.backupService.hasPendingRecovery()).toBe(false);

      const dbState = inspectDbState(harness);
      const disk = inspectMediaDisk(harness.documentDir);
      expect(dbState.projectIds).toEqual(['proj-prefs-persist-old']);
      expect(dbState.moodPhotoRows.map((r) => r.file_name)).toEqual([oldPhoto.fileName]);
      expect(dbState.daziDatasetId).toBe('ds-prefs-persist');
      expect(rt1.usePrefs.getState().nickname).toBe('持久旧昵称');
      expect(readPersistedPrefs(harness)?.nickname).toBe('持久旧昵称');
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(disk.nestedDirsInMood).toEqual([]);
      expect(disk.moodFiles).toEqual({
        [oldPhoto.fileName]: {
          size: oldPhoto.originalBytes.length,
          sha256: expectedHashesForSpecs([oldPhoto])[oldPhoto.fileName],
        },
        [thumbFileName(oldPhoto.fileName)]: {
          size: oldPhoto.thumbBytes.length,
          sha256: expectedHashesForSpecs([oldPhoto])[thumbFileName(oldPhoto.fileName)],
        },
      });

      restartRuntime(harness, () => jest.resetModules());
      const rt2 = loadRuntimeModules();
      expect(rt2.backupService.recoverInterruptedRestore()).toEqual({ status: 'none' });
      expect(inspectDbState(harness)).toEqual(dbState);
      expect(inspectMediaDisk(harness.documentDir)).toEqual(disk);
    });
  });
});
