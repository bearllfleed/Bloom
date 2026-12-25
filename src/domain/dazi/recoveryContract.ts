/**
 * 搭子换机与账号恢复正式版契约（V3 / POST /v3/dazi）。
 *
 * 约定边界：
 * 1. 身份、设备、有效会员权益全部由服务端会话解析，命令体严禁自报。
 * 2. 本机项目原 ID、健康关联标记、心情、备注、照片与历史打卡明细绝不进入恢复协议。
 * 3. private 仅含归属日与比例，绝不携带项目名称、类型或具体数值；percent 绝不携带 detail。
 * 4. 本文件为 M0 纯类型与契约常量定义，不包含网络路由、数据库迁移或 M1+ 运行时实现。
 */
import { translate } from '../../i18n/core';
import type { EntitlementTier } from './entitlement';
import type {
  AudienceScope,
  Nest,
  NestCommand,
  Participant,
  ProjectKind,
  SharedProjectTemplate,
  ShareInfo,
  Snapshot,
  Visibility,
} from './nest';

export const RECOVERY_PROTOCOL_VERSION = 'v3' as const;
export const RECOVERY_ENDPOINT = '/v3/dazi' as const;

export const RECOVERY_COMMAND_TYPES = [
  'recoveryOverview',
  'matchCatalog',
  'registerMatch',
  'prepareTakeover',
  'revokeDevice',
  'takeover',
  'resumeShares',
  'operationStatus',
  'sync',
  'unshare',
  'leave',
  'deleteAccount',
] as const;
export type RecoveryCommandType = (typeof RECOVERY_COMMAND_TYPES)[number];

export const RECOVERY_SYNC_STATES = ['active', 'paused', 'pending_verify', 'revoked'] as const;
export type RecoverySyncState = (typeof RECOVERY_SYNC_STATES)[number];

export const RECOVERY_DEVICE_ROLES = ['sync_owner', 'read_only', 'unassigned', 'revoked'] as const;
export type RecoveryDeviceRole = (typeof RECOVERY_DEVICE_ROLES)[number];

export const RECOVERY_MATCH_MODES = ['exact', 'manual', 'new_empty'] as const;
export type RecoveryMatchMode = (typeof RECOVERY_MATCH_MODES)[number];

export const RECOVERY_OPERATION_STATUSES = ['committed', 'rejected', 'not_found', 'recheck_required'] as const;
export type RecoveryOperationStatus = (typeof RECOVERY_OPERATION_STATUSES)[number];

export const RECOVERY_PLATFORMS = ['ios', 'android'] as const;
export type RecoveryPlatform = (typeof RECOVERY_PLATFORMS)[number];

export const RECOVERY_MAX_OVERVIEW_LIMIT = 100;
export const RECOVERY_MAX_RESUME_ROWS = 50;
export const RECOVERY_MAX_AFFECTED_NESTS = 100;
export const RECOVERY_MAX_PAUSED_ROWS = 500;

/** 禁止客户端在命令体中自报的身份、设备会话与会员权限字段。 */
export const FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS = [
  'accountId',
  'account_id',
  'subject',
  'tier',
  'pro',
  'isPro',
  'entitlement',
  'entitlements',
  'deviceId',
  'device_id',
  'sessionId',
  'session_id',
  'memberId',
  'member_id',
  'ownerAccountId',
] as const;

/** 禁止进入恢复协议的本机项目原始标识与个人私密内容字段。 */
export const FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS = [
  'projectId',
  'project_id',
  'localProjectId',
  'local_project_id',
  'rawProjectId',
  'projectUuid',
  'healthProjectId',
  'mood',
  'moods',
  'note',
  'notes',
  'photo',
  'photos',
  'history',
  'checkins',
  'records',
  'backupData',
  'bloomBackup',
] as const;

/** visibility === 'private' 时严禁出现的字段。 */
export const PRIVATE_VISIBILITY_FORBIDDEN_FIELDS = [
  'name',
  'kind',
  'info',
  'detail',
  'value',
  'target',
  'unit',
] as const;

