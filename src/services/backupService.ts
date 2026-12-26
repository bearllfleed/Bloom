/**
 * 备份与恢复（技术方案第 12 节；换机与恢复 M0）。
 * .bloom 是不压缩的 zip：manifest.json + data.json + media/mood 原图与缩略图。
 * 恢复采用双阶段提交 + 持久化恢复日志：先写新照片暂存并校验哈希、写入回滚快照与阶段标记，
 * 再在 SQLite 事务内原子换库并写入提交标记，随后切换媒体目录、更新偏好并校验一致性，最后清理旧文件。
 * 中途失败自动回滚或由 recoverInterruptedRestore() 在启动/重连前幂等收尾。
 */
import { Platform } from 'react-native';

import { BLOOM_BACKUP_FORMAT_VERSION, encodeBloomBackup, type BackupPayload } from '@/data/backup';
import { isSafeMoodFileName, mediaHashes, moodMediaEntries, verifyMoodMedia } from '@/data/backup/media';
import { sha256Hex } from '@/data/backup/sha256';
import { unzipStore, zipStore } from '@/data/backup/zipStore';
import { DAZI_DATASET_KEY, daziRestoreGate } from '@/data/dazi/restoreGate';
import { getDatabase } from '@/data/db/client';
import { currentVersion } from '@/data/db/migrator';
import { achievementRepo } from '@/data/repositories/achievementRepo';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { WATER_DATASET_KEY } from '@/data/repositories/healthWaterRepo';
import { metaRepo } from '@/data/repositories/metaRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import { diffDays, localDateFromTimestamp, weekdayLabel } from '@/domain/date';
import { thumbFileName } from '@/domain/mood';
import { describeRule } from '@/domain/project';
import { ruleOn } from '@/domain/rule';
import { completionRateOf, totalCompletedOf } from '@/domain/stats';
import type { FrequencyRule, ProjectStatus } from '@/domain/types';
import { translate } from '@/i18n/core';
import { isLanguagePreference } from '@/i18n/locale';
import { appVersion } from '@/platform/appInfo';
import { clock } from '@/platform/clock';
import { files, type DirectoryEntries, type StoredFile } from '@/platform/files';
import { createLogger } from '@/platform/logger';
import { usePrefs, type Prefs } from '@/stores/prefsStore';
import { newId } from '@/utils/id';

import { achievementService } from './achievementService';
import { events } from './events';
import { pruneWaterSnapshots } from './healthWaterService';
import { resetProjectData } from './projectData';

const log = createLogger('backup');
const LAST_BACKUP = 'last_backup_at';
export const RESTORE_COMMIT_KEY = 'private_restore_commit_id';

export type BackupError =
  'notBackup' | 'corrupt' | 'tooNew' | 'space' | 'io' | 'cleanup' | 'uncertain' | 'recoveryPending';

export interface BackupPreview {
  exportedAt: string;
  platform: string;
  projects: number;
  checkins: number;
  moods: number;
  photos: number;
  achievements: number;
}

type Payload = BackupPayload<Prefs>;

export interface ParsedBackup {
  preview: BackupPreview;
  payload: Payload;
  /** 仅 ZIP 内的照片，导入成功前不会写入文档目录 */
  media: { name: string; data: Uint8Array }[];
}

export type RecoverInterruptedResult =
  | { status: 'none' }
  | { status: 'recovered'; outcome: 'committed' | 'rolled_back' }
  | { status: 'blocked'; error: BackupError; message: string };

type RestorePhase = 'prepared' | 'media_committed' | 'cleanup' | 'rolling_back' | 'aborted_uncertain';

interface RestoreJournal {
  version: 1;
  restoreId: string;
  phase: RestorePhase;
  createdAt: number;
  oldPrefs: Prefs;
  oldWaterDataset: string | null;
  oldDaziDataset: string | null;
  newPrefs: Prefs;
  expectedPhotoFiles: string[];
  newMediaHashes: Record<string, string>;
  hadOldMoodDir: boolean;
  oldPhotoFiles: string[];
  oldMediaHashes: Record<string, string>;
  newWaterDataset: string;
  newDaziDataset: string;
}

interface RestoreRollbackBundle {
  version: 1;
  restoreId: string;
  oldPayload: Payload;
  oldPrefs: Prefs;
  oldWaterDataset: string | null;
  oldDaziDataset: string | null;
  hadOldMoodDir: boolean;
  oldPhotoFiles: string[];
  oldMediaHashes: Record<string, string>;
}

const PREFS_DEFAULTS: Prefs = {
  nickname: '',
  avatarId: 'plain',
  onboarded: false,
  calendarMode: 'week',
  appearance: 'system',
  language: 'system',
  themeColor: 'sage',
  checkinEffect: 'classic',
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
};

const text = new TextEncoder();
const decoder = new TextDecoder();

function stamp(ms: number): string {
  const date = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function isoLocal(ms: number): string {
  const date = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}${sign}${p(Math.floor(abs / 60))}:${p(abs % 60)}`;
}

function uniqueBackupName(prefix: string, ms: number): string {
  const base = `${prefix}${stamp(ms)}`;
  const existing = new Set(files.list().map((file) => file.name));
  const first = `${base}.bloom`;
  if (!existing.has(first)) return first;
  for (let seq = 1; seq < 1000; seq += 1) {
    const candidate = `${base}_${String(seq).padStart(3, '0')}.bloom`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${base}_${newId()}.bloom`;
}

