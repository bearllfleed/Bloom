import type { Command, Plan, Progress, RequestBody, Rule } from '../../src/domain/dazi/contract';
import { isValidAlias, isValidDate, isValidPet, isValidTheme, validateRule } from '../../src/domain/dazi/rules';

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,256}$/;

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

function isSafePositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function validatePlanPayload(raw: unknown): ValidationResult<Plan> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['rule', 'pet', 'capacity'])) {
    return { ok: false, status: 400, error: '小队方案格式无效或包含未允许字段' };
  }
  const ruleErr = validateRule(raw.rule as Rule);
  if (ruleErr) {
    return { ok: false, status: 400, error: ruleErr };
  }
  if (!isValidPet(raw.pet)) {
    return { ok: false, status: 400, error: '请选择小猫或小狗' };
  }
  if (!Number.isSafeInteger(raw.capacity)) {
    return { ok: false, status: 400, error: '小队人数上限格式无效' };
  }
  const rawRule = raw.rule as Record<string, unknown>;
  let rule: Rule;
  if (rawRule.mode === 'private') {
    rule = { mode: 'private' };
  } else if (rawRule.mode === 'common' && isValidTheme(rawRule.theme)) {
    rule = { mode: 'common', theme: rawRule.theme, target: rawRule.target as number };
  } else {
    rule = {
      mode: 'challenge',
      theme: rawRule.theme as Extract<Rule, { mode: 'challenge' }>['theme'],
      length: rawRule.length as 7 | 14 | 21 | 30,
      unit: rawRule.unit as 'days' | 'seconds' | 'count',
      target: rawRule.target as number,
    };
  }
  return {
    ok: true,
    value: {
      rule,
      pet: raw.pet,
      capacity: raw.capacity as number,
    },
  };
}

function validateProgressPayload(raw: unknown): ValidationResult<Progress> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['revision', 'days', 'percentages'])) {
    return { ok: false, status: 400, error: '同步进度包含未允许字段' };
  }
  if (typeof raw.revision !== 'number') {
    return { ok: false, status: 400, error: '进度版本号无效' };
  }
  if (!Array.isArray(raw.days) || raw.days.length > 60) {
    return { ok: false, status: 400, error: '每日进度列表格式无效或超出单批上限' };
  }
  const days: Progress['days'] = [];
  for (const item of raw.days) {
    if (!isPlainObject(item) || !hasOnlyKeys(item, ['date', 'value'])) {
      return { ok: false, status: 400, error: '每日记录包含未允许字段' };
    }
    if (!isValidDate(item.date) || typeof item.value !== 'number') {
      return { ok: false, status: 400, error: '每日记录格式无效' };
    }
    days.push({ date: item.date, value: item.value });
  }

  let percentages: Progress['percentages'];
  if (raw.percentages !== undefined) {
    if (!Array.isArray(raw.percentages) || raw.percentages.length > 12) {
      return { ok: false, status: 400, error: '周百分比列表格式无效' };
    }
    percentages = [];
    for (const item of raw.percentages) {
      if (!isPlainObject(item) || !hasOnlyKeys(item, ['monday', 'value'])) {
        return { ok: false, status: 400, error: '周百分比包含未允许字段' };
      }
      if (!isValidDate(item.monday) || typeof item.value !== 'number') {
        return { ok: false, status: 400, error: '周百分比项格式无效' };
      }
      percentages.push({ monday: item.monday, value: item.value });
    }
  }

  return {
    ok: true,
    value: percentages !== undefined ? { revision: raw.revision, days, percentages } : { revision: raw.revision, days },
  };
}

