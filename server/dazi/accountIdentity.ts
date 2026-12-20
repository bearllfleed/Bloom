import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  ACCOUNT_CODE_PURPOSES,
  ACCOUNT_PLATFORMS,
  type AccountCodePurpose,
  type AccountCommand,
  type AccountErrorCode,
  type AccountPlatform,
} from '../../src/domain/dazi/accountContract';
import {
  FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
} from '../../src/domain/dazi/recoveryContract';
import { withTransaction } from './db';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_RETRY_AFTER_SECONDS = 60;
export const CODE_COOLDOWN_MS = CODE_RETRY_AFTER_SECONDS * 1000;
export const CODE_MAX_ATTEMPTS = 5;

export const EMAIL_RATE_WINDOW_MS = 15 * 60 * 1000;
export const EMAIL_RATE_MAX_REQUESTS = 5;
export const SOURCE_RATE_WINDOW_MS = 15 * 60 * 1000;
export const SOURCE_RATE_MAX_REQUESTS = 30;

export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const ID_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const EMAIL_LOCAL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const EMAIL_DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const EMAIL_TLD_RE = /^[a-z]{2,63}$/;

const PURPOSE_SET: ReadonlySet<string> = new Set<AccountCodePurpose>(ACCOUNT_CODE_PURPOSES);
const PLATFORM_SET: ReadonlySet<string> = new Set<AccountPlatform>(ACCOUNT_PLATFORMS);

const FORBIDDEN_ACCOUNT_FIELD_SET: ReadonlySet<string> = new Set([
  ...FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  ...FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
  'role',
  'epoch',
  'tokenHash',
  'token_hash',
  'v2Token',
  'legacyToken',
  'maskedEmail',
  'masked_email',
  'accessToken',
  'access_token',
  'expiresAt',
  'expires_at',
  'deletedAt',
  'deleted_at',
  'userId',
  'user_id',
  'account',
  'session',
]);

export type AccountValidationResult<T> =
  { ok: true; value: T } | { ok: false; status: number; code: AccountErrorCode; error: string };

function fail(status: number, code: AccountErrorCode, error: string): AccountValidationResult<never> {
  return { ok: false, status, code, error };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.getOwnPropertyNames(obj).every((k) => allowed.includes(k));
}

function collectForbiddenFields(value: unknown, found: Set<string>, depth = 0): void {
  if (depth > 8 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      collectForbiddenFields(item, found, depth + 1);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_ACCOUNT_FIELD_SET.has(key)) {
      found.add(key);
    }
    collectForbiddenFields(obj[key], found, depth + 1);
  }
}

export function hmacHex(secret: string, domain: string, value: string): string {
  return createHmac('sha256', secret).update(`${domain}\0${value}`, 'utf8').digest('hex');
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length || a.length % 2 !== 0) return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function generateAccessToken(): string {
  return `ba_at_${randomBytes(32).toString('base64url')}`;
}

export function generateRefreshToken(): string {
  return `ba_rt_${randomBytes(32).toString('base64url')}`;
}

export function generateDisabledV2TokenHash(): string {
  return `m1_disabled_${randomBytes(24).toString('hex')}`;
}

export function computeEmailHmac(secret: string, normalizedEmail: string): string {
  return hmacHex(secret, 'bloom:account:email:v1', normalizedEmail);
}

export function computeCodeHmac(
  secret: string,
  params: {
    challengeId: string;
    purpose: AccountCodePurpose;
    emailHmac: string;
    salt: string;
    code: string;
  },
): string {
  return hmacHex(
    secret,
    'bloom:account:code:v1',
    `${params.challengeId}:${params.purpose}:${params.emailHmac}:${params.salt}:${params.code}`,
  );
}

export function computeAccessTokenHash(secret: string, token: string): string {
  return hmacHex(secret, 'bloom:account:access:v1', token);
}

export function computeRefreshTokenHash(secret: string, token: string): string {
  return hmacHex(secret, 'bloom:account:refresh:v1', token);
}

export function computeSourceRateKey(secret: string, source: string): string {
  const normalized = source.trim() || 'unknown';
  return hmacHex(secret, 'bloom:account:source:v1', normalized);
}

export function normalizeAndValidateEmail(raw: unknown): { ok: true; email: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || CONTROL_CHAR_RE.test(raw)) {
    return { ok: false, error: '邮箱格式无效' };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized.length < 3 || normalized.length > 254 || /\s/.test(normalized)) {
    return { ok: false, error: '邮箱格式无效' };
  }
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf('@')) {
    return { ok: false, error: '邮箱格式无效' };
  }
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);
  if (local.length > 64 || domain.length < 3 || domain.length > 253) {
    return { ok: false, error: '邮箱格式无效' };
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..') || !EMAIL_LOCAL_RE.test(local)) {
    return { ok: false, error: '邮箱格式无效' };
  }
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((label) => !EMAIL_DOMAIN_LABEL_RE.test(label))) {
    return { ok: false, error: '邮箱格式无效' };
  }
  const tld = labels[labels.length - 1] ?? '';
  if (!EMAIL_TLD_RE.test(tld)) {
    return { ok: false, error: '邮箱格式无效' };
  }
  return { ok: true, email: normalized };
}