/** resumeShares 中任何可见范围均严禁夹带进度明细。 */
export const RESUME_DETAIL_FORBIDDEN_FIELDS = ['detail', 'value', 'target', 'unit'] as const;

export type RecoveryErrorSpec = {
  status: number;
  retryable: boolean;
  clientAction: string;
  readonly description: string;
};

const recoveryErrorDesc = (key: string) => translate(`domain.recoveryErrors.${key}`, { ns: 'dazi' });

export const RECOVERY_ERROR_SPECS = {
  RECOVERY_PAUSED: {
    status: 409,
    retryable: false,
    clientAction: 'refresh_before_confirmation',
    get description() {
      return recoveryErrorDesc('RECOVERY_PAUSED');
    },
  },
  VALIDATION_ERROR: {
    status: 400,
    retryable: false,
    clientAction: 'fix_request_payload',
    get description() {
      return recoveryErrorDesc('VALIDATION_ERROR');
    },
  },
  FORBIDDEN_IDENTITY_FIELD: {
    status: 400,
    retryable: false,
    clientAction: 'strip_forbidden_fields',
    get description() {
      return recoveryErrorDesc('FORBIDDEN_IDENTITY_FIELD');
    },
  },
  PRIVACY_SCOPE_VIOLATION: {
    status: 400,
    retryable: false,
    clientAction: 'enforce_visibility_projection',
    get description() {
      return recoveryErrorDesc('PRIVACY_SCOPE_VIOLATION');
    },
  },
  PROJECT_INCOMPATIBLE: {
    status: 400,
    retryable: false,
    clientAction: 'reselect_or_skip',
    get description() {
      return recoveryErrorDesc('PROJECT_INCOMPATIBLE');
    },
  },
  SESSION_EXPIRED: {
    status: 401,
    retryable: false,
    clientAction: 'reauthenticate_same_account',
    get description() {
      return recoveryErrorDesc('SESSION_EXPIRED');
    },
  },
  REAUTH_REQUIRED: {
    status: 401,
    retryable: false,
    clientAction: 'prompt_recent_reauth',
    get description() {
      return recoveryErrorDesc('REAUTH_REQUIRED');
    },
  },
  ENTITLEMENT_REQUIRED: {
    status: 403,
    retryable: false,
    clientAction: 'reduce_scope_or_upgrade',
    get description() {
      return recoveryErrorDesc('ENTITLEMENT_REQUIRED');
    },
  },
  MEMBERSHIP_GONE: {
    status: 403,
    retryable: false,
    clientAction: 'purge_unauthorized_nest',
    get description() {
      return recoveryErrorDesc('MEMBERSHIP_GONE');
    },
  },
  DEVICE_NOT_FOUND: {
    status: 404,
    retryable: false,
    clientAction: 'refresh_devices',
    get description() {
      return recoveryErrorDesc('DEVICE_NOT_FOUND');
    },
  },
  OWNER_CHANGED: {
    status: 409,
    retryable: false,
    clientAction: 'downgrade_to_read_only',
    get description() {
      return recoveryErrorDesc('OWNER_CHANGED');
    },
  },
  PLAN_EXPIRED: {
    status: 409,
    retryable: false,
    clientAction: 'reprepare_takeover',
    get description() {
      return recoveryErrorDesc('PLAN_EXPIRED');
    },
  },
  GRANT_CHANGED: {
    status: 409,
    retryable: false,
    clientAction: 'refresh_grants_and_reconfirm',
    get description() {
      return recoveryErrorDesc('GRANT_CHANGED');
    },
  },
  ROW_PAUSED: {
    status: 409,
    retryable: false,
    clientAction: 'resume_row_before_sync',
    get description() {
      return recoveryErrorDesc('ROW_PAUSED');
    },
  },
  DATE_MISMATCH: {
    status: 409,
    retryable: false,
    clientAction: 'pause_and_show_cycle_conflict',
    get description() {
      return recoveryErrorDesc('DATE_MISMATCH');
    },
  },
  STALE_PROGRESS: {
    status: 409,
    retryable: false,
    clientAction: 'show_conflict_choice',
    get description() {
      return recoveryErrorDesc('STALE_PROGRESS');
    },
  },
  IDEMPOTENCY_CONFLICT: {
    status: 409,
    retryable: false,
    clientAction: 'generate_new_request_or_check_status',
    get description() {
      return recoveryErrorDesc('IDEMPOTENCY_CONFLICT');
    },
  },
  V2_UPGRADE_REQUIRED: {
    status: 426,
    retryable: false,
    clientAction: 'prompt_app_upgrade_keep_local',
    get description() {
      return recoveryErrorDesc('V2_UPGRADE_REQUIRED');
    },
  },
} as const satisfies Record<string, RecoveryErrorSpec>;