function validateCommand(raw: unknown): ValidationResult<Command> {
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
    case 'preview': {
      if (!hasOnlyKeys(raw, ['type', 'token']) || !isValidToken(raw.token)) {
        return { ok: false, status: 400, error: '邀请令牌格式无效' };
      }
      return { ok: true, value: { type: 'preview', token: raw.token } };
    }
    case 'create': {
      if (!hasOnlyKeys(raw, ['type', 'plan', 'alias'])) {
        return { ok: false, status: 400, error: '建队参数包含未允许字段' };
      }
      if (!isValidAlias(raw.alias)) {
        return { ok: false, status: 400, error: '请选择预设队内称呼' };
      }
      const planRes = validatePlanPayload(raw.plan);
      if (!planRes.ok) return planRes;
      return { ok: true, value: { type: 'create', plan: planRes.value, alias: raw.alias } };
    }
    case 'apply': {
      if (!hasOnlyKeys(raw, ['type', 'token', 'alias'])) {
        return { ok: false, status: 400, error: '申请加入参数包含未允许字段' };
      }
      if (!isValidToken(raw.token)) {
        return { ok: false, status: 400, error: '邀请令牌格式无效' };
      }
      if (!isValidAlias(raw.alias)) {
        return { ok: false, status: 400, error: '请选择预设队内称呼' };
      }
      return { ok: true, value: { type: 'apply', token: raw.token, alias: raw.alias } };
    }
    case 'confirm': {
      if (!hasOnlyKeys(raw, ['type', 'teamId', 'version'])) {
        return { ok: false, status: 400, error: '确认参数包含未允许字段' };
      }
      if (!isValidId(raw.teamId) || !isSafePositiveInt(raw.version)) {
        return { ok: false, status: 400, error: '小队或版本号无效' };
      }
      return { ok: true, value: { type: 'confirm', teamId: raw.teamId, version: raw.version } };
    }
    case 'voteOwner': {
      if (!hasOnlyKeys(raw, ['type', 'teamId', 'memberId', 'version'])) {
        return { ok: false, status: 400, error: '队主投票参数包含未允许字段' };
      }
      if (!isValidId(raw.teamId) || !isValidId(raw.memberId) || !isSafePositiveInt(raw.version)) {
        return { ok: false, status: 400, error: '小队、候选人或版本号无效' };
      }
      return {
        ok: true,
        value: { type: 'voteOwner', teamId: raw.teamId, memberId: raw.memberId, version: raw.version },
      };
    }
    case 'sync': {
      if (!hasOnlyKeys(raw, ['type', 'teamId', 'version', 'progress'])) {
        return { ok: false, status: 400, error: '同步参数包含未允许字段' };
      }
      if (!isValidId(raw.teamId) || !isSafePositiveInt(raw.version)) {
        return { ok: false, status: 400, error: '小队或版本号无效' };
      }
      const progRes = validateProgressPayload(raw.progress);
      if (!progRes.ok) return progRes;
      return { ok: true, value: { type: 'sync', teamId: raw.teamId, version: raw.version, progress: progRes.value } };
    }
    case 'invite':
    case 'revokeInvite':
    case 'leave':
    case 'disband':
    case 'clear': {
      if (!hasOnlyKeys(raw, ['type', 'teamId']) || !isValidId(raw.teamId)) {
        return { ok: false, status: 400, error: '小队标识无效或包含未允许字段' };
      }
      return { ok: true, value: { type: raw.type, teamId: raw.teamId } };
    }
    case 'approve':
    case 'remove':
    case 'highFive':
    case 'block': {
      if (!hasOnlyKeys(raw, ['type', 'teamId', 'memberId']) || !isValidId(raw.teamId) || !isValidId(raw.memberId)) {
        return { ok: false, status: 400, error: '小队或成员标识无效' };
      }
      return { ok: true, value: { type: raw.type, teamId: raw.teamId, memberId: raw.memberId } };
    }
    default:
      return { ok: false, status: 400, error: '不支持的操作指令' };
  }
}

export function validateRequestBody(raw: unknown): ValidationResult<RequestBody> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['requestId', 'command'])) {
    return { ok: false, status: 400, error: '请求体格式无效或包含未允许字段' };
  }
  if (!isValidId(raw.requestId)) {
    return { ok: false, status: 400, error: '请求标识格式无效' };
  }
  const cmdRes = validateCommand(raw.command);
  if (!cmdRes.ok) return cmdRes;
  return {
    ok: true,
    value: {
      requestId: raw.requestId,
      command: cmdRes.value,
    },
  };
}
