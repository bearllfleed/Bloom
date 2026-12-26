import { allowsNestCommand } from './membership';
import type { DatabaseSync } from 'node:sqlite';
import type { AccountService } from './accountService';
import type { NestService } from './nestService';
import { hashDigest, withTransaction } from './db';
import { validateNestRequestBody } from './nestValidate';
import { policyFor } from './recoveryPolicy';
import { configurePush, markRead } from './nestPush';

const fail = (status: number, error: string, code?: string) => ({
  status,
  body: { ok: false, ...(code ? { code } : undefined), error },
});
const done = (data: object = {}) => ({ status: 200, body: { ok: true, data } });
const invalid = () => fail(400, '小窝请求格式有误，请刷新后重试', 'VALIDATION_ERROR');
const paused = () => fail(409, '搭子服务暂时停写，仍可查看和停止分享', 'RECOVERY_PAUSED');
const changed = () => fail(409, '同步设备、成员或授权已变化，请刷新并在恢复中心重新确认', 'CONFLICT');
const PUSH_COMMAND_FIELDS = new Set(['type', 'token', 'locale', 'timeZone']);
const fields = new Set(['requestId', 'command', 'epoch', 'members', 'grantId', 'grantVersion']);
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function accountNestRequest(
  {
    db,
    accountService,
    nestService,
    clock,
  }: { db: DatabaseSync; accountService: AccountService; nestService: NestService; clock: () => number },
  authorization: string | undefined,
  raw: unknown,
) {
  if (
    !record(raw) ||
    Object.keys(raw).some((k) => !fields.has(k)) ||
    !record(raw.command) ||
    typeof raw.requestId !== 'string' ||
    !/^[A-Za-z0-9_.:-]{1,128}$/.test(raw.requestId) ||
    !Number.isSafeInteger(raw.epoch) ||
    Number(raw.epoch) < 0
  )
    return invalid();
  const { command, requestId } = raw;
  if (
    ('members' in raw && raw.members !== undefined && !('nestId' in command)) ||
    'grantId' in raw !== (command.type === 'visibility') ||
    'grantVersion' in raw !== (command.type === 'visibility')
  )
    return invalid();
  const auth = accountService.authenticate(authorization);
  if (!auth) return fail(401, '请重新登录', 'AUTH_INVALID');
  const { account, deviceId } = auth;
  const id = account.id;
  const policy = policyFor(account.subject);
  const frozen = policy.stopWrites || process.env.BLOOM_DISABLE_TAKEOVER === '1';
  // AccountService owns its own transaction. No await between authentication and deletion.
  if (command.type === 'deleteAccount' && Object.keys(command).length === 1) {
    accountService.deleteAccount(id);
    return done();
  }
  return withTransaction(db, () => {
    const now = clock();
    const current = db.prepare('SELECT tier FROM accounts WHERE id=? AND deleted_at IS NULL').get(id);
    if (!current) return fail(401, '请重新登录', 'AUTH_INVALID');
    if (current.tier !== 'pro' && !allowsNestCommand(command))
      return fail(403, '使用搭子需要有效 Pro', 'ENTITLEMENT_REQUIRED');
    // 邀请发出后发起人也可能已到期。与加入操作在同一事务内检查，不能消费失效邀请。
    if ((command.type === 'preview' || command.type === 'join') && typeof command.token === 'string') {
      const issuer = db
        .prepare(
          `SELECT a.tier FROM nest_invites i JOIN accounts a ON a.id=i.created_by
        WHERE i.token_hash=? AND i.revoked_at IS NULL AND i.consumed_at IS NULL AND i.expires_at>?`,
        )
        .get(hashDigest(command.token), now);
      if (issuer && issuer.tier !== 'pro') return fail(410, '这份邀请已不可用，请让朋友重新邀请', 'GONE');
    }
    if (command.type === 'push') {
      if (!('token' in command) || Object.keys(command).some((k) => !PUSH_COMMAND_FIELDS.has(k))) return invalid();
      if (command.token !== null && (frozen || !policy.readRecovery)) return paused();
      return configurePush(db, id, deviceId, command.token, command.locale, command.timeZone) ? done() : invalid();
    }
    if (command.type === 'readMessages') {
      if (
        !policy.readRecovery ||
        Object.keys(command).length !== 2 ||
        !Array.isArray(command.ids) ||
        !command.ids.length ||
        command.ids.length > 1000 ||
        command.ids.some((x) => typeof x !== 'string' || !/^nmsg_[\w-]{1,100}$/.test(x))
      )
        return invalid();
      markRead(db, id, command.ids);
      return done();
    }
    const parsed = validateNestRequestBody({ requestId, command });
    if (!parsed.ok) return fail(parsed.status, parsed.error);
    const cmd = parsed.value.command;
    if (cmd.type === 'sync' || cmd.type === 'unshare' || cmd.type === 'deleteAccount') return invalid();
    const revoking =
      ['leave', 'disband', 'removeMember', 'revokeInvite'].includes(cmd.type) ||
      (cmd.type === 'preferences' && !cmd.allowReminders);
    if (!policy.readRecovery && !revoking) return paused();
    if (frozen && !revoking && cmd.type !== 'list' && cmd.type !== 'preview') return paused();
    const owner = db.prepare('SELECT epoch,device_id FROM sync_owners WHERE account_id=?').get(id);
    const epoch = Number(owner?.epoch ?? 0);
    const sharing = cmd.type === 'publish' || cmd.type === 'visibility';
    if (sharing && !policy.resumeShares) return paused();
    if (cmd.type !== 'list' && cmd.type !== 'preview' && raw.epoch !== epoch) return changed();

    const isOpenPublish = cmd.type === 'publish' && cmd.items.every((item) => item.audienceScope === 'nest');
    const isUpgradeToOpen =
      cmd.type === 'visibility' && cmd.audienceScope === 'nest' && cmd.info.visibility === 'detail';

    let audience = '';
    if ('nestId' in cmd) {
      const members = db
        .prepare('SELECT id FROM nest_members WHERE nest_id=? ORDER BY id')
        .all(cmd.nestId)
        .map((m) => m.id);
      const needsStrictMembers =
        (cmd.type === 'publish' && !isOpenPublish) || (cmd.type === 'visibility' && !isUpgradeToOpen);
      if (
        needsStrictMembers &&
        (!Array.isArray(raw.members) || JSON.stringify(raw.members) !== JSON.stringify(members))
      ) {
        return changed();
      }
      audience = hashDigest(JSON.stringify(members));
    }
    if (sharing) {
      if (!owner) {
        if (
          cmd.type !== 'publish' ||
          !policy.takeover ||
          db.prepare('SELECT 1 FROM nest_participants WHERE account_id=?').get(id)
        )
          return changed();
      } else if (owner.device_id !== deviceId) return changed();
      if (cmd.type === 'visibility') {
        const part = db
          .prepare(
            'SELECT grant_id,grant_version,accepted_epoch,sync_state,confirmed_members,audience_scope FROM nest_participants WHERE account_id=? AND nest_id=? AND row_id=?',
          )
          .get(id, cmd.nestId, cmd.rowId);
        if (isUpgradeToOpen) {
          if (
            !part ||
            part.grant_id !== raw.grantId ||
            part.grant_version !== raw.grantVersion ||
            (part.accepted_epoch !== epoch && part.accepted_epoch !== 0)
          )
            return changed();
        } else if (
          !part ||
          part.grant_id !== raw.grantId ||
          part.grant_version !== raw.grantVersion ||
          part.accepted_epoch !== epoch ||
          part.sync_state !== 'active' ||
          (part.audience_scope !== 'nest' && part.confirmed_members !== audience)
        ) {
          return changed();
        }
      }
    }
    const op = hashDigest(JSON.stringify([deviceId, requestId]));
    const replay = db.prepare('SELECT 1 FROM nest_idempotency WHERE account_id=? AND request_id=?').get(id, op);
    const result = nestService.executeInTransaction(account, { requestId: op, command: cmd }, true);
    if (!result.ok) return fail(result.status, result.error);
    if (!replay && cmd.type === 'publish') {
      if (!owner) db.prepare('INSERT INTO sync_owners VALUES(?,?,1,?)').run(id, deviceId, now);
      const bindOpen = db.prepare(
        "UPDATE nest_participants SET accepted_epoch=?,confirmed_members=NULL,audience_scope='nest',sync_state='active',expected_unit=detail_unit WHERE account_id=? AND nest_id=? AND project_key=? AND accepted_epoch=0",
      );
      const bindLegacy = db.prepare(
        'UPDATE nest_participants SET accepted_epoch=?,confirmed_members=?,expected_unit=detail_unit WHERE account_id=? AND nest_id=? AND project_key=? AND accepted_epoch=0',
      );
      for (const item of cmd.items) {
        const changes =
          item.audienceScope === 'nest'
            ? bindOpen.run(owner ? epoch : 1, id, cmd.nestId, item.key).changes
            : bindLegacy.run(owner ? epoch : 1, audience, id, cmd.nestId, item.key).changes;
        if (!changes) throw Error('missing grant');
      }
    }
    if (!replay && cmd.type === 'visibility') {
      if (isUpgradeToOpen) {
        db.prepare(
          "UPDATE nest_participants SET accepted_epoch=?,grant_version=grant_version+1,audience_scope='nest',sync_state='active',confirmed_members=NULL,expected_unit=detail_unit WHERE grant_id=?",
        ).run(owner ? epoch : 1, String(raw.grantId));
      } else {
        db.prepare(
          'UPDATE nest_participants SET grant_version=grant_version+1,expected_unit=detail_unit WHERE grant_id=?',
        ).run(String(raw.grantId));
      }
    }
    const { nestId, preview, token } = result.reply;
    if (preview && current.tier !== 'pro') {
      return done({
        preview: {
          name: preview.name,
          ownerAlias: preview.ownerAlias,
          expiresAt: preview.expiresAt,
          pet: preview.pet,
          petName: preview.petName,
        },
      });
    }
    return done({ nestId, preview, token });
  });
}