export type RecoveryServerErrorCode = keyof typeof RECOVERY_ERROR_SPECS;
export type RecoveryClientErrorCode = RecoveryServerErrorCode | 'NETWORK_UNKNOWN';

export type DeviceSummary = {
  deviceId: string;
  label: string;
  platform?: RecoveryPlatform;
  role: Exclude<RecoveryDeviceRole, 'unassigned'>;
  lastSeenAt: number;
  revokedAt?: number;
};

export type ServerEntitlementSnapshot = {
  tier: EntitlementTier;
  crossNestShareAllowed: boolean;
  maxJoinedNests: number;
  maxNestCapacity: number;
  resolvedAt: number;
};

/** 复用 V2 ShareInfo：private 绝对不包含 name 与 kind。 */
export type RecoveryGrantShareInfo = ShareInfo;

export type RecoveryGrantSummary = RecoveryGrantShareInfo & {
  nestId: string;
  nestName: string;
  memberCount: number;
  rowId: string;
  projectKey: string;
  grantId: string;
  grantVersion: number;
  syncState: RecoverySyncState;
  audienceScope?: AudienceScope;
  revision: number;
  acceptedEpoch: number;
  lastProgress?: Snapshot;
  updatedAt: number;
};

/** 复用 V2 Nest 资料字段，但参与行收窄为 V3 朋友/恢复可见投影（含 paused 最小结构）。 */
export type RecoveryNestRow = {
  id: string;
  template?: SharedProjectTemplate;
  participants: FriendVisibleParticipant[];
};

export type RecoveryNest = Omit<Nest, 'rows'> & {
  rows: RecoveryNestRow[];
};

/**
 * 朋友视角下已暂停的分享行（见方案 3.1：隐藏旧数值、名称与完成状态，禁止催促）。
 * 仅保留最小标识与修订基线，严禁包含 name、kind、progress、projectKey 或任何账号/授权内部字段。
 */
export type FriendPausedParticipant = {
  visibility: 'private';
  memberId: string;
  revision: number;
  syncState: 'paused';
};

/** 朋友视角下正常活跃的分享行。 */
export type FriendActiveParticipant = Participant & {
  syncState?: 'active';
};

export type FriendVisibleParticipant = FriendPausedParticipant | FriendActiveParticipant;

export type TakeoverImpactSummary = {
  membershipVersion: number;
  affectedNestsCount: number;
  pausedRowsCount: number;
  currentSyncDeviceWillStop: boolean;
};

export type TakeoverConfirmedImpact = {
  membershipVersion: number;
  affectedNestsCount: number;
  pausedRowsCount: number;
  acknowledgedOldDeviceStop: true;
};

export type ResumeShareRow = { expectedRevision?: number } & (
  | {
      nestId: string;
      rowId: string;
      grantId: string;
      expectedGrantVersion: number;
      visibility: 'private';
      expandConfirmed?: boolean;
    }
  | {
      nestId: string;
      rowId: string;
      grantId: string;
      expectedGrantVersion: number;
      visibility: 'percent' | 'detail';
      name: string;
      kind: ProjectKind;
      expandConfirmed?: boolean;
    }
);

