import {
  encouragements,
  MAX_CUSTOM_MESSAGE_LEN,
  MAX_NICKNAME_LEN,
  type AudienceScope,
  type NestCommand,
  type NestRequest,
  type ProjectKind,
  type PublishItem,
  type Reaction,
  type SharedProjectTemplate,
  type ShareInfo,
  type Snapshot,
} from '../../src/domain/dazi/nest';
import type { ProjectSlot } from '../../src/domain/project/options';
import type { FrequencyRule, Measurement, Weekday } from '../../src/domain/types';
import { isValidAlias, isValidDate, isValidPet } from '../../src/domain/dazi/rules';

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TOKEN_RE = /^[A-Z0-9]{8}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

const KIND_SET: ReadonlySet<string> = new Set<ProjectKind>(['count', 'seconds', 'amount']);
const REACTION_SET: ReadonlySet<string> = new Set<Reaction>(['highFive', 'flower', 'remind', 'petRemind', 'encourage']);
const SLOT_SET: ReadonlySet<string> = new Set<ProjectSlot>(['any', 'morning', 'afternoon', 'evening']);
const ICON_ID_RE = /^[A-Za-z0-9/_-]{1,80}$/;
const COLOR_ID_RE = /^[A-Za-z0-9#_-]{1,40}$/;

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

function validateOptionalNickname(raw: unknown): ValidationResult<string | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== 'string' || CONTROL_CHAR_RE.test(raw)) {
    return { ok: false, status: 400, error: '昵称格式无效' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, value: undefined };
  if ([...trimmed].length > MAX_NICKNAME_LEN) {
    return { ok: false, status: 400, error: `昵称最多 ${MAX_NICKNAME_LEN} 个字符` };
  }
  return { ok: true, value: trimmed };
}

function validatePositiveInt(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;
}

function validateMeasurement(raw: unknown): ValidationResult<Measurement> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['mode', 'precision', 'quick'])) {
    return { ok: false, status: 400, error: '项目计量配置格式无效' };
  }
  if (raw.mode !== 'amount' && raw.mode !== 'duration') {
    return { ok: false, status: 400, error: '项目计量模式无效' };
  }
  if (raw.precision !== 0 && raw.precision !== 1 && raw.precision !== 2) {
    return { ok: false, status: 400, error: '项目精度无效' };
  }
  if (
    raw.quick !== undefined &&
    !validatePositiveInt(raw.quick, MAX_DETAIL_NUMBER) &&
    (typeof raw.quick !== 'number' || !Number.isFinite(raw.quick) || raw.quick <= 0 || raw.quick > MAX_DETAIL_NUMBER)
  ) {
    return { ok: false, status: 400, error: '快捷增减数值无效' };
  }
  return {
    ok: true,
    value: {
      mode: raw.mode,
      precision: raw.precision,
      ...(typeof raw.quick === 'number' ? { quick: raw.quick } : {}),
    },
  };
}

function validateIntList(raw: unknown, min: number, max: number, requireNonEmpty: boolean): number[] | null {
  if (!Array.isArray(raw)) return null;
  if (requireNonEmpty && raw.length === 0) return null;
  if (raw.length > max - min + 1) return null;
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < min || item > max || seen.has(item)) {
      return null;
    }
    seen.add(item);
    out.push(item);
  }
  return out;
}

