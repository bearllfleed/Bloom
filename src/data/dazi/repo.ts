/**
 * 搭子本机仓储：按账号库持久化绑定、基线排除集合、revision、待发箱、偏好与待联网撤回队列。
 */
import type { Command, Progress, Rule } from '@/domain/dazi/contract';
import type { LocalDate } from '@/domain/types';

import type { DaziDb } from './db';

export interface StoredBinding {
  teamId: string;
  datasetId: string;
  projectId: string;
  weeklyDays?: number;
  confirmedVersion: number;
  roundStart: string | null;
  rule: Rule;
  meId: string;
  baselineEstablished: boolean;
  baselineAt: number | null;
  stopped: boolean;
  pending: boolean;
  lastRevision: number;
  frozenDays: Record<string, number>;
  confirmedDays: Record<string, number>;
  confirmedPercentages: Record<string, number>;
  attemptedDays: Record<string, number>;
}

export interface StoredPrefs {
  teamId: string;
  restingDate: LocalDate | null;
  collapsed: boolean;
  reminder: boolean;
}

export interface OutboxRecord {
  teamId: string;
  version: number;
  requestId: string;
  revision: number;
  progress: Progress;
  attempted: boolean;
  createdAt: number;
}

export interface PendingRevocation {
  id: string;
  teamId: string | null;
  command: Command;
  createdAt: number;
}

interface BindingRow {
  team_id: string;
  dataset_id: string;
  project_id: string;
  weekly_days: number | null;
  confirmed_version: number;
  round_start: string | null;
  rule_json: string;
  me_id: string;
  baseline_established: number;
  baseline_at: number | null;
  stopped: number;
  pending: number;
  last_revision: number;
  frozen_days_json: string;
  confirmed_days_json: string;
  confirmed_percentages_json: string;
  attempted_days_json: string;
}

interface PrefsRow {
  team_id: string;
  resting_date: string | null;
  collapsed: number;
  reminder: number;
}

interface OutboxRow {
  team_id: string;
  version: number;
  request_id: string;
  revision: number;
  progress_json: string;
  attempted: number;
  created_at: number;
}

interface RevocationRow {
  id: string;
  team_id: string | null;
  command_json: string;
  created_at: number;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toBinding(row: BindingRow): StoredBinding {
  return {
    teamId: row.team_id,
    datasetId: row.dataset_id,
    projectId: row.project_id,
    weeklyDays: row.weekly_days ?? undefined,
    confirmedVersion: row.confirmed_version,
    roundStart: row.round_start,
    rule: JSON.parse(row.rule_json) as Rule,
    meId: row.me_id,
    baselineEstablished: row.baseline_established === 1,
    baselineAt: row.baseline_at,
    stopped: row.stopped === 1,
    pending: row.pending === 1,
    lastRevision: row.last_revision,
    frozenDays: parseJson<Record<string, number>>(row.frozen_days_json, {}),
    confirmedDays: parseJson<Record<string, number>>(row.confirmed_days_json, {}),
    confirmedPercentages: parseJson<Record<string, number>>(row.confirmed_percentages_json, {}),
    attemptedDays: parseJson<Record<string, number>>(row.attempted_days_json, {}),
  };
}

export class DaziAccountRepo {
  constructor(private readonly db: DaziDb) {}

  getMeta(key: string): string | null {
    return (
      this.db.getFirstSync<{ value: string }>('SELECT value FROM account_meta WHERE key = ?', [key])?.value ?? null
    );
  }

