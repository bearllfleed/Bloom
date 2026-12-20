/**
 * 搭子账号、设备接管与项目接续 HTTP 传输层：
 * - POST /v3/account：JSON body 直接为命令对象，需要登录态时附带 Authorization: Bearer <accessToken>；
 * - POST /v3/dazi：通过会话发送概览、接管与分享操作；
 * - 真实 HTTP 超时（AbortController + setTimeout）与外部取消信号联动；
 * - 错误文案脱敏，不反射令牌、验证码、邮箱、URL 或服务端堆栈；
 * - 严格校验只读概览响应与隐私边界（设备角色、非负代次、无禁传字段、无 private 越界字段）。
 */
import type { ProjectKind, Snapshot } from '@/domain/dazi/nest';
import {
  FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
  PRIVATE_VISIBILITY_FORBIDDEN_FIELDS,
  RECOVERY_PROTOCOL_VERSION,
  RECOVERY_SYNC_STATES,
  type DeviceSummary,
  type RecoveryGrantSummary,
  type RecoveryNest,
  type RecoveryOverviewCommand,
  type RecoveryOverviewData,
  type RecoveryRequest,
  type RecoverySuccessEnvelope,
  type ServerEntitlementSnapshot,
} from '@/domain/dazi/recoveryContract';
import { isValidDate } from '@/domain/dazi/rules';

import type { AccountCommand, AccountSession, RequestCodeResult } from './accountTypes';
import type { FetchLike } from './transport';

export const ACCOUNT_REQUEST_TIMEOUT_MS = 12_000;

export type AccountTransportErrorKind =
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'auth'
  | 'rate_limit'
  | 'forbidden'
  | 'conflict'
  | 'not_found'
  | 'invalid'
  | 'server';

export class AccountTransportError extends Error {
  constructor(
    readonly kind: AccountTransportErrorKind,
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'AccountTransportError';
  }
}

export interface TransportRequestOptions {
  accessToken?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
  sensitiveSecrets?: readonly string[];
}

const FORBIDDEN_FIELD_SET: ReadonlySet<string> = new Set([
  ...FORBIDDEN_IDENTITY_AND_PRIVILEGE_FIELDS,
  ...FORBIDDEN_RAW_LOCAL_AND_PRIVATE_FIELDS,
]);

const NEST_PROJECTION_FORBIDDEN_SET: ReadonlySet<string> = new Set(
  [...FORBIDDEN_FIELD_SET].filter((field) => field !== 'memberId'),
);

const FRIEND_INTERNAL_FORBIDDEN_SET: ReadonlySet<string> = new Set([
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
]);

const PRIVATE_FORBIDDEN_SET: ReadonlySet<string> = new Set(PRIVATE_VISIBILITY_FORBIDDEN_FIELDS);
const SYNC_STATE_SET: ReadonlySet<string> = new Set(RECOVERY_SYNC_STATES);
const KIND_SET: ReadonlySet<string> = new Set<ProjectKind>(['count', 'seconds', 'amount']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function collectCommandSecrets(command: AccountCommand, extra: readonly string[] = []): string[] {
  const secrets = [...extra];
  if ('refreshToken' in command && command.refreshToken) secrets.push(command.refreshToken);
  if ('code' in command && command.code) secrets.push(command.code);
  if ('email' in command && command.email) secrets.push(command.email);
  return secrets.filter((s) => s.length > 0);
}

function sanitizeServerMessage(raw: unknown, sensitive: readonly string[], status: number): string {
  if (typeof raw === 'string') {
    const msg = raw.trim();
    const hasSensitive =
      sensitive.some((secret) => msg.includes(secret)) ||
      /bearer|authorization|https?:\/\/|<[^>]+>|stack|sql|select\s|insert\s|token|secret/i.test(msg);
    if (msg.length > 0 && msg.length <= 120 && !hasSensitive && /[\u4e00-\u9fff]/.test(msg)) {
      return msg;
    }
  }
  if (status === 401) return '登录状态无效或已过期，请重新登录';
  if (status === 403) return '当前没有执行该操作的权限';
  if (status === 404) return '请求的目标不存在或已失效，请刷新后重试';
  if (status === 409) return '操作状态冲突，请刷新后重试';
  if (status === 429) return '请求太频繁了，请稍后再试';
  if (status >= 500) return '账号服务暂时不可用，请稍后重试';
  return '请求未通过校验，请检查输入后重试';
}

function mapStatusToKind(status: number): AccountTransportErrorKind {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  return 'invalid';
}

async function postJson(
  endpoint: string,
  payload: unknown,
  options: TransportRequestOptions,
): Promise<{ status: number; ok: boolean; parsed: unknown }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0 ? options.timeoutMs : ACCOUNT_REQUEST_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let callerAborted = false;

  const onExternalAbort = () => {
    callerAborted = true;
    controller?.abort();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      throw new AccountTransportError('aborted', '请求已取消');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = controller
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    if (callerAborted || options.signal?.aborted) {
      throw new AccountTransportError('aborted', '请求已取消');
    }
    if (timedOut) {
      throw new AccountTransportError('timeout', '连接账号服务超时，请检查网络后重试');
    }
    throw new AccountTransportError('network', '当前无法连接账号服务，请检查网络后重试');
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  return { status: response.status, ok: response.ok, parsed };
}

function parseErrorPayload(
  parsed: unknown,
  status: number,
  sensitive: readonly string[],
): { code?: string; message: string } {
  const obj = isPlainObject(parsed) ? parsed : null;
  const code = obj && isNonEmptyString(obj.code) ? obj.code.trim() : undefined;
  const rawError = obj ? obj.error : undefined;
  return {
    code,
    message: sanitizeServerMessage(rawError, sensitive, status),
  };
}

function isValidSession(raw: unknown): raw is AccountSession {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.accessToken) &&
    isNonEmptyString(raw.refreshToken) &&
    typeof raw.expiresAt === 'number' &&
    Number.isFinite(raw.expiresAt) &&
    isNonEmptyString(raw.subject) &&
    isNonEmptyString(raw.deviceId) &&
    isNonEmptyString(raw.maskedEmail)
  );
}

