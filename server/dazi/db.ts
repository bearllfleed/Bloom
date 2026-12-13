import { createHash, randomBytes } from 'node:crypto';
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

  const cols = db.prepare('PRAGMA table_info(teams)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'succession_until')) {
    db.exec('ALTER TABLE teams ADD COLUMN succession_until INTEGER;');
  }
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