  setMeta(key: string, value: string): void {
    this.db.runSync(
      'INSERT INTO account_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  getBinding(teamId: string): StoredBinding | null {
    const row = this.db.getFirstSync<BindingRow>('SELECT * FROM team_bindings WHERE team_id = ?', [teamId]);
    return row ? toBinding(row) : null;
  }

  listBindings(): StoredBinding[] {
    return this.db.getAllSync<BindingRow>('SELECT * FROM team_bindings').map(toBinding);
  }

  saveBinding(binding: StoredBinding): void {
    this.db.runSync(
      `INSERT INTO team_bindings (
        team_id, dataset_id, project_id, weekly_days, confirmed_version, round_start, rule_json, me_id,
        baseline_established, baseline_at, stopped, pending, last_revision,
        frozen_days_json, confirmed_days_json, confirmed_percentages_json, attempted_days_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(team_id) DO UPDATE SET
        dataset_id = excluded.dataset_id,
        project_id = excluded.project_id,
        weekly_days = excluded.weekly_days,
        confirmed_version = excluded.confirmed_version,
        round_start = excluded.round_start,
        rule_json = excluded.rule_json,
        me_id = excluded.me_id,
        baseline_established = excluded.baseline_established,
        baseline_at = excluded.baseline_at,
        stopped = excluded.stopped,
        pending = excluded.pending,
        last_revision = excluded.last_revision,
        frozen_days_json = excluded.frozen_days_json,
        confirmed_days_json = excluded.confirmed_days_json,
        confirmed_percentages_json = excluded.confirmed_percentages_json,
        attempted_days_json = excluded.attempted_days_json`,
      [
        binding.teamId,
        binding.datasetId,
        binding.projectId,
        binding.weeklyDays ?? null,
        binding.confirmedVersion,
        binding.roundStart,
        JSON.stringify(binding.rule),
        binding.meId,
        binding.baselineEstablished ? 1 : 0,
        binding.baselineAt,
        binding.stopped ? 1 : 0,
        binding.pending ? 1 : 0,
        binding.lastRevision,
        JSON.stringify(binding.frozenDays),
        JSON.stringify(binding.confirmedDays),
        JSON.stringify(binding.confirmedPercentages),
        JSON.stringify(binding.attemptedDays),
      ],
    );
  }

  establishBaseline(teamId: string, roundStart: string, baselineAt: number, excludedIds: readonly string[]): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('DELETE FROM baseline_excluded WHERE team_id = ?', [teamId]);
      for (const checkinId of excludedIds) {
        this.db.runSync('INSERT OR IGNORE INTO baseline_excluded (team_id, checkin_id) VALUES (?, ?)', [
          teamId,
          checkinId,
        ]);
      }
      this.db.runSync(
        'UPDATE team_bindings SET round_start = ?, baseline_established = 1, baseline_at = ?, pending = 0 WHERE team_id = ?',
        [roundStart, baselineAt, teamId],
      );
    });
  }

  replaceExcludedIds(teamId: string, excludedIds: readonly string[]): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('DELETE FROM baseline_excluded WHERE team_id = ?', [teamId]);
      for (const checkinId of excludedIds) {
        this.db.runSync('INSERT OR IGNORE INTO baseline_excluded (team_id, checkin_id) VALUES (?, ?)', [
          teamId,
          checkinId,
        ]);
      }
    });
  }

  getExcludedIds(teamId: string): Set<string> {
    const rows = this.db.getAllSync<{ checkin_id: string }>(
      'SELECT checkin_id FROM baseline_excluded WHERE team_id = ?',
      [teamId],
    );
    return new Set(rows.map((r) => r.checkin_id));
  }

  stopTeam(teamId: string): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('UPDATE team_bindings SET stopped = 1, pending = 0 WHERE team_id = ?', [teamId]);
      this.db.runSync('DELETE FROM pending_outbox WHERE team_id = ?', [teamId]);
    });
  }

  clearTeamBinding(teamId: string): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('DELETE FROM pending_outbox WHERE team_id = ?', [teamId]);
      this.db.runSync('DELETE FROM baseline_excluded WHERE team_id = ?', [teamId]);
      this.db.runSync('DELETE FROM team_bindings WHERE team_id = ?', [teamId]);
    });
  }

  clearAllBindings(): void {
    this.db.withTransactionSync(() => {
      this.db.execSync('DELETE FROM pending_outbox; DELETE FROM baseline_excluded; DELETE FROM team_bindings;');
    });
  }

  invalidateDataset(newDatasetId: string): void {
    this.db.withTransactionSync(() => {
      this.db.execSync('DELETE FROM pending_outbox; DELETE FROM baseline_excluded; DELETE FROM team_bindings;');
      this.setMeta('dataset_id', newDatasetId);
    });
  }

  getPrefs(teamId: string): StoredPrefs {
    const row = this.db.getFirstSync<PrefsRow>('SELECT * FROM team_prefs WHERE team_id = ?', [teamId]);
    return row
      ? {
          teamId: row.team_id,
          restingDate: row.resting_date,
          collapsed: row.collapsed === 1,
          reminder: row.reminder === 1,
        }
      : { teamId, restingDate: null, collapsed: false, reminder: false };
  }

  listPrefs(): StoredPrefs[] {
    return this.db.getAllSync<PrefsRow>('SELECT * FROM team_prefs').map((row) => ({
      teamId: row.team_id,
      restingDate: row.resting_date,
      collapsed: row.collapsed === 1,
      reminder: row.reminder === 1,
    }));
  }

  savePrefs(prefs: StoredPrefs): void {
    this.db.runSync(
      `INSERT INTO team_prefs (team_id, resting_date, collapsed, reminder)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(team_id) DO UPDATE SET
         resting_date = excluded.resting_date,
         collapsed = excluded.collapsed,
         reminder = excluded.reminder`,
      [prefs.teamId, prefs.restingDate, prefs.collapsed ? 1 : 0, prefs.reminder ? 1 : 0],
    );
  }

  getOutbox(teamId: string): OutboxRecord | null {
    const row = this.db.getFirstSync<OutboxRow>('SELECT * FROM pending_outbox WHERE team_id = ?', [teamId]);
    if (!row) return null;
    return {
      teamId: row.team_id,
      version: row.version,
      requestId: row.request_id,
      revision: row.revision,
      progress: JSON.parse(row.progress_json) as Progress,
      attempted: row.attempted === 1,
      createdAt: row.created_at,
    };
  }

  listOutbox(): OutboxRecord[] {
    return this.db.getAllSync<OutboxRow>('SELECT * FROM pending_outbox ORDER BY created_at ASC').map((row) => ({
      teamId: row.team_id,
      version: row.version,
      requestId: row.request_id,
      revision: row.revision,
      progress: JSON.parse(row.progress_json) as Progress,
      attempted: row.attempted === 1,
      createdAt: row.created_at,
    }));
  }

  upsertOutboxAndBumpRevision(record: OutboxRecord): void {
    this.db.withTransactionSync(() => {
      this.db.runSync('UPDATE team_bindings SET last_revision = ? WHERE team_id = ?', [record.revision, record.teamId]);
      this.db.runSync(
        `INSERT INTO pending_outbox (team_id, version, request_id, revision, progress_json, attempted, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(team_id) DO UPDATE SET
           version = excluded.version,
           request_id = excluded.request_id,
           revision = excluded.revision,
           progress_json = excluded.progress_json,
           attempted = excluded.attempted,
           created_at = excluded.created_at`,
        [
          record.teamId,
          record.version,
          record.requestId,
          record.revision,
          JSON.stringify(record.progress),
          record.attempted ? 1 : 0,
          record.createdAt,
        ],
      );
    });
  }

  markOutboxAttempted(teamId: string): void {
    this.db.withTransactionSync(() => {
      const outbox = this.getOutbox(teamId);
      const binding = this.getBinding(teamId);
      if (outbox && binding) {
        const merged: Record<string, number> = { ...binding.attemptedDays };
        for (const item of outbox.progress.days) {
          merged[item.date] = item.value;
        }
        this.db.runSync('UPDATE team_bindings SET attempted_days_json = ? WHERE team_id = ?', [
          JSON.stringify(merged),
          teamId,
        ]);
      }
      this.db.runSync('UPDATE pending_outbox SET attempted = 1 WHERE team_id = ?', [teamId]);
    });
  }

  clearAttemptedDays(teamId: string): void {
    this.db.runSync("UPDATE team_bindings SET attempted_days_json = '{}' WHERE team_id = ?", [teamId]);
  }

  commitOutboxSuccess(
    teamId: string,
    confirmedDays: Record<string, number>,
    confirmedPercentages: Record<string, number>,
  ): void {
    this.db.withTransactionSync(() => {
      this.db.runSync(
        "UPDATE team_bindings SET confirmed_days_json = ?, confirmed_percentages_json = ?, attempted_days_json = '{}' WHERE team_id = ?",
        [JSON.stringify(confirmedDays), JSON.stringify(confirmedPercentages), teamId],
      );
      this.db.runSync('DELETE FROM pending_outbox WHERE team_id = ?', [teamId]);
    });
  }

  deleteOutbox(teamId: string): void {
    this.db.runSync('DELETE FROM pending_outbox WHERE team_id = ?', [teamId]);
  }

  enqueueRevocation(item: PendingRevocation): void {
    this.db.runSync(
      'INSERT OR IGNORE INTO pending_revocations (id, team_id, command_json, created_at) VALUES (?, ?, ?, ?)',
      [item.id, item.teamId, JSON.stringify(item.command), item.createdAt],
    );
  }

  listRevocations(): PendingRevocation[] {
    return this.db
      .getAllSync<RevocationRow>('SELECT * FROM pending_revocations ORDER BY created_at ASC, rowid ASC')
      .map((row) => ({
        id: row.id,
        teamId: row.team_id,
        command: JSON.parse(row.command_json) as Command,
        createdAt: row.created_at,
      }));
  }

  deleteRevocation(id: string): void {
    this.db.runSync('DELETE FROM pending_revocations WHERE id = ?', [id]);
  }

  hideTeam(teamId: string, reason: string): void {
    this.db.runSync(
      'INSERT INTO hidden_teams (team_id, reason) VALUES (?, ?) ON CONFLICT(team_id) DO UPDATE SET reason = excluded.reason',
      [teamId, reason],
    );
  }

  unhideTeam(teamId: string): void {
    this.db.runSync('DELETE FROM hidden_teams WHERE team_id = ?', [teamId]);
  }

  listHiddenTeams(): Map<string, string> {
    const rows = this.db.getAllSync<{ team_id: string; reason: string }>('SELECT team_id, reason FROM hidden_teams');
    return new Map(rows.map((r) => [r.team_id, r.reason]));
  }

  wipeAll(): void {
    this.db.withTransactionSync(() => {
      this.db.execSync(`
        DELETE FROM pending_outbox;
        DELETE FROM pending_revocations;
        DELETE FROM hidden_teams;
        DELETE FROM baseline_excluded;
        DELETE FROM team_bindings;
        DELETE FROM team_prefs;
        DELETE FROM account_meta;
      `);
    });
  }
}
