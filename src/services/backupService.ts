/**
 * 备份与恢复（技术方案第 12 节）。
 * .bloom 是不压缩的 zip：manifest.json + data.json + media/mood 原图与缩略图。
 * 导入前校验每个照片哈希并做自动快照；数据库与媒体目录分阶段替换，失败保留原数据。
 */
import { Platform } from 'react-native';

import { diffDays, localDateFromTimestamp, weekdayLabel } from '@/domain/date';
import { describeRule } from '@/domain/project';
import { ruleOn } from '@/domain/rule';
import { completionRateOf, totalCompletedOf } from '@/domain/stats';
import type { FrequencyRule, ProjectStatus } from '@/domain/types';
import { BLOOM_BACKUP_FORMAT_VERSION, encodeBloomBackup, type BackupPayload } from '@/data/backup';
import { moodMediaEntries, verifyMoodMedia } from '@/data/backup/media';
import { sha256Hex } from '@/data/backup/sha256';
import { unzipStore, zipStore } from '@/data/backup/zipStore';
import { getDatabase } from '@/data/db/client';
import { currentVersion } from '@/data/db/migrator';
import { achievementRepo } from '@/data/repositories/achievementRepo';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { DAZI_DATASET_KEY, daziRestoreGate } from '@/data/dazi/restoreGate';
import { WATER_DATASET_KEY } from '@/data/repositories/healthWaterRepo';
import { metaRepo } from '@/data/repositories/metaRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import { appVersion } from '@/platform/appInfo';
import { clock } from '@/platform/clock';
import { files, type StoredFile } from '@/platform/files';
import { createLogger } from '@/platform/logger';
import { usePrefs, type Prefs } from '@/stores/prefsStore';
import { newId } from '@/utils/id';

import { achievementService } from './achievementService';
import { events } from './events';
import { pruneWaterSnapshots } from './healthWaterService';

const log = createLogger('backup');
const LAST_BACKUP = 'last_backup_at';

export type BackupError = 'notBackup' | 'corrupt' | 'tooNew' | 'space';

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

const text = new TextEncoder();
const decoder = new TextDecoder();

function stamp(ms: number): string {
  const date = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}`;
}

function isoLocal(ms: number): string {
  const date = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}${sign}${p(Math.floor(abs / 60))}:${p(abs % 60)}`;
}

function rows(sql: string): Record<string, unknown>[] {
  return getDatabase().getAllSync<Record<string, unknown>>(sql);
}

function buildPayload(): Payload {
  if (getDatabase().getFirstSync('SELECT id FROM focus_sessions WHERE active=1')) throw Error('请先结束专注再备份');
  achievementService.flushPending();
  const { update: _update, ...prefs } = usePrefs.getState();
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
    meta: rows('SELECT * FROM meta').filter((row) => row.key !== WATER_DATASET_KEY && row.key !== DAZI_DATASET_KEY),
  };
}

function pack(payload: Payload, prefix: string): StoredFile {
  const media = moodMediaEntries(payload.moodPhotos, files.readMoodPhoto);
  const { bytes } = encodeBloomBackup(
    payload,
    {
      schemaVersion: currentVersion(getDatabase()),
      appVersion,
      exportedAt: isoLocal(clock.now()),
      platform: Platform.OS,
    },
    media,
  );
  const name = `${prefix}${stamp(clock.now())}.bloom`;
  return files.write(name, bytes);
}

function asError(error: unknown): BackupError {
  const message = error instanceof Error ? error.message : String(error);
  if (/space|ENOSPC|quota/i.test(message)) return 'space';
  return 'corrupt';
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
          projects: manifest.counts?.projects ?? payload.projects.length,
          checkins: manifest.counts?.checkins ?? payload.checkins.length,
          moods: manifest.counts?.moods ?? 0,
          photos: manifest.counts?.photos ?? 0,
          achievements: manifest.counts?.achievements ?? payload.achievements?.length ?? 0,
        },
      },
    };
  } catch (error) {
    return { ok: false, error: asError(error) };
  }
}

