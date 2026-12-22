import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function openDaziDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  initSchema(db);
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      subject TEXT NOT NULL UNIQUE,
      token_hash TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL CHECK (tier IN ('free', 'pro')),
      created_at INTEGER NOT NULL,
      deleted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      owner_account_id TEXT REFERENCES accounts(id),
      mode TEXT NOT NULL CHECK (mode IN ('private', 'common', 'challenge')),
      theme TEXT,
      length INTEGER,
      unit TEXT,
      target INTEGER,
      pet TEXT NOT NULL CHECK (pet IN ('cat', 'dog')),
      capacity INTEGER NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      phase TEXT NOT NULL CHECK (phase IN ('forming', 'active', 'settling', 'ended')),
      start_date TEXT,
      end_date TEXT,
      succession_until INTEGER,
      disbanded INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL REFERENCES teams(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      alias TEXT NOT NULL,
      owner INTEGER NOT NULL CHECK (owner IN (0, 1)),
      status TEXT NOT NULL CHECK (status IN ('applying', 'approved', 'confirmed')),
      confirmed_version INTEGER,
      last_revision INTEGER NOT NULL DEFAULT 0,
      cleared_at INTEGER,
      joined_at INTEGER NOT NULL,
      UNIQUE (team_id, account_id)
    );

    CREATE INDEX IF NOT EXISTS idx_team_members_account ON team_members(account_id);
    CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members(team_id);

    CREATE TABLE IF NOT EXISTS owner_votes (
      team_id TEXT NOT NULL REFERENCES teams(id),
      voter_member_id TEXT NOT NULL REFERENCES team_members(id),
      candidate_member_id TEXT NOT NULL REFERENCES team_members(id),
      version INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (team_id, voter_member_id)
    );

    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL REFERENCES teams(id),
      token_hash TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL REFERENCES accounts(id),
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      consumed_at INTEGER,
      consumed_by TEXT REFERENCES accounts(id)
    );

    CREATE INDEX IF NOT EXISTS idx_invites_team ON invites(team_id);

    CREATE TABLE IF NOT EXISTS daily_contributions (
      team_id TEXT NOT NULL REFERENCES teams(id),
      member_id TEXT NOT NULL REFERENCES team_members(id),
      day TEXT NOT NULL,
      value INTEGER NOT NULL CHECK (value >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (team_id, member_id, day)
    );

    CREATE TABLE IF NOT EXISTS weekly_percentages (
      team_id TEXT NOT NULL REFERENCES teams(id),
      member_id TEXT NOT NULL REFERENCES team_members(id),
      monday TEXT NOT NULL,
      value INTEGER NOT NULL CHECK (value >= 0 AND value <= 100),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (team_id, member_id, monday)
    );

    CREATE TABLE IF NOT EXISTS team_footprints (
      team_id TEXT NOT NULL REFERENCES teams(id),
      day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (team_id, day)
    );

    CREATE TABLE IF NOT EXISTS high_fives (
      team_id TEXT NOT NULL REFERENCES teams(id),
      from_member_id TEXT NOT NULL REFERENCES team_members(id),
      to_member_id TEXT NOT NULL REFERENCES team_members(id),
      day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (team_id, from_member_id, to_member_id, day)
    );

    CREATE TABLE IF NOT EXISTS blocks (
      blocker_account_id TEXT NOT NULL REFERENCES accounts(id),
      blocked_account_id TEXT NOT NULL REFERENCES accounts(id),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (blocker_account_id, blocked_account_id)
    );

    CREATE TABLE IF NOT EXISTS idempotency (
      account_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      command_hash TEXT NOT NULL,
      status INTEGER NOT NULL,
      team_id TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, request_id)
    );

    CREATE TABLE IF NOT EXISTS nest_preferences (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      allow_reminders INTEGER NOT NULL DEFAULT 1 CHECK (allow_reminders IN (0, 1)),
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nests (
      id TEXT PRIMARY KEY,
      owner_account_id TEXT REFERENCES accounts(id),
      name TEXT NOT NULL,
      pet TEXT NOT NULL CHECK (pet IN ('cat', 'dog')),
      pet_name TEXT NOT NULL,
      paw_date TEXT,
      disbanded INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nest_members (
      id TEXT PRIMARY KEY,
      nest_id TEXT NOT NULL REFERENCES nests(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      alias TEXT NOT NULL,
      owner INTEGER NOT NULL CHECK (owner IN (0, 1)),
      joined_at INTEGER NOT NULL,
      UNIQUE (nest_id, account_id)
    );

    CREATE INDEX IF NOT EXISTS idx_nest_members_account ON nest_members(account_id);
    CREATE INDEX IF NOT EXISTS idx_nest_members_nest ON nest_members(nest_id);

    CREATE TABLE IF NOT EXISTS nest_invites (
      id TEXT PRIMARY KEY,
      nest_id TEXT NOT NULL REFERENCES nests(id),
      token_hash TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL REFERENCES accounts(id),
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      consumed_at INTEGER,
      consumed_by TEXT REFERENCES accounts(id)
    );

    CREATE INDEX IF NOT EXISTS idx_nest_invites_nest ON nest_invites(nest_id);

    CREATE TABLE IF NOT EXISTS nest_rows (
      id TEXT PRIMARY KEY,
      nest_id TEXT NOT NULL REFERENCES nests(id),
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_nest_rows_nest ON nest_rows(nest_id);

    CREATE TABLE IF NOT EXISTS nest_participants (
      id TEXT PRIMARY KEY,
      nest_id TEXT NOT NULL REFERENCES nests(id),
      row_id TEXT NOT NULL REFERENCES nest_rows(id),
      member_id TEXT NOT NULL REFERENCES nest_members(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      project_key TEXT NOT NULL,
      visibility TEXT NOT NULL CHECK (visibility IN ('percent', 'detail', 'private')),
      info_name TEXT,
      info_kind TEXT CHECK (info_kind IS NULL OR info_kind IN ('count', 'seconds', 'amount')),
      revision INTEGER NOT NULL DEFAULT 0,
      progress_date TEXT,
      progress_percent INTEGER CHECK (progress_percent IS NULL OR (progress_percent >= 0 AND progress_percent <= 100)),
      detail_value REAL,
      detail_target REAL,
      detail_unit TEXT,
      joined_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (row_id, member_id),
      UNIQUE (nest_id, account_id, project_key)
    );

    CREATE INDEX IF NOT EXISTS idx_nest_participants_account_key ON nest_participants(account_id, project_key);
    CREATE INDEX IF NOT EXISTS idx_nest_participants_nest ON nest_participants(nest_id);

    CREATE TABLE IF NOT EXISTS nest_footprints (
      nest_id TEXT NOT NULL REFERENCES nests(id),
      day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (nest_id, day)
    );

    CREATE TABLE IF NOT EXISTS nest_messages (
      id TEXT PRIMARY KEY,
      nest_id TEXT NOT NULL REFERENCES nests(id),
      from_member_id TEXT NOT NULL REFERENCES nest_members(id),
      to_member_id TEXT NOT NULL REFERENCES nest_members(id),
      row_id TEXT NOT NULL REFERENCES nest_rows(id),
      reaction TEXT NOT NULL CHECK (reaction IN ('highFive', 'flower', 'remind', 'petRemind', 'encourage')),
      phrase INTEGER,
      day TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_nest_messages_to ON nest_messages(nest_id, to_member_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS nest_reminder_limits (
      nest_id TEXT NOT NULL REFERENCES nests(id),
      from_member_id TEXT NOT NULL REFERENCES nest_members(id),
      to_member_id TEXT NOT NULL REFERENCES nest_members(id),
      row_id TEXT NOT NULL REFERENCES nest_rows(id),
      day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (nest_id, from_member_id, to_member_id, row_id, day)
    );

    CREATE TABLE IF NOT EXISTS nest_idempotency (
      account_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      command_hash TEXT NOT NULL,
      status INTEGER NOT NULL,
      nest_id TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, request_id)
    );
  `);

  // Keep the write fence in the shared database, including when reopened by V2.
  withTransaction(db, () => {
    const existing = db.prepare('PRAGMA table_info(nest_participants)').all();
    for (const [name, type] of Object.entries({
      grant_id: 'TEXT',
      grant_version: 'INTEGER NOT NULL DEFAULT 1',
      accepted_epoch: 'INTEGER NOT NULL DEFAULT 0',
      sync_state: "TEXT NOT NULL DEFAULT 'active'",
      confirmed_members: 'TEXT',
      expected_unit: 'TEXT',
      audience_scope: "TEXT NOT NULL DEFAULT 'confirmed'",
    })) {
      if (!existing.some((c) => c.name === name)) db.exec(`ALTER TABLE nest_participants ADD COLUMN ${name} ${type}`);
    }
    const rowCols = db.prepare('PRAGMA table_info(nest_rows)').all();
    if (!rowCols.some((c) => c.name === 'template_json')) {
      db.exec('ALTER TABLE nest_rows ADD COLUMN template_json TEXT;');
    }
    const memberCols = db.prepare('PRAGMA table_info(nest_members)').all();
    if (!memberCols.some((c) => c.name === 'nickname')) {
      db.exec('ALTER TABLE nest_members ADD COLUMN nickname TEXT;');
    }
    const msgCols = db.prepare('PRAGMA table_info(nest_messages)').all();
    if (!msgCols.some((c) => c.name === 'text')) {
      db.exec('ALTER TABLE nest_messages ADD COLUMN text TEXT;');
    }
    db.exec(`
      UPDATE nest_participants SET grant_id='grant_'||id WHERE grant_id IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS grant_identity ON nest_participants(grant_id);
      CREATE TRIGGER IF NOT EXISTS assign_grant AFTER INSERT ON nest_participants WHEN NEW.grant_id IS NULL BEGIN
        UPDATE nest_participants SET grant_id='grant_'||NEW.id WHERE id=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS sync_owners(account_id TEXT PRIMARY KEY, device_id TEXT, epoch INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      DROP TRIGGER IF EXISTS recovery_member_added;
      CREATE TRIGGER recovery_member_added AFTER INSERT ON nest_members BEGIN
        UPDATE nest_participants SET grant_version=grant_version+1,
          sync_state=CASE WHEN accepted_epoch>0 THEN 'paused' ELSE sync_state END
        WHERE nest_id=NEW.nest_id AND audience_scope!='nest';
      END;
      DROP TRIGGER IF EXISTS recovery_member_removed;
      CREATE TRIGGER recovery_member_removed AFTER DELETE ON nest_members BEGIN
        UPDATE nest_participants SET grant_version=grant_version+1,
          sync_state=CASE WHEN accepted_epoch>0 THEN 'paused' ELSE sync_state END
        WHERE nest_id=OLD.nest_id AND audience_scope!='nest';
      END;
      UPDATE nest_invites
        SET revoked_at = created_at
        WHERE revoked_at IS NULL AND consumed_at IS NULL
          AND created_by != COALESCE((SELECT owner_account_id FROM nests WHERE id = nest_invites.nest_id), '');
      CREATE TABLE IF NOT EXISTS match_keys(
       account_id TEXT NOT NULL REFERENCES accounts(id), version INTEGER NOT NULL,
       sealed TEXT NOT NULL, expires INTEGER, PRIMARY KEY(account_id,version));
      CREATE TABLE IF NOT EXISTS project_matches(
       account_id TEXT NOT NULL, project_key TEXT NOT NULL, version INTEGER NOT NULL,
       lookup TEXT NOT NULL, shape_hash TEXT NOT NULL, PRIMARY KEY(account_id,project_key),
       UNIQUE(account_id,version,lookup),
       FOREIGN KEY(account_id,version) REFERENCES match_keys(account_id,version) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS matched_grants(
       grant_id TEXT PRIMARY KEY REFERENCES nest_participants(grant_id) ON DELETE CASCADE,
       account_id TEXT NOT NULL, project_key TEXT NOT NULL,
       FOREIGN KEY(account_id,project_key) REFERENCES project_matches(account_id,project_key) ON DELETE CASCADE);
      CREATE TRIGGER IF NOT EXISTS match_remove AFTER DELETE ON nest_participants BEGIN
       DELETE FROM matched_grants WHERE grant_id=OLD.grant_id;
       DELETE FROM project_matches WHERE account_id=OLD.account_id AND project_key=OLD.project_key
         AND NOT EXISTS(SELECT 1 FROM matched_grants WHERE account_id=OLD.account_id AND project_key=OLD.project_key);
      END;
      CREATE TRIGGER IF NOT EXISTS match_account_deleted AFTER UPDATE OF deleted_at ON accounts WHEN NEW.deleted_at IS NOT NULL BEGIN
       DELETE FROM match_keys WHERE account_id=NEW.id;
      END;
      CREATE TABLE IF NOT EXISTS recovery_plans(id TEXT PRIMARY KEY, account_id TEXT NOT NULL, device_id TEXT NOT NULL, fingerprint TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS recovery_operations(account_id TEXT NOT NULL, request_id TEXT NOT NULL, device_id TEXT NOT NULL, digest TEXT NOT NULL, result TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(account_id,request_id));
    `);
  });
  const cols = db.prepare('PRAGMA table_info(teams)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'succession_until')) {
    db.exec('ALTER TABLE teams ADD COLUMN succession_until INTEGER;');
  }
  // Every team poll checks overdue transfers. Keep unrelated teams out of the index.
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_weekly_team_monday ON weekly_percentages(team_id, monday);
    CREATE INDEX IF NOT EXISTS idx_contributions_day ON daily_contributions(team_id, day, member_id, value)
      WHERE value > 0;
    CREATE INDEX IF NOT EXISTS idx_high_fives_received ON high_fives(team_id, to_member_id, day, from_member_id);
    CREATE INDEX IF NOT EXISTS idx_high_fives_sent ON high_fives(team_id, from_member_id, day, to_member_id);
    CREATE INDEX IF NOT EXISTS idx_teams_succession ON teams(succession_until)
      WHERE disbanded = 0 AND archived = 0 AND succession_until IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_teams_owner ON teams(owner_account_id)
      WHERE disbanded = 0 AND archived = 0;
    CREATE INDEX IF NOT EXISTS idx_match_keys_expires ON match_keys(expires) WHERE expires IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_matched_grants_project ON matched_grants(account_id, project_key);
    CREATE INDEX IF NOT EXISTS idx_recovery_plans_expires ON recovery_plans(expires);
    CREATE INDEX IF NOT EXISTS idx_recovery_plans_account ON recovery_plans(account_id);
    CREATE INDEX IF NOT EXISTS idx_recovery_operations_created ON recovery_operations(created);
  `);
}

export function hashDigest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function randomId(prefix: string, bytes = 12): string {
  return `${prefix}_${randomBytes(bytes).toString('hex')}`;
}

export function randomToken(prefix: string, bytes = 24): string {
  return `${prefix}_${randomBytes(bytes).toString('base64url')}`;
}

const INVITE_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** 8 位大写英文字母与数字邀请码，约 41 bit 随机空间。 */
export function randomInviteCode(length = 8): string {
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return result;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // 忽略回滚时的二次异常，保留原始错误
    }
    throw err;
  }
}