function normalizePrefs(raw: Partial<Prefs> | undefined): Prefs {
  const source = raw ?? {};
  return {
    nickname: typeof source.nickname === 'string' ? source.nickname : PREFS_DEFAULTS.nickname,
    avatarId: typeof source.avatarId === 'string' ? source.avatarId : PREFS_DEFAULTS.avatarId,
    onboarded: typeof source.onboarded === 'boolean' ? source.onboarded : PREFS_DEFAULTS.onboarded,
    calendarMode:
      source.calendarMode === 'month' || source.calendarMode === 'week'
        ? source.calendarMode
        : PREFS_DEFAULTS.calendarMode,
    appearance:
      source.appearance === 'system' || source.appearance === 'light' || source.appearance === 'dark'
        ? source.appearance
        : PREFS_DEFAULTS.appearance,
    language: isLanguagePreference(source.language) ? source.language : PREFS_DEFAULTS.language,
    themeColor: typeof source.themeColor === 'string' ? source.themeColor : PREFS_DEFAULTS.themeColor,
    checkinEffect:
      source.checkinEffect === 'off' || source.checkinEffect === 'blossom' || source.checkinEffect === 'leaves'
        ? source.checkinEffect
        : 'classic',
    customTheme: source.customTheme ?? null,
    weekStart: typeof source.weekStart === 'number' ? source.weekStart : PREFS_DEFAULTS.weekStart,
    dayEndHour:
      source.dayEndHour === 0 ||
      source.dayEndHour === 1 ||
      source.dayEndHour === 2 ||
      source.dayEndHour === 3 ||
      source.dayEndHour === 4
        ? source.dayEndHour
        : PREFS_DEFAULTS.dayEndHour,
    haptics: typeof source.haptics === 'boolean' ? source.haptics : PREFS_DEFAULTS.haptics,
    sound: typeof source.sound === 'boolean' ? source.sound : PREFS_DEFAULTS.sound,
    calendarHome:
      source.calendarHome === 'remember' || source.calendarHome === 'month' || source.calendarHome === 'week'
        ? source.calendarHome
        : PREFS_DEFAULTS.calendarHome,
    eveningSummary: typeof source.eveningSummary === 'boolean' ? source.eveningSummary : PREFS_DEFAULTS.eveningSummary,
    eveningSummaryTime:
      typeof source.eveningSummaryTime === 'string' ? source.eveningSummaryTime : PREFS_DEFAULTS.eveningSummaryTime,
    backupEveryDays:
      source.backupEveryDays === 0 ||
      source.backupEveryDays === 7 ||
      source.backupEveryDays === 14 ||
      source.backupEveryDays === 30
        ? source.backupEveryDays
        : PREFS_DEFAULTS.backupEveryDays,
    devReduceMotion:
      typeof source.devReduceMotion === 'boolean' ? source.devReduceMotion : PREFS_DEFAULTS.devReduceMotion,
  };
}

function snapshotCurrentPrefs(): Prefs {
  const { update: _update, ...prefs } = usePrefs.getState();
  return normalizePrefs(prefs);
}

function applyNormalizedPrefs(prefs: Prefs): void {
  usePrefs.getState().update(normalizePrefs(prefs));
}

function rows(sql: string): Record<string, unknown>[] {
  return getDatabase().getAllSync<Record<string, unknown>>(sql);
}

function isInternalMetaKey(key: unknown): boolean {
  return (
    key === 'private_widget_dataset' ||
    key === WATER_DATASET_KEY ||
    key === DAZI_DATASET_KEY ||
    key === RESTORE_COMMIT_KEY
  );
}

function buildPayload(): Payload {
  if (getDatabase().getFirstSync('SELECT id FROM focus_sessions WHERE active=1')) {
    throw Error(translate('backup.focusActiveExportError', { ns: 'settings' }));
  }
  achievementService.flushPending();
  const prefs = snapshotCurrentPrefs();
  return {
    formatVersion: BLOOM_BACKUP_FORMAT_VERSION,
    prefs,
    projects: rows('SELECT * FROM projects'),
    rules: rows('SELECT * FROM project_rules'),
    pauses: rows('SELECT * FROM project_pauses'),
    reminders: rows('SELECT * FROM reminders'),
    focusSessions: rows('SELECT * FROM focus_sessions WHERE active=0'),
    checkins: rows('SELECT * FROM checkins'),
    moods: rows('SELECT * FROM moods'),
    moodProjects: rows('SELECT * FROM mood_projects'),
    moodPhotos: rows('SELECT * FROM mood_photos'),
    achievements: rows('SELECT * FROM achievement_unlocks'),
    counters: rows('SELECT * FROM counters'),
    meta: rows('SELECT * FROM meta').filter((row) => !isInternalMetaKey(row.key)),
  };
}

function pack(payload: Payload, prefix: string): StoredFile {
  const media = moodMediaEntries(payload.moodPhotos ?? [], files.readMoodPhoto);
  const now = clock.now();
  const { bytes } = encodeBloomBackup(
    payload,
    {
      schemaVersion: currentVersion(getDatabase()),
      appVersion,
      exportedAt: isoLocal(now),
      platform: Platform.OS,
    },
    media,
  );
  const name = uniqueBackupName(prefix, now);
  return files.write(name, bytes);
}

function isSpaceError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /space|ENOSPC|quota|disk full|SQLITE_FULL/i.test(message);
}

function isCorruptError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /SQLITE_CORRUPT|SQLITE_CONSTRAINT|SQLITE_FORMAT|SQLITE_NOTADB|corrupt|malformed/i.test(message);
}

function asParseError(error: unknown): BackupError {
  return isSpaceError(error) ? 'space' : 'corrupt';
}

function asRestoreError(error: unknown, fallback: BackupError = 'io'): BackupError {
  if (isSpaceError(error)) return 'space';
  if (isCorruptError(error)) return 'corrupt';
  return fallback;
}

export function parseBackup(uri: string): { ok: true; parsed: ParsedBackup } | { ok: false; error: BackupError } {
  try {
    const unzipped = unzipStore(files.read(uri));
    if (!unzipped) return { ok: false, error: 'notBackup' };
    const manifestBytes = unzipped.get('manifest.json');
    const dataBytes = unzipped.get('data.json');
    if (!manifestBytes || !dataBytes) return { ok: false, error: 'notBackup' };
    const manifest = JSON.parse(decoder.decode(manifestBytes)) as {
      format?: string;
      formatVersion?: number;
      exportedAt?: string;
      platform?: string;
      counts?: { projects?: number; checkins?: number; moods?: number; photos?: number; achievements?: number };
      sha256?: string;
      mediaSha256?: Record<string, string>;
    };
    if (manifest.format !== 'bloom-next-backup') return { ok: false, error: 'notBackup' };
    if ((manifest.formatVersion ?? 0) > BLOOM_BACKUP_FORMAT_VERSION) return { ok: false, error: 'tooNew' };
    if (manifest.sha256 !== sha256Hex(dataBytes)) return { ok: false, error: 'corrupt' };
    const payload = JSON.parse(decoder.decode(dataBytes)) as Payload;
    if (!payload || payload.formatVersion !== BLOOM_BACKUP_FORMAT_VERSION || !Array.isArray(payload.projects))
      return { ok: false, error: 'corrupt' };
    const media = [...unzipped.entries()]
      .filter(([name]) => name.startsWith('media/mood/'))
      .map(([name, data]) => ({ name, data }));
    const mediaError = verifyMoodMedia(payload.moodPhotos ?? [], media, manifest.mediaSha256 ?? {});
    if (mediaError) {
      log.warn('备份照片校验失败', mediaError);
      return { ok: false, error: 'corrupt' };
    }
    return {
      ok: true,
      parsed: {
        payload,
        media,
        preview: {
          exportedAt: manifest.exportedAt ?? '',
          platform: manifest.platform ?? '',
          projects: manifest.counts?.projects ?? payload.projects.filter((row) => row.deleted_at == null).length,
          checkins: manifest.counts?.checkins ?? payload.checkins?.length ?? 0,
          moods: manifest.counts?.moods ?? payload.moods?.length ?? 0,
          photos: manifest.counts?.photos ?? payload.moodPhotos?.length ?? 0,
          achievements: manifest.counts?.achievements ?? payload.achievements?.length ?? 0,
        },
      },
    };
  } catch (error) {
    return { ok: false, error: asParseError(error) };
  }
}

