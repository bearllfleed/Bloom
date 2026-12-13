import {
  encouragements,
  type NestCommand,
  type NestRequest,
  type ProjectKind,
  type PublishItem,
  type Reaction,
  type ShareInfo,
  type Snapshot,
} from '../../src/domain/dazi/nest';
import { isValidAlias, isValidDate, isValidPet } from '../../src/domain/dazi/rules';

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,256}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

const KIND_SET: ReadonlySet<string> = new Set<ProjectKind>(['count', 'seconds', 'amount']);
const REACTION_SET: ReadonlySet<string> = new Set<Reaction>(['highFive', 'flower', 'remind', 'petRemind', 'encourage']);

const MAX_TEAM_NAME_LEN = 12;
const MAX_PET_NAME_LEN = 8;
const MAX_PROJECT_NAME_LEN = 60;
const MAX_UNIT_LEN = 20;
const MAX_PUBLISH_ITEMS = 50;
const MAX_DETAIL_NUMBER = 1_000_000_000;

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

function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

function validateBoundedText(value: unknown, maxLen: number, label: string): ValidationResult<string> {
  if (typeof value !== 'string' || CONTROL_CHAR_RE.test(value)) {
    return { ok: false, status: 400, error: `${label}格式无效` };
  }
  const trimmed = value.trim();
  const len = [...trimmed].length;
  if (len < 1 || len > maxLen) {
    return { ok: false, status: 400, error: `${label}需在 1 至 ${maxLen} 个字符之间` };
  }
  return { ok: true, value: trimmed };
}

function validateProfileFields(raw: Record<string, unknown>): ValidationResult<{
  name: string;
  pet: 'cat' | 'dog';
  petName: string;
}> {
  const nameRes = validateBoundedText(raw.name, MAX_TEAM_NAME_LEN, '团队名称');
  if (!nameRes.ok) return nameRes;
  if (!isValidPet(raw.pet)) {
    return { ok: false, status: 400, error: '请选择小猫或小狗' };
  }
  const petNameRes = validateBoundedText(raw.petName, MAX_PET_NAME_LEN, '宠物名字');
  if (!petNameRes.ok) return petNameRes;
  return { ok: true, value: { name: nameRes.value, pet: raw.pet, petName: petNameRes.value } };
}

function validateShareInfo(raw: unknown): ValidationResult<ShareInfo> {
  if (!isPlainObject(raw) || typeof raw.visibility !== 'string') {
    return { ok: false, status: 400, error: '分享范围格式无效' };
  }
  if (raw.visibility === 'private') {
    if (!hasOnlyKeys(raw, ['visibility'])) {
      return { ok: false, status: 400, error: '仅分享比例时不能携带项目名称或类型' };
    }
    return { ok: true, value: { visibility: 'private' } };
  }
  if (raw.visibility === 'percent' || raw.visibility === 'detail') {
    if (!hasOnlyKeys(raw, ['visibility', 'name', 'kind'])) {
      return { ok: false, status: 400, error: '分享信息包含未允许字段' };
    }
    const nameRes = validateBoundedText(raw.name, MAX_PROJECT_NAME_LEN, '项目名称');
    if (!nameRes.ok) return nameRes;
    if (typeof raw.kind !== 'string' || !KIND_SET.has(raw.kind)) {
      return { ok: false, status: 400, error: '项目计量类型无效' };
    }
    return {
      ok: true,
      value: {
        visibility: raw.visibility,
        name: nameRes.value,
        kind: raw.kind as ProjectKind,
      },
    };
  }
  return { ok: false, status: 400, error: '分享范围必须是 percent、detail 或 private' };
}