export type RecoveryOverviewCommand = {
  type: 'recoveryOverview';
  cursor?: string;
  limit?: number;
};

export type PrepareTakeoverCommand = {
  type: 'prepareTakeover';
  expectedEpoch: number;
  lostOldDevice: boolean;
};

export type RevokeDeviceCommand = {
  type: 'revokeDevice';
  targetDeviceId: string;
  reauthToken: string;
};

export type TakeoverCommand = {
  type: 'takeover';
  planId: string;
  expectedEpoch: number;
  confirmedImpact: TakeoverConfirmedImpact;
};

// Only the device ever sees the personal project UUID. Catalog entries contain
// hashes of the proofs, so copying a response is insufficient for exact resume.
export type MatchProof = { version: number; tag: string; shape: string };
export type MatchEvidence = { current: MatchProof; previous?: MatchProof };
export type MatchCatalogData = {
  keys: { version: number; key: string }[];
  entries: { grantId: string; version: number; lookup: string; shapeHash: string }[];
};
export type RegisterMatchCommand = {
  type: 'registerMatch';
  epoch: number;
  grantId: string;
  grantVersion: number;
  match: MatchEvidence;
};
export type ResumeSharesCommand = {
  match?: MatchEvidence;
  type: 'resumeShares';
  epoch: number;
  projectKey: string;
  matchMode: RecoveryMatchMode;
  rows: ResumeShareRow[];
};

export type OperationStatusCommand = {
  type: 'operationStatus';
  requestId: string;
};

export type RecoverySyncCommand = {
  type: 'sync';
  nestId: string;
  rowId: string;
  epoch: number;
  grantId: string;
  grantVersion: number;
  baseRevision: number;
  progress: Snapshot;
};

export type RecoveryUnshareCommand = {
  type: 'unshare';
  nestId: string;
  rowId: string;
  grantId: string;
  expectedGrantVersion: number;
  reauthToken?: string;
};

export type RecoveryLeaveCommand = {
  type: 'leave';
  nestId: string;
  expectedMemberId: string;
  reauthToken?: string;
};

export type RecoveryDeleteAccountCommand = {
  type: 'deleteAccount';
  reauthToken: string;
  confirmDelete: true;
  expectedEpoch?: number;
};

export type RecoveryCommand =
  | RecoveryOverviewCommand
  | PrepareTakeoverCommand
  | RevokeDeviceCommand
  | TakeoverCommand
  | { type: 'matchCatalog' }
  | RegisterMatchCommand
  | ResumeSharesCommand
  | OperationStatusCommand
  | RecoverySyncCommand
  | RecoveryUnshareCommand
  | RecoveryLeaveCommand
  | RecoveryDeleteAccountCommand;

export type RecoveryRequest = {
  requestId: string;
  command: RecoveryCommand;
};

export type RecoveryOverviewData = {
  allowReminders?: boolean;
  pushAvailable?: boolean;
  pushEnabled?: boolean;
  deviceRole: RecoveryDeviceRole;
  currentDeviceId: string;
  syncOwnerDevice: DeviceSummary | null;
  devices: DeviceSummary[];
  entitlement: ServerEntitlementSnapshot;
  nests: RecoveryNest[];
  grants: RecoveryGrantSummary[];
  nextCursor?: string;
};

export type PrepareTakeoverData = {
  planId: string;
  planExpiresAt: number;
  expectedEpoch: number;
  lostOldDevice: boolean;
  membershipVersion: number;
  currentSyncDevice: DeviceSummary | null;
  grants: RecoveryGrantSummary[];
  impactSummary: TakeoverImpactSummary;
};

export type RevokeDeviceData = {
  revokedDeviceId: string;
  wasSyncOwner: boolean;
  pausedRowCount: number;
  revokedAt: number;
};

