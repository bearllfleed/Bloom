import { purgeV2Account } from './nestService';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { matchLocaleTag, type AppLocale } from '../../src/i18n/locale';
import type {
  AccountCodePurpose,
  AccountCommand,
  AccountErrorCode,
  AccountPlatform,
  AccountSession,
  DoneData,
  RequestCodeCommand,
  RequestCodeData,
  RevokeDeviceCommand,
  VerifyCodeCommand,
} from '../../src/domain/dazi/accountContract';
import type { DeviceSummary } from '../../src/domain/dazi/recoveryContract';
import {
  ACCESS_TOKEN_TTL_MS,
  CODE_COOLDOWN_MS,
  CODE_MAX_ATTEMPTS,
  CODE_RETRY_AFTER_SECONDS,
  CODE_TTL_MS,
  EMAIL_RATE_MAX_REQUESTS,
  EMAIL_RATE_WINDOW_MS,
  REFRESH_TOKEN_TTL_MS,
  SOURCE_RATE_MAX_REQUESTS,
  SOURCE_RATE_WINDOW_MS,
  computeAccessTokenHash,
  computeCodeHmac,
  computeEmailHmac,
  computeRefreshTokenHash,
  computeSourceRateKey,
  constantTimeHexEqual,
  ensureAccountSchema,
  generateAccessToken,
  generateDisabledV2TokenHash,
  generateOtpCode,
  generateRefreshToken,
  hmacHex,
  maskEmail,
  parseBearerToken,
  validateAccountRequestBody,
} from './accountIdentity';
import { randomId, withTransaction } from './db';
import type { NestAccount, NestTier } from './nestService';

export const DELIVERY_UNAVAILABLE_SYMBOL = Symbol.for('bloom.dazi.account.deliveryUnavailable');

export function markDeliveryUnavailable<T extends (...args: never[]) => unknown>(fn: T): T {
  Object.defineProperty(fn, DELIVERY_UNAVAILABLE_SYMBOL, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return fn;
}

function isDeliveryUnavailableFn(fn: unknown): boolean {
  return typeof fn === 'function' && (fn as unknown as Record<symbol, unknown>)[DELIVERY_UNAVAILABLE_SYMBOL] === true;
}

function computeSecretVerifier(secret: string, salt: string): string {
  const mac = createHmac('sha256', secret).update(`bloom:account:secret-verifier:v1\0${salt}`, 'utf8').digest();
  return createHash('sha256').update(mac).digest('hex');
}

function ensureAndVerifySecretMarker(db: DatabaseSync, secret: string, now: number): void {
  withTransaction(db, () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS account_service_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    const saltRow = db.prepare("SELECT value FROM account_service_meta WHERE key = 'secret_salt'").get() as
      { value: string } | undefined;
    const verifierRow = db.prepare("SELECT value FROM account_service_meta WHERE key = 'secret_verifier'").get() as
      { value: string } | undefined;

    if (!saltRow && !verifierRow) {
      const salt = randomBytes(16).toString('hex');
      const verifier = computeSecretVerifier(secret, salt);
      db.prepare(
        `INSERT INTO account_service_meta (key, value, updated_at)
         VALUES ('secret_salt', ?, ?), ('secret_verifier', ?, ?)`,
      ).run(salt, now, verifier, now);
      return;
    }

    if (!saltRow || !verifierRow) {
      throw new Error('账号库签名校验元数据损坏，已拒绝启动');
    }

    const expectedVerifier = computeSecretVerifier(secret, saltRow.value);
    if (!constantTimeHexEqual(expectedVerifier, verifierRow.value)) {
      throw new Error('签名密钥与持久化账号库不匹配，请核对 BLOOM_ACCOUNT_SECRET 或 --secret');
    }
  });
}

export type AccountServiceOptions = {
  clock?: () => number;
  secret: string;
  deliverCode: (email: string, code: string, purpose: string, locale?: AppLocale) => Promise<void>;
};

export type AccountExecuteResult = {
  status: number;
  body: unknown;
};

export type AuthenticatedAccount = {
  account: NestAccount;
  deviceId: string;
};

type AuthSessionRow = {
  account_id: string;
  subject: string;
  tier: NestTier;
  device_id: string;
  access_expires_at: number;
  session_revoked_at: number | null;
  device_revoked_at: number | null;
  account_deleted_at: number | null;
};

type ChallengeRow = {
  id: string;
  account_id: string | null;
  purpose: AccountCodePurpose;
  email_hmac: string;
  masked_email: string;
  salt: string;
  code_hmac: string;
  is_decoy: number;
  attempts: number;
  max_attempts: number;
  created_at: number;
  expires_at: number;
  consumed_at: number | null;
  invalidated_at: number | null;
};

