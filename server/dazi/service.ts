import type { DatabaseSync } from 'node:sqlite';
import type {
  Alias,
  Command,
  InvitePreview,
  Person,
  Plan,
  Reply,
  RequestBody,
  Rule,
  Team,
} from '../../src/domain/dazi/contract';
import {
  beijingDate,
  endDate,
  mondayOf,
  phaseAt,
  shiftDay,
  startDate,
  validatePlan,
  validateProgress,
} from '../../src/domain/dazi/rules';
import { hashDigest, randomId, randomToken, withTransaction } from './db';
import { purgeV2Account } from './nestService';

export type Tier = 'free' | 'pro';

export type Account = {
  id: string;
  subject: string;
  tier: Tier;
};

export type ServiceResult = { ok: true; status: number; reply: Reply } | { ok: false; status: number; error: string };

type TeamRow = {
  id: string;
  owner_account_id: string | null;
  mode: 'private' | 'common' | 'challenge';
  theme: string | null;
  length: number | null;
  unit: string | null;
  target: number | null;
  pet: 'cat' | 'dog';
  capacity: number;
  version: number;
  phase: 'forming' | 'active' | 'settling' | 'ended';
  start_date: string | null;
  end_date: string | null;
  succession_until: number | null;
  disbanded: number;
  archived: number;
  created_at: number;
  updated_at: number;
};

type MemberRow = {
  id: string;
  team_id: string;
  account_id: string;
  alias: Alias;
  owner: number;
  status: 'applying' | 'approved' | 'confirmed';
  confirmed_version: number | null;
  last_revision: number;
  cleared_at: number | null;
  joined_at: number;
};

type InviteRow = {
  id: string;
  team_id: string;
  token_hash: string;
  created_by: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
  consumed_at: number | null;
  consumed_by: string | null;
};

type IdempotencyRow = {
  account_id: string;
  request_id: string;
  command_hash: string;
  status: number;
  team_id: string | null;
  error: string | null;
  created_at: number;
};

type EphemeralInvite = {
  token: string;
  inviteId: string;
  teamId: string;
};

const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const SUCCESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PARTICIPATING_TEAMS = 10;

