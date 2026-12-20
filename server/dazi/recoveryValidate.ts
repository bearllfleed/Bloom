import {
  FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
  PRIVATE_VISIBILITY_FORBIDDEN_FIELDS,
  RECOVERY_ERROR_SPECS,
  RECOVERY_MATCH_MODES,
  RECOVERY_MAX_AFFECTED_NESTS,
  RECOVERY_MAX_OVERVIEW_LIMIT,
  RECOVERY_MAX_PAUSED_ROWS,
  RECOVERY_MAX_RESUME_ROWS,
  RECOVERY_SYNC_STATES,
  RESUME_DETAIL_FORBIDDEN_FIELDS,
  evaluateV2CommandCompatibility,
  type FriendVisibleParticipant,
  type RecoveryCommand,
  type MatchEvidence,
  type MatchProof,
  type RecoveryErrorDetails,
  type RecoveryGrantSummary,
  type RecoveryMatchMode,
  type RecoveryNest,
  type RecoveryOverviewData,
  type RecoveryRequest,
  type RecoveryServerErrorCode,
  type RecoverySyncState,
  type ResumeShareRow,
} from '../../src/domain/dazi/recoveryContract';
import type { NestRequest, ProjectKind, Snapshot, Visibility } from '../../src/domain/dazi/nest';
import { isValidDate } from '../../src/domain/dazi/rules';
import { validateNestRequestBody, validateSharedProjectTemplate } from './nestValidate';

export type RecoveryValidationResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      status: number;
      code: RecoveryServerErrorCode;
      error: string;
      details?: RecoveryErrorDetails;
    };

const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const CURSOR_RE = /^[A-Za-z0-9_.:=-]{1,256}$/;
const REAUTH_TOKEN_RE = /^[A-Za-z0-9._:-]{8,512}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

const KIND_SET: ReadonlySet<string> = new Set<ProjectKind>(['count', 'seconds', 'amount']);
const MATCH_MODE_SET: ReadonlySet<string> = new Set<RecoveryMatchMode>(RECOVERY_MATCH_MODES);
const SYNC_STATE_SET: ReadonlySet<string> = new Set<RecoverySyncState>(RECOVERY_SYNC_STATES);
const FORBIDDEN_FIELD_SET: ReadonlySet<string> = new Set([
  ...FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  ...FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
]);
/** 朋友/小窝嵌套投影中允许队内不透明 memberId，但仍严禁账号、设备会话、权益及本机原始项目/私密字段。 */
const NEST_PROJECTION_FORBIDDEN_FIELD_SET: ReadonlySet<string> = new Set(
  [...FORBIDDEN_FIELD_SET].filter((field) => field !== 'memberId'),
);
const PRIVATE_FORBIDDEN_SET: ReadonlySet<string> = new Set(PRIVATE_VISIBILITY_FORBIDDEN_FIELDS);
const RESUME_DETAIL_FORBIDDEN_SET: ReadonlySet<string> = new Set(RESUME_DETAIL_FORBIDDEN_FIELDS);
const FRIEND_INTERNAL_FORBIDDEN_FIELDS: readonly string[] = [
  'projectKey',
  'project_key',
  'grantId',
  'grant_id',
  'grantVersion',
  'grant_version',
  'acceptedEpoch',
  'accepted_epoch',
  'nestId',
  'rowId',
];
const FRIEND_INTERNAL_FORBIDDEN_SET: ReadonlySet<string> = new Set(FRIEND_INTERNAL_FORBIDDEN_FIELDS);
const GRANT_PRIVATE_KEYS: readonly string[] = [
  'nestId',
  'nestName',
  'memberCount',
  'rowId',
  'projectKey',
  'grantId',
  'grantVersion',
  'syncState',
  'audienceScope',
  'revision',
  'acceptedEpoch',
  'lastProgress',
  'updatedAt',
  'visibility',
];
const GRANT_PUBLIC_KEYS: readonly string[] = [...GRANT_PRIVATE_KEYS, 'name', 'kind'];
const FRIEND_PAUSED_KEYS: readonly string[] = ['visibility', 'memberId', 'revision', 'syncState'];
const FRIEND_PRIVATE_KEYS: readonly string[] = ['visibility', 'memberId', 'revision', 'progress', 'syncState'];
const FRIEND_PUBLIC_KEYS: readonly string[] = [
  'visibility',
  'name',
  'kind',
  'memberId',
  'revision',
  'progress',
  'syncState',
];

const MAX_PROJECT_NAME_LEN = 60;
const MAX_UNIT_LEN = 20;
const MAX_DETAIL_NUMBER = 1_000_000_000;