type RefreshSessionRow = {
  id: string;
  account_id: string;
  device_id: string;
  family_id: string;
  generation: number;
  refresh_expires_at: number;
  rotated_at: number | null;
  session_revoked_at: number | null;
  device_revoked_at: number | null;
  account_deleted_at: number | null;
  subject: string;
  masked_identifier: string | null;
};

type DeviceTableRow = {
  id: string;
  label: string;
  platform: AccountPlatform;
  last_seen_at: number;
  revoked_at: number | null;
};

type RateLimitRow = {
  bucket_key: string;
  count: number;
  window_started_at: number;
  window_reset_at: number;
  last_sent_at: number;
};

function okResult<TData>(data: TData): AccountExecuteResult {
  return {
    status: 200,
    body: {
      ok: true,
      data,
    },
  };
}

function errorResult(status: number, code: AccountErrorCode, error: string): AccountExecuteResult {
  return {
    status,
    body: {
      ok: false,
      code,
      error,
    },
  };
}

export class AccountService {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  private readonly secret: string;
  private readonly deliverCode: (email: string, code: string, purpose: string, locale?: AppLocale) => Promise<void>;

  constructor(db: DatabaseSync, options: AccountServiceOptions) {
    if (!options || typeof options.secret !== 'string' || options.secret.trim().length === 0) {
      throw new Error('AccountService 必须提供非空签名密钥 secret');
    }
    if (typeof options.deliverCode !== 'function') {
      throw new Error('AccountService 必须提供 deliverCode 发信边界函数');
    }
    this.db = db;
    this.clock = options.clock ?? (() => Date.now());
    this.secret = options.secret;
    this.deliverCode = options.deliverCode;

    ensureAccountSchema(this.db, this.clock());
    ensureAndVerifySecretMarker(this.db, this.secret, this.clock());
  }

  authenticate(authHeader: string | undefined): AuthenticatedAccount | null {
    const token = parseBearerToken(authHeader);
    if (!token || !token.startsWith('ba_at_')) return null;

    const accessHash = computeAccessTokenHash(this.secret, token);
    const now = this.clock();

    const row = this.db
      .prepare(
        `SELECT
           a.id AS account_id,
           a.subject AS subject,
           a.tier AS tier,
           s.device_id AS device_id,
           s.access_expires_at AS access_expires_at,
           s.revoked_at AS session_revoked_at,
           d.revoked_at AS device_revoked_at,
           a.deleted_at AS account_deleted_at
         FROM account_sessions s
         JOIN devices d ON d.id = s.device_id AND d.account_id = s.account_id
         JOIN accounts a ON a.id = s.account_id
         JOIN account_identities ai ON ai.account_id = a.id AND ai.deleted_at IS NULL
         WHERE s.access_token_hash = ?
         LIMIT 1`,
      )
      .get(accessHash) as AuthSessionRow | undefined;

    if (!row) return null;
    if (row.account_deleted_at !== null) return null;
    if (row.session_revoked_at !== null) return null;
    if (row.device_revoked_at !== null) return null;
    if (row.access_expires_at <= now) return null;

    return {
      account: {
        id: row.account_id,
        subject: row.subject,
        tier: row.tier,
      },
      deviceId: row.device_id,
    };
  }

  listDevices(accountId: string): DeviceSummary[] {
    if (typeof accountId !== 'string' || accountId.length === 0) return [];
    const activeAccount = this.db
      .prepare('SELECT id FROM accounts WHERE id = ? AND deleted_at IS NULL')
      .get(accountId) as { id: string } | undefined;
    if (!activeAccount) return [];

    const rows = this.db
      .prepare(
        `SELECT id, label, platform, last_seen_at, revoked_at
         FROM devices
         WHERE account_id = ?
         ORDER BY created_at DESC, id ASC`,
      )
      .all(accountId) as DeviceTableRow[];

    return rows.map((row) => ({
      deviceId: row.id,
      label: row.label,
      platform: row.platform,
      role: row.revoked_at !== null ? 'revoked' : 'read_only',
      lastSeenAt: row.last_seen_at,
      ...(row.revoked_at !== null ? { revokedAt: row.revoked_at } : {}),
    }));
  }