export type PausedRowReceipt = {
  nestId: string;
  rowId: string;
  grantId: string;
  grantVersion: number;
  syncState: 'paused';
};

export type TakeoverData = {
  syncOwnerDeviceId: string;
  pausedRowCount: number;
  pausedRows: PausedRowReceipt[];
};

export type ResumedRowReceipt = {
  nestId: string;
  rowId: string;
  grantId: string;
  grantVersion: number;
  revision: number;
  visibility: Visibility;
  syncState: 'active';
};

export type ResumeSharesData = {
  projectKey: string;
  updatedRows: ResumedRowReceipt[];
};

export type OperationResultRef = {
  epoch?: number;
  syncOwnerDeviceId?: string;
  updatedGrants?: {
    nestId: string;
    rowId: string;
    grantId: string;
    grantVersion: number;
    revision?: number;
  }[];
};

export type OperationStatusData = {
  targetRequestId: string;
  status: RecoveryOperationStatus;
  targetCommandType?: RecoveryCommandType;
  errorCode?: RecoveryServerErrorCode;
  resultRef?: OperationResultRef;
};

export type RecoverySyncData = {
  nestId: string;
  rowId: string;
  grantId: string;
  grantVersion: number;
  revision: number;
  acceptedDate: string;
};

export type RecoveryUnshareData = {
  nestId: string;
  rowId: string;
  grantId: string;
  revokedGrantVersion: number;
};

export type RecoveryLeaveData = {
  nestId: string;
  leftMemberId: string;
};

export type RecoveryDeleteAccountData = {
  deleted: true;
  revokedAllDevices: true;
};

export type RecoverySuccessEnvelope<TType extends RecoveryCommandType, TData> = {
  ok: true;
  protocolVersion: typeof RECOVERY_PROTOCOL_VERSION;
  serverDate: string;
  serverTime: number;
  epoch: number;
  commandType: TType;
  data: TData;
};

export type RecoverySuccessResponse =
  | RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>
  | RecoverySuccessEnvelope<'prepareTakeover', PrepareTakeoverData>
  | RecoverySuccessEnvelope<'revokeDevice', RevokeDeviceData>
  | RecoverySuccessEnvelope<'takeover', TakeoverData>
  | RecoverySuccessEnvelope<'matchCatalog', MatchCatalogData>
  | RecoverySuccessEnvelope<'registerMatch', { grantId: string; grantVersion: number }>
  | RecoverySuccessEnvelope<'resumeShares', ResumeSharesData>
  | RecoverySuccessEnvelope<'operationStatus', OperationStatusData>
  | RecoverySuccessEnvelope<'sync', RecoverySyncData>
  | RecoverySuccessEnvelope<'unshare', RecoveryUnshareData>
  | RecoverySuccessEnvelope<'leave', RecoveryLeaveData>
  | RecoverySuccessEnvelope<'deleteAccount', RecoveryDeleteAccountData>;

export type RecoveryErrorDetails = {
  currentEpoch?: number;
  serverDate?: string;
  currentSyncDevice?: DeviceSummary | null;
  affectedRows?: { nestId: string; rowId: string; grantId?: string; grantVersion?: number }[];
  forbiddenFields?: string[];
};

export type RecoveryErrorResponse = {
  ok: false;
  error: string;
  code: RecoveryServerErrorCode;
  retryable: boolean;
  details?: RecoveryErrorDetails;
};

export type RecoveryResponse = RecoverySuccessResponse | RecoveryErrorResponse;

/**
 * 权益恢复边界判定输入（由服务端状态组装，严禁仅凭客户端自报 matchMode 判定免费接续）。
 *
 * - `clientMatchMode`: 客户端请求里声明的 `matchMode`（仅作意向对照，不单独授予跨窝免费）。
 * - `serverVerifiedExactNestIds`: 经服务端独立核实确属原项目精确匹配（如有效 matchTag / 已核验绑定）的小窝 ID 列表；
 *   若服务端尚未独立核实精确匹配，必须传空数组，不得把客户端自报的 `exact` 当作已核实精确匹配。
 */