export function maskEmail(normalizedEmail: string): string {
  const atIndex = normalizedEmail.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = normalizedEmail.slice(0, atIndex);
  const domain = normalizedEmail.slice(atIndex + 1);
  let maskedLocal: string;
  if (local.length <= 1) {
    maskedLocal = '*';
  } else if (local.length === 2) {
    maskedLocal = `${local[0]}*`;
  } else if (local.length <= 4) {
    maskedLocal = `${local[0]}***${local[local.length - 1]}`;
  } else {
    maskedLocal = `${local.slice(0, 2)}***${local[local.length - 1]}`;
  }
  return `${maskedLocal}@${domain}`;
}

export function parseBearerToken(authHeader: string | undefined): string | null {
  if (typeof authHeader !== 'string') return null;
  const trimmed = authHeader.trim();
  const match = /^Bearer\s+(\S+)$/.exec(trimmed);
  if (!match || !match[1]) return null;
  const token = match[1];
  if (CONTROL_CHAR_RE.test(token) || token.length < 12 || token.length > 512) return null;
  return token;
}

export function validateAccountRequestBody(raw: unknown): AccountValidationResult<AccountCommand> {
  const forbidden = new Set<string>();
  collectForbiddenFields(raw, forbidden);
  if (forbidden.size > 0) {
    return fail(400, 'FORBIDDEN_IDENTITY_FIELD', '请求包含禁止客户端自报的身份、设备或权限字段');
  }

  if (!isPlainObject(raw) || typeof raw.type !== 'string') {
    return fail(400, 'VALIDATION_ERROR', '请求体格式无效');
  }

  switch (raw.type) {
    case 'requestCode': {
      if (!hasOnlyKeys(raw, ['type', 'email', 'purpose'])) {
        return fail(400, 'VALIDATION_ERROR', '验证码请求包含未允许字段');
      }
      const emailRes = normalizeAndValidateEmail(raw.email);
      if (!emailRes.ok) {
        return fail(400, 'VALIDATION_ERROR', emailRes.error);
      }
      if (typeof raw.purpose !== 'string' || !PURPOSE_SET.has(raw.purpose)) {
        return fail(400, 'VALIDATION_ERROR', '验证码用途无效');
      }
      return {
        ok: true,
        value: {
          type: 'requestCode',
          email: emailRes.email,
          purpose: raw.purpose as AccountCodePurpose,
        },
      };
    }

    case 'verifyCode': {
      if (!hasOnlyKeys(raw, ['type', 'challengeId', 'code', 'deviceLabel', 'platform'])) {
        return fail(400, 'VALIDATION_ERROR', '验证码校验请求包含未允许字段');
      }
      if (typeof raw.challengeId !== 'string' || !ID_RE.test(raw.challengeId)) {
        return fail(400, 'VALIDATION_ERROR', '验证请求标识无效');
      }
      if (typeof raw.code !== 'string' || CONTROL_CHAR_RE.test(raw.code)) {
        return fail(400, 'VALIDATION_ERROR', '验证码格式无效');
      }
      const trimmedCode = raw.code.trim();
      if (trimmedCode.length < 1 || trimmedCode.length > 32) {
        return fail(400, 'VALIDATION_ERROR', '验证码格式无效');
      }
      if (typeof raw.deviceLabel !== 'string' || CONTROL_CHAR_RE.test(raw.deviceLabel)) {
        return fail(400, 'VALIDATION_ERROR', '设备名称格式无效');
      }
      const deviceLabel = raw.deviceLabel.trim();
      const labelLen = [...deviceLabel].length;
      if (labelLen < 1 || labelLen > 60) {
        return fail(400, 'VALIDATION_ERROR', '设备名称需在 1 至 60 个字符之间');
      }
      if (typeof raw.platform !== 'string' || !PLATFORM_SET.has(raw.platform)) {
        return fail(400, 'VALIDATION_ERROR', '设备平台必须为 ios 或 android');
      }
      return {
        ok: true,
        value: {
          type: 'verifyCode',
          challengeId: raw.challengeId,
          code: trimmedCode,
          deviceLabel,
          platform: raw.platform as AccountPlatform,
        },
      };
    }

    case 'refresh': {
      if (!hasOnlyKeys(raw, ['type', 'refreshToken'])) {
        return fail(400, 'VALIDATION_ERROR', '刷新请求包含未允许字段');
      }
      if (
        typeof raw.refreshToken !== 'string' ||
        CONTROL_CHAR_RE.test(raw.refreshToken) ||
        raw.refreshToken.trim().length < 8 ||
        raw.refreshToken.trim().length > 512
      ) {
        return fail(400, 'VALIDATION_ERROR', '刷新凭据格式无效');
      }
      return {
        ok: true,
        value: {
          type: 'refresh',
          refreshToken: raw.refreshToken.trim(),
        },
      };
    }

    case 'logout': {
      if (!hasOnlyKeys(raw, ['type'])) {
        return fail(400, 'VALIDATION_ERROR', '退出登录请求包含未允许字段');
      }
      return {
        ok: true,
        value: { type: 'logout' },
      };
    }

    case 'revokeDevice': {
      if (!hasOnlyKeys(raw, ['type', 'targetDeviceId', 'challengeId', 'code'])) {
        return fail(400, 'VALIDATION_ERROR', '撤销设备请求包含未允许字段');
      }
      if (typeof raw.targetDeviceId !== 'string' || !ID_RE.test(raw.targetDeviceId)) {
        return fail(400, 'VALIDATION_ERROR', '目标设备标识无效');
      }
      if (typeof raw.challengeId !== 'string' || !ID_RE.test(raw.challengeId)) {
        return fail(400, 'VALIDATION_ERROR', '验证请求标识无效');
      }
      if (typeof raw.code !== 'string' || CONTROL_CHAR_RE.test(raw.code)) {
        return fail(400, 'VALIDATION_ERROR', '验证码格式无效');
      }
      const trimmedCode = raw.code.trim();
      if (trimmedCode.length < 1 || trimmedCode.length > 32) {
        return fail(400, 'VALIDATION_ERROR', '验证码格式无效');
      }
      return {
        ok: true,
        value: {
          type: 'revokeDevice',
          targetDeviceId: raw.targetDeviceId,
          challengeId: raw.challengeId,
          code: trimmedCode,
        },
      };
    }

    default:
      return fail(400, 'VALIDATION_ERROR', '不支持的账号指令');
  }
}

