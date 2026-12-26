import { pushAvailable } from './nestPush';
import type { DatabaseSync } from 'node:sqlite';
import type { Participant, ProjectKind, Snapshot, Visibility } from '../../src/domain/dazi/nest';
import {
  RECOVERY_ERROR_SPECS,
  RECOVERY_MAX_OVERVIEW_LIMIT,
  RECOVERY_PROTOCOL_VERSION,
  type DeviceSummary,
  type FriendVisibleParticipant,
  type RecoveryErrorDetails,
  type RecoveryErrorResponse,
  type RecoveryGrantSummary,
  type RecoveryNest,
  type RecoveryOverviewData,
  type RecoveryServerErrorCode,
  type RecoverySuccessEnvelope,
  type RecoverySyncState,
  type ServerEntitlementSnapshot,
} from '../../src/domain/dazi/recoveryContract';
import { beijingDate, isValidDate } from '../../src/domain/dazi/rules';
import { hashDigest } from './db';
import { NestService, type NestAccount } from './nestService';
import { validateRecoveryOverviewDataPrivacy, validateSnapshotPayload } from './recoveryValidate';

const MAX_PARTICIPATING_NESTS = 10;
const MAX_NEST_MEMBERS = 8;
const CURSOR_OFFSET_RE = /^offset_(\d{1,9})$/;
const VALID_GRANT_ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

export function buildM1ErrorResponse(
  code: RecoveryServerErrorCode,
  error: string,
  details?: RecoveryErrorDetails,
): RecoveryErrorResponse {
  return {
    ok: false,
    error,
    code,
    retryable: RECOVERY_ERROR_SPECS[code].retryable,
    ...(details ? { details } : {}),
  };
}

/**
 * 为 V2 nest_participants 记录构造稳定、可区分且不改库的授权标识。
 */
export function makeStableGrantId(participantId: string): string {
  if (VALID_GRANT_ID_RE.test(participantId)) {
    return `grant_${participantId}`;
  }
  return `grant_${hashDigest(participantId).slice(0, 24)}`;
}

/**
 * 依 M0 严格投影朋友视角参与行：
 * - paused：强制隐藏名称、类型与旧进度；
 * - private：仅保留归属日与百分比，严禁携带名称、类型或数值明细；
 * - percent：仅保留名称、类型、归属日与百分比，严禁携带数值明细；
 * - detail：保留全部公开范围字段。
 */
export function projectFriendParticipant(
  participant: Participant,
  syncState: 'active' | 'paused' = 'active',
): FriendVisibleParticipant {
  if (syncState === 'paused') {
    return {
      visibility: 'private',
      memberId: participant.memberId,
      revision: participant.revision,
      syncState: 'paused',
    };
  }

  let safeProgress: Snapshot | undefined;
  if (participant.progress) {
    if (participant.visibility === 'detail' && participant.progress.detail) {
      safeProgress = {
        date: participant.progress.date,
        percent: participant.progress.percent,
        detail: {
          value: participant.progress.detail.value,
          target: participant.progress.detail.target,
          unit: participant.progress.detail.unit,
        },
      };
    } else {
      safeProgress = {
        date: participant.progress.date,
        percent: participant.progress.percent,
      };
    }
  }

  if (participant.visibility === 'private') {
    return {
      visibility: 'private',
      memberId: participant.memberId,
      revision: participant.revision,
      ...(safeProgress ? { progress: safeProgress } : {}),
      syncState: 'active',
    };
  }

  return {
    visibility: participant.visibility,
    name: participant.name,
    kind: participant.kind,
    memberId: participant.memberId,
    revision: participant.revision,
    ...(safeProgress ? { progress: safeProgress } : {}),
    syncState: 'active',
  };
}

type ParticipantMetaRow = {
  id: string;
  nest_id: string;
  row_id: string;
  member_id: string;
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
  updated_at: number;
  grant_id?: string | null;
  grant_version?: number | null;
  sync_state?: string | null;
  accepted_epoch?: number | null;
  audience_scope?: string | null;
};

type NestParticipantSyncRow = {
  nest_id: string;
  row_id: string;
  member_id: string;
  sync_state?: string | null;
};

function getParticipantOptionalColumns(db: DatabaseSync): Set<string> {
  const cols = db.prepare('PRAGMA table_info(nest_participants)').all() as { name: string }[];
  return new Set(cols.map((c) => c.name));
}

function normalizeSyncState(raw: string | null | undefined): RecoverySyncState {
  if (raw === 'paused' || raw === 'pending_verify' || raw === 'revoked' || raw === 'active') {
    return raw;
  }
  return 'active';
}