function validateFrequencyRule(raw: unknown): ValidationResult<FrequencyRule> {
  if (!isPlainObject(raw) || typeof raw.kind !== 'string') {
    return { ok: false, status: 400, error: '项目频率规则格式无效' };
  }
  let measure: Measurement | undefined;
  if (raw.measure !== undefined) {
    const mRes = validateMeasurement(raw.measure);
    if (!mRes.ok) return mRes;
    measure = mRes.value;
  }
  const base = measure ? { measure } : {};

  switch (raw.kind) {
    case 'daily': {
      if (
        !hasOnlyKeys(raw, ['kind', 'timesPerDay', 'measure']) ||
        !validatePositiveInt(raw.timesPerDay, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每日目标配置无效' };
      }
      return { ok: true, value: { ...base, kind: 'daily', timesPerDay: raw.timesPerDay } };
    }
    case 'weekdays': {
      if (
        !hasOnlyKeys(raw, ['kind', 'weekdays', 'timesPerDay', 'measure']) ||
        !validatePositiveInt(raw.timesPerDay, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每周固定日配置无效' };
      }
      const weekdays = validateIntList(raw.weekdays, 1, 7, true);
      if (!weekdays) return { ok: false, status: 400, error: '星期选择无效' };
      return {
        ok: true,
        value: { ...base, kind: 'weekdays', weekdays: weekdays as Weekday[], timesPerDay: raw.timesPerDay },
      };
    }
    case 'weeklyDays': {
      if (
        !hasOnlyKeys(raw, ['kind', 'days', 'timesPerDay', 'measure']) ||
        !validatePositiveInt(raw.days, 7) ||
        !validatePositiveInt(raw.timesPerDay, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每周天数配置无效' };
      }
      return { ok: true, value: { ...base, kind: 'weeklyDays', days: raw.days, timesPerDay: raw.timesPerDay } };
    }
    case 'weeklyTimes': {
      if (
        !hasOnlyKeys(raw, ['kind', 'times', 'weekdays', 'measure']) ||
        !validatePositiveInt(raw.times, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每周累计配置无效' };
      }
      const weekdays = raw.weekdays === undefined ? undefined : validateIntList(raw.weekdays, 1, 7, false);
      if (raw.weekdays !== undefined && !weekdays) return { ok: false, status: 400, error: '星期选择无效' };
      return {
        ok: true,
        value: {
          ...base,
          kind: 'weeklyTimes',
          times: raw.times,
          ...(weekdays ? { weekdays: weekdays as Weekday[] } : {}),
        },
      };
    }
    case 'monthDates': {
      if (
        !hasOnlyKeys(raw, ['kind', 'dates', 'timesPerDay', 'measure']) ||
        !validatePositiveInt(raw.timesPerDay, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每月固定日配置无效' };
      }
      const dates = validateIntList(raw.dates, 1, 31, true);
      if (!dates) return { ok: false, status: 400, error: '日期选择无效' };
      return { ok: true, value: { ...base, kind: 'monthDates', dates, timesPerDay: raw.timesPerDay } };
    }
    case 'monthlyDays': {
      if (
        !hasOnlyKeys(raw, ['kind', 'days', 'timesPerDay', 'measure']) ||
        !validatePositiveInt(raw.days, 31) ||
        !validatePositiveInt(raw.timesPerDay, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每月天数配置无效' };
      }
      return { ok: true, value: { ...base, kind: 'monthlyDays', days: raw.days, timesPerDay: raw.timesPerDay } };
    }
    case 'monthlyTimes': {
      if (
        !hasOnlyKeys(raw, ['kind', 'times', 'weekdays', 'measure']) ||
        !validatePositiveInt(raw.times, MAX_DETAIL_NUMBER)
      ) {
        return { ok: false, status: 400, error: '每月累计配置无效' };
      }
      const weekdays = raw.weekdays === undefined ? undefined : validateIntList(raw.weekdays, 1, 7, false);
      if (raw.weekdays !== undefined && !weekdays) return { ok: false, status: 400, error: '星期选择无效' };
      return {
        ok: true,
        value: {
          ...base,
          kind: 'monthlyTimes',
          times: raw.times,
          ...(weekdays ? { weekdays: weekdays as Weekday[] } : {}),
        },
      };
    }
    default:
      return { ok: false, status: 400, error: '不支持的项目频率规则' };
  }
}

export function validateSharedProjectTemplate(raw: unknown): ValidationResult<SharedProjectTemplate> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['name', 'iconId', 'colorId', 'unit', 'rule', 'slot', 'presets'])) {
    return { ok: false, status: 400, error: '项目模板格式无效或包含未允许字段' };
  }
  const nameRes = validateBoundedText(raw.name, MAX_PROJECT_NAME_LEN, '项目名称');
  if (!nameRes.ok) return nameRes;
  if (typeof raw.iconId !== 'string' || !ICON_ID_RE.test(raw.iconId)) {
    return { ok: false, status: 400, error: '项目图标格式无效' };
  }
  if (typeof raw.colorId !== 'string' || !COLOR_ID_RE.test(raw.colorId)) {
    return { ok: false, status: 400, error: '项目颜色格式无效' };
  }
  if (typeof raw.unit !== 'string' || CONTROL_CHAR_RE.test(raw.unit) || [...raw.unit.trim()].length > MAX_UNIT_LEN) {
    return { ok: false, status: 400, error: '项目单位格式无效' };
  }
  const ruleRes = validateFrequencyRule(raw.rule);
  if (!ruleRes.ok) return ruleRes;

  let slot: ProjectSlot | undefined;
  if (raw.slot !== undefined) {
    if (typeof raw.slot !== 'string' || !SLOT_SET.has(raw.slot)) {
      return { ok: false, status: 400, error: '项目时段无效' };
    }
    slot = raw.slot as ProjectSlot;
  }

  let presets: number[] | undefined;
  if (raw.presets !== undefined) {
    if (
      !Array.isArray(raw.presets) ||
      raw.presets.length > 8 ||
      raw.presets.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > MAX_DETAIL_NUMBER)
    ) {
      return { ok: false, status: 400, error: '快捷选项无效' };
    }
    presets = raw.presets as number[];
  }

  return {
    ok: true,
    value: {
      name: nameRes.value,
      iconId: raw.iconId,
      colorId: raw.colorId,
      unit: raw.unit.trim(),
      rule: ruleRes.value,
      ...(slot ? { slot } : {}),
      ...(presets ? { presets } : {}),
    },
  };
}

function validateAudienceScope(raw: unknown, visibility: string): ValidationResult<AudienceScope | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw !== 'nest' && raw !== 'confirmed') {
    return { ok: false, status: 400, error: '分享对象范围无效' };
  }
  if (raw === 'nest' && visibility !== 'detail') {
    return { ok: false, status: 400, error: '新版小窝分享需展示名称和详细进度' };
  }
  return { ok: true, value: raw };
}