function insert(table: string, columns: readonly string[], items: readonly Record<string, unknown>[]): void {
  if (items.length === 0) return;
  const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
  const db = getDatabase();
  for (const item of items)
    db.runSync(
      sql,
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
    );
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

function replaceAll(payload: Payload): void {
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
    insert('projects', PROJECT_COLUMNS, payload.projects);
    insert('project_rules', ['id', 'project_id', 'effective_from', 'rule_json', 'created_at'], payload.rules);
    insert('project_pauses', ['id', 'project_id', 'start_date', 'end_date'], payload.pauses);
    insert('reminders', ['id', 'project_id', 'time', 'enabled', 'created_at'], payload.reminders);
    insert('focus_sessions', ['id', 'project_id', 'active', 'state_json'], payload.focusSessions ?? []);
    insert(
      'checkins',
      ['id', 'project_id', 'date', 'checked_at', 'value_minor', 'session_id', 'note', 'source', 'created_at'],
      payload.checkins,
    );
    insert('moods', ['id', 'date', 'face', 'text', 'created_at', 'updated_at'], payload.moods);
    insert(
      'mood_projects',
      ['mood_id', 'project_id', 'project_name_snapshot', 'sort_order'],
      payload.moodProjects ?? [],
    );
    insert('mood_photos', ['id', 'mood_id', 'file_name', 'width', 'height', 'sort_order'], payload.moodPhotos);
    insert('achievement_unlocks', ['achievement_id', 'unlocked_at', 'context_json', 'seen'], payload.achievements);
    insert('counters', ['key', 'value', 'updated_at'], payload.counters);
    insert(
      'meta',
      ['key', 'value'],
      payload.meta.filter((row) => row.key !== WATER_DATASET_KEY && row.key !== DAZI_DATASET_KEY),
    );
    db.runSync('INSERT INTO meta (key, value) VALUES (?, ?)', [WATER_DATASET_KEY, newId()]);
    db.runSync('INSERT INTO meta (key, value) VALUES (?, ?)', [DAZI_DATASET_KEY, newId()]);
  });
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

export const backupService = {
  exportFile(): StoredFile & { projects: number; checkins: number } {
    const payload = buildPayload();
    const file = pack(payload, 'Bloom备份_');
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
    if (!raw) return { daysAgo: null, due: every > 0, label: '还没有备份' };
    const daysAgo = diffDays(localDateFromTimestamp(Number(raw)), clock.today());
    const due = every > 0 && daysAgo >= every;
    const label = daysAgo <= 0 ? '今天' : `${daysAgo} 天前`;
    return { daysAgo, due, label };
  },

  restore(
    payload: Payload,
    media: readonly { name: string; data: Uint8Array }[] = [],
  ): { ok: true } | { ok: false; error: BackupError } {
    daziRestoreGate.beginRestore();
    try {
      this.snapshotBeforeImport();
    } catch (error) {
      daziRestoreGate.endRestore(false);
      return { ok: false, error: asError(error) };
    }
    const restoreId = newId();
    try {
      for (const entry of media) {
        files.writeMoodPhotoStaging(restoreId, entry.name.slice('media/mood/'.length), entry.data);
      }
      replaceAll(payload);
      pruneWaterSnapshots();
      files.commitMoodPhotoStaging(restoreId);
      usePrefs.getState().update({ ...payload.prefs, customTheme: payload.prefs.customTheme ?? null });
      // 先静默结算：导入后新满足条件的进补发卡，随后的事件结算就不会再逐个弹出
      achievementService.settleSilently();
      daziRestoreGate.endRestore(true);
      events.emit({ type: 'dataReplaced' });
      staged = null;
      return { ok: true };
    } catch (error) {
      files.removeMoodPhotoStaging(restoreId);
      daziRestoreGate.endRestore(false);
      log.warn('恢复失败', error);
      return { ok: false, error: asError(error) };
    }
  },

  async exportCsv(): Promise<void> {
    const entities = projectRepo.listEntities();
    const counts = checkinRepo.countsByProject();
    const settings = { weekStart: usePrefs.getState().weekStart };
    const today = clock.today();
    const names = new Map(entities.map((project) => [project.id, project.name]));
    const checkinLines = ['日期,星期,项目,打卡时间,成绩'];
    for (const record of checkinRepo.listAll()) {
      const time = new Date(record.checkedAt);
      const clockText = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
      checkinLines.push(
        [record.date, weekdayLabel(record.date), names.get(record.projectId) ?? '', clockText, record.note ?? '']
          .map(csvCell)
          .join(','),
      );
    }
    const projectLines = ['名称,频率,开始,截止,状态,累计,完成率'];
    const statusText: Record<ProjectStatus, string> = { active: '进行中', paused: '已暂停', graduated: '已毕业' };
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
          `${total.value}${total.unit === 'times' ? project.unit : '天'}`,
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
      { name: '打卡记录.csv', data: encode(checkinLines) },
      { name: '项目.csv', data: encode(projectLines) },
    ]);
    const file = files.writeCache(`Bloom表格_${stamp(clock.now())}.zip`, zip);
    await files.share(file.uri, 'application/zip', '导出表格');
  },
};

export function backupErrorText(error: BackupError): string {
  switch (error) {
    case 'notBackup':
      return '这个文件不是 Bloom 的备份';
    case 'corrupt':
      return '备份文件好像坏了，换一个试试';
    case 'tooNew':
      return '这个备份来自更新的版本，请先升级 Bloom';
    case 'space':
      return '手机空间不够了，清理一下再试';
  }
}
