import type { DatabaseSync } from 'node:sqlite';
import type { Pet } from '../../src/domain/dazi/contract';
import type {
  AudienceScope,
  Nest,
  NestCommand,
  NestInvite,
  NestMember,
  NestMessage,
  NestReply,
  NestRequest,
  NestRow,
  Participant,
  ProjectKind,
  PublishItem,
  Reaction,
  SharedProjectTemplate,
  ShareInfo,
  Snapshot,
  Visibility,
} from '../../src/domain/dazi/nest';
import { MEMBER_INBOX } from '../../src/domain/dazi/nest';
import { beijingDate } from '../../src/domain/dazi/rules';
import { hashDigest, randomId, randomInviteCode, randomToken, withTransaction } from './db';
import { validateSharedProjectTemplate } from './nestValidate';

export type NestTier = 'free' | 'pro';

export type NestAccount = {
  id: string;
  subject: string;
  tier: NestTier;
};

export type NestServiceResult =
  { ok: true; status: number; reply: NestReply } | { ok: false; status: number; error: string };

type NestTableRow = {
  id: string;
  owner_account_id: string | null;
  name: string;
  pet: Pet;
  pet_name: string;
  paw_date: string | null;
  disbanded: number;
  archived: number;
  created_at: number;
  updated_at: number;
};

type NestMemberRow = {
  id: string;
  nest_id: string;
  account_id: string;
  alias: string;
  nickname?: string | null;
  owner: number;
  joined_at: number;
};

type NestInviteRow = {
  id: string;
  nest_id: string;
  token_hash: string;
  created_by: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
  consumed_at: number | null;
  consumed_by: string | null;
};

type NestParticipantRow = {
  sync_state?: string;
  audience_scope?: string;
  id: string;
  nest_id: string;
  row_id: string;
  member_id: string;
  account_id: string;
  project_key: string;
  visibility: Visibility;
  info_name: string | null;
  info_kind: ProjectKind | null;
  revision: number;
  progress_date: string | null;
  progress_percent: number | null;
  detail_value: number | null;
  detail_target: number | null;
  detail_unit: string | null;
  joined_at: number;
  updated_at: number;
};

type NestMessageRow = {
  id: string;
  nest_id: string;
  from_member_id: string;
  to_member_id: string;
  row_id: string;
  reaction: Reaction;
  phrase: number | null;
  text?: string | null;
  day: string;
  created_at: number;
};

type IdempotencyRow = {
  account_id: string;
  request_id: string;
  command_hash: string;
  status: number;
  nest_id: string | null;
  error: string | null;
  created_at: number;
};

type EphemeralNestInvite = {
  token: string;
  inviteId: string;
  nestId: string;
};

const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_NEST_MEMBERS = 8;
const MAX_PARTICIPATING_NESTS = 10;
const MAX_MESSAGES_PER_NEST = 100;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function isQuietHoursBeijing(now: number): boolean {
  const shifted = new Date(now + 8 * 3_600_000);
  const hour = shifted.getUTCHours();
  return hour >= 22 || hour < 8;
}

// 收件箱沿用消息表的外键、推送及已读机制。内部地址不符合公开项目 ID 格式，
// 没有参与者，不会出现在项目列表中，也不能被加入。
function inboxRowId(nestId: string) {
  return '@inbox/' + nestId;
}

function removeMemberCleanup(db: DatabaseSync, nest: NestTableRow, target: NestMemberRow, now: number): void {
  db.prepare('DELETE FROM nest_participants WHERE nest_id = ? AND member_id = ?').run(nest.id, target.id);
  db.prepare(
    'DELETE FROM nest_rows WHERE nest_id = ? AND id != ? AND id NOT IN (SELECT DISTINCT row_id FROM nest_participants WHERE nest_id = ?)',
  ).run(nest.id, inboxRowId(nest.id), nest.id);
  db.prepare('DELETE FROM nest_messages WHERE nest_id = ? AND (from_member_id = ? OR to_member_id = ?)').run(
    nest.id,
    target.id,
    target.id,
  );
  db.prepare('DELETE FROM nest_reminder_limits WHERE nest_id = ? AND (from_member_id = ? OR to_member_id = ?)').run(
    nest.id,
    target.id,
    target.id,
  );
  db.prepare(
    'UPDATE nest_invites SET revoked_at = ? WHERE nest_id = ? AND created_by = ? AND revoked_at IS NULL AND consumed_at IS NULL',
  ).run(now, nest.id, target.account_id);
  db.prepare('DELETE FROM nest_members WHERE id = ?').run(target.id);

  const remaining = db
    .prepare('SELECT * FROM nest_members WHERE nest_id = ? ORDER BY joined_at ASC, id ASC')
    .all(nest.id) as NestMemberRow[];

  if (remaining.length === 0) {
    db.prepare(
      'UPDATE nest_invites SET revoked_at = ? WHERE nest_id = ? AND revoked_at IS NULL AND consumed_at IS NULL',
    ).run(now, nest.id);
    db.prepare('DELETE FROM nest_messages WHERE nest_id = ?').run(nest.id);
    db.prepare('DELETE FROM nest_reminder_limits WHERE nest_id = ?').run(nest.id);
    db.prepare('DELETE FROM nest_participants WHERE nest_id = ?').run(nest.id);
    db.prepare('DELETE FROM nest_rows WHERE nest_id = ?').run(nest.id);
    db.prepare('DELETE FROM nest_footprints WHERE nest_id = ?').run(nest.id);
    db.prepare('UPDATE nests SET archived = 1, owner_account_id = NULL, updated_at = ? WHERE id = ?').run(now, nest.id);
    return;
  }

  if (target.owner === 1) {
    const nextOwner = remaining[0]!;
    db.prepare('UPDATE nest_members SET owner = 0 WHERE nest_id = ?').run(nest.id);
    db.prepare('UPDATE nest_members SET owner = 1 WHERE id = ?').run(nextOwner.id);
    db.prepare('UPDATE nests SET owner_account_id = ?, updated_at = ? WHERE id = ?').run(
      nextOwner.account_id,
      now,
      nest.id,
    );
    return;
  }

  db.prepare('UPDATE nests SET updated_at = ? WHERE id = ?').run(now, nest.id);
}