function validateSnapshot(raw: unknown, allowDetail: boolean): ValidationResult<Snapshot> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['date', 'percent', 'detail'])) {
    return { ok: false, status: 400, error: '进度汇总格式无效或包含未允许字段' };
  }
  if (!isValidDate(raw.date)) {
    return { ok: false, status: 400, error: '进度日期格式无效' };
  }
  if (typeof raw.percent !== 'number' || !Number.isInteger(raw.percent) || raw.percent < 0 || raw.percent > 100) {
    return { ok: false, status: 400, error: '完成比例需为 0 至 100 的整数' };
  }
  if (raw.detail === undefined) {
    return { ok: true, value: { date: raw.date, percent: raw.percent } };
  }
  if (!allowDetail) {
    return { ok: false, status: 400, error: '当前可见范围不允许发送具体数值' };
  }
  if (!isPlainObject(raw.detail) || !hasOnlyKeys(raw.detail, ['value', 'target', 'unit'])) {
    return { ok: false, status: 400, error: '具体数值详情格式无效' };
  }
  const { value, target, unit } = raw.detail;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_DETAIL_NUMBER) {
    return { ok: false, status: 400, error: '已完成数值无效' };
  }
  if (typeof target !== 'number' || !Number.isFinite(target) || target <= 0 || target > MAX_DETAIL_NUMBER) {
    return { ok: false, status: 400, error: '目标数值无效' };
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

function validatePublishItem(raw: unknown): ValidationResult<PublishItem> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['key', 'rowId', 'info', 'progress'])) {
    return { ok: false, status: 400, error: '分享项目参数包含未允许字段' };
  }
  if (!isValidId(raw.key)) {
    return { ok: false, status: 400, error: '分享项目标识无效' };
  }
  if (raw.rowId !== undefined && !isValidId(raw.rowId)) {
    return { ok: false, status: 400, error: '目标分享行标识无效' };
  }
  const infoRes = validateShareInfo(raw.info);
  if (!infoRes.ok) return infoRes;

  let progress: Snapshot | undefined;
  if (raw.progress !== undefined) {
    const snapRes = validateSnapshot(raw.progress, infoRes.value.visibility === 'detail');
    if (!snapRes.ok) return snapRes;
    progress = snapRes.value;
  }

  return {
    ok: true,
    value: {
      key: raw.key,
      ...(raw.rowId !== undefined ? { rowId: raw.rowId } : {}),
      info: infoRes.value,
      ...(progress !== undefined ? { progress } : {}),
    },
  };
}

