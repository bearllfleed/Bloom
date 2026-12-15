import * as fs from 'node:fs';
import * as path from 'node:path';

import { BLOOM_BACKUP_FORMAT_VERSION, encodeBloomBackup, type BackupPayload } from '@/data/backup/format';
import { sha256Hex } from '@/data/backup/sha256';
import { zipStore, type ZipEntry } from '@/data/backup/zipStore';
import { DAZI_DATASET_KEY } from '@/data/dazi/restoreGate';
import { WATER_DATASET_KEY } from '@/data/repositories/healthWaterRepo';
import { thumbFileName } from '@/domain/mood';
import type { Prefs } from '@/stores/prefsStore';

import type { BackupTestHarness } from './expoFsNodeAdapter';

const textEncoder = new TextEncoder();

export interface PhotoFixtureSpec {
  id: string;
  moodId: string;
  fileName: string;
  width: number;
  height: number;
  sortOrder: number;
  originalBytes: Uint8Array;
  thumbBytes: Uint8Array;
}

export function makePhotoBytes(seed: string, length = 256): Uint8Array {
  const out = new Uint8Array(length);
  // JPEG SOI + APP0 标记前缀，随后填充确定性伪随机字节
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe0;
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }
  for (let i = 4; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    out[i] = state & 0xff;
  }
  return out;
}

export function makePhotoFixture(id: string, moodId: string, sortOrder: number, seedTag: string): PhotoFixtureSpec {
  const fileName = `${id}.jpg`;
  return {
    id,
    moodId,
    fileName,
    width: 1200,
    height: 900,
    sortOrder,
    originalBytes: makePhotoBytes(`orig:${seedTag}:${fileName}`, 384),
    thumbBytes: makePhotoBytes(`thumb:${seedTag}:${fileName}`, 128),
  };
}

export function makePrefs(overrides: Partial<Prefs> = {}): Prefs {
  return {
    nickname: '小朵',
    avatarId: 'sage',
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
    ...overrides,
  };
}

export interface SeedWorkspaceOptions {
  datasetId: string;
  waterDatasetId?: string;
  firstUseDate?: string;
  projectId?: string;
  projectName?: string;
  moodId?: string;
  moodDate?: string;
  photos?: readonly PhotoFixtureSpec[];
  createEmptyMoodDir?: boolean;
  prefs?: Partial<Prefs>;
}