  /** 注销并彻底清理正式身份、设备、会话与待验证请求；保留 accounts 墓碑以拒绝旧凭证复活。 */
  deleteAccount(accountId: string): { deleted: true } {
    const now = this.clock();
    return withTransaction(this.db, () => {
      const account = this.db.prepare('SELECT id, deleted_at FROM accounts WHERE id = ?').get(accountId) as
        { id: string; deleted_at: number | null } | undefined;

      if (!account) {
        return { deleted: true };
      }

      this.db
        .prepare(
          `UPDATE account_sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoked_reason = COALESCE(revoked_reason, 'account_deleted')
           WHERE account_id = ? AND revoked_at IS NULL`,
        )
        .run(now, accountId);

      this.db
        .prepare(
          `UPDATE devices
           SET revoked_at = COALESCE(revoked_at, ?),
               revoked_reason = COALESCE(revoked_reason, 'account_deleted')
           WHERE account_id = ? AND revoked_at IS NULL`,
        )
        .run(now, accountId);

      this.db
        .prepare(
          `UPDATE email_challenges
           SET invalidated_at = COALESCE(invalidated_at, ?)
           WHERE account_id = ? AND consumed_at IS NULL AND invalidated_at IS NULL`,
        )
        .run(now, accountId);

      this.db.prepare('DELETE FROM account_identities WHERE account_id = ?').run(accountId);

      if (account.deleted_at === null) {
        if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='nests'").get()) {
          purgeV2Account(this.db, accountId, now);
          for (const table of ['recovery_operations', 'recovery_plans', 'sync_owners'])
            this.db.prepare('DELETE FROM ' + table + ' WHERE account_id=?').run(accountId);
        }
        this.db
          .prepare('UPDATE accounts SET token_hash = ?, deleted_at = ? WHERE id = ?')
          .run(generateDisabledV2TokenHash(), now, accountId);
      }

      return { deleted: true };
    });
  }

  async execute(
    body: unknown,
    authHeader: string | undefined,
    source: string,
    acceptLanguage?: string,
  ): Promise<AccountExecuteResult> {
    const validated = validateAccountRequestBody(body);
    if (!validated.ok) {
      return errorResult(validated.status, validated.code, validated.error);
    }

    const command: AccountCommand = validated.value;
    switch (command.type) {
      case 'requestCode':
        return this.handleRequestCode(
          command,
          authHeader,
          source,
          matchLocaleTag(acceptLanguage?.split(',')[0]) ?? undefined,
        );
      case 'verifyCode':
        return this.handleVerifyCode(command);
      case 'refresh':
        return this.handleRefresh(command.refreshToken);
      case 'logout':
        return this.handleLogout(authHeader);
      case 'revokeDevice':
        return this.handleRevokeDevice(command, authHeader);
    }
  }

  private async handleRequestCode(
    cmd: RequestCodeCommand,
    authHeader: string | undefined,
    source: string,
    locale?: AppLocale,
  ): Promise<AccountExecuteResult> {
    let authenticatedAccountId: string | null = null;
    const emailHmac = computeEmailHmac(this.secret, cmd.email);

    if (cmd.purpose === 'revoke') {
      const auth = this.authenticate(authHeader);
      if (!auth) {
        return errorResult(401, 'SESSION_EXPIRED', '登录已失效，请重新登录');
      }
      const identity = this.db
        .prepare(
          `SELECT identifier_hmac
           FROM account_identities
           WHERE account_id = ? AND issuer = 'email' AND deleted_at IS NULL
           LIMIT 1`,
        )
        .get(auth.account.id) as { identifier_hmac: string } | undefined;

      if (!identity || !constantTimeHexEqual(identity.identifier_hmac, emailHmac)) {
        return errorResult(403, 'EMAIL_MISMATCH', '请输入当前登录账号绑定的邮箱');
      }
      authenticatedAccountId = auth.account.id;
    }

    if (isDeliveryUnavailableFn(this.deliverCode)) {
      return errorResult(503, 'DELIVERY_FAILED', '验证码发送渠道当前不可用，请开启本机测试邮箱或配置发信渠道');
    }

    const sourceKey = computeSourceRateKey(this.secret, source);
    const cooldownBucketKey = `cooldown:${hmacHex(this.secret, 'bloom:account:cooldown:v1', `${cmd.purpose}:${emailHmac}`)}`;
    const emailBucketKey = `email:${emailHmac}`;
    const sourceBucketKey = `source:${sourceKey}`;

    const prep = withTransaction(this.db, () => {
      const now = this.clock();
      this.db.prepare('DELETE FROM account_rate_limits WHERE window_reset_at <= ?').run(now);

      const cooldownRow = this.db
        .prepare('SELECT * FROM account_rate_limits WHERE bucket_key = ?')
        .get(cooldownBucketKey) as RateLimitRow | undefined;
      if (cooldownRow && cooldownRow.last_sent_at + CODE_COOLDOWN_MS > now) {
        const waitSeconds = Math.max(1, Math.ceil((cooldownRow.last_sent_at + CODE_COOLDOWN_MS - now) / 1000));
        return {
          ok: false as const,
          result: errorResult(429, 'RATE_LIMITED', `请求过于频繁，请 ${waitSeconds} 秒后再试`),
        };
      }

      const emailRow = this.db.prepare('SELECT * FROM account_rate_limits WHERE bucket_key = ?').get(emailBucketKey) as
        RateLimitRow | undefined;
      if (emailRow && emailRow.window_reset_at > now && emailRow.count >= EMAIL_RATE_MAX_REQUESTS) {
        return {
          ok: false as const,
          result: errorResult(429, 'RATE_LIMITED', '该邮箱获取验证码次数过多，请稍后再试'),
        };
      }

      const sourceRow = this.db
        .prepare('SELECT * FROM account_rate_limits WHERE bucket_key = ?')
        .get(sourceBucketKey) as RateLimitRow | undefined;
      if (sourceRow && sourceRow.window_reset_at > now && sourceRow.count >= SOURCE_RATE_MAX_REQUESTS) {
        return {
          ok: false as const,
          result: errorResult(429, 'RATE_LIMITED', '当前请求过于频繁，请稍后再试'),
        };
      }

      this.upsertRateLimit(cooldownBucketKey, now, CODE_COOLDOWN_MS, false);
      this.upsertRateLimit(emailBucketKey, now, EMAIL_RATE_WINDOW_MS, true);
      this.upsertRateLimit(sourceBucketKey, now, SOURCE_RATE_WINDOW_MS, true);

      const activeIdentity = this.db
        .prepare(
          `SELECT ai.account_id
           FROM account_identities ai
           JOIN accounts a ON a.id = ai.account_id
           WHERE ai.issuer = 'email'
             AND ai.identifier_hmac = ?
             AND ai.deleted_at IS NULL
             AND a.deleted_at IS NULL
           LIMIT 1`,
        )
        .get(emailHmac) as { account_id: string } | undefined;

      let isDecoy = false;
      let boundAccountId: string | null = null;

      if (cmd.purpose === 'auth') {
        boundAccountId = activeIdentity?.account_id ?? null;
      } else if (cmd.purpose === 'register') {
        if (activeIdentity) {
          // 抗枚举：已注册邮箱仍返回同构成功响应，但不泄露状态、不发信、不允许绕过登录。
          isDecoy = true;
        }
      } else if (cmd.purpose === 'login' || cmd.purpose === 'recover') {
        if (activeIdentity) {
          boundAccountId = activeIdentity.account_id;
        } else {
          // 抗枚举：未注册邮箱仍返回同构成功响应并落库哑挑战，防止枚举注册状态。
          isDecoy = true;
        }
      } else {
        boundAccountId = authenticatedAccountId;
      }

      this.db
        .prepare(
          `UPDATE email_challenges
           SET invalidated_at = ?
           WHERE email_hmac = ? AND purpose = ? AND consumed_at IS NULL AND invalidated_at IS NULL`,
        )
        .run(now, emailHmac, cmd.purpose);

      const challengeId = randomId('chl');
      const salt = randomBytes(16).toString('hex');
      const maskedEmail = maskEmail(cmd.email);
      const expiresAt = now + CODE_TTL_MS;
      const plainCode = isDecoy ? null : generateOtpCode();
      const codeHmac = isDecoy
        ? hmacHex(this.secret, 'bloom:account:decoy:v1', randomBytes(32).toString('hex'))
        : computeCodeHmac(this.secret, {
            challengeId,
            purpose: cmd.purpose,
            emailHmac,
            salt,
            code: plainCode!,
          });

      this.db
        .prepare(
          `INSERT INTO email_challenges (
             id, account_id, purpose, email_hmac, masked_email, salt, code_hmac,
             is_decoy, attempts, max_attempts, created_at, expires_at, consumed_at, invalidated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL, NULL)`,
        )
        .run(
          challengeId,
          boundAccountId,
          cmd.purpose,
          emailHmac,
          maskedEmail,
          salt,
          codeHmac,
          isDecoy ? 1 : 0,
          CODE_MAX_ATTEMPTS,
          now,
          expiresAt,
        );

      return {
        ok: true as const,
        challengeId,
        expiresAt,
        isDecoy,
        plainCode,
      };
    });

    if (!prep.ok) {
      return prep.result;
    }

    if (!prep.isDecoy && prep.plainCode !== null) {
      try {
        await this.deliverCode(cmd.email, prep.plainCode, cmd.purpose, locale);
      } catch {
        withTransaction(this.db, () => {
          const failNow = this.clock();
          this.db
            .prepare(
              `UPDATE email_challenges
               SET invalidated_at = COALESCE(invalidated_at, ?)
               WHERE id = ?`,
            )
            .run(failNow, prep.challengeId);
          if (cmd.purpose === 'revoke') {
            this.db.prepare('DELETE FROM account_rate_limits WHERE bucket_key = ?').run(cooldownBucketKey);
          }
        });
        if (cmd.purpose === 'revoke') {
          return errorResult(503, 'DELIVERY_FAILED', '验证码发送失败，请稍后重试');
        }
        // 非已登录用途在发信异常时已作废失败挑战，并返回与哑挑战完全同构的响应，避免泄漏账号是否存在。
      }
    }

    const data: RequestCodeData = {
      challengeId: prep.challengeId,
      expiresAt: prep.expiresAt,
      retryAfterSeconds: CODE_RETRY_AFTER_SECONDS,
    };
    return okResult(data);
  }

  private upsertRateLimit(bucketKey: string, now: number, windowMs: number, incrementExisting: boolean): void {
    const existing = this.db.prepare('SELECT * FROM account_rate_limits WHERE bucket_key = ?').get(bucketKey) as
      RateLimitRow | undefined;

    if (!existing || existing.window_reset_at <= now || !incrementExisting) {
      this.db
        .prepare(
          `INSERT INTO account_rate_limits (bucket_key, count, window_started_at, window_reset_at, last_sent_at)
           VALUES (?, 1, ?, ?, ?)
           ON CONFLICT(bucket_key) DO UPDATE SET
             count = 1,
             window_started_at = excluded.window_started_at,
             window_reset_at = excluded.window_reset_at,
             last_sent_at = excluded.last_sent_at`,
        )
        .run(bucketKey, now, now + windowMs, now);
      return;
    }

    this.db
      .prepare(
        `UPDATE account_rate_limits
         SET count = count + 1, last_sent_at = ?
         WHERE bucket_key = ?`,
      )
      .run(now, bucketKey);
  }

  private handleVerifyCode(cmd: VerifyCodeCommand): AccountExecuteResult {
    return withTransaction(this.db, () => {
      const now = this.clock();
      const challenge = this.db.prepare('SELECT * FROM email_challenges WHERE id = ?').get(cmd.challengeId) as
        ChallengeRow | undefined;

      if (!challenge) {
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效');
      }
      if (challenge.purpose === 'revoke') {
        return errorResult(400, 'PURPOSE_MISMATCH', '该验证码仅用于撤销设备，不能用于登录或注册');
      }
      if (challenge.attempts >= challenge.max_attempts) {
        return errorResult(429, 'TOO_MANY_ATTEMPTS', '验证错误次数过多，请重新获取验证码');
      }
      if (challenge.consumed_at !== null || challenge.invalidated_at !== null) {
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效，请核对或重新获取');
      }
      if (challenge.expires_at <= now) {
        return errorResult(401, 'CODE_EXPIRED', '验证码已过期，请重新获取');
      }

      const expectedHmac = computeCodeHmac(this.secret, {
        challengeId: challenge.id,
        purpose: challenge.purpose,
        emailHmac: challenge.email_hmac,
        salt: challenge.salt,
        code: cmd.code,
      });

      const matches = challenge.is_decoy === 0 && constantTimeHexEqual(expectedHmac, challenge.code_hmac);
      if (!matches) {
        const nextAttempts = challenge.attempts + 1;
        this.db.prepare('UPDATE email_challenges SET attempts = ? WHERE id = ?').run(nextAttempts, challenge.id);
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效，请核对或重新获取');
      }

      const consumeRes = this.db
        .prepare(
          `UPDATE email_challenges
           SET consumed_at = ?
           WHERE id = ? AND consumed_at IS NULL AND invalidated_at IS NULL`,
        )
        .run(now, challenge.id);
      if (consumeRes.changes !== 1) {
        return errorResult(400, 'INVALID_CODE', '验证码已失效，请重新获取');
      }

      let accountId: string;
      let subject: string;
      let maskedEmail = challenge.masked_email;

      if (challenge.purpose === 'auth') {
        const activeAccount = this.db
          .prepare(
            `SELECT a.id AS account_id, a.subject AS subject, ai.masked_identifier AS masked_identifier
             FROM account_identities ai
             JOIN accounts a ON a.id = ai.account_id
             WHERE ai.issuer = 'email'
               AND ai.identifier_hmac = ?
               AND ai.deleted_at IS NULL
               AND a.deleted_at IS NULL
             LIMIT 1`,
          )
          .get(challenge.email_hmac) as { account_id: string; subject: string; masked_identifier: string } | undefined;

        if (activeAccount) {
          accountId = activeAccount.account_id;
          subject = activeAccount.subject;
          maskedEmail = activeAccount.masked_identifier;
        } else {
          accountId = randomId('acct');
          subject = randomId('sub');
          const identityId = randomId('ident');

          this.db
            .prepare(
              `INSERT INTO accounts (id, subject, token_hash, tier, created_at, deleted_at)
               VALUES (?, ?, ?, 'free', ?, NULL)`,
            )
            .run(accountId, subject, generateDisabledV2TokenHash(), now);

          this.db
            .prepare(
              `INSERT INTO account_identities (
                 id, account_id, issuer, identifier_hmac, masked_identifier,
                 verified_at, created_at, updated_at, deleted_at
               ) VALUES (?, ?, 'email', ?, ?, ?, ?, ?, NULL)`,
            )
            .run(identityId, accountId, challenge.email_hmac, maskedEmail, now, now, now);
        }
      } else if (challenge.purpose === 'register') {
        const existingIdentity = this.db
          .prepare(
            `SELECT ai.account_id
             FROM account_identities ai
             JOIN accounts a ON a.id = ai.account_id
             WHERE ai.issuer = 'email'
               AND ai.identifier_hmac = ?
               AND ai.deleted_at IS NULL
               AND a.deleted_at IS NULL
             LIMIT 1`,
          )
          .get(challenge.email_hmac) as { account_id: string } | undefined;

        if (existingIdentity) {
          return errorResult(409, 'ACCOUNT_ALREADY_EXISTS', '该邮箱已注册，请直接登录');
        }

        accountId = randomId('acct');
        subject = randomId('sub');
        const identityId = randomId('ident');

        this.db
          .prepare(
            `INSERT INTO accounts (id, subject, token_hash, tier, created_at, deleted_at)
             VALUES (?, ?, ?, 'free', ?, NULL)`,
          )
          .run(accountId, subject, generateDisabledV2TokenHash(), now);

        this.db
          .prepare(
            `INSERT INTO account_identities (
               id, account_id, issuer, identifier_hmac, masked_identifier,
               verified_at, created_at, updated_at, deleted_at
             ) VALUES (?, ?, 'email', ?, ?, ?, ?, ?, NULL)`,
          )
          .run(identityId, accountId, challenge.email_hmac, maskedEmail, now, now, now);
      } else {
        const activeAccount = this.db
          .prepare(
            `SELECT a.id AS account_id, a.subject AS subject, ai.masked_identifier AS masked_identifier
             FROM account_identities ai
             JOIN accounts a ON a.id = ai.account_id
             WHERE ai.issuer = 'email'
               AND ai.identifier_hmac = ?
               AND ai.deleted_at IS NULL
               AND a.deleted_at IS NULL
             LIMIT 1`,
          )
          .get(challenge.email_hmac) as { account_id: string; subject: string; masked_identifier: string } | undefined;

        if (!activeAccount || (challenge.account_id !== null && activeAccount.account_id !== challenge.account_id)) {
          return errorResult(401, 'ACCOUNT_NOT_AVAILABLE', '账号不可用，请确认后重试');
        }

        accountId = activeAccount.account_id;
        subject = activeAccount.subject;
        maskedEmail = activeAccount.masked_identifier;

        if (challenge.purpose === 'recover') {
          this.db
            .prepare(
              `UPDATE account_sessions
               SET revoked_at = COALESCE(revoked_at, ?),
                   revoked_reason = COALESCE(revoked_reason, 'recover')
               WHERE account_id = ? AND revoked_at IS NULL`,
            )
            .run(now, accountId);

          this.db
            .prepare(
              `UPDATE devices
               SET revoked_at = COALESCE(revoked_at, ?),
                   revoked_reason = COALESCE(revoked_reason, 'recover')
               WHERE account_id = ? AND revoked_at IS NULL`,
            )
            .run(now, accountId);
        }
      }

      const deviceId = randomId('dev');
      this.db
        .prepare(
          `INSERT INTO devices (
             id, account_id, label, platform, created_at, last_seen_at, revoked_at, revoked_reason
           ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`,
        )
        .run(deviceId, accountId, cmd.deviceLabel, cmd.platform, now, now);

      const session = this.issueSession({
        accountId,
        deviceId,
        familyId: randomId('fam'),
        generation: 1,
        subject,
        maskedEmail,
        now,
      });

      return okResult(session);
    });
  }

  private handleRefresh(refreshToken: string): AccountExecuteResult {
    if (!refreshToken.startsWith('ba_rt_')) {
      return errorResult(401, 'SESSION_EXPIRED', '登录凭据无效或已过期，请重新验证');
    }

    const refreshHash = computeRefreshTokenHash(this.secret, refreshToken);

    return withTransaction(this.db, () => {
      const now = this.clock();
      const row = this.db
        .prepare(
          `SELECT
             s.id AS id,
             s.account_id AS account_id,
             s.device_id AS device_id,
             s.family_id AS family_id,
             s.generation AS generation,
             s.refresh_expires_at AS refresh_expires_at,
             s.rotated_at AS rotated_at,
             s.revoked_at AS session_revoked_at,
             d.revoked_at AS device_revoked_at,
             a.deleted_at AS account_deleted_at,
             a.subject AS subject,
             ai.masked_identifier AS masked_identifier
           FROM account_sessions s
           JOIN devices d ON d.id = s.device_id AND d.account_id = s.account_id
           JOIN accounts a ON a.id = s.account_id
           LEFT JOIN account_identities ai ON ai.account_id = a.id AND ai.deleted_at IS NULL
           WHERE s.refresh_token_hash = ?
           LIMIT 1`,
        )
        .get(refreshHash) as RefreshSessionRow | undefined;

      if (!row || row.account_deleted_at !== null || !row.masked_identifier) {
        return errorResult(401, 'SESSION_EXPIRED', '登录会话已失效，请重新验证');
      }

      if (row.rotated_at !== null) {
        // RFC 9700 §4.14：检测到已轮换刷新令牌被再次使用，立即吊销整个会话家族及对应设备。
        this.db
          .prepare(
            `UPDATE account_sessions
             SET revoked_at = COALESCE(revoked_at, ?),
                 revoked_reason = 'refresh_reuse_detected'
             WHERE family_id = ? AND revoked_at IS NULL`,
          )
          .run(now, row.family_id);

        this.db
          .prepare(
            `UPDATE devices
             SET revoked_at = COALESCE(revoked_at, ?),
                 revoked_reason = 'refresh_reuse_detected'
             WHERE id = ? AND account_id = ? AND revoked_at IS NULL`,
          )
          .run(now, row.device_id, row.account_id);

        return errorResult(401, 'SESSION_EXPIRED', '检测到登录凭据异常复用，当前设备会话已撤销，请重新验证');
      }

      if (row.session_revoked_at !== null || row.device_revoked_at !== null) {
        return errorResult(401, 'SESSION_EXPIRED', '当前设备会话已撤销，请重新验证');
      }

      if (row.refresh_expires_at <= now) {
        return errorResult(401, 'SESSION_EXPIRED', '登录凭据已过期，请重新验证');
      }

      const rotateRes = this.db
        .prepare(
          `UPDATE account_sessions
           SET rotated_at = ?, revoked_at = ?, revoked_reason = 'rotated'
           WHERE id = ? AND rotated_at IS NULL AND revoked_at IS NULL`,
        )
        .run(now, now, row.id);

      if (rotateRes.changes !== 1) {
        return errorResult(401, 'SESSION_EXPIRED', '登录会话已失效，请重新验证');
      }

      this.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(now, row.device_id);

      const session = this.issueSession({
        accountId: row.account_id,
        deviceId: row.device_id,
        familyId: row.family_id,
        generation: row.generation + 1,
        subject: row.subject,
        maskedEmail: row.masked_identifier,
        now,
      });

      return okResult(session);
    });
  }

  private handleLogout(authHeader: string | undefined): AccountExecuteResult {
    const auth = this.authenticate(authHeader);
    if (!auth) {
      return errorResult(401, 'SESSION_EXPIRED', '登录已失效，请重新登录');
    }

    return withTransaction(this.db, () => {
      const now = this.clock();
      this.db
        .prepare(
          `UPDATE account_sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoked_reason = COALESCE(revoked_reason, 'logout')
           WHERE account_id = ? AND device_id = ? AND revoked_at IS NULL`,
        )
        .run(now, auth.account.id, auth.deviceId);

      this.db
        .prepare(
          `UPDATE devices
           SET revoked_at = COALESCE(revoked_at, ?),
               revoked_reason = COALESCE(revoked_reason, 'logout')
           WHERE id = ? AND account_id = ? AND revoked_at IS NULL`,
        )
        .run(now, auth.deviceId, auth.account.id);

      const data: DoneData = { done: true };
      return okResult(data);
    });
  }

  private handleRevokeDevice(cmd: RevokeDeviceCommand, authHeader: string | undefined): AccountExecuteResult {
    const auth = this.authenticate(authHeader);
    if (!auth) {
      return errorResult(401, 'SESSION_EXPIRED', '登录已失效，请重新登录');
    }

    return withTransaction(this.db, () => {
      const now = this.clock();

      const identity = this.db
        .prepare(
          `SELECT identifier_hmac
           FROM account_identities
           WHERE account_id = ? AND issuer = 'email' AND deleted_at IS NULL
           LIMIT 1`,
        )
        .get(auth.account.id) as { identifier_hmac: string } | undefined;

      if (!identity) {
        return errorResult(401, 'SESSION_EXPIRED', '账号身份已失效');
      }

      const challenge = this.db.prepare('SELECT * FROM email_challenges WHERE id = ?').get(cmd.challengeId) as
        ChallengeRow | undefined;

      if (!challenge || challenge.account_id !== auth.account.id) {
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效');
      }
      if (challenge.purpose !== 'revoke') {
        return errorResult(400, 'PURPOSE_MISMATCH', '撤销设备必须使用专属的设备撤销验证码');
      }
      if (!constantTimeHexEqual(challenge.email_hmac, identity.identifier_hmac)) {
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效');
      }
      if (challenge.attempts >= challenge.max_attempts) {
        return errorResult(429, 'TOO_MANY_ATTEMPTS', '验证错误次数过多，请重新获取验证码');
      }
      if (challenge.consumed_at !== null || challenge.invalidated_at !== null) {
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效，请核对或重新获取');
      }
      if (challenge.expires_at <= now) {
        return errorResult(401, 'CODE_EXPIRED', '验证码已过期，请重新获取');
      }

      const expectedHmac = computeCodeHmac(this.secret, {
        challengeId: challenge.id,
        purpose: challenge.purpose,
        emailHmac: challenge.email_hmac,
        salt: challenge.salt,
        code: cmd.code,
      });

      const matches = challenge.is_decoy === 0 && constantTimeHexEqual(expectedHmac, challenge.code_hmac);
      if (!matches) {
        const nextAttempts = challenge.attempts + 1;
        this.db.prepare('UPDATE email_challenges SET attempts = ? WHERE id = ?').run(nextAttempts, challenge.id);
        return errorResult(400, 'INVALID_CODE', '验证码无效或已失效，请核对或重新获取');
      }

      const consumeRes = this.db
        .prepare(
          `UPDATE email_challenges
           SET consumed_at = ?
           WHERE id = ? AND consumed_at IS NULL AND invalidated_at IS NULL`,
        )
        .run(now, challenge.id);
      if (consumeRes.changes !== 1) {
        return errorResult(400, 'INVALID_CODE', '验证码已失效，请重新获取');
      }

      if (cmd.targetDeviceId === auth.deviceId) {
        return errorResult(400, 'CANNOT_REVOKE_CURRENT_DEVICE', '不能在此处撤销当前设备，请使用退出登录');
      }

      const targetDevice = this.db
        .prepare('SELECT id FROM devices WHERE id = ? AND account_id = ?')
        .get(cmd.targetDeviceId, auth.account.id) as { id: string } | undefined;

      if (!targetDevice) {
        return errorResult(404, 'DEVICE_NOT_FOUND', '目标设备不存在或不属于当前账号');
      }

      this.db
        .prepare(
          `UPDATE account_sessions
           SET revoked_at = COALESCE(revoked_at, ?),
               revoked_reason = COALESCE(revoked_reason, 'device_revoked')
           WHERE account_id = ? AND device_id = ? AND revoked_at IS NULL`,
        )
        .run(now, auth.account.id, targetDevice.id);

      this.db
        .prepare(
          `UPDATE devices
           SET revoked_at = COALESCE(revoked_at, ?),
               revoked_reason = COALESCE(revoked_reason, 'device_revoked')
           WHERE id = ? AND account_id = ? AND revoked_at IS NULL`,
        )
        .run(now, targetDevice.id, auth.account.id);

      const data: DoneData = { done: true };
      return okResult(data);
    });
  }

  private issueSession(params: {
    accountId: string;
    deviceId: string;
    familyId: string;
    generation: number;
    subject: string;
    maskedEmail: string;
    now: number;
  }): AccountSession {
    const sessionId = randomId('ses');
    const accessToken = generateAccessToken();
    const refreshToken = generateRefreshToken();
    const accessExpiresAt = params.now + ACCESS_TOKEN_TTL_MS;
    const refreshExpiresAt = params.now + REFRESH_TOKEN_TTL_MS;

    const accessHash = computeAccessTokenHash(this.secret, accessToken);
    const refreshHash = computeRefreshTokenHash(this.secret, refreshToken);

    this.db
      .prepare(
        `INSERT INTO account_sessions (
           id, account_id, device_id, family_id, generation,
           access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at,
           rotated_at, revoked_at, revoked_reason, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`,
      )
      .run(
        sessionId,
        params.accountId,
        params.deviceId,
        params.familyId,
        params.generation,
        accessHash,
        refreshHash,
        accessExpiresAt,
        refreshExpiresAt,
        params.now,
      );

    return {
      accessToken,
      refreshToken,
      expiresAt: accessExpiresAt,
      subject: params.subject,
      deviceId: params.deviceId,
      maskedEmail: params.maskedEmail,
    };
  }
}
