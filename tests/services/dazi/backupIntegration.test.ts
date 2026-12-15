import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { unzipStore } from '@/data/backup/zipStore';
import { DAZI_DATASET_KEY, daziRestoreGate } from '@/data/dazi/restoreGate';
import { backupService } from '@/services/backupService';

const mockMainDb = new DatabaseSync(':memory:');
const mockFiles = new Map<string, Uint8Array>();
const mockMoodDirs = {
  mood: null as Map<string, Uint8Array> | null,
  staging: new Map<string, Map<string, Uint8Array>>(),
  previous: new Map<string, Map<string, Uint8Array>>(),
};
let mockRestoreJournal: string | null = null;
const mockRestorePhaseFlags = new Map<string, Set<string>>();
const mockRestoreRollbacks = new Map<string, string>();

jest.mock('@/platform/kv', () => ({
  kv: {
    getString: jest.fn(() => null),
    setString: jest.fn(),
    getJSON: jest.fn(() => null),
    setJSON: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('@/platform/notifications', () => ({
  notifications: { replace: jest.fn(), prepare: jest.fn(), focusEnd: jest.fn(), scheduleIn: jest.fn() },
}));

jest.mock('@/platform/clock', () => ({
  clock: {
    now: () => 1_765_600_000_000,
    systemNow: () => 1_765_600_000_000,
    today: () => '2026-12-13',
    subscribe: () => () => undefined,
  },
}));

jest.mock('@/platform/appInfo', () => ({ appVersion: '0.2.0' }));
jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => globalThis.crypto.getRandomValues(bytes),
}));

jest.mock('expo-sqlite', () => ({ openDatabaseSync: jest.fn(), deleteDatabaseSync: jest.fn() }));

jest.mock('@/data/db/client', () => ({
  getDatabase: () => ({
    execSync: (sql: string) => mockMainDb.exec(sql),
    runSync: (sql: string, params: SQLInputValue[] = []) => mockMainDb.prepare(sql).run(...params),
    getFirstSync: (sql: string, params: SQLInputValue[] = []) => mockMainDb.prepare(sql).get(...params) ?? null,
    getAllSync: (sql: string, params: SQLInputValue[] = []) => mockMainDb.prepare(sql).all(...params),
    withTransactionSync: (task: () => void) => {
      mockMainDb.exec('BEGIN');
      try {
        task();
        mockMainDb.exec('COMMIT');
      } catch (err) {
        mockMainDb.exec('ROLLBACK');
        throw err;
      }
    },
  }),
}));

jest.mock('@/data/db/migrator', () => ({ currentVersion: () => 1 }));

jest.mock('@/platform/files', () => ({
  files: {
    write: (name: string, data: Uint8Array) => {
      mockFiles.set(name, data);
      return { name, uri: `mock://${name}`, size: data.length };
    },
    read: (uri: string) => mockFiles.get(uri.replace('mock://', '')) ?? new Uint8Array(),
    list: () =>
      [...mockFiles.entries()]
        .map(([name, data]) => ({ name, uri: `mock://${name}`, size: data.length }))
        .sort((a, b) => b.name.localeCompare(a.name)),
    remove: (uri: string) => mockFiles.delete(uri.replace('mock://', '')),
    readMoodPhoto: (fileName: string) => mockMoodDirs.mood?.get(fileName) ?? null,
    hasMoodPhotoDir: () => mockMoodDirs.mood !== null,
    listMoodPhotos: () => ({
      files: mockMoodDirs.mood ? [...mockMoodDirs.mood.keys()] : [],
      hasSubdirectories: false,
    }),
    prepareMoodPhotoStaging: jest.fn((restoreId: string) => {
      mockMoodDirs.staging.set(restoreId, new Map());
    }),
    writeMoodPhotoStaging: jest.fn((restoreId: string, fileName: string, bytes: Uint8Array) => {
      const dir = mockMoodDirs.staging.get(restoreId) ?? new Map<string, Uint8Array>();
      dir.set(fileName, bytes);
      mockMoodDirs.staging.set(restoreId, dir);
    }),
    hasMoodPhotoStaging: (restoreId: string) => mockMoodDirs.staging.has(restoreId),
    listMoodPhotoStaging: (restoreId: string) => ({
      files: [...(mockMoodDirs.staging.get(restoreId)?.keys() ?? [])],
      hasSubdirectories: false,
    }),
    readMoodPhotoStaging: (restoreId: string, fileName: string) =>
      mockMoodDirs.staging.get(restoreId)?.get(fileName) ?? null,
    hasMoodPhotoPrevious: (restoreId: string) => mockMoodDirs.previous.has(restoreId),
    swapMoodPhotoStaging: jest.fn((restoreId: string) => {
      const staged = mockMoodDirs.staging.get(restoreId);
      if (!staged) throw new Error(`Missing staging ${restoreId}`);
      if (mockMoodDirs.mood) {
        mockMoodDirs.previous.set(restoreId, mockMoodDirs.mood);
      }
      mockMoodDirs.mood = staged;
      mockMoodDirs.staging.delete(restoreId);
    }),
    restoreMoodPhotoPrevious: jest.fn((restoreId: string, hadOldMoodDir: boolean) => {
      const prev = mockMoodDirs.previous.get(restoreId);
      if (prev) {
        mockMoodDirs.mood = prev;
        mockMoodDirs.previous.delete(restoreId);
      } else if (!hadOldMoodDir) {
        mockMoodDirs.mood = null;
      }
    }),
    removeMoodPhotoPrevious: jest.fn((restoreId: string) => {
      mockMoodDirs.previous.delete(restoreId);
    }),
    removeMoodPhotoDiscard: jest.fn(),
    removeMoodPhotoStaging: jest.fn((restoreId: string) => {
      mockMoodDirs.staging.delete(restoreId);
    }),
    listOrphanRestoreArtifacts: () => ({
      stagingIds: [...mockMoodDirs.staging.keys()],
      previousIds: [...mockMoodDirs.previous.keys()],
      discardIds: [],
    }),
    readRestoreJournal: () => mockRestoreJournal,
    writeRestoreJournal: (json: string) => {
      if (mockRestoreJournal !== null) throw new Error('Journal already exists');
      mockRestoreJournal = json;
    },
    removeRestoreJournal: () => {
      mockRestoreJournal = null;
    },
    writeRestorePhaseMarker: (restoreId: string, phase: string) => {
      const set = mockRestorePhaseFlags.get(restoreId) ?? new Set<string>();
      set.add(phase);
      mockRestorePhaseFlags.set(restoreId, set);
    },
    readRestorePhaseMarkers: (restoreId: string) => [...(mockRestorePhaseFlags.get(restoreId) ?? [])],
    removeRestorePhaseMarkers: (restoreId: string) => {
      mockRestorePhaseFlags.delete(restoreId);
    },
    listRestorePhaseFlagIds: () =>
      [...mockRestorePhaseFlags.entries()].flatMap(([id, set]) => [...set].map((p) => `phase-${id}-${p}.flag`)),
    readRestoreRollback: (restoreId: string) => mockRestoreRollbacks.get(restoreId) ?? null,
    writeRestoreRollback: (restoreId: string, json: string) => {
      mockRestoreRollbacks.set(restoreId, json);
    },
    removeRestoreRollback: (restoreId: string) => {
      mockRestoreRollbacks.delete(restoreId);
    },
    listRestoreRollbackIds: () => [...mockRestoreRollbacks.keys()],
  },
}));

jest.mock('@/services/achievementService', () => ({
  achievementService: { flushPending: jest.fn(), settleSilently: jest.fn(), settleCounters: jest.fn() },
}));

jest.mock('@/services/healthWaterService', () => ({
  pruneWaterSnapshots: jest.fn(),
  waterBinding: () => null,
}));

jest.mock('@/stores/prefsStore', () => ({
  usePrefs: {
    getState: () => ({
      nickname: '',
      avatarId: 'plain',
      onboarded: true,
      calendarMode: 'week',
      appearance: 'system',
      themeColor: 'sage',
      customTheme: null,
      weekStart: 1,
      dayEndHour: 0,
      haptics: true,
      sound: false,
      calendarHome: 'remember',
      eveningSummary: false,
      eveningSummaryTime: '21:30',
      backupEveryDays: 30,
      devReduceMotion: false,
      update: jest.fn(),
    }),
  },
}));

describe('个人备份与搭子数据集隔离及恢复门控', () => {
  beforeAll(() => {
    mockMainDb.exec(`
      CREATE TABLE projects (id TEXT, name TEXT, icon_id TEXT, color_id TEXT, options_json TEXT, motto TEXT, unit TEXT, start_date TEXT, end_date TEXT, duration_preset TEXT, status TEXT, graduated_on TEXT, graduation_seen INTEGER, note_enabled INTEGER, remind_skip_done INTEGER, remind_skip_period_met INTEGER, sort_order INTEGER, previous_project_id TEXT, deleted_at INTEGER, created_at INTEGER, updated_at INTEGER);
      CREATE TABLE project_rules (id TEXT, project_id TEXT, effective_from TEXT, rule_json TEXT, created_at INTEGER);
      CREATE TABLE project_pauses (id TEXT, project_id TEXT, start_date TEXT, end_date TEXT);
      CREATE TABLE reminders (id TEXT, project_id TEXT, time TEXT, enabled INTEGER, created_at INTEGER);
      CREATE TABLE focus_sessions (id TEXT, project_id TEXT, active INTEGER, state_json TEXT);
      CREATE TABLE checkins (id TEXT, project_id TEXT, date TEXT, checked_at INTEGER, value_minor INTEGER, session_id TEXT, note TEXT, source TEXT, created_at INTEGER);
      CREATE TABLE moods (id TEXT, date TEXT, face TEXT, text TEXT, created_at INTEGER, updated_at INTEGER);
      CREATE TABLE mood_projects (mood_id TEXT, project_id TEXT, project_name_snapshot TEXT, sort_order INTEGER);
      CREATE TABLE mood_photos (id TEXT, mood_id TEXT, file_name TEXT, width INTEGER, height INTEGER, sort_order INTEGER);
      CREATE TABLE achievement_unlocks (achievement_id TEXT, unlocked_at INTEGER, context_json TEXT, seen INTEGER);
      CREATE TABLE counters (key TEXT, value TEXT, updated_at INTEGER);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    `);
  });

  beforeEach(() => {
    mockMainDb.exec('DELETE FROM meta; DELETE FROM projects; DELETE FROM checkins;');
    mockFiles.clear();
    mockMoodDirs.mood = null;
    mockMoodDirs.staging.clear();
    mockMoodDirs.previous.clear();
    mockRestoreJournal = null;
    mockRestorePhaseFlags.clear();
    mockRestoreRollbacks.clear();
    daziRestoreGate.clearUncertain();
  });

  afterAll(() => {
    mockMainDb.close();
  });

  it('导出 .bloom 排除 private_dazi_dataset；恢复前触发阻断并在成功后轮换数据集标识', () => {
    const oldDatasetId = 'old-dazi-ds-123';
    mockMainDb.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(DAZI_DATASET_KEY, oldDatasetId);
    mockMainDb.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('first_use_date', '2026-12-01');

    const exported = backupService.exportFile();
    const rawZip = mockFiles.get(exported.name)!;
    const unzipped = unzipStore(rawZip)!;
    const dataJson = new TextDecoder().decode(unzipped.get('data.json')!);
    expect(dataJson).not.toContain(DAZI_DATASET_KEY);
    expect(dataJson).not.toContain(oldDatasetId);
    expect(dataJson).toContain('first_use_date');

    const eventsOrder: string[] = [];
    const unsub = daziRestoreGate.register({
      onBegin: () => {
        expect(daziRestoreGate.isBlocked()).toBe(true);
        eventsOrder.push('begin');
      },
      onEnd: (replaced) => {
        expect(daziRestoreGate.isBlocked()).toBe(false);
        eventsOrder.push(`end:${String(replaced)}`);
      },
    });

    const parsed = JSON.parse(dataJson);
    // 即使有人试图在导入 payload 中塞入伪造的 DAZI_DATASET_KEY，也必须被替换成新值
    parsed.meta.push({ key: DAZI_DATASET_KEY, value: oldDatasetId });

    const res = backupService.restore(parsed, []);
    unsub();

    expect(res).toEqual({ ok: true });
    expect(eventsOrder).toEqual(['begin', 'end:true']);

    const newRow = mockMainDb.prepare('SELECT value FROM meta WHERE key = ?').get(DAZI_DATASET_KEY) as {
      value: string;
    };
    expect(newRow.value).toBeTruthy();
    expect(newRow.value).not.toBe(oldDatasetId);
  });
});