function validatePublishItem(raw: unknown): ValidationResult<PublishItem> {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['key', 'rowId', 'info', 'progress', 'template', 'audienceScope'])) {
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

  const scopeRes = validateAudienceScope(raw.audienceScope, infoRes.value.visibility);
  if (!scopeRes.ok) return scopeRes;

  let template: SharedProjectTemplate | undefined;
  if (raw.template !== undefined) {
    if (infoRes.value.visibility === 'private') {
      return { ok: false, status: 400, error: '仅分享比例时不能携带项目模板' };
    }
    const tplRes = validateSharedProjectTemplate(raw.template);
    if (!tplRes.ok) return tplRes;
    template = tplRes.value;
  }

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
      ...(template !== undefined ? { template } : {}),
      ...(scopeRes.value !== undefined ? { audienceScope: scopeRes.value } : {}),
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
      if (!hasOnlyKeys(raw, ['type', 'alias', 'nickname', 'name', 'pet', 'petName'])) {
        return { ok: false, status: 400, error: '创建小窝参数包含未允许字段' };
      }
      if (raw.alias !== undefined && !isValidAlias(raw.alias)) {
        return { ok: false, status: 400, error: '请选择预设队内称呼' };
      }
      const nickRes = validateOptionalNickname(raw.nickname);
      if (!nickRes.ok) return nickRes;
      const profileRes = validateProfileFields(raw);
      if (!profileRes.ok) return profileRes;
      return {
        ok: true,
        value: {
          type: 'create',
          ...(raw.alias !== undefined ? { alias: raw.alias } : {}),
          ...(nickRes.value !== undefined ? { nickname: nickRes.value } : {}),
          ...profileRes.value,
        },
      };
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
      if (!hasOnlyKeys(raw, ['type', 'token', 'alias', 'nickname']) || !isValidToken(raw.token)) {
        return { ok: false, status: 400, error: '加入小窝参数无效' };
      }
      if (raw.alias !== undefined && !isValidAlias(raw.alias)) {
        return { ok: false, status: 400, error: '请选择预设队内称呼' };
      }
      const nickRes = validateOptionalNickname(raw.nickname);
      if (!nickRes.ok) return nickRes;
      return {
        ok: true,
        value: {
          type: 'join',
          token: raw.token,
          ...(raw.alias !== undefined ? { alias: raw.alias } : {}),
          ...(nickRes.value !== undefined ? { nickname: nickRes.value } : {}),
        },
      };
    }
    case 'removeMember': {
      if (!hasOnlyKeys(raw, ['type', 'nestId', 'memberId']) || !isValidId(raw.nestId) || !isValidId(raw.memberId)) {
        return { ok: false, status: 400, error: '移除成员参数无效' };
      }
      return { ok: true, value: { type: 'removeMember', nestId: raw.nestId, memberId: raw.memberId } };
    }
    case 'react': {
      if (
        !hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'memberId', 'reaction', 'phrase', 'text']) ||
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
      let text: string | undefined;
      if (raw.text !== undefined) {
        const textRes = validateBoundedText(raw.text, MAX_CUSTOM_MESSAGE_LEN, '互动内容');
        if (!textRes.ok) return textRes;
        text = textRes.value;
      }
      if (reaction === 'encourage') {
        const hasPhrase = raw.phrase !== undefined;
        if (
          hasPhrase &&
          (typeof raw.phrase !== 'number' ||
            !Number.isInteger(raw.phrase) ||
            raw.phrase < 0 ||
            raw.phrase >= encouragements.length)
        ) {
          return { ok: false, status: 400, error: '请选择有效的预设鼓励语' };
        }
        if (!hasPhrase && text === undefined) {
          return { ok: false, status: 400, error: '请输入鼓励内容或选择预设鼓励语' };
        }
        return {
          ok: true,
          value: {
            type: 'react',
            nestId: raw.nestId,
            rowId: raw.rowId,
            memberId: raw.memberId,
            reaction,
            ...(hasPhrase ? { phrase: raw.phrase as number } : {}),
            ...(text !== undefined ? { text } : {}),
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
          ...(text !== undefined ? { text } : {}),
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
      if (
        !hasOnlyKeys(raw, ['type', 'nestId', 'rowId', 'info', 'audienceScope']) ||
        !isValidId(raw.nestId) ||
        !isValidId(raw.rowId)
      ) {
        return { ok: false, status: 400, error: '修改可见范围参数无效' };
      }
      const infoRes = validateShareInfo(raw.info);
      if (!infoRes.ok) return infoRes;
      const scopeRes = validateAudienceScope(raw.audienceScope, infoRes.value.visibility);
      if (!scopeRes.ok) return scopeRes;
      return {
        ok: true,
        value: {
          type: 'visibility',
          nestId: raw.nestId,
          rowId: raw.rowId,
          info: infoRes.value,
          ...(scopeRes.value !== undefined ? { audienceScope: scopeRes.value } : {}),
        },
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