function insert(table: string, columns: readonly string[], items: readonly Record<string, unknown>[]): void {
  if (items.length === 0) return;
  const prefix = `INSERT INTO ${table} (${columns.join(', ')}) VALUES `;
  const tuple = `(${columns.map(() => '?').join(', ')})`;
  const db = getDatabase();
  // Keep each statement below SQLite's legacy 999-parameter limit.
  const batchSize = Math.floor(900 / columns.length);
  for (let offset = 0; offset < items.length; offset += batchSize) {
    const batch = items.slice(offset, offset + batchSize);
    db.runSync(
      prefix + Array(batch.length).fill(tuple).join(', '),
      batch.flatMap((item) =>
        columns.map(
          (column) =>
            (item[column] === undefined
              ? column === 'options_json'
                ? '{}'
                : column === 'value_minor'
                  ? 1
                  : null
              : item[column]) as never,
        ),
      ),
    );
  }
}

const PROJECT_COLUMNS = [
  'id',
  'name',
  'icon_id',
  'color_id',
  'options_json',
  'motto',
  'unit',
  'start_date',
  'end_date',
  'duration_preset',
  'status',
  'graduated_on',
  'graduation_seen',
  'note_enabled',
  'remind_skip_done',
  'remind_skip_period_met',
  'sort_order',
  'previous_project_id',
  'deleted_at',
  'created_at',
  'updated_at',
] as const;

interface ReplaceOptions {
  waterDataset: string | null;
  daziDataset: string | null;
  commitRestoreId?: string;
}