function isValidRequestCodeResult(raw: unknown): raw is RequestCodeResult {
  if (!isPlainObject(raw)) return false;
  return (
    isNonEmptyString(raw.challengeId) &&
    typeof raw.expiresAt === 'number' &&
    Number.isFinite(raw.expiresAt) &&
    isFiniteNonNegative(raw.retryAfterSeconds)
  );
}

function isValidDoneResult(raw: unknown): raw is { done: true } {
  return isPlainObject(raw) && raw.done === true;
}

export async function postAccountCommand<TCommand extends AccountCommand>(
  endpoint: string,
  command: TCommand,
  options: TransportRequestOptions = {},
): Promise<
  TCommand['type'] extends 'requestCode'
    ? RequestCodeResult
    : TCommand['type'] extends 'verifyCode' | 'refresh'
      ? AccountSession
      : { done: true }
> {
  const sensitive = [
    ...(options.accessToken ? [options.accessToken] : []),
    ...collectCommandSecrets(command, options.sensitiveSecrets),
  ];

  const { status, ok, parsed } = await postJson(endpoint, command, options);

  if (!ok) {
    const errInfo = parseErrorPayload(parsed, status, sensitive);
    throw new AccountTransportError(mapStatusToKind(status), errInfo.message, status, errInfo.code);
  }

  if (!isPlainObject(parsed) || parsed.ok !== true || !('data' in parsed)) {
    throw new AccountTransportError('server', '账号服务返回格式异常，请稍后重试', status);
  }

  const data = parsed.data;
  switch (command.type) {
    case 'requestCode': {
      if (!isValidRequestCodeResult(data)) {
        throw new AccountTransportError('server', '验证码响应格式异常，请稍后重试', status);
      }
      return data as never;
    }
    case 'verifyCode':
    case 'refresh': {
      if (!isValidSession(data)) {
        throw new AccountTransportError('server', '登录会话响应格式异常，请稍后重试', status);
      }
      return data as never;
    }
    case 'logout':
    case 'revokeDevice': {
      if (!isValidDoneResult(data)) {
        throw new AccountTransportError('server', '操作响应格式异常，请稍后重试', status);
      }
      return data as never;
    }
  }
}

function containsMatchingKeys(value: unknown, keys: ReadonlySet<string>, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsMatchingKeys(item, keys, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (keys.has(key)) return true;
    if (containsMatchingKeys(obj[key], keys, depth + 1)) return true;
  }
  return false;
}

function isValidSnapshot(raw: unknown, allowDetail: boolean): raw is Snapshot {
  if (!isPlainObject(raw)) return false;
  if (!isValidDate(raw.date)) return false;
  if (typeof raw.percent !== 'number' || !Number.isInteger(raw.percent) || raw.percent < 0 || raw.percent > 100) {
    return false;
  }
  if (raw.detail === undefined) return true;
  if (!allowDetail || !isPlainObject(raw.detail)) return false;
  return (
    isFiniteNonNegative(raw.detail.value) &&
    typeof raw.detail.target === 'number' &&
    Number.isFinite(raw.detail.target) &&
    raw.detail.target > 0 &&
    isNonEmptyString(raw.detail.unit)
  );
}