function fail(
  code: RecoveryServerErrorCode,
  error: string,
  details?: RecoveryErrorDetails,
): RecoveryValidationResult<never> {
  return {
    ok: false,
    status: RECOVERY_ERROR_SPECS[code].status,
    code,
    error,
    ...(details ? { details } : {}),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(obj).every((k) => allowed.includes(k));
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_RE.test(value);
}

function isValidCursor(value: unknown): value is string {
  return typeof value === 'string' && CURSOR_RE.test(value);
}

function isValidReauthToken(value: unknown): value is string {
  return typeof value === 'string' && REAUTH_TOKEN_RE.test(value);
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function validateBoundedText(value: unknown, maxLen: number, label: string): RecoveryValidationResult<string> {
  if (typeof value !== 'string' || CONTROL_CHAR_RE.test(value)) {
    return fail('VALIDATION_ERROR', `${label}格式无效`);
  }
  const trimmed = value.trim();
  const len = [...trimmed].length;
  if (len < 1 || len > maxLen) {
    return fail('VALIDATION_ERROR', `${label}需在 1 至 ${maxLen} 个字符之间`);
  }
  return { ok: true, value: trimmed };
}

/** 递归检测禁止客户端自报的身份、权益、设备会话或本机原始项目/私密字段。 */
function collectForbiddenFields(value: unknown, found: Set<string>, depth = 0): void {
  if (depth > 8 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      collectForbiddenFields(item, found, depth + 1);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_FIELD_SET.has(key)) {
      found.add(key);
    }
    collectForbiddenFields(obj[key], found, depth + 1);
  }
}

export function validateSnapshotPayload(raw: unknown, allowDetail: boolean): RecoveryValidationResult<Snapshot> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['date', 'percent', 'detail'])) {
    return fail('VALIDATION_ERROR', '进度汇总格式无效或包含未允许字段');
  }
  if (!isValidDate(raw.date)) {
    return fail('VALIDATION_ERROR', '进度日期格式无效');
  }
  if (typeof raw.percent !== 'number' || !Number.isInteger(raw.percent) || raw.percent < 0 || raw.percent > 100) {
    return fail('VALIDATION_ERROR', '完成比例需为 0 至 100 的整数');
  }
  if (raw.detail === undefined) {
    return { ok: true, value: { date: raw.date, percent: raw.percent } };
  }
  if (!allowDetail) {
    return fail('PRIVACY_SCOPE_VIOLATION', '当前可见范围不允许发送具体数值');
  }
  if (!isPlainObject(raw.detail) || !hasOnlyKeys(raw.detail, ['value', 'target', 'unit'])) {
    return fail('VALIDATION_ERROR', '具体数值详情格式无效');
  }
  const { value, target, unit } = raw.detail;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_DETAIL_NUMBER) {
    return fail('VALIDATION_ERROR', '已完成数值无效');
  }
  if (typeof target !== 'number' || !Number.isFinite(target) || target <= 0 || target > MAX_DETAIL_NUMBER) {
    return fail('VALIDATION_ERROR', '目标数值无效');
  }
  const unitRes = validateBoundedText(unit, MAX_UNIT_LEN, '显示单位');
  if (!unitRes.ok) return unitRes;

  return {
    ok: true,
    value: {
      date: raw.date,
      percent: raw.percent,
      detail: { value, target, unit: unitRes.value },
    },
  };
}

/** 供运行时与契约断言使用的可见范围进度投影校验。 */
export function validateSyncProgressForVisibility(
  progress: unknown,
  visibility: Visibility,
): RecoveryValidationResult<Snapshot> {
  return validateSnapshotPayload(progress, visibility === 'detail');
}

function validateResumeShareRow(raw: unknown): RecoveryValidationResult<ResumeShareRow> {
  if (!isPlainObject(raw) || typeof raw.visibility !== 'string') {
    return fail('VALIDATION_ERROR', '接续分享行格式无效');
  }
  if (raw.expectedRevision !== undefined && !isNonNegativeSafeInt(raw.expectedRevision))
    return fail('VALIDATION_ERROR', '进度版本无效');
  if (!isValidId(raw.nestId) || !isValidId(raw.rowId) || !isValidId(raw.grantId)) {
    return fail('VALIDATION_ERROR', '接续分享行标识格式无效');
  }
  if (!isPositiveSafeInt(raw.expectedGrantVersion)) {
    return fail('VALIDATION_ERROR', '期望授权版本号必须为正整数');
  }
  if (raw.expandConfirmed !== undefined && typeof raw.expandConfirmed !== 'boolean') {
    return fail('VALIDATION_ERROR', '扩大范围确认标记必须为布尔值');
  }

  if (raw.visibility === 'private') {
    const leaked = Object.keys(raw).filter((k) => PRIVATE_FORBIDDEN_SET.has(k));
    if (leaked.length > 0) {
      return fail('PRIVACY_SCOPE_VIOLATION', '仅分享比例行严禁携带项目名称、类型或具体数值', {
        forbiddenFields: leaked,
      });
    }
    if (
      !hasOnlyKeys(raw, [
        'nestId',
        'rowId',
        'grantId',
        'expectedGrantVersion',
        'expectedRevision',
        'visibility',
        'expandConfirmed',
      ])
    ) {
      return fail('VALIDATION_ERROR', '仅分享比例行包含未允许字段');
    }
    return {
      ok: true,
      value: {
        nestId: raw.nestId,
        rowId: raw.rowId,
        grantId: raw.grantId,
        expectedGrantVersion: raw.expectedGrantVersion,
        ...(raw.expectedRevision === undefined ? {} : { expectedRevision: raw.expectedRevision }),
        visibility: 'private',
        ...(raw.expandConfirmed !== undefined ? { expandConfirmed: raw.expandConfirmed } : {}),
      },
    };
  }

  if (raw.visibility === 'percent' || raw.visibility === 'detail') {
    const detailLeaked = Object.keys(raw).filter((k) => RESUME_DETAIL_FORBIDDEN_SET.has(k));
    if (detailLeaked.length > 0) {
      return fail('PRIVACY_SCOPE_VIOLATION', '接续授权请求不得直接夹带具体进度数值，请通过 sync 上报', {
        forbiddenFields: detailLeaked,
      });
    }
    if (
      !hasOnlyKeys(raw, [
        'nestId',
        'rowId',
        'grantId',
        'expectedGrantVersion',
        'expectedRevision',
        'visibility',
        'name',
        'kind',
        'expandConfirmed',
      ])
    ) {
      return fail('VALIDATION_ERROR', '接续分享行包含未允许字段');
    }
    const nameRes = validateBoundedText(raw.name, MAX_PROJECT_NAME_LEN, '项目名称');
    if (!nameRes.ok) return nameRes;
    if (typeof raw.kind !== 'string' || !KIND_SET.has(raw.kind)) {
      return fail('VALIDATION_ERROR', '项目计量类型无效');
    }
    return {
      ok: true,
      value: {
        nestId: raw.nestId,
        rowId: raw.rowId,
        grantId: raw.grantId,
        expectedGrantVersion: raw.expectedGrantVersion,
        ...(raw.expectedRevision === undefined ? {} : { expectedRevision: raw.expectedRevision }),
        visibility: raw.visibility,
        name: nameRes.value,
        kind: raw.kind as ProjectKind,
        ...(raw.expandConfirmed !== undefined ? { expandConfirmed: raw.expandConfirmed } : {}),
      },
    };
  }

  return fail('VALIDATION_ERROR', '分享范围必须是 private、percent 或 detail');
}

