/**
 * 搭子小窝 V2 本机仓储：按账号隔离持久化项目不透明 key、绑定关系、revision、待发箱与待联网撤回队列。
 */
import type { NestCommand, ProjectKind, Snapshot, Visibility } from '@/domain/dazi/nest';

import type { DaziDb } from './db';

export interface StoredNestBinding {
  nestId: string;
  rowId: string;
  projectId: string;
  projectKey: string;
  visibility: Visibility;
  sharedName: string | null;
  sharedKind: ProjectKind | null;
  lastRevision: number;
  confirmedDate: string | null;
  confirmedPercent: number | null;
  confirmedDetail: Snapshot['detail'] | null;
  attemptedDate: string | null;
  attemptedPercent: number | null;
  attemptedDetail: Snapshot['detail'] | null;
  pending: boolean;
  stopped: boolean;
}

export interface NestOutboxRecord {
  nestId: string;
  rowId: string;
  requestId: string;
  revision: number;
  progress: Snapshot;
  attempted: boolean;
  createdAt: number;
}

export interface NestPendingRevocation {
  id: string;
  nestId: string | null;
  rowId: string | null;
  command: NestCommand;
  createdAt: number;
}

interface BindingRow {
  nest_id: string;
  row_id: string;
  project_id: string;
  project_key: string;
  visibility: Visibility;
  shared_name: string | null;
  shared_kind: ProjectKind | null;
  last_revision: number;
  confirmed_date: string | null;
  confirmed_percent: number | null;
  confirmed_detail_json: string | null;
  attempted_date: string | null;
  attempted_percent: number | null;
  attempted_detail_json: string | null;
  pending: number;
  stopped: number;
}

interface OutboxRow {
  nest_id: string;
  row_id: string;
  request_id: string;
  revision: number;
  progress_json: string;
  attempted: number;
  created_at: number;
}

interface RevocationRow {
  id: string;
  nest_id: string | null;
  row_id: string | null;
  command_json: string;
  created_at: number;
}

function parseOptionalJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function toBinding(row: BindingRow): StoredNestBinding {
  return {
    nestId: row.nest_id,
    rowId: row.row_id,
    projectId: row.project_id,
    projectKey: row.project_key,
    visibility: row.visibility,
    sharedName: row.shared_name,
    sharedKind: row.shared_kind,
    lastRevision: row.last_revision,
    confirmedDate: row.confirmed_date,
    confirmedPercent: row.confirmed_percent,
    confirmedDetail: parseOptionalJson<Snapshot['detail']>(row.confirmed_detail_json),
    attemptedDate: row.attempted_date,
    attemptedPercent: row.attempted_percent,
    attemptedDetail: parseOptionalJson<Snapshot['detail']>(row.attempted_detail_json),
    pending: row.pending === 1,
    stopped: row.stopped === 1,
  };
}

export class NestAccountRepo {
  constructor(private readonly db: DaziDb) {}

