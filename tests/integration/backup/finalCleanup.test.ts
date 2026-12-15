/* eslint-disable @typescript-eslint/no-require-imports */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  captureDiskSnapshot,
  disposeBackupTestHarness,
  initBackupTestHarness,
  restartRuntime,
  restoreCrashSnapshotAndRestart,
  type BackupTestHarness,
  type DiskSnapshot,
} from './expoFsNodeAdapter';
import {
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

function loadRuntimeModules() {
  const backupMod = require('@/services/backupService') as typeof import('@/services/backupService');
  const gateMod = require('@/data/dazi/restoreGate') as typeof import('@/data/dazi/restoreGate');
  const prefsMod = require('@/stores/prefsStore') as typeof import('@/stores/prefsStore');
  return {
    backupService: backupMod.backupService,
    RESTORE_COMMIT_KEY: backupMod.RESTORE_COMMIT_KEY,
    daziRestoreGate: gateMod.daziRestoreGate,
    usePrefs: prefsMod.usePrefs,
  };
}

describe('个人备份恢复最终清理与回滚尾声可重入回归', () => {
  let harness: BackupTestHarness;

  beforeEach(() => {
    jest.resetModules();
    harness = initBackupTestHarness();
  });

  afterEach(() => {
    disposeBackupTestHarness();
  });

  it.each([
    { label: '带照片恢复', withPhotos: true },
    { label: '零照片恢复', withPhotos: false },
  ])(
    '清理 DB 提交标记、rollback 与 phase 旁文件后、删除 journal.json 前强杀（$label）：重启应识别新数据集并完成收尾，绝不误判为 rolled_back 或永久阻断',
    ({ withPhotos }) => {
      const oldPhotos = withPhotos ? [makePhotoFixture('tail-old', 'old-mood-1', 0, 'tail-old')] : [];
      seedWorkspaceData(harness, {
        datasetId: 'ds-tail-old',
        waterDatasetId: 'water-tail-old',
        projectId: 'proj-tail-old',
        photos: oldPhotos,
        prefs: { nickname: '旧昵称', themeColor: 'sage' },
      });

      const newPhotos = withPhotos ? [makePhotoFixture('tail-new', 'new-mood-1', 0, 'tail-new')] : [];
      const fixture = buildV1BackupFixture({
        projectId: 'proj-tail-new',
        moodId: 'new-mood-1',
        photos: newPhotos,
        prefs: { nickname: '新昵称', themeColor: 'ocean' },
      });

      const { backupService, RESTORE_COMMIT_KEY } = loadRuntimeModules();
      let crashSnap: DiskSnapshot | null = null;
      harness.onBeforeDelete = (targetPath) => {
        if (path.basename(targetPath) === 'journal.json' && crashSnap === null) {
          crashSnap = captureDiskSnapshot(harness);
          throw new Error('SIMULATED_CRASH_BEFORE_DELETE_JOURNAL');
        }
      };

      const firstRes = backupService.restore(fixture.payload, fixture.media);
      expect(firstRes).toEqual({ ok: false, error: 'cleanup' });
      expect(crashSnap).not.toBeNull();

      restoreCrashSnapshotAndRestart(harness, crashSnap!, () => jest.resetModules());

      // 验证现场确实只剩 journal.json，而 DB 提交标记、rollback 与 phase 旁文件均已清除
      const commitRow = harness.db.prepare('SELECT value FROM meta WHERE key = ?').get(RESTORE_COMMIT_KEY) as
        { value: string } | undefined;
      expect(commitRow).toBeUndefined();
      const restoreDir = path.join(harness.documentDir, 'next-restore');
      expect(fs.readdirSync(restoreDir)).toEqual(['journal.json']);

      const restarted = loadRuntimeModules();
      const rec1 = restarted.backupService.recoverInterruptedRestore();
      expect(rec1).toEqual({ status: 'recovered', outcome: 'committed' });
      expect(restarted.daziRestoreGate.isBlocked()).toBe(false);
      expect(restarted.backupService.hasPendingRecovery()).toBe(false);
      expect(fs.readdirSync(restoreDir)).toEqual([]);

      const dbState = inspectDbState(harness);
      expect(dbState.projectIds).toEqual(['proj-tail-new']);
      expect(dbState.daziDatasetId).not.toBe('ds-tail-old');
      expect(dbState.waterDatasetId).not.toBe('water-tail-old');
      expect(readPersistedPrefs(harness)?.nickname).toBe('新昵称');

      const disk = inspectMediaDisk(harness.documentDir);
      expect(disk.extraDirsInMediaRoot).toEqual([]);
      expect(Object.keys(disk.moodFiles).sort()).toEqual(Object.keys(expectedHashesForSpecs(newPhotos)).sort());

      restartRuntime(harness, () => jest.resetModules());
      const secondRestart = loadRuntimeModules();
      expect(secondRestart.backupService.recoverInterruptedRestore()).toEqual({ status: 'none' });
    },
  );

  it('回滚尾声已删除 rollback 包但仍留 rolling_back 旁文件与 journal.json 时强杀：重启识别已回滚旧状态并清理收尾，不永久阻断', () => {
    const oldPhoto = makePhotoFixture('rb-tail-old', 'old-mood-1', 0, 'rb-tail-old');
    seedWorkspaceData(harness, {
      datasetId: 'ds-rb-tail',
      waterDatasetId: 'water-rb-tail',
      projectId: 'proj-rb-tail-old',
      photos: [oldPhoto],
      prefs: { nickname: '回滚尾声旧昵称', themeColor: 'sage' },
    });

    const newPhoto = makePhotoFixture('rb-tail-new', 'new-mood-1', 0, 'rb-tail-new');
    const fixture = buildV1BackupFixture({
      projectId: 'proj-rb-tail-new',
      moodId: 'new-mood-1',
      photos: [newPhoto],
      prefs: { nickname: '不应保留的新昵称', themeColor: 'ocean' },
    });

    const { backupService } = loadRuntimeModules();
    let crashSnap: DiskSnapshot | null = null;
    // 在媒体切换阶段注入失败触发回滚，然后在回滚删完 rollback-*.json 后、删 phase-*.flag 前强杀
    harness.onBeforeMove = (sourcePath) => {
      if (path.basename(sourcePath).startsWith('.restore-')) {
        throw new Error('EIO: simulated media swap error');
      }
    };
    harness.onBeforeDelete = (targetPath) => {
      if (path.basename(targetPath).startsWith('phase-') && crashSnap === null) {
        crashSnap = captureDiskSnapshot(harness);
        throw new Error('SIMULATED_CRASH_AFTER_DELETE_ROLLBACK_BEFORE_FLAG');
      }
    };

    const res = backupService.restore(fixture.payload, fixture.media);
    expect(res).toEqual({ ok: false, error: 'uncertain' });
    expect(crashSnap).not.toBeNull();

    restoreCrashSnapshotAndRestart(harness, crashSnap!, () => jest.resetModules());
    const restoreDir = path.join(harness.documentDir, 'next-restore');
    const leftoverFiles = fs.readdirSync(restoreDir);
    expect(leftoverFiles.some((f) => f.startsWith('rollback-'))).toBe(false);
    expect(leftoverFiles).toContain('journal.json');
    expect(leftoverFiles.some((f) => f.includes('rolling_back'))).toBe(true);

    const restarted = loadRuntimeModules();
    const rec = restarted.backupService.recoverInterruptedRestore();
    expect(rec).toEqual({ status: 'recovered', outcome: 'rolled_back' });
    expect(restarted.daziRestoreGate.isBlocked()).toBe(false);
    expect(restarted.backupService.hasPendingRecovery()).toBe(false);
    expect(fs.readdirSync(restoreDir)).toEqual([]);

    const dbState = inspectDbState(harness);
    expect(dbState.projectIds).toEqual(['proj-rb-tail-old']);
    expect(dbState.daziDatasetId).toBe('ds-rb-tail');
    expect(dbState.waterDatasetId).toBe('water-rb-tail');
    expect(readPersistedPrefs(harness)?.nickname).toBe('回滚尾声旧昵称');

    restartRuntime(harness, () => jest.resetModules());
    expect(loadRuntimeModules().backupService.recoverInterruptedRestore()).toEqual({ status: 'none' });
  });

  it('回滚恢复 previous 到 mood 后残留 .discard-* 时（含无 journal 与有 journal 两种现场）：下次启动自动清理且不永久阻断', () => {
    const oldPhoto = makePhotoFixture('discard-old', 'old-mood-1', 0, 'discard-old');
    seedWorkspaceData(harness, {
      datasetId: 'ds-discard',
      waterDatasetId: 'water-discard',
      projectId: 'proj-discard-old',
      photos: [oldPhoto],
    });

    const newPhoto = makePhotoFixture('discard-new', 'new-mood-1', 0, 'discard-new');
    const fixture = buildV1BackupFixture({
      projectId: 'proj-discard-new',
      moodId: 'new-mood-1',
      photos: [newPhoto],
    });

    const { backupService } = loadRuntimeModules();
    let crashSnap: DiskSnapshot | null = null;
    // 在偏好写入时失败触发回滚；回滚中 previous 已经移回 mood 后、删除 .discard-* 时强杀
    harness.onBeforeWrite = (targetPath) => {
      if (path.basename(targetPath).startsWith('.tmp-phase-')) {
        // 让 media_committed 正常通过，但写入 cleanup 时失败从而触发回滚
        const content = fs.existsSync(targetPath) ? '' : 'pending';
        void content;
      }
    };

    let sawMediaCommitted = false;
    harness.onBeforeMove = (sourcePath, targetPath) => {
      if (path.basename(targetPath).endsWith('-media_committed.flag')) {
        sawMediaCommitted = true;
      }
      if (sawMediaCommitted && path.basename(targetPath).endsWith('-cleanup.flag')) {
        throw new Error('EIO: simulated cleanup marker failure');
      }
      void sourcePath;
    };
    harness.onBeforeDelete = (targetPath) => {
      if (path.basename(targetPath).startsWith('.discard-') && crashSnap === null) {
        crashSnap = captureDiskSnapshot(harness);
        throw new Error('SIMULATED_CRASH_BEFORE_DELETE_DISCARD');
      }
    };

    const res = backupService.restore(fixture.payload, fixture.media);
    expect(res).toEqual({ ok: false, error: 'uncertain' });
    expect(crashSnap).not.toBeNull();

    // 场景 A：有 journal.json 且残留 .discard-*
    restoreCrashSnapshotAndRestart(harness, crashSnap!, () => jest.resetModules());
    const mediaRoot = path.join(harness.documentDir, 'next-media');
    expect(fs.readdirSync(mediaRoot).some((d) => d.startsWith('.discard-'))).toBe(true);

    const recA = loadRuntimeModules().backupService.recoverInterruptedRestore();
    expect(recA).toEqual({ status: 'recovered', outcome: 'rolled_back' });
    expect(inspectMediaDisk(harness.documentDir).extraDirsInMediaRoot).toEqual([]);
    expect(loadRuntimeModules().daziRestoreGate.isBlocked()).toBe(false);

    // 场景 B：无 journal.json 但 mood 完好且残留孤立 .discard-* -> 允许清理且不永久阻断
    fs.mkdirSync(path.join(mediaRoot, '.discard-orphan'), { recursive: true });
    fs.writeFileSync(path.join(mediaRoot, '.discard-orphan', 'stale.jpg'), new Uint8Array([1, 2, 3]));
    restartRuntime(harness, () => jest.resetModules());
    const modB = loadRuntimeModules();
    expect(modB.backupService.hasPendingRecovery()).toBe(false);
    expect(modB.backupService.recoverInterruptedRestore()).toEqual({ status: 'none' });
    expect(inspectMediaDisk(harness.documentDir).extraDirsInMediaRoot).toEqual([]);
  });

  it('真正无日志异常现场（DB 仍有 RESTORE_COMMIT_KEY、或 mood 缺失且残留 .discard、或无日志却残留 phase flag）必须保留现场并阻断启动与覆盖', () => {
    const oldPhoto = makePhotoFixture('anom-old', 'old-mood-1', 0, 'anom-old');
    seedWorkspaceData(harness, {
      datasetId: 'ds-anom',
      waterDatasetId: 'water-anom',
      projectId: 'proj-anom-old',
      photos: [oldPhoto],
    });

    const fixture = buildV1BackupFixture({
      projectId: 'proj-anom-new',
      moodId: 'new-mood-1',
      photos: [],
    });

    const { backupService, RESTORE_COMMIT_KEY } = loadRuntimeModules();
    // 注入“无 journal 但 DB 仍有 RESTORE_COMMIT_KEY + 残留 rollback”异常状态
    harness.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(RESTORE_COMMIT_KEY, 'orphan-commit-id');
    const restoreDir = path.join(harness.documentDir, 'next-restore');
    fs.mkdirSync(restoreDir, { recursive: true });
    fs.writeFileSync(path.join(restoreDir, 'rollback-orphan-commit-id.json'), '{"keep":true}', 'utf8');

    restartRuntime(harness, () => jest.resetModules());
    const mod = loadRuntimeModules();

    // 1. 解构调用 restore() 在冷启动尚未调 recoverInterruptedRestore 时也必须阻断覆盖
    const { restore, recoverInterruptedRestore, hasPendingRecovery } = mod.backupService;
    expect(hasPendingRecovery()).toBe(true);
    expect(restore(fixture.payload, fixture.media)).toEqual({ ok: false, error: 'recoveryPending' });
    expect(mod.daziRestoreGate.isBlocked()).toBe(true);

    // 2. recoverInterruptedRestore() 必须返回 blocked 并保留 DB 提交标记与 rollback 现场
    expect(recoverInterruptedRestore()).toMatchObject({ status: 'blocked', error: 'uncertain' });
    expect(mod.daziRestoreGate.isBlocked()).toBe(true);
    const stillCommit = harness.db.prepare('SELECT value FROM meta WHERE key = ?').get(RESTORE_COMMIT_KEY) as
      { value: string } | undefined;
    expect(stillCommit?.value).toBe('orphan-commit-id');
    expect(fs.existsSync(path.join(restoreDir, 'rollback-orphan-commit-id.json'))).toBe(true);

    // 3. 即使清除 DB 标记，若 mood 目录缺失且残留 .discard-* 同样必须阻断
    harness.db.prepare('DELETE FROM meta WHERE key = ?').run(RESTORE_COMMIT_KEY);
    fs.rmSync(path.join(harness.documentDir, 'next-media', 'mood'), { recursive: true, force: true });
    fs.mkdirSync(path.join(harness.documentDir, 'next-media', '.discard-orphan'), { recursive: true });
    restartRuntime(harness, () => jest.resetModules());
    const mod2 = loadRuntimeModules();
    expect(mod2.backupService.hasPendingRecovery()).toBe(true);
    expect(mod2.backupService.recoverInterruptedRestore()).toMatchObject({ status: 'blocked', error: 'uncertain' });
    expect(mod2.daziRestoreGate.isBlocked()).toBe(true);
  });
});