function projectLastProgress(row: ParticipantMetaRow): Snapshot | undefined {
  if (!row.progress_date || row.progress_percent === null || !isValidDate(row.progress_date)) {
    return undefined;
  }
  const candidate: Snapshot =
    row.visibility === 'detail' && row.detail_value !== null && row.detail_target !== null && row.detail_unit !== null
      ? {
          date: row.progress_date,
          percent: row.progress_percent,
          detail: {
            value: row.detail_value,
            target: row.detail_target,
            unit: row.detail_unit,
          },
        }
      : {
          date: row.progress_date,
          percent: row.progress_percent,
        };

  const validated = validateSnapshotPayload(candidate, row.visibility === 'detail');
  return validated.ok ? validated.value : undefined;
}

function sanitizeDeviceSummary(device: DeviceSummary): DeviceSummary {
  return {
    deviceId: device.deviceId,
    label: device.label,
    ...(device.platform ? { platform: device.platform } : {}),
    role: device.role,
    lastSeenAt: device.lastSeenAt,
    ...(device.revokedAt !== undefined ? { revokedAt: device.revokedAt } : {}),
  };
}

function parseCursorOffset(cursor: string | undefined): { ok: true; offset: number } | { ok: false } {
  if (cursor === undefined) {
    return { ok: true, offset: 0 };
  }
  const match = CURSOR_OFFSET_RE.exec(cursor);
  if (!match || !match[1]) {
    return { ok: false };
  }
  const offset = Number(match[1]);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return { ok: false };
  }
  return { ok: true, offset };
}

export type BuildRecoveryOverviewParams = {
  db: DatabaseSync;
  nestService?: NestService;
  account: NestAccount;
  currentDeviceId: string;
  devices: DeviceSummary[];
  clock: () => number;
  requestId: string;
  cursor?: string;
  limit?: number;
};

export type BuildRecoveryOverviewResult =
  | {
      ok: true;
      envelope: RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>;
    }
  | {
      ok: false;
      status: number;
      error: RecoveryErrorResponse;
    };

/**
 * 构造 M1 只读 recoveryOverview 响应：
 * - 复用 V2 NestService.buildReply 与只读查询，绝不修改任何数据库行；
 * - 严格按 M0 契约投影 nests（不含 projectKey 等敏感键）与本人 grants；
 * - 同步角色与代次以当前账号的持久记录为准。
 */
