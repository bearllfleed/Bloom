import { bindMatches, matchCatalog } from './matchService';
import type { DatabaseSync } from 'node:sqlite';
import {
  RECOVERY_ERROR_SPECS,
  type RecoveryRequest,
  type RecoveryServerErrorCode,
  type RecoverySuccessResponse,
  type RecoveryOverviewData,
  type RecoveryGrantSummary,
  type OperationStatusData,
  type RecoveryErrorResponse,
} from '../../src/domain/dazi/recoveryContract';
import { beijingDate } from '../../src/domain/dazi/rules';
import { hashDigest, randomId } from './db';
import { buildM1ErrorResponse } from './accountOverview';
import type { NestAccount, NestService } from './nestService';

type Reply = RecoverySuccessResponse | RecoveryErrorResponse;
class Conflict extends Error {
  constructor(readonly code: RecoveryServerErrorCode) {
    super(code);
  }
}
function reject(code: RecoveryServerErrorCode): never {
  throw new Conflict(code);
}
const day = 86400000;

// Caller holds BEGIN IMMEDIATE from authentication through receipt persistence.
export function executeRecovery(
  db: DatabaseSync,
  nests: NestService,
  account: NestAccount,
  view: RecoveryOverviewData,
  epoch: number,
  now: number,
  req: RecoveryRequest,
  matchSecret: string,
): Reply {
  const { requestId, command: c } = req;
  const id = account.id,
    device = view.currentDeviceId;
  const common = { ok: true, protocolVersion: 'v3', serverTime: now, serverDate: beijingDate(now), epoch } as const;
  const digest = hashDigest(JSON.stringify(c));
  const { grants } = view;
  if (
    process.env.BLOOM_DISABLE_TAKEOVER === '1' &&
    (c.type === 'prepareTakeover' || c.type === 'takeover' || c.type === 'resumeShares' || c.type === 'sync')
  ) {
    return buildM1ErrorResponse('VALIDATION_ERROR', '同步暂时关闭，仍可查看或停止分享');
  }
  const members = (nestId: string) =>
    hashDigest(
      JSON.stringify(
        view.nests
          .find((n) => n.id === nestId)
          ?.members.map((m) => m.id)
          .sort(),
      ),
    );
  const fingerprint = hashDigest(JSON.stringify([epoch, view.nests.map((n) => [n.id, n.name, members(n.id)]), grants]));
  const membershipVersion = parseInt(fingerprint.slice(0, 12), 16);
  function prior(key: string) {
    const row = db.prepare('SELECT * FROM recovery_operations WHERE account_id=? AND request_id=?').get(id, key);
    if (!row) return;
    if (row.device_id !== device) reject('IDEMPOTENCY_CONFLICT');
    const reply = JSON.parse(String(row.result)) as Reply;
    return { digest: row.digest, reply };
  }
  function stillVisible(r: Reply) {
    if (!r.ok) return true;
    if (r.epoch !== epoch) return false;
    const live = (row: { grantId: string; grantVersion: number }) =>
      grants.some((g) => g.grantId === row.grantId && g.grantVersion === row.grantVersion);
    switch (r.commandType) {
      case 'takeover':
        return r.data.pausedRows.every(live);
      case 'resumeShares':
        return r.data.updatedRows.every(live);
      case 'registerMatch':
        return live(r.data);
      case 'sync':
        return live(r.data);
      default:
        return true;
    }
  }
  function run(): RecoverySuccessResponse {
    const commandType = c.type;
    if (c.type === 'matchCatalog')
      return { ...common, commandType: c.type, data: matchCatalog(db, id, grants, now, matchSecret) };
    if (c.type === 'registerMatch') {
      if (view.deviceRole !== 'sync_owner' || c.epoch !== epoch) reject('OWNER_CHANGED');
      const g = grants.find((grant) => grant.grantId === c.grantId);
      if (!g || g.syncState !== 'active' || g.grantVersion !== c.grantVersion || g.acceptedEpoch !== epoch)
        reject('GRANT_CHANGED');
      if (!bindMatches(db, id, g.projectKey, [g.grantId], c.match, 'register', now)) reject('PROJECT_INCOMPATIBLE');
      return { ...common, commandType: c.type, data: { grantId: g.grantId, grantVersion: g.grantVersion } };
    }
    if (c.type === 'operationStatus') {
      const old = prior(c.requestId)?.reply;
      const data: OperationStatusData = {
        targetRequestId: c.requestId,
        status: !old ? 'not_found' : !old.ok ? 'rejected' : stillVisible(old) ? 'committed' : 'recheck_required',
      };
      if (old?.ok && data.status === 'committed') {
        data.targetCommandType = old.commandType;
        data.resultRef = { epoch: old.epoch };
        if (old.commandType === 'sync') data.resultRef.updatedGrants = [old.data];
        if (old.commandType === 'resumeShares') data.resultRef.updatedGrants = old.data.updatedRows;
        if (old.commandType === 'takeover') data.resultRef.syncOwnerDeviceId = device;
      } else if (old && !old.ok) data.errorCode = old.code;
      return { ...common, commandType: c.type, data };
    }
    if (c.type === 'prepareTakeover' || c.type === 'takeover') {
      if (c.expectedEpoch !== epoch) reject('OWNER_CHANGED');
      const impact = {
        membershipVersion,
        affectedNestsCount: new Set(grants.map((g) => g.nestId)).size,
        pausedRowsCount: grants.length,
      };
      if (c.type === 'prepareTakeover') {
        if (c.lostOldDevice && view.syncOwnerDevice && view.deviceRole !== 'sync_owner') reject('REAUTH_REQUIRED');
        const planId = randomId('plan'),
          planExpiresAt = now + 300000;
        db.prepare('DELETE FROM recovery_plans WHERE expires<=?').run(now);
        db.prepare('INSERT INTO recovery_plans VALUES(?,?,?,?,?)').run(planId, id, device, fingerprint, planExpiresAt);
        return {
          ...common,
          commandType: c.type,
          data: {
            planId,
            planExpiresAt,
            expectedEpoch: epoch,
            lostOldDevice: c.lostOldDevice,
            membershipVersion,
            currentSyncDevice: view.syncOwnerDevice,
            grants,
            impactSummary: {
              ...impact,
              currentSyncDeviceWillStop: view.deviceRole !== 'sync_owner' && !!view.syncOwnerDevice,
            },
          },
        };
      }
      const plan = db
        .prepare('SELECT * FROM recovery_plans WHERE id=? AND account_id=? AND device_id=?')
        .get(c.planId, id, device);
      if (!plan || Number(plan.expires) <= now) reject('PLAN_EXPIRED');
      const a = c.confirmedImpact;
      if (
        plan.fingerprint !== fingerprint ||
        a.membershipVersion !== membershipVersion ||
        a.affectedNestsCount !== impact.affectedNestsCount ||
        a.pausedRowsCount !== grants.length
      )
        reject('GRANT_CHANGED');
      const switched = db
        .prepare(
          `INSERT INTO sync_owners VALUES(?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET device_id=excluded.device_id,epoch=excluded.epoch,updated_at=excluded.updated_at WHERE sync_owners.epoch=?`,
        )
        .run(id, device, epoch + 1, now, epoch);
      if (!switched.changes) reject('OWNER_CHANGED');
      db.prepare(
        "UPDATE nest_participants SET sync_state='paused',grant_version=grant_version+1,confirmed_members=NULL WHERE account_id=?",
      ).run(id);
      db.prepare('DELETE FROM recovery_plans WHERE account_id=?').run(id);
      return {
        ...common,
        epoch: epoch + 1,
        commandType: c.type,
        data: {
          syncOwnerDeviceId: device,
          pausedRowCount: grants.length,
          pausedRows: grants.map((g) => ({
            nestId: g.nestId,
            rowId: g.rowId,
            grantId: g.grantId,
            grantVersion: g.grantVersion + 1,
            syncState: 'paused',
          })),
        },
      };
    }
    if (commandType === 'revokeDevice' || commandType === 'deleteAccount' || commandType === 'recoveryOverview')
      reject('VALIDATION_ERROR');
    function find(row: { nestId: string; rowId: string; grantId: string }, version: number): RecoveryGrantSummary {
      const g = grants.find((p) => p.nestId === row.nestId && p.rowId === row.rowId);
      if (!g) reject('MEMBERSHIP_GONE');
      if (g.grantId !== row.grantId || g.grantVersion !== version) reject('GRANT_CHANGED');
      return g;
    }
    if (c.type === 'unshare') {
      const g = find(c, c.expectedGrantVersion);
      if (!nests.handleUnshare(id, g.nestId, g.rowId, now).ok) reject('MEMBERSHIP_GONE');
      return {
        ...common,
        commandType: c.type,
        data: { nestId: g.nestId, rowId: g.rowId, grantId: g.grantId, revokedGrantVersion: g.grantVersion },
      };
    }
    if (c.type === 'leave') {
      if (
        !view.nests.some((n) => n.id === c.nestId && n.me === c.expectedMemberId) ||
        !nests.handleLeave(id, c.nestId, now).ok
      )
        reject('MEMBERSHIP_GONE');
      return { ...common, commandType: c.type, data: { nestId: c.nestId, leftMemberId: c.expectedMemberId } };
    }
    if (c.type !== 'resumeShares' && c.type !== 'sync') reject('VALIDATION_ERROR');
    if (view.deviceRole !== 'sync_owner' || c.epoch !== epoch) reject('OWNER_CHANGED');
    if (c.type === 'resumeShares') {
      const exact = c.matchMode === 'exact';
      for (const r of c.rows) if (find(r, r.expectedGrantVersion).projectKey !== c.projectKey) reject('GRANT_CHANGED');
      if (
        !bindMatches(
          db,
          id,
          c.projectKey,
          c.rows.map((r) => r.grantId),
          c.match,
          exact ? 'exact' : 'manual',
          now,
        )
      )
        reject('PROJECT_INCOMPATIBLE');
      const active = new Set(
        grants.filter((g) => g.projectKey === c.projectKey && g.syncState === 'active').map((g) => g.nestId),
      );
      for (const r of c.rows) active.add(r.nestId);
      if (active.size > 1 && account.tier !== 'pro' && !exact) reject('ENTITLEMENT_REQUIRED');
      const updatedRows = c.rows.map((r) => {
        const g = find(r, r.expectedGrantVersion);
        if (g.projectKey !== c.projectKey) reject('GRANT_CHANGED');
        if (g.syncState === 'active' && g.acceptedEpoch === epoch && g.revision !== r.expectedRevision)
          reject('STALE_PROGRESS');
        if (g.visibility !== r.visibility && (g.visibility === 'private' || r.visibility === 'detail'))
          reject('PRIVACY_SCOPE_VIOLATION');
        if (r.visibility !== 'private' && g.visibility !== 'private' && g.kind !== r.kind)
          reject('PROJECT_INCOMPATIBLE');
        db.prepare(
          `UPDATE nest_participants SET sync_state='active',confirmed_members=?, accepted_epoch=?,grant_version=grant_version+1,
     visibility=?,info_name=?,info_kind=?,expected_unit=CASE WHEN ?='detail' THEN coalesce(detail_unit,expected_unit) END,
     progress_date=NULL,progress_percent=NULL,detail_value=NULL,detail_target=NULL,detail_unit=NULL,updated_at=? WHERE grant_id=?`,
        ).run(
          members(g.nestId),
          epoch,
          r.visibility,
          'name' in r ? r.name : null,
          'kind' in r ? r.kind : null,
          r.visibility,
          now,
          g.grantId,
        );
        return {
          nestId: g.nestId,
          rowId: g.rowId,
          grantId: g.grantId,
          grantVersion: g.grantVersion + 1,
          revision: g.revision,
          visibility: r.visibility,
          syncState: 'active' as const,
        };
      });
      return { ...common, commandType: c.type, data: { projectKey: c.projectKey, updatedRows } };
    }
    const g = find(c, c.grantVersion);
    if (g.syncState !== 'active' || g.acceptedEpoch !== epoch) reject('ROW_PAUSED');
    const part = db
      .prepare('SELECT expected_unit,confirmed_members FROM nest_participants WHERE grant_id=?')
      .get(g.grantId);
    if (part?.confirmed_members !== members(g.nestId)) reject('GRANT_CHANGED');
    if (g.revision !== c.baseRevision) reject('STALE_PROGRESS');
    if (c.progress.date !== common.serverDate) reject('DATE_MISMATCH');
    const detail = c.progress.detail;
    if (g.visibility !== 'detail' && detail) reject('PRIVACY_SCOPE_VIOLATION');
    if (detail) {
      const percent =
        detail.value >= detail.target ? 100 : Math.min(99, Math.round((detail.value / detail.target) * 100));
      if (percent !== c.progress.percent) reject('VALIDATION_ERROR');
    }
    if (
      g.visibility === 'detail' &&
      (!detail ||
        ((part.expected_unit ?? g.lastProgress?.detail?.unit) &&
          detail.unit !== (part.expected_unit ?? g.lastProgress?.detail?.unit)))
    )
      reject('PROJECT_INCOMPATIBLE');
    if (!nests.handleSync(id, g.nestId, g.rowId, g.revision + 1, c.progress, now).ok) reject('PROJECT_INCOMPATIBLE');
    return {
      ...common,
      commandType: c.type,
      data: {
        nestId: g.nestId,
        rowId: g.rowId,
        grantId: g.grantId,
        grantVersion: g.grantVersion,
        revision: g.revision + 1,
        acceptedDate: common.serverDate,
      },
    };
  }
  const persist = !['matchCatalog', 'operationStatus', 'prepareTakeover'].includes(c.type);
  let result: Reply;
  db.exec('SAVEPOINT recovery_write');
  try {
    if (persist) {
      const existing = prior(requestId);
      if (existing) {
        if (existing.digest !== digest) reject('IDEMPOTENCY_CONFLICT');
        if (!stillVisible(existing.reply)) reject('GRANT_CHANGED');
        db.exec('RELEASE recovery_write');
        return existing.reply;
      }
    }
    result = run();
  } catch (e) {
    db.exec('ROLLBACK TO recovery_write');
    if (!(e instanceof Conflict)) throw e;
    result = buildM1ErrorResponse(e.code, RECOVERY_ERROR_SPECS[e.code].description);
  }
  db.exec('RELEASE recovery_write');
  if (persist) {
    db.prepare('DELETE FROM recovery_operations WHERE created<?').run(now - 30 * day);
    db.prepare('INSERT OR IGNORE INTO recovery_operations VALUES(?,?,?,?,?,?)').run(
      id,
      requestId,
      device,
      digest,
      JSON.stringify(result),
      now,
    );
  }
  return result;
}