/** 从 V2 小窝、分享行、消息与偏好表中彻底清理已注销账号的可见信息。 */
export function purgeV2Account(db: DatabaseSync, accountId: string, now: number): void {
  const nests = db
    .prepare(
      `SELECT n.* FROM nests n
       JOIN nest_members m ON m.nest_id = n.id
       WHERE m.account_id = ? AND n.disbanded = 0 AND n.archived = 0`,
    )
    .all(accountId) as NestTableRow[];

  for (const nest of nests) {
    const member = db
      .prepare('SELECT * FROM nest_members WHERE nest_id = ? AND account_id = ?')
      .get(nest.id, accountId) as NestMemberRow | undefined;
    if (member) {
      const freshNest = db
        .prepare('SELECT * FROM nests WHERE id = ? AND disbanded = 0 AND archived = 0')
        .get(nest.id) as NestTableRow | undefined;
      if (freshNest) {
        removeMemberCleanup(db, freshNest, member, now);
      }
    }
  }

  db.prepare('UPDATE nest_invites SET revoked_at = ? WHERE created_by = ? AND revoked_at IS NULL').run(now, accountId);
  db.prepare('DELETE FROM nest_preferences WHERE account_id = ?').run(accountId);
  db.prepare('DELETE FROM nest_idempotency WHERE account_id = ?').run(accountId);
}

export class NestService {
  private readonly db: DatabaseSync;
  private readonly reads;
  private readonly clock: () => number;
  private readonly ephemeralInvites = new Map<string, EphemeralNestInvite>();
  private readonly onDeleteV1Account?: (accountId: string, now: number) => void;

  constructor(
    db: DatabaseSync,
    clock: () => number = () => Date.now(),
    onDeleteV1Account?: (accountId: string, now: number) => void,
  ) {
    this.db = db;
    this.reads = {
      visibleNests: db.prepare(`SELECT n.* FROM nests n
         JOIN nest_members m ON m.nest_id = n.id
         WHERE m.account_id = ? AND n.disbanded = 0 AND n.archived = 0
         ORDER BY n.created_at ASC, n.id ASC`),
      rowDefinitions: db.prepare(
        'SELECT id, template_json FROM nest_rows WHERE nest_id = ? ORDER BY created_at ASC, id ASC',
      ),
      participants: db.prepare('SELECT * FROM nest_participants WHERE nest_id = ? ORDER BY joined_at ASC, id ASC'),
      footprints: db.prepare('SELECT COUNT(*) AS cnt FROM nest_footprints WHERE nest_id = ?'),
      messages: db.prepare(`SELECT * FROM nest_messages
           WHERE nest_id = ? AND to_member_id = ?
           ORDER BY created_at DESC, id DESC
           LIMIT ?`),
      members: db.prepare('SELECT * FROM nest_members WHERE nest_id = ? ORDER BY joined_at ASC, id ASC'),
    };
    this.clock = clock;
    this.onDeleteV1Account = onDeleteV1Account;
  }

  now(): number {
    return this.clock();
  }

  authenticate(authHeader: string | undefined): NestAccount | null {
    if (!authHeader) return null;
    const match = /^Bearer\s+(\S+)$/.exec(authHeader.trim());
    if (!match || !match[1]) return null;
    const tokenHash = hashDigest(match[1]);
    const row = this.db
      .prepare('SELECT id, subject, tier FROM accounts WHERE token_hash = ? AND deleted_at IS NULL')
      .get(tokenHash) as NestAccount | undefined;
    if (!row) return null;
    return row;
  }

  execute(account: NestAccount, body: NestRequest): NestServiceResult {
    return withTransaction(this.db, () => this.executeInTransaction(account, body, false));
  }