function quotaForTier(tier: Tier): { maxOwnedTeams: number; maxCapacity: number } {
  return tier === 'pro' ? { maxOwnedTeams: 5, maxCapacity: 8 } : { maxOwnedTeams: 1, maxCapacity: 3 };
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function rowToRule(row: TeamRow): Rule {
  if (row.mode === 'private') return { mode: 'private' };
  if (row.mode === 'common') {
    return {
      mode: 'common',
      theme: row.theme as Extract<Rule, { mode: 'common' }>['theme'],
      target: row.target ?? 1,
    };
  }
  return {
    mode: 'challenge',
    theme: row.theme as Extract<Rule, { mode: 'challenge' }>['theme'],
    length: (row.length ?? 7) as 7 | 14 | 21 | 30,
    unit: (row.unit ?? 'days') as 'days' | 'seconds' | 'count',
    target: row.target ?? 1,
  };
}

function effectivePhase(row: TeamRow, now: number): Team['phase'] {
  if (row.phase === 'forming') return 'forming';
  if (row.phase === 'ended') return 'ended';
  if (!row.start_date) return row.phase;
  return phaseAt(rowToRule(row), row.start_date, now);
}

export class DaziService {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  private readonly ephemeralInvites = new Map<string, EphemeralInvite>();

  constructor(db: DatabaseSync, clock: () => number = () => Date.now()) {
    this.db = db;
    this.clock = clock;
  }

  now(): number {
    return this.clock();
  }

  /** 仅本地 CLI 或测试脚本调用：生成随机测试身份码，数据库只存摘要。 */
  issueIdentity(tier: Tier): { subject: string; tier: Tier; token: string } {
    const now = this.now();
    const id = randomId('acc', 12);
    const subject = randomId('sub', 10);
    const token = randomToken('dazi_dev', 24);
    const tokenHash = hashDigest(token);
    this.db
      .prepare(
        'INSERT INTO accounts (id, subject, token_hash, tier, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)',
      )
      .run(id, subject, tokenHash, tier, now);
    return { subject, tier, token };
  }

  authenticate(authHeader: string | undefined): Account | null {
    if (!authHeader) return null;
    const match = /^Bearer\s+(\S+)$/.exec(authHeader.trim());
    if (!match || !match[1]) return null;
    const tokenHash = hashDigest(match[1]);
    const row = this.db
      .prepare('SELECT id, subject, tier FROM accounts WHERE token_hash = ? AND deleted_at IS NULL')
      .get(tokenHash) as { id: string; subject: string; tier: Tier } | undefined;
    if (!row) return null;
    return row;
  }

  execute(account: Account, body: RequestBody): ServiceResult {
    const now = this.now();

    return withTransaction(this.db, () => {
      this.expireOverdueSuccessions(now);

      // 只读轮询/预览不写入幂等表，防止列表轮询导致 idempotency 表无限增长
      if (body.command.type === 'list') {
        return {
          ok: true,
          status: 200,
          reply: { subject: account.subject, teams: this.buildVisibleTeams(account.id, now) },
        };
      }
      if (body.command.type === 'preview') {
        const previewRes = this.handlePreview(account.id, body.command.token, now);
        if (!previewRes.ok) {
          return { ok: false, status: previewRes.status, error: previewRes.error };
        }
        return {
          ok: true,
          status: 200,
          reply: {
            subject: account.subject,
            teams: this.buildVisibleTeams(account.id, now),
            preview: previewRes.preview,
          },
        };
      }

      const commandHash = hashDigest(stableStringify(body.command));
      const existing = this.db
        .prepare('SELECT * FROM idempotency WHERE account_id = ? AND request_id = ?')
        .get(account.id, body.requestId) as IdempotencyRow | undefined;

      if (existing) {
        return this.handleIdempotentRetry(account, body, commandHash, existing, now);
      }

      const outcome = this.dispatchCommand(account, body.command, body.requestId, now);

      if (body.command.type !== 'deleteAccount') {
        const teamId =
          outcome.ok && outcome.teamIdForIdem !== undefined
            ? outcome.teamIdForIdem
            : 'teamId' in body.command
              ? body.command.teamId
              : null;
        this.db
          .prepare(
            'INSERT INTO idempotency (account_id, request_id, command_hash, status, team_id, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .run(account.id, body.requestId, commandHash, outcome.status, teamId, outcome.ok ? null : outcome.error, now);
      }

      if (!outcome.ok) {
        return { ok: false, status: outcome.status, error: outcome.error };
      }

      const teams = body.command.type === 'deleteAccount' ? [] : this.buildVisibleTeams(account.id, now);
      const reply: Reply = {
        subject: account.subject,
        teams,
        ...(outcome.replyTeamId !== undefined ? { teamId: outcome.replyTeamId } : {}),
        ...(outcome.token !== undefined ? { token: outcome.token } : {}),
      };
      return { ok: true, status: outcome.status, reply };
    });
  }

  private expireOverdueSuccessions(now: number): void {
    const overdue = this.db
      .prepare(
        'SELECT * FROM teams WHERE disbanded = 0 AND archived = 0 AND succession_until IS NOT NULL AND succession_until <= ?',
      )
      .all(now) as TeamRow[];

    for (const team of overdue) {
      this.revokeActiveInvitesForTeam(team.id, now);
      this.db.prepare('DELETE FROM daily_contributions WHERE team_id = ?').run(team.id);
      this.db.prepare('DELETE FROM weekly_percentages WHERE team_id = ?').run(team.id);
      this.db.prepare('DELETE FROM high_fives WHERE team_id = ?').run(team.id);
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db.prepare('DELETE FROM team_members WHERE team_id = ?').run(team.id);
      this.db
        .prepare(
          "UPDATE teams SET archived = 1, phase = 'ended', owner_account_id = NULL, succession_until = NULL, version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(now, team.id);
    }
  }

  private handleIdempotentRetry(
    account: Account,
    body: RequestBody,
    commandHash: string,
    existing: IdempotencyRow,
    now: number,
  ): ServiceResult {
    if (existing.command_hash !== commandHash) {
      return { ok: false, status: 409, error: '请求标识冲突，请重试' };
    }
    if (existing.status >= 400) {
      return { ok: false, status: existing.status, error: existing.error ?? '请求已失败' };
    }

    const cmd = body.command;
    switch (cmd.type) {
      case 'create': {
        const teamId = existing.team_id;
        const stillMember = teamId ? this.isAccessibleMember(teamId, account.id) : false;
        return {
          ok: true,
          status: 200,
          reply: {
            subject: account.subject,
            teams: this.buildVisibleTeams(account.id, now),
            ...(stillMember && teamId ? { teamId } : {}),
          },
        };
      }

      case 'apply': {
        const teamId = existing.team_id;
        if (!teamId || !this.isAccessibleMember(teamId, account.id)) {
          return { ok: false, status: 403, error: '你已不在该小队或邀请已失效' };
        }
        return {
          ok: true,
          status: 200,
          reply: {
            subject: account.subject,
            teams: this.buildVisibleTeams(account.id, now),
            teamId,
          },
        };
      }

      case 'invite': {
        const team = this.getActiveTeamRow(cmd.teamId);
        const me = this.getMemberRow(cmd.teamId, account.id);
        if (!team || !me || me.owner !== 1 || effectivePhase(team, now) !== 'forming') {
          return { ok: false, status: 403, error: '当前无权或小队状态不允许邀请' };
        }
        const eph = this.ephemeralInvites.get(`${account.id}:${body.requestId}`);
        if (!eph) {
          return { ok: false, status: 409, error: '邀请已生成，如需新链接请重新生成' };
        }
        const inv = this.db.prepare('SELECT * FROM invites WHERE id = ?').get(eph.inviteId) as InviteRow | undefined;
        if (!inv || inv.revoked_at !== null || inv.consumed_at !== null || inv.expires_at <= now) {
          this.ephemeralInvites.delete(`${account.id}:${body.requestId}`);
          return { ok: false, status: 409, error: '邀请已失效，请重新生成' };
        }
        return {
          ok: true,
          status: 200,
          reply: {
            subject: account.subject,
            teams: this.buildVisibleTeams(account.id, now),
            token: eph.token,
          },
        };
      }

      case 'confirm':
      case 'voteOwner': {
        if (!this.isAccessibleMember(cmd.teamId, account.id)) {
          return { ok: false, status: 403, error: '你已不在该小队或小队已解散' };
        }
        return {
          ok: true,
          status: 200,
          reply: { subject: account.subject, teams: this.buildVisibleTeams(account.id, now) },
        };
      }

      case 'sync': {
        const team = this.getActiveTeamRow(cmd.teamId);
        const me = this.getMemberRow(cmd.teamId, account.id);
        if (!team || !me || me.status !== 'confirmed' || me.cleared_at !== null) {
          return { ok: false, status: 403, error: '你已不在该小队或分享已停止' };
        }
        const phase = effectivePhase(team, now);
        if (phase !== 'active' && phase !== 'settling') {
          return { ok: false, status: 409, error: '当前阶段不允许同步进度' };
        }
        if (cmd.version !== team.version) {
          return { ok: false, status: 409, error: '小队状态已更新，请先刷新同步' };
        }
        return {
          ok: true,
          status: 200,
          reply: { subject: account.subject, teams: this.buildVisibleTeams(account.id, now) },
        };
      }

      case 'highFive': {
        const team = this.getActiveTeamRow(cmd.teamId);
        const me = this.getMemberRow(cmd.teamId, account.id);
        const target = this.getMemberById(cmd.teamId, cmd.memberId);
        if (
          !team ||
          !me ||
          !target ||
          me.status !== 'confirmed' ||
          target.status !== 'confirmed' ||
          me.cleared_at !== null ||
          target.cleared_at !== null ||
          this.isBlockedBetween(me.account_id, target.account_id)
        ) {
          return { ok: false, status: 403, error: '当前无法完成击掌' };
        }
        return {
          ok: true,
          status: 200,
          reply: { subject: account.subject, teams: this.buildVisibleTeams(account.id, now) },
        };
      }

      default:
        return {
          ok: true,
          status: 200,
          reply: { subject: account.subject, teams: this.buildVisibleTeams(account.id, now) },
        };
    }
  }

  private dispatchCommand(
    account: Account,
    cmd: Exclude<Command, { type: 'list' | 'preview' }>,
    requestId: string,
    now: number,
  ):
    | {
        ok: true;
        status: number;
        replyTeamId?: string;
        teamIdForIdem?: string;
        token?: string;
      }
    | { ok: false; status: number; error: string } {
    switch (cmd.type) {
      case 'create':
        return this.handleCreate(account, cmd.plan, cmd.alias, now);
      case 'invite':
        return this.handleInvite(account.id, cmd.teamId, requestId, now);
      case 'revokeInvite':
        return this.handleRevokeInvite(account.id, cmd.teamId, now);
      case 'apply':
        return this.handleApply(account.id, cmd.token, cmd.alias, now);
      case 'approve':
        return this.handleApprove(account.id, cmd.teamId, cmd.memberId, now);
      case 'remove':
        return this.handleRemove(account.id, cmd.teamId, cmd.memberId, now);
      case 'confirm':
        return this.handleConfirm(account.id, cmd.teamId, cmd.version, now);
      case 'voteOwner':
        return this.handleVoteOwner(account.id, cmd.teamId, cmd.memberId, cmd.version, now);
      case 'sync':
        return this.handleSync(account.id, cmd.teamId, cmd.version, cmd.progress, now);
      case 'highFive':
        return this.handleHighFive(account.id, cmd.teamId, cmd.memberId, now);
      case 'clear':
        return this.handleClear(account.id, cmd.teamId, now);
      case 'leave':
        return this.handleLeave(account.id, cmd.teamId, now);
      case 'disband':
        return this.handleDisband(account.id, cmd.teamId, now);
      case 'block':
        return this.handleBlock(account.id, cmd.teamId, cmd.memberId, now);
      case 'deleteAccount':
        return this.handleDeleteAccount(account.id, now);
    }
  }

  private handlePreview(
    accountId: string,
    token: string,
    now: number,
  ): { ok: true; status: 200; preview: InvitePreview } | { ok: false; status: number; error: string } {
    const tokenHash = hashDigest(token);
    const invite = this.db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(tokenHash) as
      InviteRow | undefined;
    if (!invite || invite.revoked_at !== null || invite.consumed_at !== null || invite.expires_at <= now) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    const team = this.getActiveTeamRow(invite.team_id);
    if (!team || team.succession_until !== null || effectivePhase(team, now) !== 'forming') {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    const seated = this.countSeatedMembers(team.id);
    if (seated >= team.capacity) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    const members = this.listMembers(team.id);
    const hasBlocked = members.some((m) => m.status !== 'applying' && this.isBlockedBetween(accountId, m.account_id));
    if (hasBlocked) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    const owner = members.find((m) => m.owner === 1);
    if (!owner) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }
    return {
      ok: true,
      status: 200,
      preview: {
        rule: rowToRule(team),
        pet: team.pet,
        capacity: team.capacity,
        ownerAlias: owner.alias,
        expiresAt: invite.expires_at,
      },
    };
  }

  private handleCreate(
    account: Account,
    plan: Plan,
    alias: Alias,
    now: number,
  ):
    | { ok: true; status: 200; replyTeamId: string; teamIdForIdem: string }
    | { ok: false; status: number; error: string } {
    const { maxOwnedTeams, maxCapacity } = quotaForTier(account.tier);
    const planErr = validatePlan(plan, maxCapacity);
    if (planErr) {
      return { ok: false, status: 400, error: planErr };
    }
    if (this.countOwnedActiveTeams(account.id, now) >= maxOwnedTeams) {
      return { ok: false, status: 403, error: '已达到当前可创建小队上限' };
    }
    if (this.countParticipatingTeams(account.id, now) >= MAX_PARTICIPATING_TEAMS) {
      return { ok: false, status: 403, error: '同时参与的小队数量已达上限' };
    }

    const teamId = randomId('team', 10);
    const memberId = randomId('mem', 10);
    const { rule } = plan;
    const theme = rule.mode === 'private' ? null : rule.theme;
    const length = rule.mode === 'challenge' ? rule.length : null;
    const unit = rule.mode === 'challenge' ? rule.unit : null;
    const target = rule.mode === 'private' ? null : rule.target;

    this.db
      .prepare(
        `INSERT INTO teams (
          id, owner_account_id, mode, theme, length, unit, target, pet, capacity,
          version, phase, start_date, end_date, succession_until, disbanded, archived, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'forming', NULL, NULL, NULL, 0, 0, ?, ?)`,
      )
      .run(teamId, account.id, rule.mode, theme, length, unit, target, plan.pet, plan.capacity, now, now);

    this.db
      .prepare(
        `INSERT INTO team_members (
          id, team_id, account_id, alias, owner, status, confirmed_version, last_revision, cleared_at, joined_at
        ) VALUES (?, ?, ?, ?, 1, 'approved', NULL, 0, NULL, ?)`,
      )
      .run(memberId, teamId, account.id, alias, now);

    return { ok: true, status: 200, replyTeamId: teamId, teamIdForIdem: teamId };
  }

  private handleInvite(
    accountId: string,
    teamId: string,
    requestId: string,
    now: number,
  ): { ok: true; status: 200; token: string } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me || me.owner !== 1 || team.succession_until !== null) {
      return { ok: false, status: 403, error: '只有队主可以生成邀请' };
    }
    if (effectivePhase(team, now) !== 'forming') {
      return { ok: false, status: 409, error: '约定进行中或已结束，不能邀请新成员' };
    }
    if (this.countSeatedMembers(teamId) >= team.capacity) {
      return { ok: false, status: 409, error: '小队人数已满' };
    }

    this.revokeActiveInvitesForTeam(teamId, now);

    const inviteId = randomId('inv', 10);
    const token = randomToken('dazi_inv', 24);
    const tokenHash = hashDigest(token);
    const expiresAt = now + INVITE_TTL_MS;

    this.db
      .prepare(
        `INSERT INTO invites (id, team_id, token_hash, created_by, created_at, expires_at, revoked_at, consumed_at, consumed_by)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`,
      )
      .run(inviteId, teamId, tokenHash, accountId, now, expiresAt);

    this.ephemeralInvites.set(`${accountId}:${requestId}`, { token, inviteId, teamId });

    return { ok: true, status: 200, token };
  }

  private handleRevokeInvite(
    accountId: string,
    teamId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me || me.owner !== 1) {
      return { ok: false, status: 403, error: '只有队主可以撤回邀请' };
    }
    this.revokeActiveInvitesForTeam(teamId, now);
    return { ok: true, status: 200 };
  }

  private handleApply(
    accountId: string,
    token: string,
    alias: Alias,
    now: number,
  ):
    | { ok: true; status: 200; replyTeamId: string; teamIdForIdem: string }
    | { ok: false; status: number; error: string } {
    const tokenHash = hashDigest(token);
    const invite = this.db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(tokenHash) as
      InviteRow | undefined;
    if (!invite || invite.revoked_at !== null || invite.expires_at <= now) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }

    if (invite.consumed_at !== null) {
      if (invite.consumed_by === accountId && this.isAccessibleMember(invite.team_id, accountId)) {
        return { ok: true, status: 200, replyTeamId: invite.team_id, teamIdForIdem: invite.team_id };
      }
      return { ok: false, status: 409, error: '这份邀请已被使用，请让朋友重新邀请' };
    }

    const team = this.getActiveTeamRow(invite.team_id);
    if (!team || team.succession_until !== null || effectivePhase(team, now) !== 'forming') {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }

    const existingMember = this.getMemberRow(team.id, accountId);
    if (existingMember) {
      if (existingMember.owner === 1) {
        return { ok: false, status: 400, error: '不能申请自己发起的小队' };
      }
      return { ok: false, status: 409, error: '你已申请或加入该小队' };
    }

    if (this.countSeatedMembers(team.id) >= team.capacity) {
      return { ok: false, status: 410, error: '这份邀请已不可用，请让朋友重新邀请' };
    }

    const members = this.listMembers(team.id);
    // 队内同名申请：提示更换代称且不消耗邀请
    if (members.some((m) => m.alias === alias)) {
      return { ok: false, status: 409, error: '队内已有成员使用该代称，请更换其他代称后再申请' };
    }

    const blocked = members.some((m) => m.status !== 'applying' && this.isBlockedBetween(accountId, m.account_id));
    if (blocked) {
      return { ok: false, status: 403, error: '无法加入该小队' };
    }

    if (this.countParticipatingTeams(accountId, now) >= MAX_PARTICIPATING_TEAMS) {
      return { ok: false, status: 403, error: '同时参与的小队数量已达上限' };
    }

    const consumeRes = this.db
      .prepare(
        'UPDATE invites SET consumed_at = ?, consumed_by = ? WHERE id = ? AND consumed_at IS NULL AND revoked_at IS NULL',
      )
      .run(now, accountId, invite.id);
    if (consumeRes.changes !== 1) {
      return { ok: false, status: 409, error: '这份邀请已被使用，请让朋友重新邀请' };
    }

    this.purgeEphemeralForTeam(team.id);

    const memberId = randomId('mem', 10);
    this.db
      .prepare(
        `INSERT INTO team_members (
          id, team_id, account_id, alias, owner, status, confirmed_version, last_revision, cleared_at, joined_at
        ) VALUES (?, ?, ?, ?, 0, 'applying', NULL, 0, NULL, ?)`,
      )
      .run(memberId, team.id, accountId, alias, now);

    this.db.prepare('UPDATE teams SET updated_at = ? WHERE id = ?').run(now, team.id);

    return { ok: true, status: 200, replyTeamId: team.id, teamIdForIdem: team.id };
  }

  private handleApprove(
    accountId: string,
    teamId: string,
    memberId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me || me.owner !== 1 || team.succession_until !== null) {
      return { ok: false, status: 403, error: '只有队主可以批准加入' };
    }
    if (effectivePhase(team, now) !== 'forming') {
      return { ok: false, status: 409, error: '约定已开始或结束，不能中途加人' };
    }
    const target = this.getMemberById(teamId, memberId);
    if (!target || target.status !== 'applying') {
      return { ok: false, status: 404, error: '未找到待确认的申请成员' };
    }
    if (this.countSeatedMembers(teamId) >= team.capacity) {
      return { ok: false, status: 409, error: '小队人数已满' };
    }
    const seatedMembers = this.listMembers(teamId).filter((m) => m.status !== 'applying');
    if (seatedMembers.some((m) => this.isBlockedBetween(target.account_id, m.account_id))) {
      return { ok: false, status: 403, error: '无法批准该成员加入' };
    }

    this.db
      .prepare("UPDATE team_members SET status = 'approved', confirmed_version = NULL WHERE id = ?")
      .run(target.id);
    this.db
      .prepare(
        "UPDATE team_members SET status = 'approved', confirmed_version = NULL WHERE team_id = ? AND status = 'confirmed'",
      )
      .run(teamId);
    this.db.prepare('UPDATE teams SET version = version + 1, updated_at = ? WHERE id = ?').run(now, teamId);

    return { ok: true, status: 200 };
  }

  private handleRemove(
    accountId: string,
    teamId: string,
    memberId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me || me.owner !== 1 || team.succession_until !== null) {
      return { ok: false, status: 403, error: '只有队主可以移除成员' };
    }
    const target = this.getMemberById(teamId, memberId);
    if (!target) {
      return { ok: false, status: 404, error: '未找到该成员' };
    }
    if (target.id === me.id) {
      return { ok: false, status: 400, error: '队主请使用退出或解散操作' };
    }

    this.removeMemberFromTeam(team, target, now);
    return { ok: true, status: 200 };
  }

  private handleConfirm(
    accountId: string,
    teamId: string,
    version: number,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me) {
      return { ok: false, status: 404, error: '未找到该小队' };
    }
    if (effectivePhase(team, now) !== 'forming') {
      return { ok: false, status: 409, error: '小队已开局或已结束' };
    }
    if (team.succession_until !== null || team.owner_account_id === null) {
      return { ok: false, status: 409, error: '队主接任未完成，暂冻结开局' };
    }
    if (me.status === 'applying') {
      return { ok: false, status: 403, error: '请等待队主核对批准后再确认' };
    }
    if (version !== team.version) {
      return { ok: false, status: 409, error: '成员或约定已变更，请重新核对确认' };
    }

    this.db
      .prepare("UPDATE team_members SET status = 'confirmed', confirmed_version = ? WHERE id = ?")
      .run(team.version, me.id);

    const seated = this.listMembers(teamId).filter((m) => m.status !== 'applying');
    const allConfirmed =
      seated.length >= 2 && seated.every((m) => m.status === 'confirmed' && m.confirmed_version === team.version);

    if (allConfirmed) {
      const rule = rowToRule(team);
      const start = startDate(rule, now);
      const end = endDate(rule, start) ?? null;

      this.db.prepare("DELETE FROM team_members WHERE team_id = ? AND status = 'applying'").run(teamId);
      this.revokeActiveInvitesForTeam(teamId, now);

      this.db
        .prepare("UPDATE teams SET phase = 'active', start_date = ?, end_date = ?, updated_at = ? WHERE id = ?")
        .run(start, end, now, teamId);
    } else {
      this.db.prepare('UPDATE teams SET updated_at = ? WHERE id = ?').run(now, teamId);
    }

    return { ok: true, status: 200 };
  }

  private handleVoteOwner(
    accountId: string,
    teamId: string,
    candidateMemberId: string,
    version: number,
    now: number,
  ): { ok: true; status: number } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me) {
      return { ok: false, status: 404, error: '未找到该小队' };
    }
    if (team.succession_until === null || now >= team.succession_until) {
      return { ok: false, status: 409, error: '当前小队未处于队主接任投票期' };
    }
    if (effectivePhase(team, now) === 'ended') {
      return { ok: false, status: 409, error: '小队已结束，无需投票接任' };
    }
    if (me.status === 'applying') {
      return { ok: false, status: 403, error: '仅正式成员可参与接任投票' };
    }
    if (version !== team.version) {
      return { ok: false, status: 409, error: '小队名单已变更，请按最新版本重新投票' };
    }
    const candidate = this.getMemberById(teamId, candidateMemberId);
    if (!candidate || candidate.status === 'applying') {
      return { ok: false, status: 404, error: '未找到有效的接任候选成员' };
    }

    const seated = this.listMembers(teamId).filter((m) => m.status !== 'applying');
    if (seated.length < 2) {
      return { ok: false, status: 409, error: '小队人数不足，无法选定接任者' };
    }

    const otherVotes = this.db
      .prepare('SELECT voter_member_id, candidate_member_id FROM owner_votes WHERE team_id = ? AND version = ?')
      .all(teamId, team.version) as { voter_member_id: string; candidate_member_id: string }[];

    const voteMap = new Map<string, string>();
    for (const row of otherVotes) {
      voteMap.set(row.voter_member_id, row.candidate_member_id);
    }
    voteMap.set(me.id, candidate.id);

    const isUnanimous = voteMap.size === seated.length && seated.every((m) => voteMap.get(m.id) === candidate.id);

    if (isUnanimous) {
      const candidateAcc = this.db
        .prepare('SELECT id, subject, tier FROM accounts WHERE id = ? AND deleted_at IS NULL')
        .get(candidate.account_id) as Account | undefined;
      if (!candidateAcc) {
        return { ok: false, status: 403, error: '候选接任者账号状态异常' };
      }

      const { maxOwnedTeams, maxCapacity } = quotaForTier(candidateAcc.tier);
      if (this.countOwnedActiveTeams(candidateAcc.id, now) >= maxOwnedTeams) {
        return { ok: false, status: 403, error: '候选人已达可管理小队上限，请选择其他成员接任' };
      }
      if (seated.length > maxCapacity) {
        return { ok: false, status: 403, error: '候选人当前席位额度不足以接任该人数小队' };
      }

      const nextCapacity = Math.min(team.capacity, maxCapacity);
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(teamId);
      this.db.prepare('UPDATE team_members SET owner = 0 WHERE team_id = ?').run(teamId);
      this.db.prepare('UPDATE team_members SET owner = 1 WHERE id = ?').run(candidate.id);
      this.db
        .prepare(
          'UPDATE teams SET owner_account_id = ?, succession_until = NULL, capacity = ?, version = version + 1, updated_at = ? WHERE id = ?',
        )
        .run(candidateAcc.id, nextCapacity, now, teamId);
      return { ok: true, status: 200 };
    }

    this.db
      .prepare(
        `INSERT INTO owner_votes (team_id, voter_member_id, candidate_member_id, version, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(team_id, voter_member_id) DO UPDATE SET
           candidate_member_id = excluded.candidate_member_id,
           version = excluded.version,
           updated_at = excluded.updated_at`,
      )
      .run(teamId, me.id, candidate.id, team.version, now);

    return { ok: true, status: 200 };
  }

  private handleSync(
    accountId: string,
    teamId: string,
    version: number,
    progress: Extract<Command, { type: 'sync' }>['progress'],
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me) {
      return { ok: false, status: 403, error: '你已不在该小队或小队已解散' };
    }
    if (me.status !== 'confirmed') {
      return { ok: false, status: 403, error: '请先完成开局确认' };
    }
    if (me.cleared_at !== null) {
      return { ok: false, status: 403, error: '已停止本轮分享，本轮无法恢复上报' };
    }
    const phase = effectivePhase(team, now);
    if (phase === 'forming') {
      return { ok: false, status: 409, error: '小队尚未开局' };
    }
    if (phase === 'ended') {
      if (team.phase !== 'ended') {
        this.db.prepare("UPDATE teams SET phase = 'ended', updated_at = ? WHERE id = ?").run(now, teamId);
      }
      return { ok: false, status: 409, error: '本期已结算封存，个人记录已保留' };
    }
    if (version !== team.version) {
      return { ok: false, status: 409, error: '小队状态已更新，请先刷新同步' };
    }
    if (progress.revision <= me.last_revision) {
      return { ok: false, status: 409, error: '检测到更新的同步版本，已忽略旧批次' };
    }
    if (!team.start_date) {
      return { ok: false, status: 409, error: '小队尚未开局' };
    }

    const rule = rowToRule(team);
    const progressErr = validateProgress(rule, team.start_date, progress, now);
    if (progressErr) {
      const status =
        progressErr.includes('时间窗') || progressErr.includes('封存') || progressErr.includes('未来') ? 409 : 400;
      return { ok: false, status, error: progressErr };
    }

    this.db.prepare('UPDATE team_members SET last_revision = ? WHERE id = ?').run(progress.revision, me.id);

    const upsertDay = this.db.prepare(
      `INSERT INTO daily_contributions (team_id, member_id, day, value, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(team_id, member_id, day) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    const insertFootprint = this.db.prepare(
      'INSERT OR IGNORE INTO team_footprints (team_id, day, created_at) VALUES (?, ?, ?)',
    );

    for (const item of progress.days) {
      upsertDay.run(teamId, me.id, item.date, item.value, now);
      if (item.value > 0) {
        insertFootprint.run(teamId, item.date, now);
      }
    }

    if (rule.mode === 'private' && progress.percentages !== undefined) {
      const upsertPct = this.db.prepare(
        `INSERT INTO weekly_percentages (team_id, member_id, monday, value, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(team_id, member_id, monday) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      );
      for (const pct of progress.percentages) {
        upsertPct.run(teamId, me.id, pct.monday, pct.value, now);
      }
    }

    this.db.prepare('UPDATE teams SET updated_at = ? WHERE id = ?').run(now, teamId);
    return { ok: true, status: 200 };
  }

  private handleHighFive(
    accountId: string,
    teamId: string,
    memberId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me || me.status !== 'confirmed') {
      return { ok: false, status: 403, error: '当前无法发送击掌' };
    }
    const phase = effectivePhase(team, now);
    if (phase !== 'active' && phase !== 'settling') {
      return { ok: false, status: 409, error: '仅可在约定进行或结算期间击掌' };
    }
    if (me.cleared_at !== null) {
      return { ok: false, status: 403, error: '已停止本轮分享，无法发送击掌' };
    }
    const target = this.getMemberById(teamId, memberId);
    if (!target || target.status !== 'confirmed' || target.cleared_at !== null) {
      return { ok: false, status: 404, error: '对方当前不可接收击掌' };
    }
    if (target.id === me.id) {
      return { ok: false, status: 400, error: '不能给自己击掌' };
    }
    if (this.isBlockedBetween(me.account_id, target.account_id)) {
      return { ok: false, status: 403, error: '当前无法发送击掌' };
    }

    const today = beijingDate(now);
    this.db
      .prepare(
        'INSERT OR IGNORE INTO high_fives (team_id, from_member_id, to_member_id, day, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(teamId, me.id, target.id, today, now);

    return { ok: true, status: 200 };
  }

  private handleClear(
    accountId: string,
    teamId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me) {
      return { ok: false, status: 404, error: '未找到该小队' };
    }
    const phase = effectivePhase(team, now);
    if (phase === 'forming' || me.status === 'applying') {
      return { ok: false, status: 409, error: '小队尚未开局，不能清除进度' };
    }

    this.db.prepare('DELETE FROM daily_contributions WHERE team_id = ? AND member_id = ?').run(teamId, me.id);
    this.db.prepare('DELETE FROM weekly_percentages WHERE team_id = ? AND member_id = ?').run(teamId, me.id);
    this.db
      .prepare('DELETE FROM high_fives WHERE team_id = ? AND (from_member_id = ? OR to_member_id = ?)')
      .run(teamId, me.id, me.id);
    this.db.prepare('UPDATE team_members SET cleared_at = ? WHERE id = ?').run(now, me.id);

    if (team.mode === 'challenge' && (phase === 'active' || phase === 'settling')) {
      this.db
        .prepare("UPDATE teams SET phase = 'ended', version = version + 1, updated_at = ? WHERE id = ?")
        .run(now, teamId);
    } else {
      this.db.prepare('UPDATE teams SET version = version + 1, updated_at = ? WHERE id = ?').run(now, teamId);
    }

    return { ok: true, status: 200 };
  }

  private handleLeave(
    accountId: string,
    teamId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me) {
      return { ok: false, status: 404, error: '未找到该小队' };
    }
    this.removeMemberFromTeam(team, me, now);
    return { ok: true, status: 200 };
  }

  private handleDisband(
    accountId: string,
    teamId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    if (!team || !me || me.owner !== 1 || team.succession_until !== null) {
      return { ok: false, status: 403, error: '只有队主可以解散小队' };
    }

    this.revokeActiveInvitesForTeam(teamId, now);
    this.db.prepare('DELETE FROM daily_contributions WHERE team_id = ?').run(teamId);
    this.db.prepare('DELETE FROM weekly_percentages WHERE team_id = ?').run(teamId);
    this.db.prepare('DELETE FROM high_fives WHERE team_id = ?').run(teamId);
    this.db.prepare('DELETE FROM team_footprints WHERE team_id = ?').run(teamId);
    this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(teamId);
    this.db.prepare('DELETE FROM team_members WHERE team_id = ?').run(teamId);
    this.db
      .prepare(
        "UPDATE teams SET disbanded = 1, phase = 'ended', owner_account_id = NULL, succession_until = NULL, version = version + 1, updated_at = ? WHERE id = ?",
      )
      .run(now, teamId);

    return { ok: true, status: 200 };
  }

  private handleBlock(
    accountId: string,
    teamId: string,
    memberId: string,
    now: number,
  ): { ok: true; status: 200 } | { ok: false; status: number; error: string } {
    const team = this.getActiveTeamRow(teamId);
    const me = this.getMemberRow(teamId, accountId);
    const target = this.getMemberById(teamId, memberId);
    if (!team || !me || !target) {
      return { ok: false, status: 404, error: '未找到目标成员' };
    }
    if (target.account_id === accountId) {
      return { ok: false, status: 400, error: '不能拉黑自己' };
    }

    this.db
      .prepare('INSERT OR IGNORE INTO blocks (blocker_account_id, blocked_account_id, created_at) VALUES (?, ?, ?)')
      .run(accountId, target.account_id, now);

    const sharedTeams = this.db
      .prepare(
        `SELECT t.* FROM teams t
         JOIN team_members m1 ON m1.team_id = t.id AND m1.account_id = ?
         JOIN team_members m2 ON m2.team_id = t.id AND m2.account_id = ?
         WHERE t.disbanded = 0 AND t.archived = 0`,
      )
      .all(accountId, target.account_id) as TeamRow[];

    for (const shared of sharedTeams) {
      const mSelf = this.getMemberRow(shared.id, accountId);
      if (mSelf) {
        const freshTeam = this.getActiveTeamRow(shared.id);
        if (freshTeam) this.removeMemberFromTeam(freshTeam, mSelf, now);
      }
      const mTarget = this.getMemberRow(shared.id, target.account_id);
      if (mTarget) {
        const freshTeam = this.getActiveTeamRow(shared.id);
        if (freshTeam) this.removeMemberFromTeam(freshTeam, mTarget, now);
      }
    }

    return { ok: true, status: 200 };
  }

  /** 清理指定账号在 V1 中的成员、邀请、拉黑与幂等数据，供跨版本删号联动调用。 */
  purgeAccountV1(accountId: string, now: number): void {
    const memberships = this.db
      .prepare(
        `SELECT t.* FROM teams t
         JOIN team_members m ON m.team_id = t.id
         WHERE m.account_id = ? AND t.disbanded = 0 AND t.archived = 0`,
      )
      .all(accountId) as TeamRow[];

    for (const team of memberships) {
      const me = this.getMemberRow(team.id, accountId);
      if (me) {
        const freshTeam = this.getActiveTeamRow(team.id);
        if (freshTeam) this.removeMemberFromTeam(freshTeam, me, now);
      }
    }

    this.db
      .prepare('UPDATE invites SET revoked_at = ? WHERE created_by = ? AND revoked_at IS NULL')
      .run(now, accountId);
    this.db
      .prepare('DELETE FROM blocks WHERE blocker_account_id = ? OR blocked_account_id = ?')
      .run(accountId, accountId);
    this.db.prepare('DELETE FROM idempotency WHERE account_id = ?').run(accountId);
    this.purgeEphemeralForAccount(accountId);
  }

  private handleDeleteAccount(accountId: string, now: number): { ok: true; status: 200 } {
    this.purgeAccountV1(accountId, now);
    purgeV2Account(this.db, accountId, now);

    const scrubbedHash = hashDigest(randomToken('deleted', 24));
    this.db
      .prepare('UPDATE accounts SET token_hash = ?, deleted_at = ? WHERE id = ?')
      .run(scrubbedHash, now, accountId);

    return { ok: true, status: 200 };
  }

  private removeMemberFromTeam(team: TeamRow, target: MemberRow, now: number): void {
    this.db.prepare('DELETE FROM daily_contributions WHERE team_id = ? AND member_id = ?').run(team.id, target.id);
    this.db.prepare('DELETE FROM weekly_percentages WHERE team_id = ? AND member_id = ?').run(team.id, target.id);
    this.db
      .prepare('DELETE FROM high_fives WHERE team_id = ? AND (from_member_id = ? OR to_member_id = ?)')
      .run(team.id, target.id, target.id);
    this.db
      .prepare('DELETE FROM owner_votes WHERE team_id = ? AND (voter_member_id = ? OR candidate_member_id = ?)')
      .run(team.id, target.id, target.id);
    this.db.prepare('DELETE FROM team_members WHERE id = ?').run(target.id);

    const currentPhase = effectivePhase(team, now);

    if (target.status === 'applying') {
      if (currentPhase === 'forming') {
        this.db
          .prepare(
            "UPDATE team_members SET status = 'approved', confirmed_version = NULL WHERE team_id = ? AND status = 'confirmed'",
          )
          .run(team.id);
        this.db.prepare('UPDATE teams SET version = version + 1, updated_at = ? WHERE id = ?').run(now, team.id);
      }
      return;
    }

    const remainingSeated = this.listMembers(team.id).filter((m) => m.status !== 'applying');

    if (target.owner === 1) {
      this.revokeActiveInvitesForTeam(team.id, now);
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db.prepare('UPDATE teams SET owner_account_id = NULL WHERE id = ?').run(team.id);
    }

    if (remainingSeated.length === 0) {
      this.revokeActiveInvitesForTeam(team.id, now);
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db.prepare('DELETE FROM team_members WHERE team_id = ?').run(team.id);
      this.db
        .prepare(
          "UPDATE teams SET archived = 1, phase = 'ended', owner_account_id = NULL, succession_until = NULL, version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(now, team.id);
      return;
    }

    if (remainingSeated.length < 2) {
      this.revokeActiveInvitesForTeam(team.id, now);
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db
        .prepare(
          "UPDATE teams SET phase = 'ended', succession_until = NULL, version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(now, team.id);
      return;
    }

    if (team.mode === 'challenge' && (currentPhase === 'active' || currentPhase === 'settling')) {
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db
        .prepare(
          "UPDATE teams SET phase = 'ended', succession_until = NULL, version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(now, team.id);
      return;
    }

    if (currentPhase === 'ended') {
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db
        .prepare('UPDATE teams SET succession_until = NULL, version = version + 1, updated_at = ? WHERE id = ?')
        .run(now, team.id);
      return;
    }

    // 剩余至少 2 人且本轮可继续：队主退出进入 7 天接任投票，成员变动触发重投
    if (currentPhase === 'forming') {
      this.db
        .prepare(
          "UPDATE team_members SET status = 'approved', confirmed_version = NULL WHERE team_id = ? AND status = 'confirmed'",
        )
        .run(team.id);
    }

    if (target.owner === 1) {
      const successionUntil = now + SUCCESSION_TTL_MS;
      this.db
        .prepare(
          'UPDATE teams SET owner_account_id = NULL, succession_until = ?, version = version + 1, updated_at = ? WHERE id = ?',
        )
        .run(successionUntil, now, team.id);
    } else if (team.succession_until !== null) {
      this.db.prepare('DELETE FROM owner_votes WHERE team_id = ?').run(team.id);
      this.db.prepare('UPDATE teams SET version = version + 1, updated_at = ? WHERE id = ?').run(now, team.id);
    } else {
      this.db.prepare('UPDATE teams SET version = version + 1, updated_at = ? WHERE id = ?').run(now, team.id);
    }
  }

  private buildVisibleTeams(accountId: string, now: number): Team[] {
    const rows = this.db
      .prepare(
        `SELECT t.* FROM teams t
         JOIN team_members m ON m.team_id = t.id
         WHERE m.account_id = ? AND t.disbanded = 0 AND t.archived = 0
         ORDER BY t.updated_at DESC, t.created_at DESC, t.id ASC`,
      )
      .all(accountId) as TeamRow[];

    const today = beijingDate(now);
    const currentMonday = mondayOf(today);
    const currentSunday = shiftDay(currentMonday, 6);

    const visible: Team[] = [];
    for (const row of rows) {
      const allMembers = this.listMembers(row.id);
      const me = allMembers.find((m) => m.account_id === accountId);
      if (!me) continue;

      const phase = effectivePhase(row, now);
      const rule = rowToRule(row);

      if (me.status === 'applying') {
        if (phase !== 'forming') continue;
        const owner = allMembers.find((m) => m.owner === 1);
        const minimalMembers: Person[] = [];
        if (owner) {
          minimalMembers.push({
            id: owner.id,
            alias: owner.alias,
            owner: true,
            status: owner.status,
          });
        }
        minimalMembers.push({
          id: me.id,
          alias: me.alias,
          owner: false,
          status: 'applying',
        });
        visible.push({
          id: row.id,
          rule,
          pet: row.pet,
          capacity: row.capacity,
          version: row.version,
          me: me.id,
          phase: 'forming',
          members: minimalMembers,
          footprints: 0,
          todayCount: 0,
          weekTogether: false,
          received: [],
          sent: [],
        });
        continue;
      }

      let succession: Team['succession'];
      if (row.succession_until !== null && row.succession_until > now && phase !== 'ended') {
        const voteRow = this.db
          .prepare(
            'SELECT candidate_member_id FROM owner_votes WHERE team_id = ? AND voter_member_id = ? AND version = ?',
          )
          .get(row.id, me.id, row.version) as { candidate_member_id: string } | undefined;
        succession = voteRow
          ? { until: row.succession_until, myVote: voteRow.candidate_member_id }
          : { until: row.succession_until };
      }

      if (phase === 'forming') {
        const shownMembers = allMembers
          .filter((m) => (me.owner === 1 ? true : m.status !== 'applying'))
          .map<Person>((m) => ({
            id: m.id,
            alias: m.alias,
            owner: m.owner === 1,
            status: m.status,
          }));
        visible.push({
          id: row.id,
          rule,
          pet: row.pet,
          capacity: row.capacity,
          version: row.version,
          me: me.id,
          phase: 'forming',
          members: shownMembers,
          footprints: 0,
          todayCount: 0,
          weekTogether: false,
          received: [],
          sent: [],
          ...(succession ? { succession } : {}),
        });
        continue;
      }

      const activeMembers = allMembers.filter((m) => m.status === 'confirmed');
      const footprints = (
        this.db.prepare('SELECT COUNT(*) AS cnt FROM team_footprints WHERE team_id = ?').get(row.id) as { cnt: number }
      ).cnt;

      const todayCount = (
        this.db
          .prepare(
            `SELECT COUNT(DISTINCT dc.member_id) AS cnt
             FROM daily_contributions dc
             JOIN team_members tm ON tm.id = dc.member_id
             WHERE dc.team_id = ? AND dc.day = ? AND dc.value > 0 AND tm.cleared_at IS NULL`,
          )
          .get(row.id, today) as { cnt: number }
      ).cnt;

      const weekContributors = (
        this.db
          .prepare(
            `SELECT COUNT(DISTINCT dc.member_id) AS cnt
             FROM daily_contributions dc
             JOIN team_members tm ON tm.id = dc.member_id
             WHERE dc.team_id = ? AND dc.day >= ? AND dc.day <= ? AND dc.value > 0 AND tm.cleared_at IS NULL`,
          )
          .get(row.id, currentMonday, currentSunday) as { cnt: number }
      ).cnt;

      const received =
        me.cleared_at === null
          ? (
              this.db
                .prepare(
                  'SELECT from_member_id FROM high_fives WHERE team_id = ? AND to_member_id = ? AND day = ? ORDER BY from_member_id ASC',
                )
                .all(row.id, me.id, today) as { from_member_id: string }[]
            ).map((r) => r.from_member_id)
          : [];

      const sent =
        me.cleared_at === null
          ? (
              this.db
                .prepare(
                  'SELECT to_member_id FROM high_fives WHERE team_id = ? AND from_member_id = ? AND day = ? ORDER BY to_member_id ASC',
                )
                .all(row.id, me.id, today) as { to_member_id: string }[]
            ).map((r) => r.to_member_id)
          : [];

      const members: Person[] = activeMembers.map((m) => {
        const person: Person = {
          id: m.id,
          alias: m.alias,
          owner: m.owner === 1,
          status: m.status,
        };
        if (m.cleared_at === null) {
          person.value = this.computeMemberValue(row, m.id, currentMonday, currentSunday);
        }
        return person;
      });

      visible.push({
        id: row.id,
        rule,
        pet: row.pet,
        capacity: row.capacity,
        version: row.version,
        me: me.id,
        phase,
        members,
        ...(row.start_date ? { start: row.start_date } : {}),
        ...(row.end_date ? { end: row.end_date } : {}),
        footprints,
        todayCount,
        weekTogether: weekContributors >= 2,
        received,
        sent,
        ...(succession ? { succession } : {}),
      });
    }

    return visible;
  }

  private computeMemberValue(team: TeamRow, memberId: string, currentMonday: string, currentSunday: string): number {
    if (team.mode === 'private') {
      const pctRow = this.db
        .prepare('SELECT value FROM weekly_percentages WHERE team_id = ? AND member_id = ? AND monday = ?')
        .get(team.id, memberId, currentMonday) as { value: number } | undefined;
      return pctRow?.value ?? 0;
    }
    if (team.mode === 'common') {
      const cnt = (
        this.db
          .prepare(
            `SELECT COUNT(DISTINCT day) AS cnt FROM daily_contributions
             WHERE team_id = ? AND member_id = ? AND day >= ? AND day <= ? AND value > 0`,
          )
          .get(team.id, memberId, currentMonday, currentSunday) as { cnt: number }
      ).cnt;
      return Math.min(team.target ?? 7, cnt);
    }
    const start = team.start_date ?? currentMonday;
    const end = team.end_date ?? currentSunday;
    if (team.unit === 'days') {
      return (
        this.db
          .prepare(
            `SELECT COUNT(DISTINCT day) AS cnt FROM daily_contributions
             WHERE team_id = ? AND member_id = ? AND day >= ? AND day <= ? AND value > 0`,
          )
          .get(team.id, memberId, start, end) as { cnt: number }
      ).cnt;
    }
    return (
      this.db
        .prepare(
          `SELECT COALESCE(SUM(value), 0) AS total FROM daily_contributions
           WHERE team_id = ? AND member_id = ? AND day >= ? AND day <= ? AND value > 0`,
        )
        .get(team.id, memberId, start, end) as { total: number }
    ).total;
  }

  private getActiveTeamRow(teamId: string): TeamRow | undefined {
    return this.db.prepare('SELECT * FROM teams WHERE id = ? AND disbanded = 0 AND archived = 0').get(teamId) as
      TeamRow | undefined;
  }

  private getMemberRow(teamId: string, accountId: string): MemberRow | undefined {
    return this.db.prepare('SELECT * FROM team_members WHERE team_id = ? AND account_id = ?').get(teamId, accountId) as
      MemberRow | undefined;
  }

  private getMemberById(teamId: string, memberId: string): MemberRow | undefined {
    return this.db.prepare('SELECT * FROM team_members WHERE team_id = ? AND id = ?').get(teamId, memberId) as
      MemberRow | undefined;
  }

  private listMembers(teamId: string): MemberRow[] {
    return this.db
      .prepare('SELECT * FROM team_members WHERE team_id = ? ORDER BY joined_at ASC, id ASC')
      .all(teamId) as MemberRow[];
  }

  private isAccessibleMember(teamId: string, accountId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS ok FROM teams t
         JOIN team_members m ON m.team_id = t.id
         WHERE t.id = ? AND t.disbanded = 0 AND t.archived = 0 AND m.account_id = ?`,
      )
      .get(teamId, accountId) as { ok: number } | undefined;
    return row !== undefined;
  }

  private countSeatedMembers(teamId: string): number {
    return (
      this.db
        .prepare("SELECT COUNT(*) AS cnt FROM team_members WHERE team_id = ? AND status IN ('approved', 'confirmed')")
        .get(teamId) as { cnt: number }
    ).cnt;
  }

  private countOwnedActiveTeams(accountId: string, now: number): number {
    const rows = this.db
      .prepare("SELECT * FROM teams WHERE owner_account_id = ? AND disbanded = 0 AND archived = 0 AND phase != 'ended'")
      .all(accountId) as TeamRow[];
    return rows.filter((r) => effectivePhase(r, now) !== 'ended').length;
  }

  private countParticipatingTeams(accountId: string, now: number): number {
    const rows = this.db
      .prepare(
        `SELECT t.* FROM teams t
         JOIN team_members m ON m.team_id = t.id
         WHERE m.account_id = ? AND t.disbanded = 0 AND t.archived = 0 AND t.phase != 'ended'`,
      )
      .all(accountId) as TeamRow[];
    return rows.filter((r) => effectivePhase(r, now) !== 'ended').length;
  }

  private isBlockedBetween(accountA: string, accountB: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS blocked FROM blocks
         WHERE (blocker_account_id = ? AND blocked_account_id = ?)
            OR (blocker_account_id = ? AND blocked_account_id = ?)
         LIMIT 1`,
      )
      .get(accountA, accountB, accountB, accountA) as { blocked: number } | undefined;
    return row !== undefined;
  }

  private revokeActiveInvitesForTeam(teamId: string, now: number): void {
    this.db
      .prepare('UPDATE invites SET revoked_at = ? WHERE team_id = ? AND revoked_at IS NULL AND consumed_at IS NULL')
      .run(now, teamId);
    this.purgeEphemeralForTeam(teamId);
  }

  private purgeEphemeralForTeam(teamId: string): void {
    for (const [key, value] of this.ephemeralInvites.entries()) {
      if (value.teamId === teamId) {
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