function isValidDeviceSummary(raw: unknown): raw is DeviceSummary {
  if (!isPlainObject(raw)) return false;
  if (!isNonEmptyString(raw.deviceId) || typeof raw.label !== 'string') return false;
  if (raw.platform !== undefined && raw.platform !== 'ios' && raw.platform !== 'android') return false;
  if (raw.role !== 'sync_owner' && raw.role !== 'read_only' && raw.role !== 'revoked') return false;
  if (!isFiniteNonNegative(raw.lastSeenAt)) return false;
  if (raw.revokedAt !== undefined && !isFiniteNonNegative(raw.revokedAt)) return false;
  return true;
}

function isValidEntitlement(raw: unknown): raw is ServerEntitlementSnapshot {
  if (!isPlainObject(raw)) return false;
  return (
    (raw.tier === 'free' || raw.tier === 'pro') &&
    typeof raw.crossNestShareAllowed === 'boolean' &&
    isNonNegativeInt(raw.maxJoinedNests) &&
    isNonNegativeInt(raw.maxNestCapacity) &&
    isFiniteNonNegative(raw.resolvedAt)
  );
}

function isValidFriendParticipant(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  if (containsMatchingKeys(raw, NEST_PROJECTION_FORBIDDEN_SET)) return false;
  if (Object.keys(raw).some((k) => FRIEND_INTERNAL_FORBIDDEN_SET.has(k))) return false;
  if (!isNonEmptyString(raw.memberId) || !isNonNegativeInt(raw.revision)) return false;
  if (raw.syncState !== undefined && raw.syncState !== 'active' && raw.syncState !== 'paused') return false;

  if (raw.syncState === 'paused') {
    return (
      raw.visibility === 'private' &&
      raw.progress === undefined &&
      !Object.keys(raw).some((k) => PRIVATE_FORBIDDEN_SET.has(k))
    );
  }

  if (raw.visibility === 'private') {
    if (Object.keys(raw).some((k) => PRIVATE_FORBIDDEN_SET.has(k))) return false;
    return raw.progress === undefined || isValidSnapshot(raw.progress, false);
  }

  if (raw.visibility === 'percent' || raw.visibility === 'detail') {
    if (!isNonEmptyString(raw.name) || typeof raw.kind !== 'string' || !KIND_SET.has(raw.kind)) return false;
    return raw.progress === undefined || isValidSnapshot(raw.progress, raw.visibility === 'detail');
  }

  return false;
}

function isValidRecoveryNest(raw: unknown): raw is RecoveryNest {
  if (!isPlainObject(raw)) return false;
  if (containsMatchingKeys(raw, NEST_PROJECTION_FORBIDDEN_SET)) return false;
  if (containsMatchingKeys(raw, new Set(['projectKey', 'project_key']))) return false;
  if (!isNonEmptyString(raw.id) || typeof raw.name !== 'string' || typeof raw.petName !== 'string') return false;
  if (raw.pet !== 'cat' && raw.pet !== 'dog') return false;
  if (!isNonEmptyString(raw.me) || !isFiniteNonNegative(raw.createdAt) || !isNonNegativeInt(raw.footprints)) {
    return false;
  }
  if (raw.pawDate !== undefined && !isValidDate(raw.pawDate)) return false;
  if (!Array.isArray(raw.members) || !Array.isArray(raw.rows) || !Array.isArray(raw.messages)) return false;
  for (const member of raw.members) {
    if (!isPlainObject(member) || !isNonEmptyString(member.id) || typeof member.owner !== 'boolean') return false;
    if (typeof member.alias !== 'string') return false;
    if (member.nickname !== undefined && typeof member.nickname !== 'string') return false;
  }
  for (const row of raw.rows) {
    if (!isPlainObject(row) || !isNonEmptyString(row.id) || !Array.isArray(row.participants)) return false;
    if (!row.participants.every((p) => isValidFriendParticipant(p))) return false;
    if (row.template !== undefined) {
      if (!isPlainObject(row.template) || containsMatchingKeys(row.template, NEST_PROJECTION_FORBIDDEN_SET)) {
        return false;
      }
    }
  }
  for (const msg of raw.messages) {
    if (!isPlainObject(msg) || !isNonEmptyString(msg.id)) return false;
    if (msg.text !== undefined && typeof msg.text !== 'string') return false;
  }
  return true;
}