function isMatchProof(x: unknown): x is MatchProof {
  const valid = (s: unknown) =>
    typeof s === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(s) && Buffer.from(s, 'base64url').toString('base64url') === s;
  return (
    isPlainObject(x) &&
    hasOnlyKeys(x, ['version', 'tag', 'shape']) &&
    isPositiveSafeInt(x.version) &&
    valid(x.tag) &&
    valid(x.shape)
  );
}
function isEvidence(x: unknown): x is MatchEvidence {
  return (
    isPlainObject(x) &&
    hasOnlyKeys(x, ['current', 'previous']) &&
    isMatchProof(x.current) &&
    (x.previous === undefined || (isMatchProof(x.previous) && x.previous.version < x.current.version))
  );
}
function validateRecoveryCommand(raw: unknown): RecoveryValidationResult<RecoveryCommand> {
  if (!isPlainObject(raw) || typeof raw.type !== 'string') {
    return fail('VALIDATION_ERROR', '请求指令格式无效');
  }

  switch (raw.type) {
    case 'matchCatalog':
      return hasOnlyKeys(raw, ['type'])
        ? { ok: true, value: { type: 'matchCatalog' } }
        : fail('VALIDATION_ERROR', '匹配请求含多余字段');
    case 'registerMatch':
      if (
        !hasOnlyKeys(raw, ['type', 'epoch', 'grantId', 'grantVersion', 'match']) ||
        !isPositiveSafeInt(raw.epoch) ||
        !isValidId(raw.grantId) ||
        !isPositiveSafeInt(raw.grantVersion) ||
        !isEvidence(raw.match)
      )
        return fail('VALIDATION_ERROR', '匹配登记参数无效');
      return {
        ok: true,
        value: {
          type: 'registerMatch',
          epoch: raw.epoch,
          grantId: raw.grantId,
          grantVersion: raw.grantVersion,
          match: raw.match,
        },
      };
    case 'recoveryOverview': {
      if (!hasOnlyKeys(raw, ['type', 'cursor', 'limit'])) {
        return fail('VALIDATION_ERROR', '恢复总览请求包含未允许字段');
      }
      if (raw.cursor !== undefined && !isValidCursor(raw.cursor)) {
        return fail('VALIDATION_ERROR', '分页游标格式无效');
      }
      if (raw.limit !== undefined && (!isPositiveSafeInt(raw.limit) || raw.limit > RECOVERY_MAX_OVERVIEW_LIMIT)) {
        return fail('VALIDATION_ERROR', `分页数量需在 1 至 ${RECOVERY_MAX_OVERVIEW_LIMIT} 之间`);
      }
      return {
        ok: true,
        value: {
          type: 'recoveryOverview',
          ...(raw.cursor !== undefined ? { cursor: raw.cursor } : {}),
          ...(raw.limit !== undefined ? { limit: raw.limit } : {}),
        },
      };
    }

    case 'prepareTakeover': {
      if (!hasOnlyKeys(raw, ['type', 'expectedEpoch', 'lostOldDevice'])) {
        return fail('VALIDATION_ERROR', '接管预览请求包含未允许字段');
      }
      if (!isNonNegativeSafeInt(raw.expectedEpoch)) {
        return fail('VALIDATION_ERROR', 'expectedEpoch 必须为非负整数');
      }
      if (typeof raw.lostOldDevice !== 'boolean') {
        return fail('VALIDATION_ERROR', 'lostOldDevice 必须为布尔值');
      }
      return {
        ok: true,
        value: {
          type: 'prepareTakeover',
          expectedEpoch: raw.expectedEpoch,
          lostOldDevice: raw.lostOldDevice,
        },
      };
    }

    case 'revokeDevice': {
      if (!hasOnlyKeys(raw, ['type', 'targetDeviceId', 'reauthToken'])) {
        return fail('VALIDATION_ERROR', '撤销设备请求包含未允许字段');
      }
      if (!isValidId(raw.targetDeviceId)) {
        return fail('VALIDATION_ERROR', '目标设备标识格式无效');
      }
      if (!isValidReauthToken(raw.reauthToken)) {
        return fail('REAUTH_REQUIRED', '撤销设备需要有效的近期身份复核凭据');
      }
      return {
        ok: true,
        value: {
          type: 'revokeDevice',
          targetDeviceId: raw.targetDeviceId,
          reauthToken: raw.reauthToken,
        },
      };
    }

    case 'takeover': {
      if (!hasOnlyKeys(raw, ['type', 'planId', 'expectedEpoch', 'confirmedImpact'])) {
        return fail('VALIDATION_ERROR', '设备接管请求包含未允许字段');
      }
      if (!isValidId(raw.planId)) {
        return fail('VALIDATION_ERROR', '接管计划标识格式无效');
      }
      if (!isNonNegativeSafeInt(raw.expectedEpoch)) {
        return fail('VALIDATION_ERROR', 'expectedEpoch 必须为非负整数');
      }
      if (
        !isPlainObject(raw.confirmedImpact) ||
        !hasOnlyKeys(raw.confirmedImpact, [
          'membershipVersion',
          'affectedNestsCount',
          'pausedRowsCount',
          'acknowledgedOldDeviceStop',
        ])
      ) {
        return fail('VALIDATION_ERROR', '接管影响范围摘要格式无效');
      }
      const impact = raw.confirmedImpact;
      if (!isNonNegativeSafeInt(impact.membershipVersion)) {
        return fail('VALIDATION_ERROR', '成员清单版本必须为非负整数');
      }
      if (!isNonNegativeSafeInt(impact.affectedNestsCount) || impact.affectedNestsCount > RECOVERY_MAX_AFFECTED_NESTS) {
        return fail('VALIDATION_ERROR', '受影响小窝数量无效');
      }
      if (!isNonNegativeSafeInt(impact.pausedRowsCount) || impact.pausedRowsCount > RECOVERY_MAX_PAUSED_ROWS) {
        return fail('VALIDATION_ERROR', '暂停行数量无效');
      }
      if (impact.acknowledgedOldDeviceStop !== true) {
        return fail('VALIDATION_ERROR', '接管同步设备必须显式确认停用旧设备同步');
      }
      return {
        ok: true,
        value: {
          type: 'takeover',
          planId: raw.planId,
          expectedEpoch: raw.expectedEpoch,
          confirmedImpact: {
            membershipVersion: impact.membershipVersion,
            affectedNestsCount: impact.affectedNestsCount,
            pausedRowsCount: impact.pausedRowsCount,
            acknowledgedOldDeviceStop: true,
          },
        },
      };
    }

    case 'resumeShares': {
      if (
        (raw.match !== undefined && !isEvidence(raw.match)) ||
        !hasOnlyKeys(raw, ['type', 'epoch', 'projectKey', 'matchMode', 'rows', 'match'])
      ) {
        return fail('VALIDATION_ERROR', '接续分享请求包含未允许字段');
      }
      if (!isPositiveSafeInt(raw.epoch)) {
        return fail('VALIDATION_ERROR', '接续分享的 epoch 必须为正整数');
      }
      if (!isValidId(raw.projectKey)) {
        return fail('VALIDATION_ERROR', '项目不透明键格式无效');
      }
      if (typeof raw.matchMode !== 'string' || !MATCH_MODE_SET.has(raw.matchMode)) {
        return fail('VALIDATION_ERROR', '匹配方式必须是 exact、manual 或 new_empty');
      }
      if (!Array.isArray(raw.rows) || raw.rows.length < 1 || raw.rows.length > RECOVERY_MAX_RESUME_ROWS) {
        return fail('VALIDATION_ERROR', `接续分享行列表不能为空且不可超过 ${RECOVERY_MAX_RESUME_ROWS} 项`);
      }

      const rows: ResumeShareRow[] = [];
      const seenPairs = new Set<string>();
      for (const rawRow of raw.rows) {
        const rowRes = validateResumeShareRow(rawRow);
        if (!rowRes.ok) return rowRes;
        const pairKey = `${rowRes.value.nestId}\u0000${rowRes.value.rowId}`;
        if (seenPairs.has(pairKey)) {
          return fail('VALIDATION_ERROR', '同一接续批次内不能重复提交同一小窝的同一分享行');
        }
        seenPairs.add(pairKey);
        rows.push(rowRes.value);
      }

      return {
        ok: true,
        value: {
          type: 'resumeShares',
          epoch: raw.epoch,
          projectKey: raw.projectKey,
          matchMode: raw.matchMode as RecoveryMatchMode,
          ...(raw.match ? { match: raw.match } : {}),
          rows,
        },
      };
    }

    case 'operationStatus': {
      if (!hasOnlyKeys(raw, ['type', 'requestId']) || !isValidId(raw.requestId)) {
        return fail('VALIDATION_ERROR', '操作回执查询参数无效');
      }
      return {
        ok: true,
        value: {
          type: 'operationStatus',
          requestId: raw.requestId,
        },
      };
    }

    case 'sync': {
      if (
        !hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'epoch', 'grantId', 'grantVersion', 'baseRevision', 'progress'])
      ) {
        return fail('VALIDATION_ERROR', '进度同步参数包含未允许字段');
      }
      if (!isValidId(raw.nestId) || !isValidId(raw.rowId) || !isValidId(raw.grantId)) {
        return fail('VALIDATION_ERROR', '进度同步标识格式无效');
      }
      if (!isPositiveSafeInt(raw.epoch)) {
        return fail('VALIDATION_ERROR', '同步设备代次 epoch 必须为正整数');
      }
      if (!isPositiveSafeInt(raw.grantVersion)) {
        return fail('VALIDATION_ERROR', '授权版本号 grantVersion 必须为正整数');
      }
      if (!isNonNegativeSafeInt(raw.baseRevision)) {
        return fail('VALIDATION_ERROR', '基线修订号 baseRevision 必须为非负整数');
      }
      const snapRes = validateSnapshotPayload(raw.progress, true);
      if (!snapRes.ok) return snapRes;

      return {
        ok: true,
        value: {
          type: 'sync',
          nestId: raw.nestId,
          rowId: raw.rowId,
          epoch: raw.epoch,
          grantId: raw.grantId,
          grantVersion: raw.grantVersion,
          baseRevision: raw.baseRevision,
          progress: snapRes.value,
        },
      };
    }

    case 'unshare': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'grantId', 'expectedGrantVersion', 'reauthToken'])) {
        return fail('VALIDATION_ERROR', '取消分享参数包含未允许字段');
      }
      if (!isValidId(raw.nestId) || !isValidId(raw.rowId) || !isValidId(raw.grantId)) {
        return fail('VALIDATION_ERROR', '取消分享标识格式无效');
      }
      if (!isPositiveSafeInt(raw.expectedGrantVersion)) {
        return fail('VALIDATION_ERROR', '期望授权版本号必须为正整数');
      }
      if (raw.reauthToken !== undefined && !isValidReauthToken(raw.reauthToken)) {
        return fail('REAUTH_REQUIRED', '近期身份复核凭据格式无效');
      }
      return {
        ok: true,
        value: {
          type: 'unshare',
          nestId: raw.nestId,
          rowId: raw.rowId,
          grantId: raw.grantId,
          expectedGrantVersion: raw.expectedGrantVersion,
          ...(raw.reauthToken !== undefined ? { reauthToken: raw.reauthToken } : {}),
        },
      };
    }

    case 'leave': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'expectedMemberId', 'reauthToken'])) {
        return fail('VALIDATION_ERROR', '退出小窝参数包含未允许字段');
      }
      if (!isValidId(raw.nestId) || !isValidId(raw.expectedMemberId)) {
        return fail('VALIDATION_ERROR', '退出小窝标识格式无效');
      }
      if (raw.reauthToken !== undefined && !isValidReauthToken(raw.reauthToken)) {
        return fail('REAUTH_REQUIRED', '近期身份复核凭据格式无效');
      }
      return {
        ok: true,
        value: {
          type: 'leave',
          nestId: raw.nestId,
          expectedMemberId: raw.expectedMemberId,
          ...(raw.reauthToken !== undefined ? { reauthToken: raw.reauthToken } : {}),
        },
      };
    }

    case 'deleteAccount': {
      if (!hasOnlyKeys(raw, ['type', 'reauthToken', 'confirmDelete', 'expectedEpoch'])) {
        return fail('VALIDATION_ERROR', '注销账号参数包含未允许字段');
      }
      if (!isValidReauthToken(raw.reauthToken)) {
        return fail('REAUTH_REQUIRED', '注销账号需要有效的近期身份复核凭据');
      }
      if (raw.confirmDelete !== true) {
        return fail('VALIDATION_ERROR', '注销账号必须显式确认 confirmDelete 为 true');
      }
      if (raw.expectedEpoch !== undefined && !isNonNegativeSafeInt(raw.expectedEpoch)) {
        return fail('VALIDATION_ERROR', 'expectedEpoch 必须为非负整数');
      }
      return {
        ok: true,
        value: {
          type: 'deleteAccount',
          reauthToken: raw.reauthToken,
          confirmDelete: true,
          ...(raw.expectedEpoch !== undefined ? { expectedEpoch: raw.expectedEpoch } : {}),
        },
      };
    }

    default:
      return fail('VALIDATION_ERROR', '不支持的 V3 恢复操作指令');
  }
}