  // V3 authenticates and checks the device, epoch and audience under this same write lock.
  executeInTransaction(account: NestAccount, body: NestRequest, authenticated: boolean): NestServiceResult {
    const now = this.now();
    if (body.command.type === 'list') {
      return {
        ok: true,
        status: 200,
        reply: this.buildReply(account, now),
      };
    }
    if (body.command.type === 'preview') {
      const previewRes = this.handlePreview(body.command.token, now);
      if (!previewRes.ok) {
        return { ok: false, status: previewRes.status, error: previewRes.error };
      }
      return {
        ok: true,
        status: 200,
        reply: this.buildReply(account, now, { preview: previewRes.preview }),
      };
    }
    if (!authenticated && this.db.prepare('SELECT 1 FROM sync_owners WHERE account_id=? AND epoch>0').get(account.id)) {
      return { ok: false, status: 426, error: 'V2_UPGRADE_REQUIRED' };
    }
    const commandHash = hashDigest(stableStringify(body.command));
    const existing = this.db
      .prepare('SELECT * FROM nest_idempotency WHERE account_id = ? AND request_id = ?')
      .get(account.id, body.requestId) as IdempotencyRow | undefined;
    if (existing) {
      return this.handleIdempotentRetry(account, body, commandHash, existing, now);
    }
    const outcome = this.dispatchCommand(account, body.command, body.requestId, now);
    if (body.command.type !== 'deleteAccount') {
      const nestId =
        outcome.ok && outcome.nestIdForIdem !== undefined
          ? outcome.nestIdForIdem
          : 'nestId' in body.command
            ? body.command.nestId
            : null;
      this.db
        .prepare(
          'INSERT INTO nest_idempotency (account_id, request_id, command_hash, status, nest_id, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(account.id, body.requestId, commandHash, outcome.status, nestId, outcome.ok ? null : outcome.error, now);
    }
    if (!outcome.ok) {
      return { ok: false, status: outcome.status, error: outcome.error };
    }
    if (body.command.type === 'deleteAccount') {
      return {
        ok: true,
        status: outcome.status,
        reply: {
          subject: account.subject,
          pro: account.tier === 'pro',
          allowReminders: true,
          nests: [],
          ownKeys: [],
        },
      };
    }
    return {
      ok: true,
      status: outcome.status,
      reply: this.buildReply(account, now, {
        ...(outcome.replyNestId !== undefined ? { nestId: outcome.replyNestId } : {}),
        ...(outcome.token !== undefined ? { token: outcome.token } : {}),
      }),
    };
  }

  private handleIdempotentRetry(
    account: NestAccount,
    body: NestRequest,
    commandHash: string,
    existing: IdempotencyRow,
    now: number,
  ): NestServiceResult {
    if (existing.command_hash !== commandHash) {
      return { ok: false, status: 409, error: '请求标识冲突，请重试' };
    }
    if (existing.status >= 400) {
      return { ok: false, status: existing.status, error: existing.error ?? '请求已失败' };
    }

    const cmd = body.command;
    switch (cmd.type) {
      case 'create': {
        const nestId = existing.nest_id;
        const stillMember = nestId ? this.isActiveMember(nestId, account.id) : false;
        return {
          ok: true,
          status: 200,
          reply: this.buildReply(account, now, stillMember && nestId ? { nestId } : {}),
        };
      }
      case 'join': {
        const nestId = existing.nest_id;
        if (!nestId || !this.isActiveMember(nestId, account.id)) {
          return { ok: false, status: 403, error: '你已不在该小窝或邀请已失效' };
        }
        return {
          ok: true,
          status: 200,
          reply: this.buildReply(account, now, { nestId }),
        };
      }
      case 'invite': {
        const me = this.getMemberRow(cmd.nestId, account.id);
        if (!this.isActiveMember(cmd.nestId, account.id) || !me || me.owner !== 1) {
          return { ok: false, status: 403, error: '只有小窝创建者可以邀请朋友' };
        }
        const eph = this.ephemeralInvites.get(`${account.id}:${body.requestId}`);
        if (!eph) {
          return { ok: false, status: 409, error: '邀请已生成，如需新邀请码请重新生成' };
        }
        const inv = this.db.prepare('SELECT * FROM nest_invites WHERE id = ?').get(eph.inviteId) as
          NestInviteRow | undefined;
        if (!inv || inv.revoked_at !== null || inv.consumed_at !== null || inv.expires_at <= now) {
          this.ephemeralInvites.delete(`${account.id}:${body.requestId}`);
          return { ok: false, status: 409, error: '邀请已失效，请重新生成' };
        }
        return {
          ok: true,
          status: 200,
          reply: this.buildReply(account, now, { token: eph.token }),
        };
      }
      case 'edit':
      case 'revokeInvite':
      case 'removeMember':
      case 'publish':
      case 'react': {
        if (!this.isActiveMember(cmd.nestId, account.id)) {
          return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
        }
        return {
          ok: true,
          status: 200,
          reply: this.buildReply(account, now),
        };
      }
      case 'visibility':
      case 'sync': {
        const me = this.getMemberRow(cmd.nestId, account.id);
        const nest = this.getActiveNestRow(cmd.nestId);
        if (!nest || !me) {
          return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
        }
        const part = this.getParticipantRow(cmd.nestId, cmd.rowId, me.id);
        if (!part) {
          return { ok: false, status: 403, error: '该分享已停止或不存在' };
        }
        return {
          ok: true,
          status: 200,
          reply: this.buildReply(account, now),
        };
      }
      default:
        return {
          ok: true,
          status: 200,
          reply: this.buildReply(account, now),
        };
    }
  }

  private dispatchCommand(
    account: NestAccount,
    cmd: Exclude<NestCommand, { type: 'list' | 'preview' }>,
    requestId: string,
    now: number,
  ):
    | { ok: true; status: number; replyNestId?: string; nestIdForIdem?: string; token?: string }
    | { ok: false; status: number; error: string } {
    switch (cmd.type) {
      case 'create':
        return this.handleCreate(account, cmd.alias, cmd.nickname, cmd.name, cmd.pet, cmd.petName, now);
      case 'edit':
        return this.handleEdit(account.id, cmd.nestId, cmd.name, cmd.pet, cmd.petName, now);
      case 'invite':
        return this.handleInvite(account.id, cmd.nestId, requestId, now);
      case 'revokeInvite':
        return this.handleRevokeInvite(account.id, cmd.nestId, now);
      case 'join':
        return this.handleJoin(account.id, cmd.token, cmd.alias, cmd.nickname, now);
      case 'removeMember':
        return this.handleRemoveMember(account.id, cmd.nestId, cmd.memberId, now);
      case 'leave':
        return this.handleLeave(account.id, cmd.nestId, now);
      case 'disband':
        return this.handleDisband(account.id, cmd.nestId, now);
      case 'publish':
        return this.handlePublish(account, cmd.nestId, cmd.items, now);
      case 'visibility':
        return this.handleVisibility(account.id, cmd.nestId, cmd.rowId, cmd.info, cmd.audienceScope, now);
      case 'unshare':
        return this.handleUnshare(account.id, cmd.nestId, cmd.rowId, now);
      case 'sync':
        return this.handleSync(account.id, cmd.nestId, cmd.rowId, cmd.revision, cmd.progress, now);
      case 'react':
        return this.handleReact(
          account.id,
          cmd.nestId,
          cmd.rowId,
          cmd.memberId,
          cmd.reaction,
          cmd.phrase,
          cmd.text,
          now,
        );
      case 'preferences':
        return this.handlePreferences(account.id, cmd.allowReminders, now);
      case 'deleteAccount':
        return this.handleDeleteAccount(account.id, now);
    }
  }

  private handlePreview(
    token: string,
    now: number,
  ): { ok: true; status: 200; preview: NestInvite } | { ok: false; status: number; error: string } {
    const tokenHash = hashDigest(token);
    const invite = this.db.prepare('SELECT * FROM nest_invites WHERE token_hash = ?').get(tokenHash) as
      NestInviteRow | undefined;
    if (!invite) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    if (invite.revoked_at !== null) {
      return { ok: false, status: 410, error: '这份邀请已被撤回，请让朋友重新邀请' };
    }
    if (invite.consumed_at !== null) {
      return { ok: false, status: 410, error: '这份邀请已被使用，请让朋友重新邀请' };
    }
    if (invite.expires_at <= now) {
      return { ok: false, status: 410, error: '这份邀请已过期，请让朋友重新邀请' };
    }
    const nest = this.getActiveNestRow(invite.nest_id);
    if (!nest || invite.created_by !== nest.owner_account_id) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    const members = this.listMembers(nest.id);
    if (members.length >= MAX_NEST_MEMBERS) {
      return { ok: false, status: 410, error: '小窝成员人数已满' };
    }
    const owner = members.find((m) => m.owner === 1);
    if (!owner) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    return {
      ok: true,
      status: 200,
      preview: {
        name: nest.name,
        pet: nest.pet,
        petName: nest.pet_name,
        ownerAlias: owner.nickname || owner.alias || '小窝创建者',
        memberCount: members.length,
        expiresAt: invite.expires_at,
      },
    };
  }

  private handleCreate(
    account: NestAccount,
    alias: string | undefined,
    nickname: string | undefined,
    name: string,
    pet: Pet,
    petName: string,
    now: number,
  ):
    | { ok: true; status: 200; replyNestId: string; nestIdForIdem: string }
    | { ok: false; status: number; error: string } {
    if (this.countParticipatingNests(account.id) >= MAX_PARTICIPATING_NESTS) {
      return { ok: false, status: 403, error: '同时参与的小窝数量已达上限' };
    }
    const nestId = randomId('nest', 10);
    const memberId = randomId('nmem', 10);
    const storedNickname = nickname?.trim() || null;
    const storedAlias = storedNickname ?? alias ?? '';

    this.db
      .prepare(
        `INSERT INTO nests (id, owner_account_id, name, pet, pet_name, paw_date, disbanded, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, 0, 0, ?, ?)`,
      )
      .run(nestId, account.id, name, pet, petName, now, now);

    this.db
      .prepare(
        'INSERT INTO nest_members (id, nest_id, account_id, alias, nickname, owner, joined_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
      )
      .run(memberId, nestId, account.id, storedAlias, storedNickname, now);

    return { ok: true, status: 200, replyNestId: nestId, nestIdForIdem: nestId };
  }

  private handleEdit(
    accountId: string,
    nestId: string,
    name: string,
    pet: Pet,
    petName: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me) {
      return { ok: false, status: 404, error: '未找到该小窝' };
    }
    if (me.owner !== 1) {
      return { ok: false, status: 403, error: '只有队主可以修改小窝资料' };
    }
    this.db
      .prepare('UPDATE nests SET name = ?, pet = ?, pet_name = ?, updated_at = ? WHERE id = ?')
      .run(name, pet, petName, now, nestId);
    return { ok: true, status: 200 };
  }