/** 直接向真实 SQLite、kv.json 与文档目录写入基线状态，不经由 backupService */
export function seedWorkspaceData(harness: BackupTestHarness, opts: SeedWorkspaceOptions): void {
  const db = harness.db;
  const projectId = opts.projectId ?? 'old-proj-1';
  const projectName = opts.projectName ?? '喝水打卡';
  const moodId = opts.moodId ?? 'old-mood-1';
  const moodDate = opts.moodDate ?? '2026-12-10';
  const now = 1_765_500_000_000;

  db.exec(`
    DELETE FROM mood_photos;
    DELETE FROM mood_projects;
    DELETE FROM moods;
    DELETE FROM checkins;
    DELETE FROM focus_sessions;
    DELETE FROM reminders;
    DELETE FROM project_pauses;
    DELETE FROM project_rules;
    DELETE FROM achievement_unlocks;
    DELETE FROM projects;
    DELETE FROM counters;
    DELETE FROM meta;
  `);

  db.prepare(
    `INSERT INTO projects (
      id, name, icon_id, color_id, options_json, motto, unit, start_date, end_date, duration_preset,
      status, graduated_on, graduation_seen, note_enabled, remind_skip_done, remind_skip_period_met,
      sort_order, previous_project_id, deleted_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    projectId,
    projectName,
    'water',
    'sage',
    '{}',
    '每天八杯水',
    '毫升',
    '2026-12-01',
    null,
    null,
    'active',
    null,
    0,
    1,
    1,
    1,
    1,
    null,
    null,
    now,
    now,
  );

  db.prepare(
    'INSERT INTO project_rules (id, project_id, effective_from, rule_json, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(
    `${projectId}-rule-1`,
    projectId,
    '2026-12-01',
    JSON.stringify({ kind: 'daily', timesPerDay: 1, measure: { mode: 'amount', targetMinor: 2000, precision: 0 } }),
    now,
  );

  db.prepare(
    'INSERT INTO checkins (id, project_id, date, checked_at, value_minor, session_id, note, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(`${projectId}-chk-1`, projectId, moodDate, now, 1200, null, '早起喝水', 'app', now);

  db.prepare('INSERT INTO moods (id, date, face, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    moodId,
    moodDate,
    'happy',
    '旧心情记录',
    now,
    now,
  );

  db.prepare(
    'INSERT INTO mood_projects (mood_id, project_id, project_name_snapshot, sort_order) VALUES (?, ?, ?, ?)',
  ).run(moodId, projectId, projectName, 0);

  db.prepare(
    'INSERT INTO achievement_unlocks (achievement_id, unlocked_at, context_json, seen) VALUES (?, ?, ?, ?)',
  ).run('first_checkin', now, JSON.stringify({ silent: false, presentation: 'popup' }), 1);

  db.prepare('INSERT INTO counters (key, value, updated_at) VALUES (?, ?, ?)').run('backup_exports', 2, now);
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(DAZI_DATASET_KEY, opts.datasetId);
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(
    WATER_DATASET_KEY,
    opts.waterDatasetId ?? 'old-water-ds',
  );
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('first_use_date', opts.firstUseDate ?? '2026-12-01');

  const mediaRoot = path.join(harness.documentDir, 'next-media');
  const moodDir = path.join(mediaRoot, 'mood');
  fs.rmSync(mediaRoot, { recursive: true, force: true });

  const photos = opts.photos ?? [];
  if (photos.length > 0 || opts.createEmptyMoodDir) {
    fs.mkdirSync(moodDir, { recursive: true });
  }
  for (const photo of photos) {
    db.prepare(
      'INSERT INTO mood_photos (id, mood_id, file_name, width, height, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(photo.id, photo.moodId, photo.fileName, photo.width, photo.height, photo.sortOrder);
    fs.writeFileSync(path.join(moodDir, photo.fileName), photo.originalBytes);
    fs.writeFileSync(path.join(moodDir, thumbFileName(photo.fileName)), photo.thumbBytes);
  }

  const prefs = makePrefs(opts.prefs);
  fs.writeFileSync(harness.kvPath, JSON.stringify({ prefs: JSON.stringify(prefs) }, null, 2), 'utf8');
}

export interface BuiltBackupFixture {
  zipBytes: Uint8Array;
  payload: BackupPayload<Prefs>;
  media: { name: string; data: Uint8Array }[];
  expectedPhotoHashes: Record<string, string>;
}

/** 构造 .bloom v1 旧格式备份夹具（含无照片、缺省 options_json/value_minor/focusSessions 等早期字段特征） */
export function buildLegacyV1BloomFixture(options?: {
  projectId?: string;
  projectName?: string;
  forgedDaziDataset?: string;
  prefs?: Partial<Prefs>;
}): BuiltBackupFixture {
  const projectId = options?.projectId ?? 'legacy-proj-1';
  const projectName = options?.projectName ?? '早睡早起';
  const prefs = makePrefs({
    nickname: '旧版v1用户',
    themeColor: 'berry',
    customTheme: '#FF6B6B',
    weekStart: 0,
    dayEndHour: 2,
    backupEveryDays: 14,
    ...options?.prefs,
  });

  // 模拟 schema v1 导出：无 options_json、无 value_minor、无 session_id、无 focusSessions、无 moodProjects、无照片
  const legacyPayload = {
    formatVersion: 1 as const,
    prefs,
    projects: [
      {
        id: projectId,
        name: projectName,
        icon_id: 'moon',
        color_id: 'berry',
        motto: '十一点前睡',
        unit: '次',
        start_date: '2026-11-01',
        end_date: null,
        duration_preset: null,
        status: 'active',
        graduated_on: null,
        graduation_seen: 0,
        note_enabled: 0,
        remind_skip_done: 1,
        remind_skip_period_met: 1,
        sort_order: 1,
        previous_project_id: null,
        deleted_at: null,
        created_at: 1_764_000_000_000,
        updated_at: 1_764_000_000_000,
      },
    ],
    rules: [
      {
        id: `${projectId}-rule-1`,
        project_id: projectId,
        effective_from: '2026-11-01',
        rule_json: JSON.stringify({ kind: 'daily', timesPerDay: 1 }),
        created_at: 1_764_000_000_000,
      },
    ],
    pauses: [
      {
        id: `${projectId}-pause-1`,
        project_id: projectId,
        start_date: '2026-11-10',
        end_date: '2026-11-12',
      },
    ],
    reminders: [
      {
        id: `${projectId}-rem-1`,
        project_id: projectId,
        time: '22:30',
        enabled: 1,
        created_at: 1_764_000_000_000,
      },
    ],
    checkins: [
      {
        id: `${projectId}-chk-1`,
        project_id: projectId,
        date: '2026-11-05',
        checked_at: 1_764_100_000_000,
        note: '旧版打卡',
        source: 'app',
        created_at: 1_764_100_000_000,
      },
    ],
    moods: [
      {
        id: 'legacy-mood-1',
        date: '2026-11-05',
        face: 'calm',
        text: '旧版无照片心情',
        created_at: 1_764_100_000_000,
        updated_at: 1_764_100_000_000,
      },
    ],
    moodPhotos: [],
    achievements: [
      {
        achievement_id: 'legacy_badge',
        unlocked_at: 1_764_100_000_000,
        context_json: null,
        seen: 1,
      },
    ],
    counters: [{ key: 'backup_exports', value: 1, updated_at: 1_764_100_000_000 }],
    meta: [
      { key: 'first_use_date', value: '2026-11-01' },
      ...(options?.forgedDaziDataset ? [{ key: DAZI_DATASET_KEY, value: options.forgedDaziDataset }] : []),
    ],
  } as unknown as BackupPayload<Prefs>;

  const dataBytes = textEncoder.encode(JSON.stringify(legacyPayload));
  const manifest = {
    format: 'bloom-next-backup' as const,
    formatVersion: BLOOM_BACKUP_FORMAT_VERSION,
    schemaVersion: 1,
    appVersion: '0.1.0',
    exportedAt: '2026-11-06T08:00:00+08:00',
    platform: 'ios',
    counts: {
      projects: 1,
      checkins: 1,
      moods: 1,
      photos: 0,
      achievements: 1,
    },
    sha256: sha256Hex(dataBytes),
    mediaSha256: {},
  };

  const zipBytes = zipStore([
    { name: 'manifest.json', data: textEncoder.encode(JSON.stringify(manifest)) },
    { name: 'data.json', data: dataBytes },
  ]);

  return {
    zipBytes,
    payload: legacyPayload,
    media: [],
    expectedPhotoHashes: {},
  };
}

/** 构造标准 .bloom v1 备份夹具（支持有/无照片与自定义偏好/篡改测试） */
export function buildV1BackupFixture(options?: {
  projectId?: string;
  projectName?: string;
  moodId?: string;
  moodDate?: string;
  photos?: readonly PhotoFixtureSpec[];
  forgedDaziDataset?: string;
  prefs?: Partial<Prefs>;
}): BuiltBackupFixture {
  const projectId = options?.projectId ?? 'new-proj-1';
  const projectName = options?.projectName ?? '每日阅读';
  const moodId = options?.moodId ?? 'new-mood-1';
  const moodDate = options?.moodDate ?? '2026-12-12';
  const photos = options?.photos ?? [];
  const now = 1_765_650_000_000;
  const prefs = makePrefs({
    nickname: '新备份用户',
    avatarId: 'peach',
    themeColor: 'ocean',
    customTheme: null,
    weekStart: 0,
    dayEndHour: 1,
    backupEveryDays: 7,
    ...options?.prefs,
  });

  const payload: BackupPayload<Prefs> = {
    formatVersion: BLOOM_BACKUP_FORMAT_VERSION,
    prefs,
    projects: [
      {
        id: projectId,
        name: projectName,
        icon_id: 'book',
        color_id: 'ocean',
        options_json: JSON.stringify({ tag: 'new-backup' }),
        motto: '每天读 20 页',
        unit: '页',
        start_date: '2026-12-05',
        end_date: null,
        duration_preset: null,
        status: 'active',
        graduated_on: null,
        graduation_seen: 0,
        note_enabled: 1,
        remind_skip_done: 1,
        remind_skip_period_met: 0,
        sort_order: 1,
        previous_project_id: null,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
    ],
    rules: [
      {
        id: `${projectId}-rule-1`,
        project_id: projectId,
        effective_from: '2026-12-05',
        rule_json: JSON.stringify({
          kind: 'daily',
          timesPerDay: 1,
          measure: { mode: 'amount', targetMinor: 20, precision: 0 },
        }),
        created_at: now,
      },
    ],
    pauses: [],
    reminders: [],
    focusSessions: [],
    checkins: [
      {
        id: `${projectId}-chk-1`,
        project_id: projectId,
        date: moodDate,
        checked_at: now,
        value_minor: 25,
        session_id: null,
        note: '读完一章',
        source: 'app',
        created_at: now,
      },
    ],
    moods: [
      {
        id: moodId,
        date: moodDate,
        face: 'ecstatic',
        text: photos.length > 0 ? '带照片的新心情' : '纯文字新心情',
        created_at: now,
        updated_at: now,
      },
    ],
    moodProjects: [{ mood_id: moodId, project_id: projectId, project_name_snapshot: projectName, sort_order: 0 }],
    moodPhotos: photos.map((photo) => ({
      id: photo.id,
      mood_id: photo.moodId,
      file_name: photo.fileName,
      width: photo.width,
      height: photo.height,
      sort_order: photo.sortOrder,
    })),
    achievements: [{ achievement_id: 'streak_7', unlocked_at: now, context_json: '{}', seen: 0 }],
    counters: [{ key: 'backup_exports', value: 5, updated_at: now }],
    meta: [
      { key: 'first_use_date', value: '2026-12-05' },
      ...(options?.forgedDaziDataset ? [{ key: DAZI_DATASET_KEY, value: options.forgedDaziDataset }] : []),
    ],
  };

  const mediaEntries: ZipEntry[] = [];
  const expectedPhotoHashes: Record<string, string> = {};
  for (const photo of photos) {
    const origEntry = `media/mood/${photo.fileName}`;
    const thumbEntry = `media/mood/${thumbFileName(photo.fileName)}`;
    mediaEntries.push({ name: origEntry, data: photo.originalBytes });
    mediaEntries.push({ name: thumbEntry, data: photo.thumbBytes });
    expectedPhotoHashes[photo.fileName] = sha256Hex(photo.originalBytes);
    expectedPhotoHashes[thumbFileName(photo.fileName)] = sha256Hex(photo.thumbBytes);
  }

  const { bytes } = encodeBloomBackup(
    payload,
    {
      schemaVersion: 3,
      appVersion: '0.2.0',
      exportedAt: '2026-12-14T09:00:00+08:00',
      platform: 'android',
    },
    mediaEntries,
  );

  return {
    zipBytes: bytes,
    payload,
    media: mediaEntries.map((entry) => ({ name: entry.name, data: entry.data })),
    expectedPhotoHashes,
  };
}

export interface MediaDiskInspection {
  moodDirExists: boolean;
  moodFiles: Record<string, { size: number; sha256: string }>;
  nestedDirsInMood: string[];
  extraDirsInMediaRoot: string[];
}

export function inspectMediaDisk(documentDir: string): MediaDiskInspection {
  const mediaRoot = path.join(documentDir, 'next-media');
  const moodDir = path.join(mediaRoot, 'mood');
  const moodFiles: Record<string, { size: number; sha256: string }> = {};
  const nestedDirsInMood: string[] = [];
  const extraDirsInMediaRoot: string[] = [];

  if (fs.existsSync(mediaRoot)) {
    for (const entry of fs.readdirSync(mediaRoot, { withFileTypes: true })) {
      if (entry.name !== 'mood') {
        extraDirsInMediaRoot.push(entry.name);
      }
    }
  }

  const moodDirExists = fs.existsSync(moodDir) && fs.statSync(moodDir).isDirectory();
  if (moodDirExists) {
    for (const entry of fs.readdirSync(moodDir, { withFileTypes: true })) {
      const full = path.join(moodDir, entry.name);
      if (entry.isDirectory()) {
        nestedDirsInMood.push(entry.name);
      } else if (entry.isFile()) {
        const bytes = new Uint8Array(fs.readFileSync(full));
        moodFiles[entry.name] = { size: bytes.length, sha256: sha256Hex(bytes) };
      }
    }
  }

  return { moodDirExists, moodFiles, nestedDirsInMood, extraDirsInMediaRoot };
}

export interface DbInspection {
  projectIds: string[];
  checkinIds: string[];
  moodIds: string[];
  moodPhotoRows: { id: string; mood_id: string; file_name: string }[];
  daziDatasetId: string | null;
  waterDatasetId: string | null;
  firstUseDate: string | null;
}

export function inspectDbState(harness: BackupTestHarness): DbInspection {
  const projectIds = (harness.db.prepare('SELECT id FROM projects ORDER BY id').all() as { id: string }[]).map(
    (r) => r.id,
  );
  const checkinIds = (harness.db.prepare('SELECT id FROM checkins ORDER BY id').all() as { id: string }[]).map(
    (r) => r.id,
  );
  const moodIds = (harness.db.prepare('SELECT id FROM moods ORDER BY id').all() as { id: string }[]).map((r) => r.id);
  const moodPhotoRows = harness.db
    .prepare('SELECT id, mood_id, file_name FROM mood_photos ORDER BY sort_order, id')
    .all() as { id: string; mood_id: string; file_name: string }[];
  const daziDatasetId =
    (harness.db.prepare('SELECT value FROM meta WHERE key = ?').get(DAZI_DATASET_KEY) as { value: string } | undefined)
      ?.value ?? null;
  const waterDatasetId =
    (harness.db.prepare('SELECT value FROM meta WHERE key = ?').get(WATER_DATASET_KEY) as { value: string } | undefined)
      ?.value ?? null;
  const firstUseDate =
    (harness.db.prepare('SELECT value FROM meta WHERE key = ?').get('first_use_date') as { value: string } | undefined)
      ?.value ?? null;

  return {
    projectIds,
    checkinIds,
    moodIds,
    moodPhotoRows,
    daziDatasetId,
    waterDatasetId,
    firstUseDate,
  };
}

export function readPersistedPrefs(harness: BackupTestHarness): Prefs | null {
  if (!fs.existsSync(harness.kvPath)) return null;
  const kv = JSON.parse(fs.readFileSync(harness.kvPath, 'utf8')) as Record<string, string>;
  const raw = kv.prefs;
  return raw ? (JSON.parse(raw) as Prefs) : null;
}

export function expectedHashesForSpecs(photos: readonly PhotoFixtureSpec[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const photo of photos) {
    map[photo.fileName] = sha256Hex(photo.originalBytes);
    map[thumbFileName(photo.fileName)] = sha256Hex(photo.thumbBytes);
  }
  return map;
}