function replaceAll(payload: Payload, options: ReplaceOptions): void {
  const db = getDatabase();
  db.withTransactionSync(() => {
    db.execSync(`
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
    insert('projects', PROJECT_COLUMNS, payload.projects ?? []);
    insert('project_rules', ['id', 'project_id', 'effective_from', 'rule_json', 'created_at'], payload.rules ?? []);
    insert('project_pauses', ['id', 'project_id', 'start_date', 'end_date'], payload.pauses ?? []);
    insert('reminders', ['id', 'project_id', 'time', 'enabled', 'created_at'], payload.reminders ?? []);
    insert('focus_sessions', ['id', 'project_id', 'active', 'state_json'], payload.focusSessions ?? []);
    insert(
      'checkins',
      ['id', 'project_id', 'date', 'checked_at', 'value_minor', 'session_id', 'note', 'source', 'created_at'],
      payload.checkins ?? [],
    );
    insert('moods', ['id', 'date', 'face', 'text', 'created_at', 'updated_at'], payload.moods ?? []);
    insert(
      'mood_projects',
      ['mood_id', 'project_id', 'project_name_snapshot', 'sort_order'],
      payload.moodProjects ?? [],
    );
    insert('mood_photos', ['id', 'mood_id', 'file_name', 'width', 'height', 'sort_order'], payload.moodPhotos ?? []);
    insert(
      'achievement_unlocks',
      ['achievement_id', 'unlocked_at', 'context_json', 'seen'],
      payload.achievements ?? [],
    );
    insert('counters', ['key', 'value', 'updated_at'], payload.counters ?? []);
    insert(
      'meta',
      ['key', 'value'],
      (payload.meta ?? []).filter((row) => !isInternalMetaKey(row.key)),
    );
    if (options.waterDataset !== null) {
      db.runSync('INSERT INTO meta (key, value) VALUES (?, ?)', [WATER_DATASET_KEY, options.waterDataset]);
    }
    if (options.daziDataset !== null) {
      db.runSync('INSERT INTO meta (key, value) VALUES (?, ?)', [DAZI_DATASET_KEY, options.daziDataset]);
    }
    if (options.commitRestoreId !== undefined) {
      db.runSync('INSERT INTO meta (key, value) VALUES (?, ?)', [RESTORE_COMMIT_KEY, options.commitRestoreId]);
    }
  });
}

function clearRestoreCommitMarker(): void {
  getDatabase().runSync('DELETE FROM meta WHERE key = ?', [RESTORE_COMMIT_KEY]);
}

function validateRestoreInput(
  payload: Payload,
  media: readonly { name: string; data: Uint8Array }[],
): { expectedPhotoFiles: string[]; newMediaHashes: Record<string, string> } {
  if (!payload || typeof payload !== 'object') throw new Error('无效的备份内容');
  if (payload.formatVersion !== BLOOM_BACKUP_FORMAT_VERSION) throw new Error('不支持的备份版本');
  const optionalArrays = [
    payload.projects,
    payload.rules,
    payload.pauses,
    payload.reminders,
    payload.focusSessions,
    payload.checkins,
    payload.moods,
    payload.moodProjects,
    payload.moodPhotos,
    payload.achievements,
    payload.counters,
    payload.meta,
  ];
  if (!Array.isArray(payload.projects) || optionalArrays.some((v) => v !== undefined && !Array.isArray(v))) {
    throw new Error('备份表结构损坏');
  }
  if (!Array.isArray(media)) throw new Error('备份照片格式无效');

  const seenNames = new Set<string>();
  for (const entry of media) {
    if (!entry || typeof entry.name !== 'string' || !entry.name.startsWith('media/mood/')) {
      throw new Error('照片路径不安全');
    }
    if (!(entry.data instanceof Uint8Array)) {
      throw new Error('照片内容无效');
    }
    if (seenNames.has(entry.name)) {
      throw new Error(`重复的照片条目：${entry.name}`);
    }
    seenNames.add(entry.name);
  }

  const entryHashes = mediaHashes(media);
  const mediaError = verifyMoodMedia(payload.moodPhotos ?? [], media, entryHashes);
  if (mediaError) {
    throw new Error(mediaError);
  }

  const expectedPhotoFiles: string[] = [];
  const newMediaHashes: Record<string, string> = {};
  const seenPhotoNames = new Set<string>();
  for (const photo of payload.moodPhotos ?? []) {
    if (!isSafeMoodFileName(photo.file_name)) throw new Error('照片文件名不安全');
    if (seenPhotoNames.has(photo.file_name)) continue;
    seenPhotoNames.add(photo.file_name);
    for (const relName of [photo.file_name, thumbFileName(photo.file_name)]) {
      expectedPhotoFiles.push(relName);
      newMediaHashes[relName] = entryHashes[`media/mood/${relName}`];
    }
  }
  expectedPhotoFiles.sort();
  return { expectedPhotoFiles, newMediaHashes };
}

function verifyDiskMoodDir(
  entries: DirectoryEntries,
  readFile: (fileName: string) => Uint8Array | null,
  expectedFiles: readonly string[],
  expectedHashes: Readonly<Record<string, string>>,
): void {
  if (entries.hasSubdirectories) {
    throw new Error('媒体目录包含意外子目录');
  }
  const actualSorted = [...entries.files].sort();
  const expectedSorted = [...expectedFiles].sort();
  if (actualSorted.length !== expectedSorted.length) {
    throw new Error(`照片数量不一致：期望 ${expectedSorted.length}，实际 ${actualSorted.length}`);
  }
  for (let i = 0; i < expectedSorted.length; i += 1) {
    if (actualSorted[i] !== expectedSorted[i]) {
      throw new Error(`照片文件不匹配：期望 ${expectedSorted[i]}，实际 ${actualSorted[i]}`);
    }
  }
  for (const fileName of expectedSorted) {
    const bytes = readFile(fileName);
    if (bytes === null) {
      throw new Error(`照片文件缺失：${fileName}`);
    }
    const expectedHash = expectedHashes[fileName];
    if (!expectedHash || sha256Hex(bytes) !== expectedHash) {
      throw new Error(`照片哈希不一致：${fileName}`);
    }
  }
}

function expectedPhotoFilesFromDb(): string[] {
  const dbRows = getDatabase().getAllSync<{ file_name: string }>('SELECT file_name FROM mood_photos');
  const expected = new Set<string>();
  for (const row of dbRows) {
    if (!isSafeMoodFileName(row.file_name)) {
      throw new Error(`数据库照片文件名异常：${String(row.file_name)}`);
    }
    expected.add(row.file_name);
    expected.add(thumbFileName(row.file_name));
  }
  return [...expected].sort();
}

function verifyDbMatchesExpectedPhotos(expectedFiles: readonly string[]): void {
  const dbExpected = expectedPhotoFilesFromDb();
  const target = [...expectedFiles].sort();
  if (dbExpected.length !== target.length) {
    throw new Error('数据库与媒体清单照片数量不一致');
  }
  for (let i = 0; i < target.length; i += 1) {
    if (dbExpected[i] !== target[i]) {
      throw new Error('数据库与媒体清单照片文件名不一致');
    }
  }
}

function captureOldMediaInventory(oldMoodPhotos: readonly Record<string, unknown>[]): {
  hadOldMoodDir: boolean;
  oldPhotoFiles: string[];
  oldMediaHashes: Record<string, string>;
} {
  const hadOldMoodDir = files.hasMoodPhotoDir();
  if (!hadOldMoodDir) {
    if (oldMoodPhotos.length > 0) {
      throw new Error('恢复前原照片目录缺失');
    }
    return { hadOldMoodDir: false, oldPhotoFiles: [], oldMediaHashes: {} };
  }
  const dirEntries = files.listMoodPhotos();
  if (dirEntries.hasSubdirectories) {
    throw new Error('原媒体目录存在意外子目录');
  }
  const oldMediaHashes: Record<string, string> = {};
  for (const name of dirEntries.files) {
    const bytes = files.readMoodPhoto(name);
    if (bytes === null) {
      throw new Error(`读取原照片失败：${name}`);
    }
    oldMediaHashes[name] = sha256Hex(bytes);
  }
  return {
    hadOldMoodDir: true,
    oldPhotoFiles: [...dirEntries.files].sort(),
    oldMediaHashes,
  };
}

function writePhaseMarkerBestEffort(restoreId: string, phase: RestorePhase): void {
  try {
    files.writeRestorePhaseMarker(restoreId, phase);
  } catch (error) {
    log.warn(`写入恢复阶段标记失败：${phase}`, error);
  }
}

function resolveEffectivePhase(journal: RestoreJournal): RestorePhase {
  const markers = new Set(files.readRestorePhaseMarkers(journal.restoreId));
  if (markers.has('aborted_uncertain')) return 'aborted_uncertain';
  if (markers.has('rolling_back')) return 'rolling_back';
  if (markers.has('cleanup')) return 'cleanup';
  if (markers.has('media_committed')) return 'media_committed';
  return journal.phase;
}

function parseJournal(raw: string): RestoreJournal | null {
  try {
    const parsed = JSON.parse(raw) as Partial<RestoreJournal>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.restoreId !== 'string' ||
      !parsed.restoreId ||
      (parsed.phase !== 'prepared' &&
        parsed.phase !== 'media_committed' &&
        parsed.phase !== 'cleanup' &&
        parsed.phase !== 'rolling_back' &&
        parsed.phase !== 'aborted_uncertain') ||
      !parsed.oldPrefs ||
      (parsed.oldWaterDataset !== null && typeof parsed.oldWaterDataset !== 'string') ||
      (parsed.oldDaziDataset !== null && typeof parsed.oldDaziDataset !== 'string') ||
      !Array.isArray(parsed.expectedPhotoFiles) ||
      !parsed.newMediaHashes ||
      typeof parsed.hadOldMoodDir !== 'boolean' ||
      !Array.isArray(parsed.oldPhotoFiles) ||
      !parsed.oldMediaHashes ||
      typeof parsed.newWaterDataset !== 'string' ||
      typeof parsed.newDaziDataset !== 'string'
    ) {
      return null;
    }
    return parsed as RestoreJournal;
  } catch {
    return null;
  }
}

function parseRollbackBundle(raw: string | null, restoreId: string): RestoreRollbackBundle | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RestoreRollbackBundle>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      parsed.restoreId !== restoreId ||
      !parsed.oldPayload ||
      !parsed.oldPrefs ||
      typeof parsed.hadOldMoodDir !== 'boolean' ||
      !Array.isArray(parsed.oldPhotoFiles) ||
      !parsed.oldMediaHashes
    ) {
      return null;
    }
    return parsed as RestoreRollbackBundle;
  } catch {
    return null;
  }
}

function verifyOldMoodState(
  hadOldMoodDir: boolean,
  oldPhotoFiles: readonly string[],
  oldMediaHashes: Readonly<Record<string, string>>,
): void {
  if (!hadOldMoodDir) {
    if (files.hasMoodPhotoDir()) {
      const entries = files.listMoodPhotos();
      if (entries.hasSubdirectories || entries.files.length > 0) {
        throw new Error('回滚后原媒体目录应为空');
      }
    }
    return;
  }
  if (!files.hasMoodPhotoDir()) {
    throw new Error('回滚后原媒体目录缺失');
  }
  verifyDiskMoodDir(files.listMoodPhotos(), files.readMoodPhoto, oldPhotoFiles, oldMediaHashes);
}

function verifyCommittedNewState(journal: RestoreJournal): void {
  if (metaRepo.get(DAZI_DATASET_KEY) !== journal.newDaziDataset) {
    throw new Error('搭子数据集标识与已提交恢复不一致');
  }
  if (metaRepo.get(WATER_DATASET_KEY) !== journal.newWaterDataset) {
    throw new Error('健康饮水数据集标识与已提交恢复不一致');
  }
  verifyDbMatchesExpectedPhotos(journal.expectedPhotoFiles);
  if (!files.hasMoodPhotoDir()) {
    throw new Error('恢复后的媒体目录缺失');
  }
  verifyDiskMoodDir(files.listMoodPhotos(), files.readMoodPhoto, journal.expectedPhotoFiles, journal.newMediaHashes);
}

function verifyRolledBackOldState(journal: RestoreJournal): boolean {
  if (metaRepo.get(RESTORE_COMMIT_KEY) !== null) return false;
  if (metaRepo.get(DAZI_DATASET_KEY) !== journal.oldDaziDataset) return false;
  if (metaRepo.get(WATER_DATASET_KEY) !== journal.oldWaterDataset) return false;
  if (files.hasMoodPhotoPrevious(journal.restoreId)) return false;
  try {
    verifyOldMoodState(journal.hadOldMoodDir, journal.oldPhotoFiles, journal.oldMediaHashes);
    const dbPhotos = expectedPhotoFilesFromDb();
    for (const fileName of dbPhotos) {
      if (!journal.oldMediaHashes[fileName]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function rollbackFromBundle(
  journal: RestoreJournal,
  bundle: RestoreRollbackBundle,
): { ok: true } | { ok: false; error: unknown } {
  writePhaseMarkerBestEffort(journal.restoreId, 'rolling_back');
  try {
    files.restoreMoodPhotoPrevious(journal.restoreId, bundle.hadOldMoodDir);
    verifyOldMoodState(bundle.hadOldMoodDir, bundle.oldPhotoFiles, bundle.oldMediaHashes);
    replaceAll(bundle.oldPayload, {
      waterDataset: bundle.oldWaterDataset,
      daziDataset: bundle.oldDaziDataset,
    });
    const expectedDbPhotos = expectedPhotoFilesFromDb();
    for (const fileName of expectedDbPhotos) {
      if (!bundle.oldMediaHashes[fileName]) {
        throw new Error(`回滚校验缺少原照片：${fileName}`);
      }
    }
    applyNormalizedPrefs(bundle.oldPrefs);
    resetProjectData();
    files.removeMoodPhotoDiscard(journal.restoreId);
    files.removeMoodPhotoStaging(journal.restoreId);
    files.removeRestoreRollback(journal.restoreId);
    files.removeRestorePhaseMarkers(journal.restoreId);
    files.removeRestoreJournal();
    return { ok: true };
  } catch (error) {
    writePhaseMarkerBestEffort(journal.restoreId, 'aborted_uncertain');
    return { ok: false, error };
  }
}

function finalizeCleanupAfterCommit(journal: RestoreJournal): { ok: true } | { ok: false; error: unknown } {
  try {
    pruneWaterSnapshots();
    achievementService.settleSilently();
    files.removeMoodPhotoPrevious(journal.restoreId);
    files.removeMoodPhotoDiscard(journal.restoreId);
    files.removeMoodPhotoStaging(journal.restoreId);
    clearRestoreCommitMarker();
    files.removeRestoreRollback(journal.restoreId);
    files.removeRestorePhaseMarkers(journal.restoreId);
    files.removeRestoreJournal();
    return { ok: true };
  } catch (error) {
    log.warn('恢复后清理旧文件失败', error);
    return { ok: false, error };
  }
}

function prune(prefix: string, keep: number): void {
  const mine = files.list().filter((file) => file.name.startsWith(prefix));
  mine.slice(keep).forEach((file) => files.remove(file.uri));
}

let staged: ParsedBackup | null = null;

export function stageBackup(parsed: ParsedBackup): void {
  staged = parsed;
}

export function stagedBackup(): ParsedBackup | null {
  return staged;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function hasPendingRecoveryState(): boolean {
  if (daziRestoreGate.isUncertain()) return true;
  try {
    if (files.readRestoreJournal() !== null) return true;
    if (metaRepo.get(RESTORE_COMMIT_KEY) !== null) return true;
    const orphans = files.listOrphanRestoreArtifacts();
    if (orphans.previousIds.length > 0) return true;
    if (orphans.discardIds.length > 0 && !files.hasMoodPhotoDir()) return true;
    return files.listRestorePhaseFlagIds().length > 0;
  } catch {
    return true;
  }
}

export const backupService = {
  localCounts() {
    return getDatabase().getFirstSync<{
      projects: number;
      checkins: number;
      moods: number;
      photos: number;
      achievements: number;
    }>(`SELECT
   (SELECT count(*) FROM projects WHERE deleted_at IS NULL) AS projects,
   (SELECT count(*) FROM checkins) AS checkins,
   (SELECT count(*) FROM moods) AS moods,
   (SELECT count(*) FROM mood_photos) AS photos,
   (SELECT count(*) FROM achievement_unlocks) AS achievements`);
  },
  exportFile(): StoredFile & { projects: number; checkins: number } {
    const payload = buildPayload();
    const file = pack(payload, '日芽备份_');
    return {
      ...file,
      projects: payload.projects.filter((row) => row.deleted_at == null).length,
      checkins: payload.checkins.length,
    };
  },

  markExported(): void {
    const now = clock.now();
    metaRepo.set(LAST_BACKUP, String(now));
    // "有备无患"：导出没有数据事件，单独结算计数器
    achievementRepo.recordBackupExport(now);
    achievementService.settleCounters();
    events.emit({ type: 'backupChanged' });
  },

  /** 导入前自动备份，失败则不允许继续恢复 */
  snapshotBeforeImport(): StoredFile {
    const file = pack(buildPayload(), '导入前自动备份_');
    prune('导入前自动备份_', 8);
    events.emit({ type: 'backupChanged' });
    return file;
  },

  maybeWeeklySnapshot(): void {
    try {
      if (daziRestoreGate.isBlocked() || hasPendingRecoveryState()) return;
      const weekly = files.list().filter((file) => file.name.startsWith('自动快照_'));
      const named = weekly[0]?.name.match(/_(\d{8})_/)?.[1];
      if (named) {
        const previous = `${named.slice(0, 4)}-${named.slice(4, 6)}-${named.slice(6, 8)}`;
        if (diffDays(previous, clock.today()) < 7) return;
      }
      pack(buildPayload(), '自动快照_');
      prune('自动快照_', 4);
      events.emit({ type: 'backupChanged' });
    } catch (error) {
      log.warn('自动快照失败', error);
    }
  },

  snapshots(): { file: StoredFile; kind: 'weekly' | 'preimport' }[] {
    return files
      .list()
      .filter(
        (file) =>
          file.name.endsWith('.bloom') &&
          (file.name.startsWith('自动快照_') || file.name.startsWith('导入前自动备份_')),
      )
      .map((file) => ({
        file,
        kind: file.name.startsWith('导入前自动备份_') ? ('preimport' as const) : ('weekly' as const),
      }));
  },

  status(): { daysAgo: number | null; due: boolean; label: string } {
    const raw = metaRepo.get(LAST_BACKUP);
    const every = usePrefs.getState().backupEveryDays;
    if (!raw) return { daysAgo: null, due: every > 0, label: translate('backup.never', { ns: 'settings' }) };
    const daysAgo = diffDays(localDateFromTimestamp(Number(raw)), clock.today());
    const due = every > 0 && daysAgo >= every;
    const label =
      daysAgo <= 0
        ? translate('backup.today', { ns: 'settings' })
        : translate('backup.daysAgo', { ns: 'settings', count: daysAgo });
    return { daysAgo, due, label };
  },

  hasPendingRecovery(): boolean {
    return hasPendingRecoveryState();
  },

  /** 启动时或重试时按持久化恢复日志幂等收尾或回滚，运行在任何空闲扫描/搭子同步之前 */
  recoverInterruptedRestore(): RecoverInterruptedResult {
    let rawJournal: string | null;
    try {
      rawJournal = files.readRestoreJournal();
    } catch (error) {
      const msg = backupErrorText('uncertain');
      daziRestoreGate.markUncertain(msg);
      log.warn('读取恢复日志失败', error);
      return { status: 'blocked', error: 'uncertain', message: msg };
    }

    if (rawJournal === null) {
      try {
        const orphans = files.listOrphanRestoreArtifacts();
        const dbCommitId = metaRepo.get(RESTORE_COMMIT_KEY);
        const orphanFlags = files.listRestorePhaseFlagIds();
        const unsafeDiscard = orphans.discardIds.length > 0 && !files.hasMoodPhotoDir();
        // 无日志时若 DB 仍有提交标记、或存在 .previous/阶段旁文件、或 mood 缺失时残留 .discard，绝不能清空标记放行，必须保留现场并阻断
        if (dbCommitId !== null || orphans.previousIds.length > 0 || unsafeDiscard || orphanFlags.length > 0) {
          const msg = backupErrorText('uncertain');
          daziRestoreGate.markUncertain(msg);
          return { status: 'blocked', error: 'uncertain', message: msg };
        }
        for (const id of orphans.stagingIds) files.removeMoodPhotoStaging(id);
        for (const id of orphans.discardIds) files.removeMoodPhotoDiscard(id);
        for (const id of files.listRestoreRollbackIds()) files.removeRestoreRollback(id);
        daziRestoreGate.clearUncertain();
        return { status: 'none' };
      } catch (error) {
        const errCode = asRestoreError(error, 'cleanup');
        const msg = backupErrorText(errCode);
        daziRestoreGate.markUncertain(msg);
        log.warn('检查或清理残留恢复目录失败', error);
        return { status: 'blocked', error: errCode, message: msg };
      }
    }

    const journal = parseJournal(rawJournal);
    if (!journal) {
      const msg = backupErrorText('uncertain');
      daziRestoreGate.markUncertain(msg);
      return { status: 'blocked', error: 'uncertain', message: msg };
    }

    daziRestoreGate.beginRestore();
    const dbCommitId = metaRepo.get(RESTORE_COMMIT_KEY);
    const isDbCommitted = dbCommitId === journal.restoreId;
    const isNewDatasetActive =
      metaRepo.get(DAZI_DATASET_KEY) === journal.newDaziDataset &&
      metaRepo.get(WATER_DATASET_KEY) === journal.newWaterDataset;
    const effectivePhase = resolveEffectivePhase(journal);

    const failBlocked = (errCode: BackupError, replaced: boolean): RecoverInterruptedResult => {
      const msg = backupErrorText(errCode);
      daziRestoreGate.markUncertain(msg);
      daziRestoreGate.endRestore(replaced);
      if (replaced) events.emit({ type: 'dataReplaced' });
      return { status: 'blocked', error: errCode, message: msg };
    };

    const finishRolledBackCleanup = (): RecoverInterruptedResult => {
      applyNormalizedPrefs(journal.oldPrefs);
      resetProjectData();
      files.removeMoodPhotoDiscard(journal.restoreId);
      files.removeMoodPhotoStaging(journal.restoreId);
      files.removeRestoreRollback(journal.restoreId);
      files.removeRestorePhaseMarkers(journal.restoreId);
      files.removeRestoreJournal();
      daziRestoreGate.clearUncertain();
      daziRestoreGate.endRestore(false);
      staged = null;
      return { status: 'recovered', outcome: 'rolled_back' };
    };

    const attemptRollback = (replacedInCurrentState: boolean): RecoverInterruptedResult => {
      const bundle = parseRollbackBundle(files.readRestoreRollback(journal.restoreId), journal.restoreId);
      if (!bundle) {
        if (verifyRolledBackOldState(journal)) {
          try {
            return finishRolledBackCleanup();
          } catch (cleanupErr) {
            log.warn('回滚尾声清理失败', cleanupErr);
            return failBlocked(asRestoreError(cleanupErr, 'cleanup'), false);
          }
        }
        return failBlocked('uncertain', replacedInCurrentState);
      }
      const rb = rollbackFromBundle(journal, bundle);
      if (!rb.ok) {
        log.warn('中断恢复回滚失败', rb.error);
        return failBlocked('uncertain', replacedInCurrentState);
      }
      daziRestoreGate.clearUncertain();
      daziRestoreGate.endRestore(false);
      staged = null;
      return { status: 'recovered', outcome: 'rolled_back' };
    };

    try {
      if (effectivePhase === 'cleanup') {
        try {
          verifyCommittedNewState(journal);
          applyNormalizedPrefs(journal.newPrefs);
        } catch (error) {
          log.warn('收尾阶段校验失败', error);
          return attemptRollback(true);
        }
        const cleanupRes = finalizeCleanupAfterCommit(journal);
        if (!cleanupRes.ok) {
          return failBlocked('cleanup', true);
        }
        daziRestoreGate.clearUncertain();
        daziRestoreGate.endRestore(true);
        events.emit({ type: 'dataReplaced' });
        staged = null;
        return { status: 'recovered', outcome: 'committed' };
      }

      if (effectivePhase === 'media_committed') {
        try {
          verifyCommittedNewState(journal);
          applyNormalizedPrefs(journal.newPrefs);
          files.writeRestorePhaseMarker(journal.restoreId, 'cleanup');
        } catch (error) {
          log.warn('媒体已提交阶段收尾失败，尝试回滚', error);
          return attemptRollback(true);
        }
        const cleanupRes = finalizeCleanupAfterCommit(journal);
        if (!cleanupRes.ok) {
          return failBlocked('cleanup', true);
        }
        daziRestoreGate.clearUncertain();
        daziRestoreGate.endRestore(true);
        events.emit({ type: 'dataReplaced' });
        staged = null;
        return { status: 'recovered', outcome: 'committed' };
      }

      if (effectivePhase === 'prepared' && (isDbCommitted || isNewDatasetActive)) {
        let readyToCommitMedia = false;
        try {
          // 崩溃可能发生在 swap 之后或 finalizeCleanupAfterCommit 清理 marker 后、删 journal 之前
          if (!files.hasMoodPhotoStaging(journal.restoreId) && files.hasMoodPhotoDir()) {
            verifyCommittedNewState(journal);
            readyToCommitMedia = true;
          } else if (files.hasMoodPhotoStaging(journal.restoreId)) {
            verifyDiskMoodDir(
              files.listMoodPhotoStaging(journal.restoreId),
              (name) => files.readMoodPhotoStaging(journal.restoreId, name),
              journal.expectedPhotoFiles,
              journal.newMediaHashes,
            );
            files.swapMoodPhotoStaging(journal.restoreId);
            verifyCommittedNewState(journal);
            readyToCommitMedia = true;
          }
        } catch (error) {
          log.warn('已提交库后的媒体接续校验失败，尝试回滚', error);
          readyToCommitMedia = false;
        }

        if (!readyToCommitMedia) {
          return attemptRollback(true);
        }

        try {
          if (isDbCommitted) {
            files.writeRestorePhaseMarker(journal.restoreId, 'media_committed');
            applyNormalizedPrefs(journal.newPrefs);
            files.writeRestorePhaseMarker(journal.restoreId, 'cleanup');
          } else {
            applyNormalizedPrefs(journal.newPrefs);
          }
        } catch (error) {
          log.warn('接续写偏好或日志失败，尝试回滚', error);
          return attemptRollback(true);
        }

        const cleanupRes = finalizeCleanupAfterCommit(journal);
        if (!cleanupRes.ok) {
          return failBlocked('cleanup', true);
        }
        daziRestoreGate.clearUncertain();
        daziRestoreGate.endRestore(true);
        events.emit({ type: 'dataReplaced' });
        staged = null;
        return { status: 'recovered', outcome: 'committed' };
      }

      if (effectivePhase === 'prepared' && !isDbCommitted && !isNewDatasetActive) {
        if (verifyRolledBackOldState(journal)) {
          try {
            return finishRolledBackCleanup();
          } catch (error) {
            log.warn('未提交恢复的清理失败', error);
            return attemptRollback(false);
          }
        }
      }

      return attemptRollback(isDbCommitted || isNewDatasetActive);
    } catch (error) {
      log.warn('恢复中断状态异常', error);
      return failBlocked('uncertain', isDbCommitted || isNewDatasetActive);
    }
  },

  restore(
    payload: Payload,
    media: readonly { name: string; data: Uint8Array }[] = [],
  ): { ok: true } | { ok: false; error: BackupError } {
    if (daziRestoreGate.isBlocked()) {
      return { ok: false, error: 'recoveryPending' };
    }
    if (hasPendingRecoveryState()) {
      daziRestoreGate.markUncertain(backupErrorText('recoveryPending'));
      return { ok: false, error: 'recoveryPending' };
    }

    daziRestoreGate.beginRestore();

    let validated: { expectedPhotoFiles: string[]; newMediaHashes: Record<string, string> };
    try {
      validated = validateRestoreInput(payload, media);
    } catch (error) {
      daziRestoreGate.endRestore(false);
      log.warn('备份内容校验失败', error);
      return { ok: false, error: 'corrupt' };
    }

    let oldPayload: Payload;
    let oldPrefs: Prefs;
    let oldWaterDataset: string | null;
    let oldDaziDataset: string | null;
    let oldMedia: { hadOldMoodDir: boolean; oldPhotoFiles: string[]; oldMediaHashes: Record<string, string> };
    try {
      oldPayload = buildPayload();
      oldPrefs = snapshotCurrentPrefs();
      oldWaterDataset = metaRepo.get(WATER_DATASET_KEY);
      oldDaziDataset = metaRepo.get(DAZI_DATASET_KEY);
      oldMedia = captureOldMediaInventory(oldPayload.moodPhotos ?? []);
      backupService.snapshotBeforeImport();
    } catch (error) {
      daziRestoreGate.endRestore(false);
      return { ok: false, error: asRestoreError(error, 'corrupt') };
    }

    const restoreId = newId();
    const newWaterDataset = newId();
    const newDaziDataset = newId();
    const normalizedNewPrefs = normalizePrefs(payload.prefs);

    const journal: RestoreJournal = {
      version: 1,
      restoreId,
      phase: 'prepared',
      createdAt: clock.systemNow?.() ?? clock.now(),
      oldPrefs,
      oldWaterDataset,
      oldDaziDataset,
      newPrefs: normalizedNewPrefs,
      expectedPhotoFiles: validated.expectedPhotoFiles,
      newMediaHashes: validated.newMediaHashes,
      hadOldMoodDir: oldMedia.hadOldMoodDir,
      oldPhotoFiles: oldMedia.oldPhotoFiles,
      oldMediaHashes: oldMedia.oldMediaHashes,
      newWaterDataset,
      newDaziDataset,
    };

    const rollbackBundle: RestoreRollbackBundle = {
      version: 1,
      restoreId,
      oldPayload,
      oldPrefs,
      oldWaterDataset,
      oldDaziDataset,
      hadOldMoodDir: oldMedia.hadOldMoodDir,
      oldPhotoFiles: oldMedia.oldPhotoFiles,
      oldMediaHashes: oldMedia.oldMediaHashes,
    };

    const cleanupPreCommitArtifacts = () => {
      try {
        files.removeMoodPhotoStaging(restoreId);
        files.removeRestoreRollback(restoreId);
        files.removeRestorePhaseMarkers(restoreId);
        files.removeRestoreJournal();
      } catch (cleanupErr) {
        log.warn('清理未提交恢复暂存失败', cleanupErr);
      }
    };

    // 阶段 1：准备新媒体目录（含 0 照片）与持久恢复/回滚标记，此时旧库、旧目录、旧偏好均未改动
    try {
      files.prepareMoodPhotoStaging(restoreId);
      for (const entry of media) {
        files.writeMoodPhotoStaging(restoreId, entry.name.slice('media/mood/'.length), entry.data);
      }
      verifyDiskMoodDir(
        files.listMoodPhotoStaging(restoreId),
        (name) => files.readMoodPhotoStaging(restoreId, name),
        validated.expectedPhotoFiles,
        validated.newMediaHashes,
      );
      files.writeRestoreRollback(restoreId, JSON.stringify(rollbackBundle));
      files.writeRestoreJournal(JSON.stringify(journal));
    } catch (error) {
      cleanupPreCommitArtifacts();
      daziRestoreGate.endRestore(false);
      log.warn('恢复准备阶段失败', error);
      return { ok: false, error: asRestoreError(error) };
    }

    // 阶段 2：数据库事务内原子换库并写入可辨识提交标记
    try {
      replaceAll(payload, {
        waterDataset: newWaterDataset,
        daziDataset: newDaziDataset,
        commitRestoreId: restoreId,
      });
    } catch (error) {
      if (metaRepo.get(RESTORE_COMMIT_KEY) === restoreId) {
        const rb = rollbackFromBundle(journal, rollbackBundle);
        if (!rb.ok) {
          daziRestoreGate.markUncertain(backupErrorText('uncertain'));
          daziRestoreGate.endRestore(true);
          return { ok: false, error: 'uncertain' };
        }
        daziRestoreGate.endRestore(false);
        return { ok: false, error: asRestoreError(error) };
      }
      cleanupPreCommitArtifacts();
      daziRestoreGate.endRestore(false);
      log.warn('数据库替换失败，已保留原数据', error);
      return { ok: false, error: asRestoreError(error) };
    }

    // 阶段 3：切换媒体目录 + 校验一致性 + 更新偏好（任一步失败均整套回滚到旧库/旧目录/旧偏好/旧 dataset）
    try {
      files.swapMoodPhotoStaging(restoreId);
      verifyCommittedNewState(journal);
      files.writeRestorePhaseMarker(restoreId, 'media_committed');
      applyNormalizedPrefs(normalizedNewPrefs);
      files.writeRestorePhaseMarker(restoreId, 'cleanup');
    } catch (error) {
      log.warn('媒体或偏好提交失败，开始回滚', error);
      const rb = rollbackFromBundle(journal, rollbackBundle);
      if (!rb.ok) {
        log.error('恢复回滚失败，进入异常阻断状态', rb.error);
        const msg = backupErrorText('uncertain');
        daziRestoreGate.markUncertain(msg);
        daziRestoreGate.endRestore(metaRepo.get(RESTORE_COMMIT_KEY) === restoreId);
        return { ok: false, error: 'uncertain' };
      }
      daziRestoreGate.endRestore(false);
      return { ok: false, error: asRestoreError(error) };
    }

    // 阶段 4：新库、新媒体、新偏好已全部提交并校验通过，清理旧文件；若清理失败绝不能误报原库未变
    const cleanupRes = finalizeCleanupAfterCommit({ ...journal, phase: 'cleanup' });
    if (!cleanupRes.ok) {
      const msg = backupErrorText('cleanup');
      daziRestoreGate.markUncertain(msg);
      daziRestoreGate.endRestore(true);
      events.emit({ type: 'dataReplaced' });
      staged = null;
      return { ok: false, error: 'cleanup' };
    }

    daziRestoreGate.endRestore(true);
    events.emit({ type: 'dataReplaced' });
    staged = null;
    return { ok: true };
  },

  async exportCsv(): Promise<void> {
    const entities = projectRepo.listEntities();
    const counts = checkinRepo.countsByProject();
    const settings = { weekStart: usePrefs.getState().weekStart };
    const today = clock.today();
    const names = new Map(entities.map((project) => [project.id, project.name]));
    const checkinLines = [translate('backup.csvCheckinHeader', { ns: 'settings' })];
    for (const record of checkinRepo.listAll()) {
      const time = new Date(record.checkedAt);
      const clockText = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
      checkinLines.push(
        [record.date, weekdayLabel(record.date), names.get(record.projectId) ?? '', clockText, record.note ?? '']
          .map(csvCell)
          .join(','),
      );
    }
    const projectLines = [translate('backup.csvProjectHeader', { ns: 'settings' })];
    const statusText: Record<ProjectStatus, string> = {
      active: translate('backup.csvStatusActive', { ns: 'settings' }),
      paused: translate('backup.csvStatusPaused', { ns: 'settings' }),
      graduated: translate('backup.csvStatusGraduated', { ns: 'settings' }),
    };
    const dayUnit = translate('backup.csvDayUnit', { ns: 'settings' });
    for (const project of entities) {
      const daily = counts.get(project.id) ?? new Map();
      const total = totalCompletedOf(project, daily, today);
      const rate = completionRateOf(project, daily, today, settings);
      const rule = ruleOn(project.ruleVersions, today < project.startDate ? project.startDate : today);
      projectLines.push(
        [
          project.name,
          describeRule(rule as FrequencyRule, project.unit),
          project.startDate,
          project.endDate ?? '',
          statusText[project.status],
          `${total.value}${total.unit === 'times' ? project.unit : dayUnit}`,
          rate.rate === null ? '' : `${Math.round(rate.rate * 100)}%`,
        ]
          .map(csvCell)
          .join(','),
      );
    }
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const encode = (lines: string[]) => {
      const body = text.encode(lines.join('\n'));
      const out = new Uint8Array(bom.length + body.length);
      out.set(bom, 0);
      out.set(body, bom.length);
      return out;
    };
    const zip = zipStore([
      { name: translate('backup.csvCheckinsFile', { ns: 'settings' }), data: encode(checkinLines) },
      { name: translate('backup.csvProjectsFile', { ns: 'settings' }), data: encode(projectLines) },
    ]);
    const file = files.writeCache(
      `${translate('backup.csvZipPrefix', { ns: 'settings' })}${stamp(clock.now())}.zip`,
      zip,
    );
    await files.share(file.uri, 'application/zip', translate('backup.csv', { ns: 'settings' }));
  },
};

export function backupErrorText(error: BackupError): string {
  return translate(`backup.${error}`, { ns: 'errors' });
}