  private handleInvite(
    accountId: string,
    nestId: string,
    requestId: string,
    now: number,
  ): { ok: true; status: 200; token: string } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me || me.owner !== 1) {
      return { ok: false, status: 403, error: '只有小窝创建者可以邀请朋友' };
    }
    if (this.listMembers(nestId).length >= MAX_NEST_MEMBERS) {
      return { ok: false, status: 409, error: '小窝成员人数已满' };
    }

    this.revokeAllActiveInvitesForNest(nestId, now);

    const inviteId = randomId('ninv', 10);
    let token = '';
    let tokenHash = '';
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = randomInviteCode();
      const candidateHash = hashDigest(candidate);
      const exists = this.db.prepare('SELECT 1 FROM nest_invites WHERE token_hash = ?').get(candidateHash);
      if (!exists) {
        token = candidate;
        tokenHash = candidateHash;
        break;
      }
    }
    if (!token) {
      return { ok: false, status: 503, error: '邀请码生成失败，请稍后重试' };
    }
    const expiresAt = now + INVITE_TTL_MS;

    this.db
      .prepare(
        `INSERT INTO nest_invites (id, nest_id, token_hash, created_by, created_at, expires_at, revoked_at, consumed_at, consumed_by)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`,
      )
      .run(inviteId, nestId, tokenHash, accountId, now, expiresAt);

    this.ephemeralInvites.set(`${accountId}:${requestId}`, { token, inviteId, nestId });
    return { ok: true, status: 200, token };
  }

  private handleRevokeInvite(
    accountId: string,
    nestId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me || me.owner !== 1) {
      return { ok: false, status: 403, error: '只有小窝创建者可以撤回邀请' };
    }
    this.revokeAllActiveInvitesForNest(nestId, now);
    return { ok: true, status: 200 };
  }

  private handleJoin(
    accountId: string,
    token: string,
    alias: string | undefined,
    nickname: string | undefined,
    now: number,
  ):
    | { ok: true; status: 200; replyNestId: string; nestIdForIdem: string }
    | { ok: false; status: number; error: string } {
    const tokenHash = hashDigest(token);
    const invite = this.db.prepare('SELECT * FROM nest_invites WHERE token_hash = ?').get(tokenHash) as
      NestInviteRow | undefined;
    if (!invite) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    if (invite.revoked_at !== null) {
      return { ok: false, status: 410, error: '这份邀请已被撤回，请让朋友重新邀请' };
    }
    if (invite.expires_at <= now) {
      return { ok: false, status: 410, error: '这份邀请已过期，请让朋友重新邀请' };
    }
    if (invite.consumed_at !== null) {
      if (invite.consumed_by === accountId && this.isActiveMember(invite.nest_id, accountId)) {
        return { ok: true, status: 200, replyNestId: invite.nest_id, nestIdForIdem: invite.nest_id };
      }
      return { ok: false, status: 409, error: '这份邀请已被使用，请让朋友重新邀请' };
    }

    const nest = this.getActiveNestRow(invite.nest_id);
    if (!nest || invite.created_by !== nest.owner_account_id) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    const existingMember = this.getMemberRow(nest.id, accountId);
    if (existingMember) {
      return { ok: false, status: 409, error: '你已加入该小窝' };
    }
    const members = this.listMembers(nest.id);
    if (members.length >= MAX_NEST_MEMBERS) {
      return { ok: false, status: 410, error: '小窝成员人数已满' };
    }
    if (alias !== undefined && nickname === undefined && members.some((m) => m.alias === alias)) {
      return { ok: false, status: 409, error: '小窝内已有成员使用该代称，请更换其他代称后再加入' };
    }
    if (this.countParticipatingNests(accountId) >= MAX_PARTICIPATING_NESTS) {
      return { ok: false, status: 403, error: '同时参与的小窝数量已达上限' };
    }

    const consumeRes = this.db
      .prepare(
        'UPDATE nest_invites SET consumed_at = ?, consumed_by = ? WHERE id = ? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > ?',
      )
      .run(now, accountId, invite.id, now);
    if (consumeRes.changes !== 1) {
      return { ok: false, status: 409, error: '这份邀请已被使用，请让朋友重新邀请' };
    }
    this.purgeEphemeralByInviteId(invite.id);

    const memberId = randomId('nmem', 10);
    const storedNickname = nickname?.trim() || null;
    const storedAlias = storedNickname ?? alias ?? '';
    this.db
      .prepare(
        'INSERT INTO nest_members (id, nest_id, account_id, alias, nickname, owner, joined_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      )
      .run(memberId, nest.id, accountId, storedAlias, storedNickname, now);
    this.db.prepare('UPDATE nests SET updated_at = ? WHERE id = ?').run(now, nest.id);

    return { ok: true, status: 200, replyNestId: nest.id, nestIdForIdem: nest.id };
  }

  private handleRemoveMember(
    accountId: string,
    nestId: string,
    memberId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me || me.owner !== 1) {
      return { ok: false, status: 403, error: '只有队主可以移除成员' };
    }
    const target = this.getMemberById(nestId, memberId);
    if (!target) {
      return { ok: false, status: 404, error: '未找到该成员' };
    }
    if (target.id === me.id) {
      return { ok: false, status: 400, error: '队主请使用退出或解散操作' };
    }

    this.purgeEphemeralForNestMember(nestId, target.account_id);
    removeMemberCleanup(this.db, nest, target, now);
    return { ok: true, status: 200 };
  }

  /** Internal transaction primitive. V3 validates the session and grant before calling. */
  handleLeave(
    accountId: string,
    nestId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me) {
      return { ok: false, status: 404, error: '未找到该小窝' };
    }
    this.purgeEphemeralForNestMember(nestId, accountId);
    removeMemberCleanup(this.db, nest, me, now);
    return { ok: true, status: 200 };
  }

  private handleDisband(
    accountId: string,
    nestId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me || me.owner !== 1) {
      return { ok: false, status: 403, error: '只有队主可以解散小窝' };
    }
    this.revokeAllActiveInvitesForNest(nestId, now);
    this.db.prepare('DELETE FROM nest_messages WHERE nest_id = ?').run(nestId);
    this.db.prepare('DELETE FROM nest_reminder_limits WHERE nest_id = ?').run(nestId);
    this.db.prepare('DELETE FROM nest_participants WHERE nest_id = ?').run(nestId);
    this.db.prepare('DELETE FROM nest_rows WHERE nest_id = ?').run(nestId);
    this.db.prepare('DELETE FROM nest_footprints WHERE nest_id = ?').run(nestId);
    this.db.prepare('DELETE FROM nest_members WHERE nest_id = ?').run(nestId);
    this.db
      .prepare('UPDATE nests SET disbanded = 1, owner_account_id = NULL, updated_at = ? WHERE id = ?')
      .run(now, nestId);
    return { ok: true, status: 200 };
  }

  private handlePublish(
    account: NestAccount,
    nestId: string,
    items: PublishItem[],
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, account.id);
    if (!nest || !me) {
      return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
    }

    const today = beijingDate(now);
    const seenKeys = new Set<string>();
    const seenRowIds = new Set<string>();

    // 第一阶段：全部校验通过再落库，确保批量分享原子性
    for (const item of items) {
      if (seenKeys.has(item.key)) {
        return { ok: false, status: 409, error: '同一批次不能重复分享同一项目' };
      }
      seenKeys.add(item.key);

      if (item.rowId !== undefined) {
        if (seenRowIds.has(item.rowId)) {
          return { ok: false, status: 409, error: '同一批次不能重复加入同一个分享行' };
        }
        seenRowIds.add(item.rowId);
      }

      const dupKey = this.db
        .prepare(
          'SELECT 1 AS ok FROM nest_participants WHERE nest_id = ? AND account_id = ? AND project_key = ? LIMIT 1',
        )
        .get(nestId, account.id, item.key) as { ok: number } | undefined;
      if (dupKey) {
        return { ok: false, status: 409, error: '该项目已分享到当前小窝' };
      }

      const otherNestUsed = this.db
        .prepare(
          `SELECT 1 AS ok
           FROM nest_participants np
           JOIN nests n ON n.id = np.nest_id
           WHERE np.account_id = ? AND np.project_key = ? AND np.nest_id != ? AND n.disbanded = 0 AND n.archived = 0
           LIMIT 1`,
        )
        .get(account.id, item.key, nestId) as { ok: number } | undefined;
      if (otherNestUsed && account.tier !== 'pro') {
        return { ok: false, status: 403, error: '同一个项目分享到多个小窝需要 Pro 权益' };
      }

      if (item.rowId !== undefined) {
        const rowExists = this.db
          .prepare('SELECT id, template_json FROM nest_rows WHERE id = ? AND nest_id = ?')
          .get(item.rowId, nestId) as { id: string; template_json: string | null } | undefined;
        if (!rowExists) {
          return { ok: false, status: 404, error: '未找到要参加的分享项目' };
        }
        const rowParticipants = this.db
          .prepare('SELECT * FROM nest_participants WHERE nest_id = ? AND row_id = ? ORDER BY joined_at ASC, id ASC')
          .all(nestId, item.rowId) as NestParticipantRow[];
        if (rowParticipants.some((p) => p.member_id === me.id)) {
          return { ok: false, status: 409, error: '你已参加该分享项目' };
        }
        const publicParticipants = rowParticipants.filter(
          (p) => p.sync_state !== 'paused' && p.visibility !== 'private' && p.info_kind !== null,
        );
        if (publicParticipants.length === 0) {
          return { ok: false, status: 403, error: '仅分享比例的私人项目不开放加入' };
        }
        let expectedKind: ProjectKind = publicParticipants[0]!.info_kind!;
        if (rowExists.template_json) {
          try {
            const parsed = validateSharedProjectTemplate(JSON.parse(rowExists.template_json));
            if (parsed.ok) {
              expectedKind =
                parsed.value.rule.measure?.mode === 'duration'
                  ? 'seconds'
                  : parsed.value.rule.measure?.mode === 'amount'
                    ? 'amount'
                    : 'count';
            }
          } catch {
            // 回退首个公开参与者类型
          }
        }
        if (item.info.visibility !== 'private' && item.info.kind !== expectedKind) {
          return { ok: false, status: 400, error: '只能使用同类型的项目加入该分享' };
        }
      }

      if (item.progress !== undefined) {
        const dateErr = this.validateSnapshotDateAndDetail(item.info.visibility, item.progress, today);
        if (dateErr) return dateErr;
      }
    }

    // 第二阶段：原子写入
    const insertRow = this.db.prepare(
      'INSERT INTO nest_rows (id, nest_id, created_at, template_json) VALUES (?, ?, ?, ?)',
    );
    const insertPart = this.db.prepare(
      `INSERT INTO nest_participants (
         id, nest_id, row_id, member_id, account_id, project_key,
         visibility, info_name, info_kind, revision,
         progress_date, progress_percent, detail_value, detail_target, detail_unit,
         joined_at, updated_at, audience_scope
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const touchedCompletedRowIds: string[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      const rowId = item.rowId ?? randomId('nrow', 10);
      if (item.rowId === undefined) {
        const tplJson = item.template && item.info.visibility !== 'private' ? JSON.stringify(item.template) : null;
        insertRow.run(rowId, nestId, now + i, tplJson);
      }

      const partId = randomId('npart', 10);
      const infoName = item.info.visibility === 'private' ? null : item.info.name;
      const infoKind = item.info.visibility === 'private' ? null : item.info.kind;
      const revision = item.progress ? 1 : 0;
      const pDate = item.progress ? item.progress.date : null;
      const pPercent = item.progress ? item.progress.percent : null;
      const detail = item.info.visibility === 'detail' ? item.progress?.detail : undefined;
      const audienceScope: AudienceScope = item.audienceScope ?? 'confirmed';

      insertPart.run(
        partId,
        nestId,
        rowId,
        me.id,
        account.id,
        item.key,
        item.info.visibility,
        infoName,
        infoKind,
        revision,
        pDate,
        pPercent,
        detail ? detail.value : null,
        detail ? detail.target : null,
        detail ? detail.unit : null,
        now + i,
        now,
        audienceScope,
      );

      if (item.progress && item.progress.percent === 100 && item.progress.date === today) {
        touchedCompletedRowIds.push(rowId);
      }
    }

    for (const rowId of touchedCompletedRowIds) {
      this.recordCompletionEffects(nestId, rowId, today, now);
    }

    this.db.prepare('UPDATE nests SET updated_at = ? WHERE id = ?').run(now, nestId);
    return { ok: true, status: 200 };
  }

  private handleVisibility(
    accountId: string,
    nestId: string,
    rowId: string,
    info: ShareInfo,
    audienceScope: AudienceScope | undefined,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me) {
      return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
    }
    const part = this.getParticipantRow(nestId, rowId, me.id);
    if (!part) {
      return { ok: false, status: 404, error: '未找到你的该项目分享' };
    }

    if (info.visibility !== 'private') {
      const otherPublic = this.db
        .prepare(
          "SELECT info_kind FROM nest_participants WHERE nest_id = ? AND row_id = ? AND member_id != ? AND sync_state!='paused' AND visibility != 'private' AND info_kind IS NOT NULL LIMIT 1",
        )
        .get(nestId, rowId, me.id) as { info_kind: ProjectKind } | undefined;
      if (otherPublic && otherPublic.info_kind !== info.kind) {
        return { ok: false, status: 400, error: '项目计量类型与当前分享行不一致' };
      }
    }

    if (info.visibility === 'private') {
      this.db
        .prepare(
          `UPDATE nest_participants
           SET visibility = 'private', info_name = NULL, info_kind = NULL,
               detail_value = NULL, detail_target = NULL, detail_unit = NULL, updated_at = ?
           WHERE id = ?`,
        )
        .run(now, part.id);
    } else if (info.visibility === 'percent') {
      this.db
        .prepare(
          `UPDATE nest_participants
           SET visibility = 'percent', info_name = ?, info_kind = ?,
               detail_value = NULL, detail_target = NULL, detail_unit = NULL, updated_at = ?
           WHERE id = ?`,
        )
        .run(info.name, info.kind, now, part.id);
    } else {
      if (audienceScope === 'nest') {
        this.db
          .prepare(
            `UPDATE nest_participants
             SET visibility = 'detail', info_name = ?, info_kind = ?, audience_scope = 'nest',
                 confirmed_members = NULL, sync_state = 'active', updated_at = ?
             WHERE id = ?`,
          )
          .run(info.name, info.kind, now, part.id);
      } else {
        this.db
          .prepare(
            `UPDATE nest_participants
             SET visibility = 'detail', info_name = ?, info_kind = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(info.name, info.kind, now, part.id);
      }
    }

    this.db.prepare('UPDATE nests SET updated_at = ? WHERE id = ?').run(now, nestId);
    return { ok: true, status: 200 };
  }

  /** Internal transaction primitive. V3 validates the session and grant before calling. */
  handleUnshare(
    accountId: string,
    nestId: string,
    rowId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me) {
      return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
    }
    const part = this.getParticipantRow(nestId, rowId, me.id);
    if (!part) {
      return { ok: false, status: 404, error: '未找到你的该项目分享' };
    }

    this.db.prepare('DELETE FROM nest_participants WHERE id = ?').run(part.id);
    this.db
      .prepare(
        'DELETE FROM nest_messages WHERE nest_id = ? AND row_id = ? AND (from_member_id = ? OR to_member_id = ?)',
      )
      .run(nestId, rowId, me.id, me.id);
    this.db
      .prepare(
        'DELETE FROM nest_reminder_limits WHERE nest_id = ? AND row_id = ? AND (from_member_id = ? OR to_member_id = ?)',
      )
      .run(nestId, rowId, me.id, me.id);

    const remaining = (
      this.db
        .prepare('SELECT COUNT(*) AS cnt FROM nest_participants WHERE nest_id = ? AND row_id = ?')
        .get(nestId, rowId) as { cnt: number }
    ).cnt;
    if (remaining === 0) {
      this.db.prepare('DELETE FROM nest_messages WHERE nest_id = ? AND row_id = ?').run(nestId, rowId);
      this.db.prepare('DELETE FROM nest_reminder_limits WHERE nest_id = ? AND row_id = ?').run(nestId, rowId);
      this.db.prepare('DELETE FROM nest_rows WHERE id = ? AND nest_id = ?').run(rowId, nestId);
    }

    this.db.prepare('UPDATE nests SET updated_at = ? WHERE id = ?').run(now, nestId);
    return { ok: true, status: 200 };
  }

  /** Internal transaction primitive. V3 validates the session and grant before calling. */
  handleSync(
    accountId: string,
    nestId: string,
    rowId: string,
    revision: number,
    progress: Snapshot,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me) {
      return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
    }
    const part = this.getParticipantRow(nestId, rowId, me.id);
    if (!part) {
      return { ok: false, status: 403, error: '该分享已停止或不存在' };
    }
    if (revision <= part.revision) {
      return { ok: false, status: 409, error: '检测到更新的同步版本，已忽略旧批次' };
    }

    const today = beijingDate(now);
    const snapErr = this.validateSnapshotDateAndDetail(part.visibility, progress, today);
    if (snapErr) return snapErr;

    const detail = part.visibility === 'detail' ? progress.detail : undefined;
    this.db
      .prepare(
        `UPDATE nest_participants
         SET revision = ?, progress_date = ?, progress_percent = ?,
             detail_value = ?, detail_target = ?, detail_unit = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        revision,
        progress.date,
        progress.percent,
        detail ? detail.value : null,
        detail ? detail.target : null,
        detail ? detail.unit : null,
        now,
        part.id,
      );

    if (progress.percent === 100 && progress.date === today) {
      this.recordCompletionEffects(nestId, rowId, today, now);
    }

    this.db.prepare('UPDATE nests SET updated_at = ? WHERE id = ?').run(now, nestId);
    return { ok: true, status: 200 };
  }

  private handleReact(
    accountId: string,
    nestId: string,
    rowId: string,
    targetMemberId: string,
    reaction: Reaction,
    phrase: number | undefined,
    text: string | undefined,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const nest = this.getActiveNestRow(nestId);
    const me = this.getMemberRow(nestId, accountId);
    if (!nest || !me) {
      return { ok: false, status: 403, error: '你已不在该小窝或小窝已解散' };
    }
    const target = this.getMemberById(nestId, targetMemberId);
    if (!target) {
      return { ok: false, status: 404, error: '未找到目标成员' };
    }
    if (target.id === me.id) {
      return { ok: false, status: 400, error: '不能给自己发送互动' };
    }
    const today = beijingDate(now);
    const memberOnly = rowId === MEMBER_INBOX;
    const targetPart = memberOnly ? undefined : this.getParticipantRow(nestId, rowId, target.id);
    if (!memberOnly && !targetPart) {
      return { ok: false, status: 404, error: '对方未参加该分享项目' };
    }
    if (targetPart?.sync_state === 'paused') return { ok: false, status: 409, error: '该项目暂未更新' };
    if (reaction === 'remind' || reaction === 'petRemind') {
      if (!targetPart) return { ok: false, status: 400, error: '请选择要提醒的项目' };
      if (targetPart.progress_date === today && targetPart.progress_percent === 100) {
        return { ok: false, status: 409, error: '对方今天已完成该项目，无需再提醒' };
      }
      if (isQuietHoursBeijing(now)) {
        return { ok: false, status: 409, error: '22:00 至 08:00 为免打扰时间，暂不能发送提醒' };
      }
      if (!this.getAllowReminders(target.account_id)) {
        return { ok: false, status: 403, error: '对方已关闭搭子提醒' };
      }
      const limitRes = this.db
        .prepare(
          `INSERT OR IGNORE INTO nest_reminder_limits
             (nest_id, from_member_id, to_member_id, row_id, day, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(nestId, me.id, target.id, rowId, today, now);
      if (limitRes.changes !== 1) {
        return { ok: false, status: 409, error: '今天已提醒过对方该项目，明天再来吧' };
      }
    }

    if (memberOnly) {
      rowId = inboxRowId(nestId);
      this.db
        .prepare('INSERT OR IGNORE INTO nest_rows (id, nest_id, created_at) VALUES (?, ?, ?)')
        .run(rowId, nestId, now);
    }
    const msgId = randomId('nmsg', 10);
    this.db
      .prepare(
        `INSERT INTO nest_messages
           (id, nest_id, from_member_id, to_member_id, row_id, reaction, phrase, text, day, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(msgId, nestId, me.id, target.id, rowId, reaction, phrase ?? null, text ?? null, today, now);

    return { ok: true, status: 200 };
  }

  private handlePreferences(accountId: string, allowReminders: boolean, now: number): { ok: true; status: 200 } {
    this.db
      .prepare(
        `INSERT INTO nest_preferences (account_id, allow_reminders, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET allow_reminders = excluded.allow_reminders, updated_at = excluded.updated_at`,
      )
      .run(accountId, allowReminders ? 1 : 0, now);
    return { ok: true, status: 200 };
  }

  private handleDeleteAccount(accountId: string, now: number): { ok: true; status: 200 } {
    purgeV2Account(this.db, accountId, now);
    this.purgeEphemeralForAccount(accountId);
    if (this.onDeleteV1Account) {
      this.onDeleteV1Account(accountId, now);
    }
    const scrubbedHash = hashDigest(randomToken('deleted', 24));
    this.db
      .prepare('UPDATE accounts SET token_hash = ?, deleted_at = ? WHERE id = ?')
      .run(scrubbedHash, now, accountId);
    return { ok: true, status: 200 };
  }

  private validateSnapshotDateAndDetail(
    visibility: Visibility,
    progress: Snapshot,
    today: string,
  ): { ok: false; status: number; error: string } | null {
    if (progress.date > today) {
      return { ok: false, status: 400, error: '不能同步未来日期的进度' };
    }
    if (progress.date < today) {
      return { ok: false, status: 409, error: '进度日期已过期，请同步今日进度' };
    }
    if (visibility !== 'detail' && progress.detail !== undefined) {
      return { ok: false, status: 400, error: '当前可见范围不允许发送具体数值' };
    }
    return null;
  }

  private recordCompletionEffects(nestId: string, rowId: string, today: string, now: number): void {
    this.db
      .prepare('INSERT OR IGNORE INTO nest_footprints (nest_id, day, created_at) VALUES (?, ?, ?)')
      .run(nestId, today, now);

    const completedInRow = (
      this.db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM nest_participants WHERE nest_id = ? AND row_id = ? AND progress_date = ? AND progress_percent = 100 AND sync_state != 'paused'",
        )
        .get(nestId, rowId, today) as { cnt: number }
    ).cnt;

    if (completedInRow >= 2) {
      this.db
        .prepare('UPDATE nests SET paw_date = ? WHERE id = ? AND (paw_date IS NULL OR paw_date < ?)')
        .run(today, nestId, today);
    }
  }

  buildReply(
    account: NestAccount,
    now: number,
    extra: Partial<Pick<NestReply, 'nestId' | 'token' | 'preview'>> = {},
  ): NestReply {
    const today = beijingDate(now);
    const allowReminders = this.getAllowReminders(account.id);
    const nests = this.buildVisibleNests(account.id, today);
    const ownKeys = this.db
      .prepare(
        `SELECT np.nest_id AS nestId, np.row_id AS rowId, np.project_key AS key
         FROM nest_participants np
         JOIN nests n ON n.id = np.nest_id
         WHERE np.account_id = ? AND n.disbanded = 0 AND n.archived = 0
         ORDER BY np.nest_id ASC, np.row_id ASC`,
      )
      .all(account.id) as { nestId: string; rowId: string; key: string }[];

    return {
      subject: account.subject,
      pro: account.tier === 'pro',
      allowReminders,
      nests,
      ownKeys,
      ...extra,
    };
  }

  private buildVisibleNests(accountId: string, today: string): Nest[] {
    const nestRows = this.reads.visibleNests.all(accountId) as NestTableRow[];

    const result: Nest[] = [];
    for (const nestRow of nestRows) {
      const memberRows = this.listMembers(nestRow.id);
      const me = memberRows.find((m) => m.account_id === accountId);
      if (!me) continue;

      const members: NestMember[] = memberRows.map((m) => ({
        id: m.id,
        alias: m.nickname || m.alias,
        owner: m.owner === 1,
        ...(m.nickname ? { nickname: m.nickname } : {}),
      }));

      const rowDefs = this.reads.rowDefinitions.all(nestRow.id) as { id: string; template_json: string | null }[];

      const allParticipants = this.reads.participants.all(nestRow.id) as NestParticipantRow[];

      const participantsByRow = new Map<string, NestParticipantRow[]>();
      for (const p of allParticipants) {
        const list = participantsByRow.get(p.row_id);
        if (list) list.push(p);
        else participantsByRow.set(p.row_id, [p]);
      }

      const rows: NestRow[] = [];
      for (const r of rowDefs) {
        const partRows = participantsByRow.get(r.id) ?? [];
        if (partRows.length === 0) continue;
        const participants: Participant[] = partRows.map((p) => this.serializeParticipant(p, today));
        let template: SharedProjectTemplate | undefined;
        const hasPublicActive = partRows.some((p) => p.sync_state !== 'paused' && p.visibility !== 'private');
        if (hasPublicActive && r.template_json) {
          try {
            const validated = validateSharedProjectTemplate(JSON.parse(r.template_json));
            if (validated.ok) template = validated.value;
          } catch {
            // 忽略非法历史模板
          }
        }
        rows.push({ id: r.id, ...(template ? { template } : {}), participants });
      }

      const footprints = (
        this.reads.footprints.get(nestRow.id) as {
          cnt: number;
        }
      ).cnt;

      const msgRows = this.reads.messages.all(nestRow.id, me.id, MAX_MESSAGES_PER_NEST) as NestMessageRow[];

      const messages: NestMessage[] = msgRows.map((m) => ({
        id: m.id,
        from: m.from_member_id,
        rowId: m.row_id === inboxRowId(nestRow.id) ? MEMBER_INBOX : m.row_id,
        reaction: m.reaction,
        ...(m.reaction === 'encourage' && m.phrase !== null ? { phrase: m.phrase } : {}),
        ...(m.text ? { text: m.text } : {}),
        date: m.day,
      }));

      result.push({
        id: nestRow.id,
        name: nestRow.name,
        pet: nestRow.pet,
        petName: nestRow.pet_name,
        me: me.id,
        createdAt: nestRow.created_at,
        members,
        rows,
        footprints,
        ...(nestRow.paw_date ? { pawDate: nestRow.paw_date } : {}),
        messages,
      });
    }
    return result;
  }

  private serializeParticipant(p: NestParticipantRow, today: string): Participant {
    if (p.sync_state === 'paused') return { visibility: 'private', memberId: p.member_id, revision: p.revision };
    let progress: Snapshot | undefined;
    if (p.progress_date === today && p.progress_percent !== null) {
      if (p.visibility === 'detail' && p.detail_value !== null && p.detail_target !== null && p.detail_unit !== null) {
        progress = {
          date: today,
          percent: p.progress_percent,
          detail: {
            value: p.detail_value,
            target: p.detail_target,
            unit: p.detail_unit,
          },
        };
      } else {
        progress = {
          date: today,
          percent: p.progress_percent,
        };
      }
    }

    const baseInfo: ShareInfo =
      p.visibility === 'private'
        ? { visibility: 'private' }
        : {
            visibility: p.visibility,
            name: p.info_name ?? '',
            kind: p.info_kind ?? 'count',
          };

    return {
      ...baseInfo,
      memberId: p.member_id,
      ...(progress ? { progress } : {}),
      revision: p.revision,
    };
  }

  private getAllowReminders(accountId: string): boolean {
    const row = this.db.prepare('SELECT allow_reminders FROM nest_preferences WHERE account_id = ?').get(accountId) as
      { allow_reminders: number } | undefined;
    return row ? row.allow_reminders === 1 : true;
  }

  private getActiveNestRow(nestId: string): NestTableRow | undefined {
    return this.db.prepare('SELECT * FROM nests WHERE id = ? AND disbanded = 0 AND archived = 0').get(nestId) as
      NestTableRow | undefined;
  }

  private getMemberRow(nestId: string, accountId: string): NestMemberRow | undefined {
    return this.db.prepare('SELECT * FROM nest_members WHERE nest_id = ? AND account_id = ?').get(nestId, accountId) as
      NestMemberRow | undefined;
  }

  private getMemberById(nestId: string, memberId: string): NestMemberRow | undefined {
    return this.db.prepare('SELECT * FROM nest_members WHERE nest_id = ? AND id = ?').get(nestId, memberId) as
      NestMemberRow | undefined;
  }

  private getParticipantRow(nestId: string, rowId: string, memberId: string): NestParticipantRow | undefined {
    return this.db
      .prepare('SELECT * FROM nest_participants WHERE nest_id = ? AND row_id = ? AND member_id = ?')
      .get(nestId, rowId, memberId) as NestParticipantRow | undefined;
  }

  private listMembers(nestId: string): NestMemberRow[] {
    return this.reads.members.all(nestId) as NestMemberRow[];
  }

  private isActiveMember(nestId: string, accountId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS ok FROM nests n
         JOIN nest_members m ON m.nest_id = n.id
         WHERE n.id = ? AND n.disbanded = 0 AND n.archived = 0 AND m.account_id = ?`,
      )
      .get(nestId, accountId) as { ok: number } | undefined;
    return row !== undefined;
  }

  private countParticipatingNests(accountId: string): number {
    return (
      this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM nests n
           JOIN nest_members m ON m.nest_id = n.id
           WHERE m.account_id = ? AND n.disbanded = 0 AND n.archived = 0`,
        )
        .get(accountId) as { cnt: number }
    ).cnt;
  }

  private revokeActiveInvitesForMember(nestId: string, accountId: string, now: number): void {
    this.db
      .prepare(
        'UPDATE nest_invites SET revoked_at = ? WHERE nest_id = ? AND created_by = ? AND revoked_at IS NULL AND consumed_at IS NULL',
      )
      .run(now, nestId, accountId);
    this.purgeEphemeralForNestMember(nestId, accountId);
  }

  private revokeAllActiveInvitesForNest(nestId: string, now: number): void {
    this.db
      .prepare(
        'UPDATE nest_invites SET revoked_at = ? WHERE nest_id = ? AND revoked_at IS NULL AND consumed_at IS NULL',
      )
      .run(now, nestId);
    for (const [key, value] of this.ephemeralInvites.entries()) {
      if (value.nestId === nestId) {
        this.ephemeralInvites.delete(key);
      }
    }
  }

  private purgeEphemeralByInviteId(inviteId: string): void {
    for (const [key, value] of this.ephemeralInvites.entries()) {
      if (value.inviteId === inviteId) {
        this.ephemeralInvites.delete(key);
      }
    }
  }

  private purgeEphemeralForNestMember(nestId: string, accountId: string): void {
    const prefix = `${accountId}:`;
    for (const [key, value] of this.ephemeralInvites.entries()) {
      if (key.startsWith(prefix) && value.nestId === nestId) {
        this.ephemeralInvites.delete(key);
      }
    }
  }

  private purgeEphemeralForAccount(accountId: string): void {
    const prefix = `${accountId}:`;
    for (const key of this.ephemeralInvites.keys()) {
      if (key.startsWith(prefix)) {
        this.ephemeralInvites.delete(key);
      }
    }
  }
}