/**
 * V3 (/v3/dazi) 请求体严格白名单与隐私字段校验。
 * 仅执行无状态静态校验；幂等摘要、epoch CAS、授权代次、成员资格与权益余额由服务端事务层校验。
 */
export function validateRecoveryRequestBody(raw: unknown): RecoveryValidationResult<RecoveryRequest> {
  const forbidden = new Set<string>();
  collectForbiddenFields(raw, forbidden);
  if (forbidden.size > 0) {
    const fields = [...forbidden].sort();
    return fail(
      'FORBIDDEN_IDENTITY_FIELD',
      `请求包含禁止自报的身份、权益、设备会话或本机原始字段: ${fields.join(', ')}`,
      { forbiddenFields: fields },
    );
  }

  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['requestId', 'command'])) {
    return fail('VALIDATION_ERROR', '请求体格式无效或包含未允许字段');
  }
  if (!isValidId(raw.requestId)) {
    return fail('VALIDATION_ERROR', '请求标识 requestId 格式无效');
  }

  const cmdRes = validateRecoveryCommand(raw.command);
  if (!cmdRes.ok) return cmdRes;

  return {
    ok: true,
    value: {
      requestId: raw.requestId,
      command: cmdRes.value,
    },
  };
}

/** 校验服务端返回的本人授权摘要是否严格遵守白名单与仅比例隐私约束。 */
export function validateRecoveryGrantSummaryPrivacy(grant: unknown): RecoveryValidationResult<RecoveryGrantSummary> {
  const forbidden = new Set<string>();
  collectForbiddenFields(grant, forbidden);
  if (forbidden.size > 0) {
    const fields = [...forbidden].sort();
    return fail('FORBIDDEN_IDENTITY_FIELD', `本人授权摘要包含禁止透传的敏感字段: ${fields.join(', ')}`, {
      forbiddenFields: fields,
    });
  }
  if (!isPlainObject(grant) || typeof grant.visibility !== 'string' || typeof grant.syncState !== 'string') {
    return fail('VALIDATION_ERROR', '本人授权摘要格式无效');
  }
  if (!SYNC_STATE_SET.has(grant.syncState)) {
    return fail('VALIDATION_ERROR', '本人授权摘要同步状态无效');
  }
  if (grant.visibility !== 'private' && grant.visibility !== 'percent' && grant.visibility !== 'detail') {
    return fail('VALIDATION_ERROR', '本人授权摘要可见范围无效');
  }
  if (
    !isValidId(grant.nestId) ||
    !isValidId(grant.rowId) ||
    !isValidId(grant.projectKey) ||
    !isValidId(grant.grantId)
  ) {
    return fail('VALIDATION_ERROR', '本人授权摘要标识格式无效');
  }
  const nestNameRes = validateBoundedText(grant.nestName, 60, '小窝名称');
  if (!nestNameRes.ok) return nestNameRes;
  if (
    !isPositiveSafeInt(grant.memberCount) ||
    !isPositiveSafeInt(grant.grantVersion) ||
    !isNonNegativeSafeInt(grant.revision) ||
    !isNonNegativeSafeInt(grant.acceptedEpoch) ||
    !isNonNegativeSafeInt(grant.updatedAt)
  ) {
    return fail('VALIDATION_ERROR', '本人授权摘要版本或计数无效');
  }

  const audienceScope =
    grant.audienceScope === 'nest' || grant.audienceScope === 'confirmed' ? grant.audienceScope : undefined;
  if (grant.audienceScope !== undefined && !audienceScope) {
    return fail('VALIDATION_ERROR', '本人授权摘要分享对象范围无效');
  }
  const syncState = grant.syncState as RecoverySyncState;
  if (grant.visibility === 'private') {
    const leaked = Object.keys(grant).filter((k) => PRIVATE_FORBIDDEN_SET.has(k));
    if (leaked.length > 0) {
      return fail('PRIVACY_SCOPE_VIOLATION', '本人授权摘要中的仅比例行不得包含项目名称、类型或具体数值', {
        forbiddenFields: leaked,
      });
    }
    if (!hasOnlyKeys(grant, GRANT_PRIVATE_KEYS)) {
      const unknownKeys = Object.keys(grant).filter((k) => !GRANT_PRIVATE_KEYS.includes(k));
      return fail('VALIDATION_ERROR', `本人授权摘要包含未知或敏感字段: ${unknownKeys.join(', ')}`, {
        forbiddenFields: unknownKeys,
      });
    }
    let lastProgress: Snapshot | undefined;
    if (grant.lastProgress !== undefined) {
      const snapRes = validateSyncProgressForVisibility(grant.lastProgress, 'private');
      if (!snapRes.ok) return snapRes;
      lastProgress = snapRes.value;
    }
    return {
      ok: true,
      value: {
        visibility: 'private',
        nestId: grant.nestId,
        nestName: nestNameRes.value,
        memberCount: grant.memberCount,
        rowId: grant.rowId,
        projectKey: grant.projectKey,
        grantId: grant.grantId,
        grantVersion: grant.grantVersion,
        syncState,
        ...(audienceScope ? { audienceScope } : {}),
        revision: grant.revision,
        acceptedEpoch: grant.acceptedEpoch,
        ...(lastProgress !== undefined ? { lastProgress } : {}),
        updatedAt: grant.updatedAt,
      },
    };
  }

  if (!hasOnlyKeys(grant, GRANT_PUBLIC_KEYS)) {
    const unknownKeys = Object.keys(grant).filter((k) => !GRANT_PUBLIC_KEYS.includes(k));
    return fail('VALIDATION_ERROR', `本人授权摘要包含未知或敏感字段: ${unknownKeys.join(', ')}`, {
      forbiddenFields: unknownKeys,
    });
  }
  const nameRes = validateBoundedText(grant.name, MAX_PROJECT_NAME_LEN, '项目名称');
  if (!nameRes.ok) return nameRes;
  if (typeof grant.kind !== 'string' || !KIND_SET.has(grant.kind)) {
    return fail('VALIDATION_ERROR', '本人授权摘要项目计量类型无效');
  }

  let lastProgress: Snapshot | undefined;
  if (grant.lastProgress !== undefined) {
    const snapRes = validateSyncProgressForVisibility(grant.lastProgress, grant.visibility);
    if (!snapRes.ok) return snapRes;
    lastProgress = snapRes.value;
  }

  return {
    ok: true,
    value: {
      visibility: grant.visibility,
      name: nameRes.value,
      kind: grant.kind as ProjectKind,
      nestId: grant.nestId,
      nestName: nestNameRes.value,
      memberCount: grant.memberCount,
      rowId: grant.rowId,
      projectKey: grant.projectKey,
      grantId: grant.grantId,
      grantVersion: grant.grantVersion,
      syncState,
      revision: grant.revision,
      acceptedEpoch: grant.acceptedEpoch,
      ...(lastProgress !== undefined ? { lastProgress } : {}),
      updatedAt: grant.updatedAt,
    },
  };
}