function isValidRecoveryGrant(raw: unknown): raw is RecoveryGrantSummary {
  if (!isPlainObject(raw)) return false;
  if (containsMatchingKeys(raw, FORBIDDEN_FIELD_SET)) return false;
  if (typeof raw.syncState !== 'string' || !SYNC_STATE_SET.has(raw.syncState)) return false;
  if (
    !isNonEmptyString(raw.nestId) ||
    !isNonEmptyString(raw.nestName) ||
    !isNonEmptyString(raw.rowId) ||
    !isNonEmptyString(raw.projectKey) ||
    !isNonEmptyString(raw.grantId)
  ) {
    return false;
  }
  if (
    !isPositiveInt(raw.memberCount) ||
    !isPositiveInt(raw.grantVersion) ||
    !isNonNegativeInt(raw.revision) ||
    !isNonNegativeInt(raw.acceptedEpoch) ||
    !isFiniteNonNegative(raw.updatedAt)
  ) {
    return false;
  }
  if (raw.visibility === 'private') {
    if (Object.keys(raw).some((k) => PRIVATE_FORBIDDEN_SET.has(k))) return false;
    return raw.lastProgress === undefined || isValidSnapshot(raw.lastProgress, false);
  }
  if (raw.visibility === 'percent' || raw.visibility === 'detail') {
    if (!isNonEmptyString(raw.name) || typeof raw.kind !== 'string' || !KIND_SET.has(raw.kind)) return false;
    return raw.lastProgress === undefined || isValidSnapshot(raw.lastProgress, raw.visibility === 'detail');
  }
  return false;
}

export async function postRecoveryOverview(
  endpoint: string,
  accessToken: string,
  requestId: string,
  expectedDeviceId: string,
  command: RecoveryOverviewCommand = { type: 'recoveryOverview' },
  options: Omit<TransportRequestOptions, 'accessToken'> = {},
): Promise<RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>> {
  const body: RecoveryRequest = { requestId, command };
  const sensitive = [accessToken, ...(options.sensitiveSecrets ?? [])];
  const { status, ok, parsed } = await postJson(endpoint, body, {
    ...options,
    accessToken,
    sensitiveSecrets: sensitive,
  });

  if (!ok) {
    const errInfo = parseErrorPayload(parsed, status, sensitive);
    throw new AccountTransportError(mapStatusToKind(status), errInfo.message, status, errInfo.code);
  }

  if (!isPlainObject(parsed) || parsed.ok !== true) {
    throw new AccountTransportError('server', '恢复概览响应格式异常，请稍后重试', status);
  }
  if (parsed.protocolVersion !== RECOVERY_PROTOCOL_VERSION || parsed.commandType !== 'recoveryOverview') {
    throw new AccountTransportError('invalid', '恢复概览协议版本不匹配', status);
  }
  if (!isValidDate(parsed.serverDate) || typeof parsed.serverTime !== 'number' || !Number.isFinite(parsed.serverTime)) {
    throw new AccountTransportError('server', '恢复概览服务端时间异常', status);
  }
  if (!isNonNegativeInt(parsed.epoch)) {
    throw new AccountTransportError('invalid', '同步版本异常', status);
  }

  const data = parsed.data;
  if (!isPlainObject(data)) {
    throw new AccountTransportError('server', '恢复概览数据格式异常', status);
  }
  if (data.deviceRole === 'revoked') {
    throw new AccountTransportError('auth', '当前设备登录已撤销，请重新登录', 401, 'SESSION_EXPIRED');
  }
  if (data.deviceRole !== 'read_only' && data.deviceRole !== 'sync_owner') {
    throw new AccountTransportError('invalid', '设备角色异常', status);
  }
  if (data.currentDeviceId !== expectedDeviceId) {
    throw new AccountTransportError('invalid', '恢复概览设备标识与当前登录会话不一致', status);
  }
  if (data.syncOwnerDevice !== null && !isValidDeviceSummary(data.syncOwnerDevice)) {
    throw new AccountTransportError('server', '恢复概览同步设备信息异常', status);
  }
  if (
    (data.deviceRole === 'sync_owner') !== (data.syncOwnerDevice?.deviceId === expectedDeviceId) ||
    (data.deviceRole === 'sync_owner' && !parsed.epoch)
  )
    throw new AccountTransportError('invalid', '同步设备状态异常');
  if (!Array.isArray(data.devices) || !data.devices.every((d) => isValidDeviceSummary(d))) {
    throw new AccountTransportError('server', '恢复概览设备列表格式异常', status);
  }
  if (!isValidEntitlement(data.entitlement)) {
    throw new AccountTransportError('server', '恢复概览权益信息异常', status);
  }
  if (!Array.isArray(data.nests) || !data.nests.every((n) => isValidRecoveryNest(n))) {
    throw new AccountTransportError('invalid', '恢复概览小窝数据校验未通过', status);
  }
  if (!Array.isArray(data.grants) || !data.grants.every((g) => isValidRecoveryGrant(g))) {
    throw new AccountTransportError('invalid', '恢复概览授权摘要校验未通过', status);
  }
  if (data.nextCursor !== undefined && !isNonEmptyString(data.nextCursor)) {
    throw new AccountTransportError('server', '恢复概览分页游标异常', status);
  }

  return parsed as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>;
}