function validateNestCommand(raw: unknown): ValidationResult<NestCommand> {
  if (!isPlainObject(raw) || typeof raw.type !== 'string') {
    return { ok: false, status: 400, error: '请求指令格式无效' };
  }

  switch (raw.type) {
    case 'list':
    case 'deleteAccount': {
      if (!hasOnlyKeys(raw, ['type'])) {
        return { ok: false, status: 400, error: '请求参数包含未允许字段' };
      }
      return { ok: true, value: { type: raw.type } };
    }
    case 'create': {
      if (!hasOnlyKeys(raw, ['type', 'alias', 'name', 'pet', 'petName'])) {
        return { ok: false, status: 400, error: '创建小窝参数包含未允许字段' };
      }
      if (!isValidAlias(raw.alias)) {
        return { ok: false, status: 400, error: '请选择预设队内称呼' };
      }
      const profileRes = validateProfileFields(raw);
      if (!profileRes.ok) return profileRes;
      return { ok: true, value: { type: 'create', alias: raw.alias, ...profileRes.value } };
    }
    case 'edit': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'name', 'pet', 'petName']) || !isValidId(raw.nestId)) {
        return { ok: false, status: 400, error: '编辑小窝参数无效或包含未允许字段' };
      }
      const profileRes = validateProfileFields(raw);
      if (!profileRes.ok) return profileRes;
      return { ok: true, value: { type: 'edit', nestId: raw.nestId, ...profileRes.value } };
    }
    case 'invite':
    case 'revokeInvite':
    case 'leave':
    case 'disband': {
      if (!hasOnlyKeys(raw, ['type', 'nestId']) || !isValidId(raw.nestId)) {
        return { ok: false, status: 400, error: '小窝标识无效或包含未允许字段' };
      }
      return { ok: true, value: { type: raw.type, nestId: raw.nestId } };
    }
    case 'preview': {
      if (!hasOnlyKeys(raw, ['type', 'token']) || !isValidToken(raw.token)) {
        return { ok: false, status: 400, error: '邀请码格式无效' };
      }
      return { ok: true, value: { type: 'preview', token: raw.token } };
    }
    case 'join': {
      if (!hasOnlyKeys(raw, ['type', 'token', 'alias']) || !isValidToken(raw.token)) {
        return { ok: false, status: 400, error: '加入小窝参数无效' };
      }
      if (!isValidAlias(raw.alias)) {
        return { ok: false, status: 400, error: '请选择预设队内称呼' };
      }
      return { ok: true, value: { type: 'join', token: raw.token, alias: raw.alias } };
    }
    case 'removeMember': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'memberId']) || !isValidId(raw.nestId) || !isValidId(raw.memberId)) {
        return { ok: false, status: 400, error: '移除成员参数无效' };
      }
      return { ok: true, value: { type: 'removeMember', nestId: raw.nestId, memberId: raw.memberId } };
    }
    case 'react': {
      if (
        !hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'memberId', 'reaction', 'phrase']) ||
        !isValidId(raw.nestId) ||
        !isValidId(raw.rowId) ||
        !isValidId(raw.memberId)
      ) {
        return { ok: false, status: 400, error: '互动参数无效或包含未允许字段' };
      }
      if (typeof raw.reaction !== 'string' || !REACTION_SET.has(raw.reaction)) {
        return { ok: false, status: 400, error: '不支持的互动类型' };
      }
      const reaction = raw.reaction as Reaction;
      if (reaction === 'encourage') {
        if (
          typeof raw.phrase !== 'number' ||
          !Number.isInteger(raw.phrase) ||
          raw.phrase < 0 ||
          raw.phrase >= encouragements.length
        ) {
          return { ok: false, status: 400, error: '请选择有效的预设鼓励语' };
        }
        return {
          ok: true,
          value: {
            type: 'react',
            nestId: raw.nestId,
            rowId: raw.rowId,
            memberId: raw.memberId,
            reaction,
            phrase: raw.phrase,
          },
        };
      }
      if ('phrase' in raw && raw.phrase !== undefined) {
        return { ok: false, status: 400, error: '该互动类型不允许附加鼓励语' };
      }
      return {
        ok: true,
        value: {
          type: 'react',
          nestId: raw.nestId,
          rowId: raw.rowId,
          memberId: raw.memberId,
          reaction,
        },
      };
    }
    case 'preferences': {
      if (!hasOnlyKeys(raw, ['type', 'allowReminders']) || typeof raw.allowReminders !== 'boolean') {
        return { ok: false, status: 400, error: '提醒偏好参数无效' };
      }
      return { ok: true, value: { type: 'preferences', allowReminders: raw.allowReminders } };
    }
    case 'publish': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'items']) || !isValidId(raw.nestId)) {
        return { ok: false, status: 400, error: '批量分享参数无效' };
      }
      if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > MAX_PUBLISH_ITEMS) {
        return { ok: false, status: 400, error: '分享项目列表不能为空且不可超过 50 项' };
      }
      const items: PublishItem[] = [];
      for (const rawItem of raw.items) {
        const itemRes = validatePublishItem(rawItem);
        if (!itemRes.ok) return itemRes;
        items.push(itemRes.value);
      }
      return { ok: true, value: { type: 'publish', nestId: raw.nestId, items } };
    }
    case 'visibility': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'info']) || !isValidId(raw.nestId) || !isValidId(raw.rowId)) {
        return { ok: false, status: 400, error: '修改可见范围参数无效' };
      }
      const infoRes = validateShareInfo(raw.info);
      if (!infoRes.ok) return infoRes;
      return {
        ok: true,
        value: { type: 'visibility', nestId: raw.nestId, rowId: raw.rowId, info: infoRes.value },
      };
    }
    case 'unshare': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'rowId']) || !isValidId(raw.nestId) || !isValidId(raw.rowId)) {
        return { ok: false, status: 400, error: '取消分享参数无效' };
      }
      return { ok: true, value: { type: 'unshare', nestId: raw.nestId, rowId: raw.rowId } };
    }
    case 'sync': {
      if (
        !hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'revision', 'progress']) ||
        !isValidId(raw.nestId) ||
        !isValidId(raw.rowId)
      ) {
        return { ok: false, status: 400, error: '同步参数无效或包含未允许字段' };
      }
      if (typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) || raw.revision < 1) {
        return { ok: false, status: 400, error: '同步版本号无效' };
      }
      const snapRes = validateSnapshot(raw.progress, true);
      if (!snapRes.ok) return snapRes;
      return {
        ok: true,
        value: {
          type: 'sync',
          nestId: raw.nestId,
          rowId: raw.rowId,
          revision: raw.revision,
          progress: snapRes.value,
        },
      };
    }
    default:
      return { ok: false, status: 400, error: '不支持的操作指令' };
  }
}

export function validateNestRequestBody(raw: unknown): ValidationResult<NestRequest> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['requestId', 'command'])) {
    return { ok: false, status: 400, error: '请求体格式无效或包含未允许字段' };
  }
  if (!isValidId(raw.requestId)) {
    return { ok: false, status: 400, error: '请求标识格式无效' };
  }
  const cmdRes = validateNestCommand(raw.command);
  if (!cmdRes.ok) return cmdRes;
  return {
    ok: true,
    value: {
      requestId: raw.requestId,
      command: cmdRes.value,
    },
  };
}