/** 校验朋友视角参与行投影：严格白名单字段；paused 仅允许最小私密结构；private/percent 绝不泄密。 */
export function validateFriendParticipantProjection(
  participant: unknown,
): RecoveryValidationResult<FriendVisibleParticipant> {
  const forbidden = new Set<string>();
  collectMatchingKeys(participant, NEST_PROJECTION_FORBIDDEN_FIELD_SET, forbidden);
  if (forbidden.size > 0) {
    const fields = [...forbidden].sort();
    return fail('FORBIDDEN_IDENTITY_FIELD', `朋友视图参与行包含禁止透传的敏感字段: ${fields.join(', ')}`, {
      forbiddenFields: fields,
    });
  }
  if (!isPlainObject(participant) || typeof participant.visibility !== 'string') {
    return fail('VALIDATION_ERROR', '朋友视图参与行格式无效');
  }
  const internalLeaked = Object.keys(participant).filter((k) => FRIEND_INTERNAL_FORBIDDEN_SET.has(k));
  if (internalLeaked.length > 0) {
    return fail('PRIVACY_SCOPE_VIOLATION', `朋友视图参与行严禁透传本人键或授权内部字段: ${internalLeaked.join(', ')}`, {
      forbiddenFields: internalLeaked,
    });
  }
  if (!isValidId(participant.memberId) || !isNonNegativeSafeInt(participant.revision)) {
    return fail('VALIDATION_ERROR', '朋友视图参与行成员标识或修订号无效');
  }
  if (participant.syncState !== undefined && participant.syncState !== 'active' && participant.syncState !== 'paused') {
    return fail('VALIDATION_ERROR', '朋友视图参与行同步状态无效');
  }

  if (participant.syncState === 'paused') {
    if (participant.visibility !== 'private') {
      return fail('PRIVACY_SCOPE_VIOLATION', '朋友视图中的已暂停分享行必须隐藏名称并降级为 private', {
        forbiddenFields: ['visibility'],
      });
    }
    const pausedLeaked = Object.keys(participant).filter((k) => PRIVATE_FORBIDDEN_SET.has(k) || k === 'progress');
    if (pausedLeaked.length > 0) {
      return fail('PRIVACY_SCOPE_VIOLATION', '朋友视图中的已暂停分享行必须隐藏旧进度、名称与类型', {
        forbiddenFields: pausedLeaked,
      });
    }
    if (!hasOnlyKeys(participant, FRIEND_PAUSED_KEYS)) {
      const unknownKeys = Object.keys(participant).filter((k) => !FRIEND_PAUSED_KEYS.includes(k));
      return fail('VALIDATION_ERROR', `朋友视图中的已暂停分享行包含未允许字段: ${unknownKeys.join(', ')}`, {
        forbiddenFields: unknownKeys,
      });
    }
    return {
      ok: true,
      value: {
        visibility: 'private',
        memberId: participant.memberId,
        revision: participant.revision,
        syncState: 'paused',
      },
    };
  }

  if (participant.visibility === 'private') {
    const leaked = Object.keys(participant).filter((k) => PRIVATE_FORBIDDEN_SET.has(k));
    if (leaked.length > 0) {
      return fail('PRIVACY_SCOPE_VIOLATION', '朋友视图中的仅比例行不得包含项目名称、类型或具体数值', {
        forbiddenFields: leaked,
      });
    }
    if (!hasOnlyKeys(participant, FRIEND_PRIVATE_KEYS)) {
      const unknownKeys = Object.keys(participant).filter((k) => !FRIEND_PRIVATE_KEYS.includes(k));
      return fail('VALIDATION_ERROR', `朋友视图中的仅比例行包含未允许字段: ${unknownKeys.join(', ')}`, {
        forbiddenFields: unknownKeys,
      });
    }
    let progress: Snapshot | undefined;
    if (participant.progress !== undefined) {
      const snapRes = validateSyncProgressForVisibility(participant.progress, 'private');
      if (!snapRes.ok) return snapRes;
      progress = snapRes.value;
    }
    return {
      ok: true,
      value: {
        visibility: 'private',
        memberId: participant.memberId,
        revision: participant.revision,
        ...(progress !== undefined ? { progress } : {}),
        ...(participant.syncState === 'active' ? { syncState: 'active' as const } : {}),
      },
    };
  }

  if (participant.visibility === 'percent' || participant.visibility === 'detail') {
    if (!hasOnlyKeys(participant, FRIEND_PUBLIC_KEYS)) {
      const unknownKeys = Object.keys(participant).filter((k) => !FRIEND_PUBLIC_KEYS.includes(k));
      return fail('VALIDATION_ERROR', `朋友视图参与行包含未允许字段: ${unknownKeys.join(', ')}`, {
        forbiddenFields: unknownKeys,
      });
    }
    const nameRes = validateBoundedText(participant.name, MAX_PROJECT_NAME_LEN, '项目名称');
    if (!nameRes.ok) return nameRes;
    if (typeof participant.kind !== 'string' || !KIND_SET.has(participant.kind)) {
      return fail('VALIDATION_ERROR', '朋友视图参与行项目计量类型无效');
    }
    let progress: Snapshot | undefined;
    if (participant.progress !== undefined) {
      const snapRes = validateSyncProgressForVisibility(participant.progress, participant.visibility);
      if (!snapRes.ok) return snapRes;
      progress = snapRes.value;
    }
    return {
      ok: true,
      value: {
        visibility: participant.visibility,
        name: nameRes.value,
        kind: participant.kind as ProjectKind,
        memberId: participant.memberId,
        revision: participant.revision,
        ...(progress !== undefined ? { progress } : {}),
        ...(participant.syncState === 'active' ? { syncState: 'active' as const } : {}),
      },
    };
  }

  return fail('VALIDATION_ERROR', '朋友视图参与行可见范围必须是 private、percent 或 detail');
}