export async function postRecoveryCommand(
  endpoint: string,
  accessToken: string,
  request: RecoveryRequest,
  options: Omit<TransportRequestOptions, 'accessToken'>,
): Promise<import('@/domain/dazi/recoveryContract').RecoverySuccessResponse> {
  const sensitiveSecrets = [accessToken, ...(options.sensitiveSecrets ?? [])];
  const { status, ok, parsed } = await postJson(endpoint, request, { ...options, accessToken, sensitiveSecrets });
  if (!ok) {
    const err = parseErrorPayload(parsed, status, sensitiveSecrets);
    throw new AccountTransportError(mapStatusToKind(status), err.message, status, err.code);
  }
  if (
    !isPlainObject(parsed) ||
    parsed.ok !== true ||
    parsed.protocolVersion !== 'v3' ||
    !isNonNegativeInt(parsed.epoch) ||
    parsed.commandType !== request.command.type ||
    !isPlainObject(parsed.data) ||
    !isValidDate(parsed.serverDate)
  )
    throw new AccountTransportError('invalid', '请重新核对同步状态');
  if (request.command.type === 'matchCatalog') {
    const { keys, entries } = parsed.data;
    if (
      !Array.isArray(keys) ||
      !Array.isArray(entries) ||
      !keys.every(
        (x, i) =>
          isPlainObject(x) &&
          isPositiveInt(x.version) &&
          typeof x.key === 'string' &&
          /^[A-Za-z0-9_-]{43}$/.test(x.key) &&
          (i === 0 || keys[i - 1].version > x.version),
      ) ||
      !entries.every(
        (x) =>
          isPlainObject(x) &&
          isNonEmptyString(x.grantId) &&
          keys.some((k) => k.version === x.version) &&
          typeof x.lookup === 'string' &&
          typeof x.shapeHash === 'string' &&
          /^[a-f0-9]{64}$/.test(x.lookup) &&
          /^[a-f0-9]{64}$/.test(x.shapeHash),
      )
    )
      throw new AccountTransportError('invalid', '暂时无法匹配，可手动选择');
  }
  return parsed as import('@/domain/dazi/recoveryContract').RecoverySuccessResponse;
}

export async function postAccountNest(
  endpoint: string,
  accessToken: string,
  request: import('@/domain/dazi/accountNest').AccountNestRequest,
  options: Omit<TransportRequestOptions, 'accessToken'>,
): Promise<import('@/domain/dazi/accountNest').AccountNestResult> {
  const secrets = [accessToken, ...(options.sensitiveSecrets ?? [])];
  if ('token' in request.command && request.command.token) secrets.push(request.command.token);
  const { status, ok, parsed } = await postJson(endpoint, request, { ...options, accessToken });
  if (!ok) {
    const err = parseErrorPayload(parsed, status, secrets);
    throw new AccountTransportError(mapStatusToKind(status), err.message, status, err.code);
  }
  if (!isPlainObject(parsed) || parsed.ok !== true || !isPlainObject(parsed.data))
    throw new AccountTransportError('invalid', '小窝响应格式异常');
  const data = parsed.data;
  if (
    (data.nestId !== undefined && !isNonEmptyString(data.nestId)) ||
    (request.command.type === 'invite' && !isNonEmptyString(data.token)) ||
    (request.command.type === 'preview' &&
      (!isPlainObject(data.preview) ||
        !isNonEmptyString(data.preview.name) ||
        !isNonEmptyString(data.preview.petName) ||
        !isFiniteNonNegative(data.preview.expiresAt) ||
        !['cat', 'dog'].includes(String(data.preview.pet)) ||
        typeof data.preview.ownerAlias !== 'string' ||
        (data.preview.memberCount !== undefined && !isNonNegativeInt(data.preview.memberCount))))
  )
    throw new AccountTransportError('invalid', '小窝响应内容异常');
  return data;
}