function getColumnNames(db: DatabaseSync, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

function addColumnIfMissing(db: DatabaseSync, tableName: string, columnName: string, definitionSql: string): void {
  const cols = getColumnNames(db, tableName);
  if (!cols.has(columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql};`);
  }
}

type AccountMigration = {
  version: number;
  name: string;
  apply: (db: DatabaseSync) => void;
};

const ACCOUNT_MIGRATIONS: readonly AccountMigration[] = [
  {
    version: 1,
    name: 'm1_v1_core_identity',
    apply: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          subject TEXT NOT NULL UNIQUE,
          token_hash TEXT NOT NULL UNIQUE,
          tier TEXT NOT NULL CHECK (tier IN ('free', 'pro')),
          created_at INTEGER NOT NULL,
          deleted_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS account_identities (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          issuer TEXT NOT NULL CHECK (issuer IN ('email')),
          identifier_hmac TEXT NOT NULL,
          masked_identifier TEXT NOT NULL,
          verified_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          label TEXT NOT NULL,
          platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          revoked_at INTEGER,
          revoked_reason TEXT
        );

        CREATE TABLE IF NOT EXISTS account_sessions (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          device_id TEXT NOT NULL REFERENCES devices(id),
          family_id TEXT NOT NULL,
          generation INTEGER NOT NULL DEFAULT 1,
          access_token_hash TEXT NOT NULL UNIQUE,
          refresh_token_hash TEXT NOT NULL UNIQUE,
          access_expires_at INTEGER NOT NULL,
          refresh_expires_at INTEGER NOT NULL,
          rotated_at INTEGER,
          revoked_at INTEGER,
          revoked_reason TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS email_challenges (
          id TEXT PRIMARY KEY,
          account_id TEXT REFERENCES accounts(id),
          purpose TEXT NOT NULL CHECK (purpose IN ('login', 'register', 'recover', 'revoke')),
          email_hmac TEXT NOT NULL,
          masked_email TEXT NOT NULL DEFAULT '***',
          salt TEXT NOT NULL,
          code_hmac TEXT NOT NULL,
          is_decoy INTEGER NOT NULL DEFAULT 0 CHECK (is_decoy IN (0, 1)),
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          consumed_at INTEGER,
          invalidated_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS account_rate_limits (
          bucket_key TEXT PRIMARY KEY,
          count INTEGER NOT NULL,
          window_started_at INTEGER NOT NULL,
          window_reset_at INTEGER NOT NULL,
          last_sent_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 2,
    name: 'm1_v2_rotation_and_lifecycle',
    apply: (db) => {
      addColumnIfMissing(db, 'account_identities', 'deleted_at', 'INTEGER');
      addColumnIfMissing(db, 'devices', 'platform', "TEXT NOT NULL DEFAULT 'ios'");
      addColumnIfMissing(db, 'devices', 'revoked_reason', 'TEXT');
      addColumnIfMissing(db, 'account_sessions', 'family_id', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'account_sessions', 'generation', 'INTEGER NOT NULL DEFAULT 1');
      addColumnIfMissing(db, 'account_sessions', 'rotated_at', 'INTEGER');
      addColumnIfMissing(db, 'account_sessions', 'revoked_reason', 'TEXT');
      addColumnIfMissing(db, 'email_challenges', 'masked_email', "TEXT NOT NULL DEFAULT '***'");
      addColumnIfMissing(db, 'email_challenges', 'salt', "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, 'email_challenges', 'is_decoy', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing(db, 'email_challenges', 'invalidated_at', 'INTEGER');

      db.exec(`
        UPDATE account_sessions SET family_id = id WHERE family_id = '';

        DROP INDEX IF EXISTS idx_account_identities_unique;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_account_identities_active_lookup
          ON account_identities(issuer, identifier_hmac) WHERE deleted_at IS NULL;

        CREATE INDEX IF NOT EXISTS idx_account_identities_account
          ON account_identities(account_id);
        CREATE INDEX IF NOT EXISTS idx_devices_account
          ON devices(account_id);
        CREATE INDEX IF NOT EXISTS idx_account_sessions_account
          ON account_sessions(account_id);
        CREATE INDEX IF NOT EXISTS idx_account_sessions_device
          ON account_sessions(device_id);
        CREATE INDEX IF NOT EXISTS idx_account_sessions_family
          ON account_sessions(family_id);
        CREATE INDEX IF NOT EXISTS idx_email_challenges_lookup
          ON email_challenges(email_hmac, purpose);
        CREATE INDEX IF NOT EXISTS idx_account_rate_limits_reset
          ON account_rate_limits(window_reset_at);
      `);
    },
  },
  {
    version: 3,
    name: 'm3_v3_unified_auth_purpose',
    apply: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS email_challenges_v3 (
          id TEXT PRIMARY KEY,
          account_id TEXT REFERENCES accounts(id),
          purpose TEXT NOT NULL CHECK (purpose IN ('auth', 'login', 'register', 'recover', 'revoke')),
          email_hmac TEXT NOT NULL,
          masked_email TEXT NOT NULL DEFAULT '***',
          salt TEXT NOT NULL DEFAULT '',
          code_hmac TEXT NOT NULL,
          is_decoy INTEGER NOT NULL DEFAULT 0 CHECK (is_decoy IN (0, 1)),
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          consumed_at INTEGER,
          invalidated_at INTEGER
        );
        INSERT INTO email_challenges_v3
          (id, account_id, purpose, email_hmac, masked_email, salt, code_hmac, is_decoy, attempts, max_attempts, created_at, expires_at, consumed_at, invalidated_at)
        SELECT id, account_id, purpose, email_hmac, masked_email, salt, code_hmac, is_decoy, attempts, max_attempts, created_at, expires_at, consumed_at, invalidated_at
        FROM email_challenges;
        DROP TABLE email_challenges;
        ALTER TABLE email_challenges_v3 RENAME TO email_challenges;
        CREATE INDEX IF NOT EXISTS idx_email_challenges_lookup
          ON email_challenges(email_hmac, purpose);
      `);
    },
  },
];

export function ensureAccountSchema(db: DatabaseSync, now: number): void {
  db.exec('PRAGMA foreign_keys = ON;');
  withTransaction(db, () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS account_schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);

    const appliedRows = db.prepare('SELECT version FROM account_schema_migrations').all() as { version: number }[];
    const appliedVersions = new Set(appliedRows.map((row) => row.version));

    for (const migration of ACCOUNT_MIGRATIONS) {
      if (appliedVersions.has(migration.version)) continue;
      migration.apply(db);
      db.prepare('INSERT INTO account_schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        now,
      );
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='sync_owners'").get())
      db.exec(`CREATE TRIGGER IF NOT EXISTS stop_revoked_owner AFTER UPDATE OF revoked_at ON devices
      WHEN NEW.revoked_at IS NOT NULL AND EXISTS(SELECT 1 FROM sync_owners WHERE account_id=NEW.account_id AND device_id=NEW.id)
      BEGIN
        UPDATE sync_owners SET device_id=NULL,epoch=epoch+1,updated_at=NEW.revoked_at WHERE account_id=NEW.account_id;
        UPDATE nest_participants SET sync_state='paused',grant_version=grant_version+1,confirmed_members=NULL WHERE account_id=NEW.account_id;
      END`);
  });
}