export function buildRecoveryOverview(params: BuildRecoveryOverviewParams): BuildRecoveryOverviewResult {
  const { db, account, currentDeviceId, clock, cursor, limit } = params;
  const now = clock();
  const serverDate = beijingDate(now);

  const owner = db.prepare('SELECT device_id,epoch FROM sync_owners WHERE account_id=?').get(account.id);
  const sanitizedDevices = params.devices.map(sanitizeDeviceSummary);
  for (const device of sanitizedDevices)
    if (device.deviceId === owner?.device_id && device.role !== 'revoked') device.role = 'sync_owner';
  const currentDevice = sanitizedDevices.find((d) => d.deviceId === currentDeviceId);
  if (currentDevice && (currentDevice.role === 'revoked' || currentDevice.revokedAt !== undefined)) {
    return {
      ok: false,
      status: RECOVERY_ERROR_SPECS.SESSION_EXPIRED.status,
      error: buildM1ErrorResponse('SESSION_EXPIRED', '当前设备会话已失效或被撤销，请重新验证'),
    };
  }

  const cursorParsed = parseCursorOffset(cursor);
  if (!cursorParsed.ok) {
    return {
      ok: false,
      status: RECOVERY_ERROR_SPECS.VALIDATION_ERROR.status,
      error: buildM1ErrorResponse('VALIDATION_ERROR', '分页游标格式无效'),
    };
  }

  const nestService = params.nestService ?? new NestService(db, clock);
  const { nests: v2Nests, ownKeys, allowReminders } = nestService.buildReply(account, now);
  const ownKeyMap = new Map<string, string>();
  for (const item of ownKeys) {
    ownKeyMap.set(`${item.nestId}\u0000${item.rowId}`, item.key);
  }

  const availableCols = getParticipantOptionalColumns(db);
  const hasGrantIdCol = availableCols.has('grant_id');
  const hasGrantVersionCol = availableCols.has('grant_version');
  const hasSyncStateCol = availableCols.has('sync_state');
  const hasAcceptedEpochCol = availableCols.has('accepted_epoch');
  const hasAudienceScopeCol = availableCols.has('audience_scope');

  const participantStatesByNestRowMember = new Map<string, RecoverySyncState>();
  if (hasSyncStateCol && v2Nests.length > 0) {
    const placeholders = v2Nests.map(() => '?').join(', ');
    const stateRows = db
      .prepare(
        `SELECT nest_id, row_id, member_id, sync_state
         FROM nest_participants
         WHERE nest_id IN (${placeholders})`,
      )
      .all(...v2Nests.map((n) => n.id)) as NestParticipantSyncRow[];
    for (const row of stateRows) {
      participantStatesByNestRowMember.set(
        `${row.nest_id}\u0000${row.row_id}\u0000${row.member_id}`,
        normalizeSyncState(row.sync_state),
      );
    }
  }

  // Only fetch read receipts for messages included in this response.
  const visibleMessages = v2Nests.flatMap((nest) => nest.messages.map((message) => message.id));
  const seen = new Set<string>();
  const inboxInstalled = db.prepare("SELECT 1 FROM sqlite_master WHERE name='nest_reads'").get();
  if (visibleMessages.length && inboxInstalled) {
    for (let offset = 0; offset < visibleMessages.length; offset += 900) {
      const batch = visibleMessages.slice(offset, offset + 900);
      const receipts = db
        .prepare(
          `SELECT r.message_id FROM nest_reads r
        JOIN nest_messages msg ON r.message_id=msg.id JOIN nest_members m ON msg.to_member_id=m.id
        WHERE m.account_id=? AND r.message_id IN (${batch.map(() => '?').join(',')})`,
        )
        .all(account.id, ...batch);
      for (const receipt of receipts) seen.add(receipt.message_id as string);
    }
  }
  const allProjectedNests: RecoveryNest[] = v2Nests.map((nest) => ({
    id: nest.id,
    name: nest.name,
    pet: nest.pet,
    petName: nest.petName,
    me: nest.me,
    createdAt: nest.createdAt,
    members: nest.members.map((m) => ({
      id: m.id,
      alias: m.alias,
      owner: m.owner,
      ...(m.nickname ? { nickname: m.nickname } : {}),
    })),
    rows: nest.rows
      .map((row) => {
        const projectedParticipants = row.participants
          .filter((p) => {
            const st = participantStatesByNestRowMember.get(`${nest.id}\u0000${row.id}\u0000${p.memberId}`);
            return st !== 'revoked';
          })
          .map((p) => {
            const st = participantStatesByNestRowMember.get(`${nest.id}\u0000${row.id}\u0000${p.memberId}`);
            return projectFriendParticipant(p, st === 'paused' ? 'paused' : 'active');
          });
        const hasPublicActive = projectedParticipants.some(
          (p) => p.syncState !== 'paused' && p.visibility !== 'private',
        );
        return {
          id: row.id,
          ...(hasPublicActive && row.template ? { template: row.template } : {}),
          participants: projectedParticipants,
        };
      })
      .filter((row) => row.participants.length > 0),
    footprints: nest.footprints,
    ...(nest.pawDate ? { pawDate: nest.pawDate } : {}),
    messages: nest.messages.map((msg) => ({
      id: msg.id,
      ...(seen.has(msg.id) ? { read: true } : {}),
      from: msg.from,
      rowId: msg.rowId,
      reaction: msg.reaction,
      ...(msg.phrase !== undefined ? { phrase: msg.phrase } : {}),
      ...(msg.text ? { text: msg.text } : {}),
      date: msg.date,
    })),
  }));

  const nestById = new Map(allProjectedNests.map((n) => [n.id, n]));

  const selectExtras = [
    hasGrantIdCol ? 'np.grant_id AS grant_id' : 'NULL AS grant_id',
    hasGrantVersionCol ? 'np.grant_version AS grant_version' : 'NULL AS grant_version',
    hasSyncStateCol ? 'np.sync_state AS sync_state' : 'NULL AS sync_state',
    hasAcceptedEpochCol ? 'np.accepted_epoch AS accepted_epoch' : 'NULL AS accepted_epoch',
    hasAudienceScopeCol ? 'np.audience_scope AS audience_scope' : 'NULL AS audience_scope',
  ].join(', ');

  const ownParticipantRows = db
    .prepare(
      `SELECT
         np.id, np.nest_id, np.row_id, np.member_id, np.project_key,
         np.visibility, np.info_name, np.info_kind, np.revision,
         np.progress_date, np.progress_percent, np.detail_value, np.detail_target, np.detail_unit,
         np.updated_at, ${selectExtras}
       FROM nest_participants np
       JOIN nests n ON n.id = np.nest_id
       JOIN nest_members m ON m.nest_id = n.id AND m.account_id = np.account_id
       WHERE np.account_id = ? AND n.disbanded = 0 AND n.archived = 0
       ORDER BY n.created_at ASC, n.id ASC, np.joined_at ASC, np.id ASC`,
    )
    .all(account.id) as ParticipantMetaRow[];

  const allGrants: RecoveryGrantSummary[] = [];
  for (const row of ownParticipantRows) {
    const nest = nestById.get(row.nest_id);
    if (!nest) continue;

    const syncState = normalizeSyncState(row.sync_state);
    if (syncState === 'revoked') continue;

    const projectKey = ownKeyMap.get(`${row.nest_id}\u0000${row.row_id}`) ?? row.project_key;
    const grantId =
      typeof row.grant_id === 'string' && VALID_GRANT_ID_RE.test(row.grant_id)
        ? row.grant_id
        : makeStableGrantId(row.id);
    const grantVersion =
      typeof row.grant_version === 'number' && Number.isSafeInteger(row.grant_version) && row.grant_version >= 1
        ? row.grant_version
        : 1;
    const acceptedEpoch =
      typeof row.accepted_epoch === 'number' && Number.isSafeInteger(row.accepted_epoch) && row.accepted_epoch >= 0
        ? row.accepted_epoch
        : 0;
    const lastProgress = projectLastProgress(row);

    const baseGrant = {
      nestId: nest.id,
      nestName: nest.name,
      memberCount: nest.members.length,
      rowId: row.row_id,
      projectKey,
      grantId,
      grantVersion,
      syncState,
      ...(row.audience_scope === 'nest' ? { audienceScope: 'nest' as const } : {}),
      revision: row.revision,
      acceptedEpoch,
      ...(lastProgress !== undefined ? { lastProgress } : {}),
      updatedAt: row.updated_at,
    };

    if (row.visibility === 'private') {
      allGrants.push({
        visibility: 'private',
        ...baseGrant,
      });
    } else if (row.info_name && row.info_kind) {
      allGrants.push({
        visibility: row.visibility,
        name: row.info_name,
        kind: row.info_kind,
        ...baseGrant,
      });
    }
  }

  const pageLimit = limit ?? RECOVERY_MAX_OVERVIEW_LIMIT;
  const start = cursorParsed.offset;
  const pagedNests = allProjectedNests.slice(start, start + pageLimit);
  const hasMore = start + pagedNests.length < allProjectedNests.length;
  const nextCursor = hasMore ? `offset_${start + pagedNests.length}` : undefined;
  const pagedNestIds = new Set(pagedNests.map((n) => n.id));
  const pagedGrants =
    start === 0 && !nextCursor ? allGrants : allGrants.filter((grant) => pagedNestIds.has(grant.nestId));

  const syncOwnerDevice = sanitizedDevices.find((d) => d.role === 'sync_owner' && d.revokedAt === undefined) ?? null;

  const entitlement: ServerEntitlementSnapshot = {
    tier: account.tier,
    crossNestShareAllowed: account.tier === 'pro',
    maxJoinedNests: MAX_PARTICIPATING_NESTS,
    maxNestCapacity: MAX_NEST_MEMBERS,
    resolvedAt: now,
  };

  const overviewData: RecoveryOverviewData = {
    allowReminders,
    pushAvailable: pushAvailable(),
    pushEnabled:
      !!inboxInstalled &&
      !!db
        .prepare('SELECT 1 FROM nest_push_devices WHERE account_id=? AND device_id=?')
        .get(account.id, currentDeviceId),
    deviceRole: currentDevice?.role === 'sync_owner' ? 'sync_owner' : 'read_only',
    currentDeviceId,
    syncOwnerDevice,
    devices: sanitizedDevices,
    entitlement,
    // 失去权益后仅保留本人撤回和退出所需的关系，禁止读取队友、项目、消息与宠物进度。
    nests:
      account.tier === 'pro'
        ? pagedNests
        : pagedNests.map((n) => ({
            id: n.id,
            name: n.name,
            me: n.me,
            createdAt: n.createdAt,
            pet: n.pet,
            petName: '',
            members: n.members.filter((m) => m.id === n.me),
            rows: [],
            messages: [],
            footprints: 0,
          })),
    grants: account.tier === 'pro' ? pagedGrants : pagedGrants.map((g) => ({ ...g, lastProgress: undefined })),
    ...(nextCursor ? { nextCursor } : {}),
  };

  const privacyCheck = validateRecoveryOverviewDataPrivacy(overviewData);
  if (!privacyCheck.ok) {
    return {
      ok: false,
      status: 500,
      error: buildM1ErrorResponse('VALIDATION_ERROR', '服务数据投影校验失败'),
    };
  }

  return {
    ok: true,
    envelope: {
      ok: true,
      protocolVersion: RECOVERY_PROTOCOL_VERSION,
      serverDate,
      serverTime: now,
      epoch: Number(owner?.epoch ?? 0),
      commandType: 'recoveryOverview',
      data: privacyCheck.value,
    },
  };
}