function collectMatchingKeys(value: unknown, targetKeys: ReadonlySet<string>, found: Set<string>, depth = 0): void {
  if (depth > 8 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      collectMatchingKeys(item, targetKeys, found, depth + 1);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (targetKeys.has(key)) {
      found.add(key);
    }
    collectMatchingKeys(obj[key], targetKeys, found, depth + 1);
  }
}

/** 校验 recoveryOverview 中单个小窝的嵌套参与行是否严格遵守隐私与暂停最小结构约束。 */
export function validateRecoveryNestPrivacy(nest: unknown): RecoveryValidationResult<RecoveryNest> {
  const forbidden = new Set<string>();
  collectMatchingKeys(nest, NEST_PROJECTION_FORBIDDEN_FIELD_SET, forbidden);
  if (forbidden.size > 0) {
    const fields = [...forbidden].sort();
    return fail('FORBIDDEN_IDENTITY_FIELD', `小窝嵌套响应包含禁止透传的敏感字段: ${fields.join(', ')}`, {
      forbiddenFields: fields,
    });
  }
  const internalKeys = new Set<string>();
  collectMatchingKeys(nest, new Set(['projectKey', 'project_key']), internalKeys);
  if (internalKeys.size > 0) {
    const fields = [...internalKeys].sort();
    return fail('PRIVACY_SCOPE_VIOLATION', `小窝嵌套响应严禁透传本人键: ${fields.join(', ')}`, {
      forbiddenFields: fields,
    });
  }
  if (!isPlainObject(nest) || !isValidId(nest.id) || !Array.isArray(nest.rows)) {
    return fail('VALIDATION_ERROR', '小窝响应格式无效');
  }
  for (const row of nest.rows) {
    if (
      !isPlainObject(row) ||
      !hasOnlyKeys(row, ['id', 'template', 'participants']) ||
      !isValidId(row.id) ||
      !Array.isArray(row.participants)
    ) {
      return fail('VALIDATION_ERROR', '小窝嵌套分享行格式无效');
    }
    let hasPublicActive = false;
    for (const participant of row.participants) {
      const pRes = validateFriendParticipantProjection(participant);
      if (!pRes.ok) return pRes;
      if (pRes.value.syncState !== 'paused' && pRes.value.visibility !== 'private') {
        hasPublicActive = true;
      }
    }
    if (row.template !== undefined) {
      if (!hasPublicActive) {
        return fail('PRIVACY_SCOPE_VIOLATION', '已暂停或私密分享行不得暴露项目模板', {
          forbiddenFields: ['template'],
        });
      }
      const tplRes = validateSharedProjectTemplate(row.template);
      if (!tplRes.ok) return fail('VALIDATION_ERROR', tplRes.error);
    }
  }
  return { ok: true, value: nest as RecoveryNest };
}