  getMeta(key: string): string | null {
    return this.db.getFirstSync<{ value: string }>('SELECT value FROM nest_meta WHERE key = ?', [key])?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.db.runSync(
      'INSERT INTO nest_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  getProjectKey(projectId: string): string | null {
    return (
      this.db.getFirstSync<{ project_key: string }>('SELECT project_key FROM nest_project_keys WHERE project_id = ?', [
        projectId,
      ])?.project_key ?? null
    );
  }

  getOrCreateProjectKey(projectId: string, makeKey: () => string): string {
    const existing = this.getProjectKey(projectId);
    if (existing) return existing;
    const generated = makeKey();
    this.db.runSync('INSERT OR IGNORE INTO nest_project_keys (project_id, project_key) VALUES (?, ?)', [
      projectId,
      generated,
    ]);
    return this.getProjectKey(projectId) ?? generated;
  }

  findProjectIdByKey(projectKey: string): string | null {
    return (
      this.db.getFirstSync<{ project_id: string }>('SELECT project_id FROM nest_project_keys WHERE project_key = ?', [
        projectKey,
      ])?.project_id ?? null
    );
  }

  getBinding(nestId: string, rowId: string): StoredNestBinding | null {
    const row = this.db.getFirstSync<BindingRow>('SELECT * FROM nest_bindings WHERE nest_id = ? AND row_id = ?', [
      nestId,
      rowId,
    ]);
    return row ? toBinding(row) : null;
  }

  listBindings(): StoredNestBinding[] {
    return this.db.getAllSync<BindingRow>('SELECT * FROM nest_bindings').map(toBinding);
  }

  saveBinding(binding: StoredNestBinding): void {
    this.db.runSync(
      `INSERT INTO nest_bindings (
        nest_id, row_id, project_id, project_key, visibility, shared_name, shared_kind,
        last_revision, confirmed_date, confirmed_percent, confirmed_detail_json,
        attempted_date, attempted_percent, attempted_detail_json, pending, stopped
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(nest_id, row_id) DO UPDATE SET
        project_id = excluded.project_id,
        project_key = excluded.project_key,
        visibility = excluded.visibility,
        shared_name = excluded.shared_name,
        shared_kind = excluded.shared_kind,
        last_revision = excluded.last_revision,
        confirmed_date = excluded.confirmed_date,
        confirmed_percent = excluded.confirmed_percent,
        confirmed_detail_json = excluded.confirmed_detail_json,
        attempted_date = excluded.attempted_date,
        attempted_percent = excluded.attempted_percent,
        attempted_detail_json = excluded.attempted_detail_json,
        pending = excluded.pending,
        stopped = excluded.stopped`,
      [
        binding.nestId,
        binding.rowId,
        binding.projectId,
        binding.projectKey,
        binding.visibility,
        binding.sharedName,
        binding.sharedKind,
        binding.lastRevision,
        binding.confirmedDate,
        binding.confirmedPercent,
        binding.confirmedDetail ? JSON.stringify(binding.confirmedDetail) : null,
        binding.attemptedDate,
        binding.attemptedPercent,
        binding.attemptedDetail ? JSON.stringify(binding.attemptedDetail) : null,
        binding.pending ? 1 : 0,
        binding.stopped ? 1 : 0,
      ],
    );
  }

  stopBinding(nestId: string, rowId: string): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('UPDATE nest_bindings SET stopped = 1, pending = 0 WHERE nest_id = ? AND row_id = ?', [
        nestId,
        rowId,
      ]);
      this.db.runSync('DELETE FROM nest_outbox WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
    });
  }

  clearBinding(nestId: string, rowId: string): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('DELETE FROM nest_outbox WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
      this.db.runSync('DELETE FROM nest_bindings WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
    });
  }

  clearBindingsForNest(nestId: string): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('DELETE FROM nest_outbox WHERE nest_id = ?', [nestId]);
      this.db.runSync('DELETE FROM nest_bindings WHERE nest_id = ?', [nestId]);
    });
  }

  clearAllBindings(): void {
    this.db.withTransactionSync(() => {
      this.db.execSync('DELETE FROM nest_outbox; DELETE FROM nest_bindings;');
    });
  }

  invalidateDataset(newDatasetId: string): void {
    this.db.withTransactionSync(() => {
      this.db.execSync('DELETE FROM nest_outbox; DELETE FROM nest_bindings; DELETE FROM nest_project_keys;');
      this.setMeta('dataset_id', newDatasetId);
    });
  }

  getOutbox(nestId: string, rowId: string): NestOutboxRecord | null {
    const row = this.db.getFirstSync<OutboxRow>('SELECT * FROM nest_outbox WHERE nest_id = ? AND row_id = ?', [
      nestId,
      rowId,
    ]);
    if (!row) return null;
    return {
      nestId: row.nest_id,
      rowId: row.row_id,
      requestId: row.request_id,
      revision: row.revision,
      progress: JSON.parse(row.progress_json) as Snapshot,
      attempted: row.attempted === 1,
      createdAt: row.created_at,
    };
  }

  listOutbox(): NestOutboxRecord[] {
    return this.db.getAllSync<OutboxRow>('SELECT * FROM nest_outbox ORDER BY created_at ASC, rowid ASC').map((row) => ({
      nestId: row.nest_id,
      rowId: row.row_id,
      requestId: row.request_id,
      revision: row.revision,
      progress: JSON.parse(row.progress_json) as Snapshot,
      attempted: row.attempted === 1,
      createdAt: row.created_at,
    }));
  }

  upsertOutboxAndBumpRevision(record: NestOutboxRecord): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('UPDATE nest_bindings SET last_revision = ?, pending = 1 WHERE nest_id = ? AND row_id = ?', [
        record.revision,
        record.nestId,
        record.rowId,
      ]);
      this.db.runSync(
        `INSERT INTO nest_outbox (nest_id, row_id, request_id, revision, progress_json, attempted, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(nest_id, row_id) DO UPDATE SET
           request_id = excluded.request_id,
           revision = excluded.revision,
           progress_json = excluded.progress_json,
           attempted = excluded.attempted,
           created_at = excluded.created_at`,
        [
          record.nestId,
          record.rowId,
          record.requestId,
          record.revision,
          JSON.stringify(record.progress),
          record.attempted ? 1 : 0,
          record.createdAt,
        ],
      );
    });
  }

  markOutboxAttempted(nestId: string, rowId: string): void {
    this.db.withTransactionSync(() => {
      const outbox = this.getOutbox(nestId, rowId);
      if (outbox) {
        this.db.runSync(
          `UPDATE nest_bindings
           SET attempted_date = ?, attempted_percent = ?, attempted_detail_json = ?
           WHERE nest_id = ? AND row_id = ?`,
          [
            outbox.progress.date,
            outbox.progress.percent,
            outbox.progress.detail ? JSON.stringify(outbox.progress.detail) : null,
            nestId,
            rowId,
          ],
        );
      }
      this.db.runSync('UPDATE nest_outbox SET attempted = 1 WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
    });
  }

  clearAttempted(nestId: string, rowId: string): void {
    this.db.runSync(
      'UPDATE nest_bindings SET attempted_date = NULL, attempted_percent = NULL, attempted_detail_json = NULL WHERE nest_id = ? AND row_id = ?',
      [nestId, rowId],
    );
  }

  commitOutboxSuccess(nestId: string, rowId: string, snapshot: Snapshot): void {
    this.db.withTransactionSync(() => {
      this.db.runSync(
        `UPDATE nest_bindings
         SET confirmed_date = ?, confirmed_percent = ?, confirmed_detail_json = ?,
             attempted_date = NULL, attempted_percent = NULL, attempted_detail_json = NULL,
             pending = 0
         WHERE nest_id = ? AND row_id = ?`,
        [snapshot.date, snapshot.percent, snapshot.detail ? JSON.stringify(snapshot.detail) : null, nestId, rowId],
      );
      this.db.runSync('DELETE FROM nest_outbox WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
    });
  }

  deleteOutbox(nestId: string, rowId: string): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('DELETE FROM nest_outbox WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
      this.db.runSync('UPDATE nest_bindings SET pending = 0 WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
    });
  }

  enqueueRevocation(item: NestPendingRevocation): void {
    this.db.runSync(
      'INSERT OR IGNORE INTO nest_revocations (id, nest_id, row_id, command_json, created_at) VALUES (?, ?, ?, ?, ?)',
      [item.id, item.nestId, item.rowId, JSON.stringify(item.command), item.createdAt],
    );
  }

  listRevocations(): NestPendingRevocation[] {
    return this.db
      .getAllSync<RevocationRow>('SELECT * FROM nest_revocations ORDER BY created_at ASC, rowid ASC')
      .map((row) => ({
        id: row.id,
        nestId: row.nest_id,
        rowId: row.row_id,
        command: JSON.parse(row.command_json) as NestCommand,
        createdAt: row.created_at,
      }));
  }

  deleteRevocation(id: string): void {
    this.db.runSync('DELETE FROM nest_revocations WHERE id = ?', [id]);
  }

  hideNest(nestId: string, reason: string): void {
    this.db.runSync(
      "INSERT INTO nest_hidden (nest_id, row_id, reason) VALUES (?, '', ?) ON CONFLICT(nest_id, row_id) DO UPDATE SET reason = excluded.reason",
      [nestId, reason],
    );
  }

  hideRow(nestId: string, rowId: string, reason: string): void {
    this.db.runSync(
      'INSERT INTO nest_hidden (nest_id, row_id, reason) VALUES (?, ?, ?) ON CONFLICT(nest_id, row_id) DO UPDATE SET reason = excluded.reason',
      [nestId, rowId, reason],
    );
  }

  unhide(nestId: string, rowId = ''): void {
    this.db.runSync('DELETE FROM nest_hidden WHERE nest_id = ? AND row_id = ?', [nestId, rowId]);
  }

  listHidden(): { nestId: string; rowId: string; reason: string }[] {
    return this.db
      .getAllSync<{ nest_id: string; row_id: string; reason: string }>(
        'SELECT nest_id, row_id, reason FROM nest_hidden',
      )
      .map((r) => ({ nestId: r.nest_id, rowId: r.row_id, reason: r.reason }));
  }

  wipeAll(): void {
    this.db.withTransactionSync(() => {
      this.db.execSync(`
        DELETE FROM nest_outbox;
        DELETE FROM nest_revocations;
        DELETE FROM nest_hidden;
        DELETE FROM nest_bindings;
        DELETE FROM nest_project_keys;
        DELETE FROM nest_meta;
      `);
    });
  }
}