export type RecoveryEntitlementCheckInput = {
  tier: EntitlementTier;
  clientMatchMode: RecoveryMatchMode;
  serverVerifiedExactNestIds: readonly string[];
  targetNestIds: readonly string[];
  existingOriginalNestIdsForKey: readonly string[];
  existingActiveNestIdsForKey: readonly string[];
};

export type RecoveryEntitlementDecision =
  | { allowed: true; freeOriginalContinuation: boolean }
  | { allowed: false; code: 'ENTITLEMENT_REQUIRED'; reason: string };

/**
 * 校验恢复时的会员权益边界（见方案 4.2 & R15）：
 * - 仅当客户端声明 `exact` 且服务端独立核实该小窝属于原项目精确匹配（同时存在于 `serverVerifiedExactNestIds`
 *   与 `existingOriginalNestIdsForKey`）时，才允许免费原位跨窝接续；
 * - 未经服务端核实的自报 `exact`、人工替代（`manual` / `new_empty`）或新增未授权窝：仅允许免费接续最多 1 个活跃小窝，超过需 Pro 权益。
 */
export function evaluateRecoveryEntitlementBoundary(input: RecoveryEntitlementCheckInput): RecoveryEntitlementDecision {
  const verifiedExactSet = new Set(input.serverVerifiedExactNestIds);
  const originalSet = new Set(input.existingOriginalNestIdsForKey);
  const activeUnion = new Set(input.existingActiveNestIdsForKey);
  let hasUnverifiedOrNewCrossNest = false;

  for (const nestId of input.targetNestIds) {
    activeUnion.add(nestId);
    const isServerVerifiedExactOriginal =
      input.clientMatchMode === 'exact' && verifiedExactSet.has(nestId) && originalSet.has(nestId);
    if (!isServerVerifiedExactOriginal) {
      hasUnverifiedOrNewCrossNest = true;
    }
  }

  if (!hasUnverifiedOrNewCrossNest) {
    return { allowed: true, freeOriginalContinuation: true };
  }
  if (input.tier === 'pro' || activeUnion.size <= 1) {
    return { allowed: true, freeOriginalContinuation: false };
  }
  return {
    allowed: false,
    code: 'ENTITLEMENT_REQUIRED',
    reason: recoveryErrorDesc('entitlementBoundaryReason'),
  };
}

export type V2CompatibilityResult =
  | { allowed: true; mode: 'full_legacy' | 'read_only_legacy' }
  | { allowed: false; status: 426; code: 'V2_UPGRADE_REQUIRED'; error: string };

const V2_READ_COMMANDS: ReadonlySet<NestCommand['type']> = new Set(['list', 'preview']);

/**
 * V2 兼容性判定（见方案 4.3 & R18）：
 * - 未启用设备接管（epoch === 0）的账号仍兼容 V2 协议；
 * - 已启用设备接管（epoch >= 1）的账号必须拒绝缺少设备与授权版本的 V2 写请求，只允许只读查询并引导升级（个人离线打卡不受影响）。
 */
export function evaluateV2CommandCompatibility(params: {
  epoch: number;
  commandType: NestCommand['type'];
  allowLegacyRead?: boolean;
}): V2CompatibilityResult {
  const { epoch, commandType, allowLegacyRead = true } = params;
  if (epoch < 1) {
    return { allowed: true, mode: 'full_legacy' };
  }
  if (allowLegacyRead && V2_READ_COMMANDS.has(commandType)) {
    return { allowed: true, mode: 'read_only_legacy' };
  }
  return {
    allowed: false,
    status: 426,
    code: 'V2_UPGRADE_REQUIRED',
    error: recoveryErrorDesc('v2UpgradeClientError'),
  };
}