/** 校验 recoveryOverview 响应体的嵌套 nests 与本人 grants 均无隐私或敏感字段泄漏。 */
export function validateRecoveryOverviewDataPrivacy(overview: unknown): RecoveryValidationResult<RecoveryOverviewData> {
  if (!isPlainObject(overview) || !Array.isArray(overview.nests) || !Array.isArray(overview.grants)) {
    return fail('VALIDATION_ERROR', 'recoveryOverview 响应格式无效');
  }
  for (const nest of overview.nests) {
    const nestRes = validateRecoveryNestPrivacy(nest);
    if (!nestRes.ok) return nestRes;
  }
  for (const grant of overview.grants) {
    const grantRes = validateRecoveryGrantSummaryPrivacy(grant);
    if (!grantRes.ok) return grantRes;
  }
  return { ok: true, value: overview as RecoveryOverviewData };
}

/**
 * V2 请求在混跑期的兼容性校验：
 * 1. 先按 V2 严格白名单校验；
 * 2. 若账号已启用设备接管（epoch >= 1），拒绝缺少设备与授权版本的 V2 写请求并返回 426 V2_UPGRADE_REQUIRED。
 */
export function validateV2CompatibilityRequest(
  rawV2Body: unknown,
  params: { epoch: number; allowLegacyRead?: boolean },
): RecoveryValidationResult<{ request: NestRequest; mode: 'full_legacy' | 'read_only_legacy' }> {
  const v2Res = validateNestRequestBody(rawV2Body);
  if (!v2Res.ok) {
    return fail('VALIDATION_ERROR', v2Res.error);
  }
  const compat = evaluateV2CommandCompatibility({
    epoch: params.epoch,
    commandType: v2Res.value.command.type,
    allowLegacyRead: params.allowLegacyRead,
  });
  if (!compat.allowed) {
    return fail(compat.code, compat.error, { currentEpoch: params.epoch });
  }
  return {
    ok: true,
    value: {
      request: v2Res.value,
      mode: compat.mode,
    },
  };
}