/**
 * 方案 4.4 规范协议样例（供契约测试与文档共享引用）。
 */
export const RECOVERY_PROTOCOL_SAMPLES = {
  matchCatalogRequest: { requestId: 'catalog-1', command: { type: 'matchCatalog' } } satisfies RecoveryRequest,
  registerMatchRequest: {
    requestId: 'registration-1',
    command: {
      type: 'registerMatch',
      epoch: 7,
      grantId: 'grant-test',
      grantVersion: 1,
      match: { current: { version: 1, tag: 'A'.repeat(43), shape: 'B'.repeat(42) + 'A' } },
    },
  } satisfies RecoveryRequest,
  /** 方案 4.4 原文示例：接续原有一行（仅比例行，不含名称/类型/原项目 ID） */
  resumeSharesPrivateRequest: {
    requestId: 'example-request-8',
    command: {
      type: 'resumeShares',
      epoch: 8,
      projectKey: 'opaque-example',
      matchMode: 'exact',
      rows: [
        {
          nestId: 'nest-A',
          rowId: 'row-7',
          grantId: 'grant-3',
          expectedGrantVersion: 5,
          visibility: 'private',
        },
      ],
    },
  } satisfies RecoveryRequest,

  recoveryOverviewRequest: {
    requestId: 'req-overview-1',
    command: {
      type: 'recoveryOverview',
      limit: 20,
    },
  } satisfies RecoveryRequest,

  prepareTakeoverRequest: {
    requestId: 'req-prepare-2',
    command: {
      type: 'prepareTakeover',
      expectedEpoch: 7,
      lostOldDevice: false,
    },
  } satisfies RecoveryRequest,

  revokeDeviceRequest: {
    requestId: 'req-revoke-3',
    command: {
      type: 'revokeDevice',
      targetDeviceId: 'dev-old-A',
      reauthToken: 'reauth_tok_20261215_abcdef',
    },
  } satisfies RecoveryRequest,

  takeoverRequest: {
    requestId: 'req-takeover-4',
    command: {
      type: 'takeover',
      planId: 'plan-takeover-7',
      expectedEpoch: 7,
      confirmedImpact: {
        membershipVersion: 12,
        affectedNestsCount: 2,
        pausedRowsCount: 2,
        acknowledgedOldDeviceStop: true,
      },
    },
  } satisfies RecoveryRequest,

  operationStatusRequest: {
    requestId: 'req-opcheck-5',
    command: {
      type: 'operationStatus',
      requestId: 'req-takeover-4',
    },
  } satisfies RecoveryRequest,

  syncDetailRequest: {
    requestId: 'req-sync-6',
    command: {
      type: 'sync',
      nestId: 'nest-fantuan',
      rowId: 'row-water-1',
      epoch: 8,
      grantId: 'grant-water-1',
      grantVersion: 6,
      baseRevision: 14,
      progress: {
        date: '2026-12-15',
        percent: 50,
        detail: {
          value: 1000,
          target: 2000,
          unit: '毫升',
        },
      },
    },
  } satisfies RecoveryRequest,

  unshareRequest: {
    requestId: 'req-unshare-7',
    command: {
      type: 'unshare',
      nestId: 'nest-doubao',
      rowId: 'row-water-2',
      grantId: 'grant-water-2',
      expectedGrantVersion: 5,
    },
  } satisfies RecoveryRequest,

  leaveRequest: {
    requestId: 'req-leave-8',
    command: {
      type: 'leave',
      nestId: 'nest-doubao',
      expectedMemberId: 'member-alice-doubao',
    },
  } satisfies RecoveryRequest,

  deleteAccountRequest: {
    requestId: 'req-delete-9',
    command: {
      type: 'deleteAccount',
      reauthToken: 'reauth_tok_delete_987654',
      confirmDelete: true,
      expectedEpoch: 8,
    },
  } satisfies RecoveryRequest,
} as const;
