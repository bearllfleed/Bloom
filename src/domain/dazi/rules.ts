import { translate } from '../../i18n/core';
import {
  aliases,
  themes,
  type Alias,
  type Choice,
  type DayValue,
  type Person,
  type Pet,
  type Plan,
  type Progress,
  type Rule,
  type Theme,
} from './contract';

const tRule = (key: string, opts?: Record<string, unknown>) =>
  translate(`domain.rules.${key}`, { ns: 'dazi', ...opts });

const HOUR_MS = 3_600_000;
const BEIJING_OFFSET_MS = 8 * HOUR_MS;
const GRACE_HOURS_MS = 48 * HOUR_MS;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PET_SET: ReadonlySet<string> = new Set<Pet>(['cat', 'dog']);
const ALIAS_SET: ReadonlySet<string> = new Set<Alias>(aliases);
const THEME_SET: ReadonlySet<string> = new Set<Theme>(themes);
const CHALLENGE_LENGTH_SET: ReadonlySet<number> = new Set([7, 14, 21, 30]);
const CHALLENGE_UNIT_SET: ReadonlySet<string> = new Set(['days', 'seconds', 'count']);
const CHOICE_KIND_SET: ReadonlySet<string> = new Set<Choice['kind']>(['count', 'seconds', 'amount']);

const PLAN_KEYS: ReadonlySet<string> = new Set(['rule', 'pet', 'capacity']);
const PRIVATE_RULE_KEYS: ReadonlySet<string> = new Set(['mode']);
const COMMON_RULE_KEYS: ReadonlySet<string> = new Set(['mode', 'theme', 'target']);
const CHALLENGE_RULE_KEYS: ReadonlySet<string> = new Set(['mode', 'theme', 'length', 'unit', 'target']);
const PROGRESS_KEYS: ReadonlySet<string> = new Set(['revision', 'days', 'percentages']);
const DAY_VALUE_KEYS: ReadonlySet<string> = new Set(['date', 'value']);
const PERCENTAGE_KEYS: ReadonlySet<string> = new Set(['monday', 'value']);

export const DEFAULT_MAX_CAPACITY = 8;
export const MIN_CAPACITY = 2;
export const MIN_CHALLENGE_MINUTES = 10;
export const MAX_CHALLENGE_MINUTES = 10_000;
export const MIN_CHALLENGE_SECONDS = MIN_CHALLENGE_MINUTES * 60;
export const MAX_CHALLENGE_SECONDS = MAX_CHALLENGE_MINUTES * 60;
export const MIN_CHALLENGE_COUNT = 1;
export const MAX_CHALLENGE_COUNT = 1_000;
export const MAX_DAILY_SECONDS = 86_400;
export const MAX_DAILY_COUNT = 10_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      return false;
    }
  }
  return true;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function parseDateParts(date: string): { year: number; month: number; day: number } | null {
  if (typeof date !== 'string') {
    return null;
  }
  const match = DATE_RE.exec(date);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function beijingHourMs(date: string, hour: number): number {
  const parts = parseDateParts(date);
  if (!parts) {
    throw new RangeError(tRule('invalidDate', { date: String(date) }));
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, hour - 8, 0, 0, 0);
}

/** 校验 YYYY-MM-DD 是否为真实存在的公历日期。 */
export function isValidDate(date: unknown): date is string {
  return typeof date === 'string' && parseDateParts(date) !== null;
}

/** 预设代称白名单校验。 */
export function isValidAlias(alias: unknown): alias is Alias {
  return typeof alias === 'string' && ALIAS_SET.has(alias);
}

/** 预设主题白名单校验。 */
export function isValidTheme(theme: unknown): theme is Theme {
  return typeof theme === 'string' && THEME_SET.has(theme);
}

/** 预设宠物类型白名单校验。 */
export function isValidPet(pet: unknown): pet is Pet {
  return typeof pet === 'string' && PET_SET.has(pet);
}

/** 毫秒时间戳转北京自然日 YYYY-MM-DD（不依赖运行环境本地时区）。 */
export function beijingDate(now: number): string {
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    throw new RangeError(tRule('invalidTimestamp'));
  }
  const shifted = new Date(now + BEIJING_OFFSET_MS);
  return `${pad4(shifted.getUTCFullYear())}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** 日期按天偏移，返回 YYYY-MM-DD。 */
export function shiftDay(date: string, offset: number): string {
  const parts = parseDateParts(date);
  if (!parts) {
    throw new RangeError(tRule('invalidDate', { date: String(date) }));
  }
  if (typeof offset !== 'number' || !Number.isInteger(offset)) {
    throw new RangeError(tRule('invalidDayOffset'));
  }
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset));
  return `${pad4(shifted.getUTCFullYear())}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** 返回该日期所在自然周的周一（支持跨月、跨年、闰年）。 */
export function mondayOf(date: string): string {
  const parts = parseDateParts(date);
  if (!parts) {
    throw new RangeError(tRule('invalidDate', { date: String(date) }));
  }
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  const offset = weekday === 0 ? -6 : 1 - weekday;
  return shiftDay(date, offset);
}

/** 全员确认开局后的首日（北京自然日）：挑战为次日，周约定为当日。 */
export function startDate(rule: Rule, now: number): string {
  if (!isPlainObject(rule) || typeof rule.mode !== 'string') {
    throw new RangeError(tRule('invalidRule'));
  }
  const today = beijingDate(now);
  if (rule.mode === 'challenge') {
    return shiftDay(today, 1);
  }
  if (rule.mode === 'private' || rule.mode === 'common') {
    return today;
  }
  throw new RangeError(tRule('invalidMode'));
}

/** 挑战末日（含首尾共 length 天）；非挑战返回 undefined。 */
export function endDate(rule: Rule, start: string): string | undefined {
  if (!isPlainObject(rule) || rule.mode !== 'challenge') {
    return undefined;
  }
  if (!isValidDate(start) || !CHALLENGE_LENGTH_SET.has(rule.length)) {
    return undefined;
  }
  return shiftDay(start, rule.length - 1);
}

/**
 * 判断某规则在给定时刻所处阶段：
 * - 周约定无强制结束日，始终为 active；
 * - 挑战：末日次日 04:00（不含）前为 active，之后 48 小时内（左闭右开）为 settling，封存后为 ended。
 */
export function phaseAt(rule: Rule, start: string, now: number): 'active' | 'settling' | 'ended' {
  if (!isPlainObject(rule) || typeof now !== 'number' || !Number.isFinite(now)) {
    return 'ended';
  }
  if (rule.mode === 'private' || rule.mode === 'common') {
    return 'active';
  }
  if (rule.mode !== 'challenge') {
    return 'ended';
  }
  const end = endDate(rule, start);
  if (!end) {
    return 'ended';
  }
  const activeEndMs = beijingHourMs(shiftDay(end, 1), 4);
  const sealMs = activeEndMs + GRACE_HOURS_MS;
  if (now < activeEndMs) {
    return 'active';
  }
  if (now < sealMs) {
    return 'settling';
  }
  return 'ended';
}

/**
 * 判断某归属日期在给定时刻是否可写入/补记/更正（左闭右开）：
 * - 日期与开局首日均须合法，且 date >= start；
 * - 未来日期不可写（date <= beijingDate(now)）；
 * - 挑战：date <= endDate，且 now < 末日次日 04:00 + 48h；
 * - 周约定：now < 该周周日次日（下周一）04:00 + 48h。
 */
export function canSubmit(rule: Rule, start: string, date: string, now: number): boolean {
  if (
    !isPlainObject(rule) ||
    !isValidDate(start) ||
    !isValidDate(date) ||
    typeof now !== 'number' ||
    !Number.isFinite(now)
  ) {
    return false;
  }
  if (date < start) {
    return false;
  }
  const today = beijingDate(now);
  if (date > today) {
    return false;
  }
  if (rule.mode === 'challenge') {
    const end = endDate(rule, start);
    if (!end || date > end) {
      return false;
    }
    const sealMs = beijingHourMs(shiftDay(end, 1), 4) + GRACE_HOURS_MS;
    return now < sealMs;
  }
  if (rule.mode === 'private' || rule.mode === 'common') {
    const nextMonday = shiftDay(mondayOf(date), 7);
    const sealMs = beijingHourMs(nextMonday, 4) + GRACE_HOURS_MS;
    return now < sealMs;
  }
  return false;
}

/** 校验规则对象本身（防异常运行时输入与额外字段）。 */
export function validateRule(rule: Rule): string | null {
  if (!isPlainObject(rule)) {
    return tRule('invalidRuleFormat');
  }
  const mode = rule.mode;
  if (mode === 'private') {
    if (!hasOnlyAllowedKeys(rule, PRIVATE_RULE_KEYS)) {
      return tRule('privateExtraFields');
    }
    return null;
  }
  if (mode === 'common') {
    if (!hasOnlyAllowedKeys(rule, COMMON_RULE_KEYS)) {
      return tRule('commonExtraFields');
    }
    if (!isValidTheme(rule.theme)) {
      return tRule('invalidTheme');
    }
    if (typeof rule.target !== 'number' || !Number.isInteger(rule.target) || rule.target < 1 || rule.target > 7) {
      return tRule('commonTargetRange');
    }
    return null;
  }
  if (mode === 'challenge') {
    if (!hasOnlyAllowedKeys(rule, CHALLENGE_RULE_KEYS)) {
      return tRule('challengeExtraFields');
    }
    if (!isValidTheme(rule.theme)) {
      return tRule('invalidTheme');
    }
    if (typeof rule.length !== 'number' || !CHALLENGE_LENGTH_SET.has(rule.length)) {
      return tRule('challengeLengthInvalid');
    }
    if (typeof rule.unit !== 'string' || !CHALLENGE_UNIT_SET.has(rule.unit)) {
      return tRule('challengeUnitInvalid');
    }
    if (typeof rule.target !== 'number' || !Number.isInteger(rule.target)) {
      return tRule('challengeTargetInteger');
    }
    if (rule.unit === 'days') {
      if (rule.target < 1 || rule.target > rule.length) {
        return tRule('challengeDaysRange', { length: rule.length });
      }
      return null;
    }
    if (rule.unit === 'seconds') {
      if (rule.target < MIN_CHALLENGE_SECONDS || rule.target > MAX_CHALLENGE_SECONDS) {
        return tRule('challengeMinutesRange', { min: MIN_CHALLENGE_MINUTES, max: MAX_CHALLENGE_MINUTES });
      }
      return null;
    }
    if (rule.target < MIN_CHALLENGE_COUNT || rule.target > MAX_CHALLENGE_COUNT) {
      return tRule('challengeCountRange', { min: MIN_CHALLENGE_COUNT, max: MAX_CHALLENGE_COUNT });
    }
    return null;
  }
  return tRule('invalidMode');
}

/**
 * 校验建队方案（防异常运行时输入和额外字段，预设白名单）。
 * 合法返回 null，非法返回可展示错误。
 */
export function validatePlan(plan: Plan, maxCapacity: number = DEFAULT_MAX_CAPACITY): string | null {
  if (typeof maxCapacity !== 'number' || !Number.isInteger(maxCapacity) || maxCapacity < MIN_CAPACITY) {
    return tRule('maxCapacityInvalid');
  }
  if (!isPlainObject(plan)) {
    return tRule('invalidPlanFormat');
  }
  if (!hasOnlyAllowedKeys(plan, PLAN_KEYS)) {
    return tRule('planExtraFields');
  }
  if (!isValidPet(plan.pet)) {
    return tRule('invalidPet');
  }
  if (
    typeof plan.capacity !== 'number' ||
    !Number.isInteger(plan.capacity) ||
    plan.capacity < MIN_CAPACITY ||
    plan.capacity > maxCapacity
  ) {
    return tRule('capacityRange', { min: MIN_CAPACITY, max: maxCapacity });
  }
  return validateRule(plan.rule as Rule);
}

/** 成长阶段名称：0-2 到家，3-9 认得你们，10-29 小跟班，30-89 好搭档，90+ 老朋友。 */
export function stageOf(footprints: number): string {
  const safe =
    typeof footprints === 'number' && Number.isFinite(footprints) && footprints > 0 ? Math.floor(footprints) : 0;
  if (safe >= 90) {
    return translate('stages.4', { ns: 'dazi' });
  }
  if (safe >= 30) {
    return translate('stages.3', { ns: 'dazi' });
  }
  if (safe >= 10) {
    return translate('stages.2', { ns: 'dazi' });
  }
  if (safe >= 3) {
    return translate('stages.1', { ns: 'dazi' });
  }
  return translate('stages.0', { ns: 'dazi' });
}

/** 各自坚持百分比：四舍五入取整数，限制在 0..100。 */
export function percent(days: number, target: number): number {
  if (
    typeof days !== 'number' ||
    typeof target !== 'number' ||
    !Number.isFinite(days) ||
    !Number.isFinite(target) ||
    target <= 0 ||
    days <= 0
  ) {
    return 0;
  }
  const raw = Math.round((days / target) * 100);
  if (raw >= 100) {
    return 100;
  }
  if (raw <= 0) {
    return 0;
  }
  return raw;
}

/** 判断个人项目计量类型是否与小队规则兼容。 */
export function compatible(rule: Rule, kind: Choice['kind']): boolean {
  if (!isPlainObject(rule) || typeof kind !== 'string' || !CHOICE_KIND_SET.has(kind)) {
    return false;
  }
  if (rule.mode === 'private' || rule.mode === 'common') {
    return true;
  }
  if (rule.mode === 'challenge') {
    if (rule.unit === 'days') {
      return true;
    }
    if (rule.unit === 'seconds') {
      return kind === 'seconds';
    }
    if (rule.unit === 'count') {
      return kind === 'count';
    }
  }
  return false;
}

/** 校验待绑定的本机项目（拦截空项目、健康关联/不可用项目与单位不兼容）。 */
export function validateChoice(rule: Rule, choice: Choice | null | undefined): string | null {
  if (!isPlainObject(choice) || typeof choice.id !== 'string' || choice.id.trim().length === 0) {
    return tRule('selectProjectFirst');
  }
  if (typeof choice.unavailable === 'string' && choice.unavailable.trim().length > 0) {
    return choice.unavailable;
  }
  if (!compatible(rule, choice.kind)) {
    return tRule('choiceIncompatible');
  }
  return null;
}

function isValidDayValueForRule(rule: Rule, day: DayValue): boolean {
  if (!isPlainObject(day) || !hasOnlyAllowedKeys(day, DAY_VALUE_KEYS)) {
    return false;
  }
  if (!isValidDate(day.date) || typeof day.value !== 'number' || !Number.isInteger(day.value)) {
    return false;
  }
  if (rule.mode === 'private' || rule.mode === 'common' || (rule.mode === 'challenge' && rule.unit === 'days')) {
    return day.value === 0 || day.value === 1;
  }
  if (rule.mode === 'challenge' && rule.unit === 'seconds') {
    return day.value >= 0 && day.value <= MAX_DAILY_SECONDS;
  }
  if (rule.mode === 'challenge' && rule.unit === 'count') {
    return day.value >= 0 && day.value <= MAX_DAILY_COUNT;
  }
  return false;
}

/** 校验同步进度载荷（防额外字段、空 days、非安全正整数 revision、越窗日期、非法值、private 周百分比对齐）。 */
export function validateProgress(rule: Rule, start: string, progress: Progress, now: number): string | null {
  const ruleError = validateRule(rule);
  if (ruleError) {
    return ruleError;
  }
  if (!isValidDate(start)) {
    return tRule('invalidStartDate');
  }
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    return tRule('invalidNow');
  }
  if (!isPlainObject(progress) || !hasOnlyAllowedKeys(progress, PROGRESS_KEYS)) {
    return tRule('invalidProgressFormat');
  }
  if (typeof progress.revision !== 'number' || !Number.isSafeInteger(progress.revision) || progress.revision < 1) {
    return tRule('invalidRevision');
  }
  if (!Array.isArray(progress.days) || progress.days.length === 0) {
    return tRule('emptyDays');
  }
  const seenDates = new Set<string>();
  const dayMondays = new Set<string>();
  for (const item of progress.days) {
    if (!isValidDayValueForRule(rule, item)) {
      return tRule('invalidDayValue');
    }
    if (seenDates.has(item.date)) {
      return tRule('duplicateDate');
    }
    seenDates.add(item.date);
    if (!canSubmit(rule, start, item.date, now)) {
      return tRule('dateOutOfWindow');
    }
    dayMondays.add(mondayOf(item.date));
  }
  if (rule.mode === 'private') {
    if (!Array.isArray(progress.percentages) || progress.percentages.length === 0) {
      return tRule('privatePercentagesRequired');
    }
    const currentWeekMonday = mondayOf(beijingDate(now));
    const seenMondays = new Set<string>();
    for (const entry of progress.percentages) {
      if (!isPlainObject(entry) || !hasOnlyAllowedKeys(entry, PERCENTAGE_KEYS)) {
        return tRule('invalidPercentageEntry');
      }
      if (!isValidDate(entry.monday) || mondayOf(entry.monday) !== entry.monday) {
        return tRule('invalidPercentageMonday');
      }
      if (seenMondays.has(entry.monday)) {
        return tRule('duplicatePercentageMonday');
      }
      if (typeof entry.value !== 'number' || !Number.isInteger(entry.value) || entry.value < 0 || entry.value > 100) {
        return tRule('percentageRange');
      }
      if (entry.monday > currentWeekMonday) {
        return tRule('futurePercentageWeek');
      }
      const nextMonday = shiftDay(entry.monday, 7);
      const sealMs = beijingHourMs(nextMonday, 4) + GRACE_HOURS_MS;
      if (now >= sealMs) {
        return tRule('sealedPercentageWeek');
      }
      if (!dayMondays.has(entry.monday)) {
        return tRule('extraPercentageWeek');
      }
      seenMondays.add(entry.monday);
    }
    if (seenMondays.size !== dayMondays.size) {
      return tRule('missingPercentageWeek');
    }
  } else if (progress.percentages !== undefined) {
    return tRule('percentagesNotAllowed');
  }
  return null;
}

export type RoundOutcome =
  | {
      kind: 'weekly_private';
      memberPercents: { id: string; value: number }[];
    }
  | {
      kind: 'weekly_common';
      target: number;
      members: { id: string; days: number; reached: boolean }[];
    }
  | {
      kind: 'challenge_days';
      target: number;
      endedEarlyByMemberChange: boolean;
      allReached: boolean;
      members: { id: string; days: number; reached: boolean }[];
    }
  | {
      kind: 'challenge_team';
      unit: 'seconds' | 'count';
      target: number;
      endedEarlyByMemberChange: boolean;
      total: number;
      reached: boolean;
      progressPercent: number;
    };

/** 按模式汇总有效成员成绩与达标判定（不计算小队平均，挑战成员变动提前收尾不宣布全员成功）。 */
export function evaluateRoundOutcome(
  rule: Rule,
  members: readonly Pick<Person, 'id' | 'value'>[],
  memberChanged: boolean = false,
): RoundOutcome {
  if (rule.mode === 'private') {
    return {
      kind: 'weekly_private',
      memberPercents: members.map((m) => ({
        id: m.id,
        value:
          typeof m.value === 'number' && Number.isFinite(m.value) ? Math.min(100, Math.max(0, Math.round(m.value))) : 0,
      })),
    };
  }
  if (rule.mode === 'common') {
    return {
      kind: 'weekly_common',
      target: rule.target,
      members: members.map((m) => {
        const raw = typeof m.value === 'number' && Number.isFinite(m.value) && m.value > 0 ? Math.floor(m.value) : 0;
        const days = Math.min(raw, rule.target);
        return { id: m.id, days, reached: raw >= rule.target };
      }),
    };
  }
  if (rule.unit === 'days') {
    const memberResults = members.map((m) => {
      const days = typeof m.value === 'number' && Number.isFinite(m.value) && m.value > 0 ? Math.floor(m.value) : 0;
      return { id: m.id, days, reached: days >= rule.target };
    });
    const allReached = !memberChanged && memberResults.length >= 2 && memberResults.every((m) => m.reached);
    return {
      kind: 'challenge_days',
      target: rule.target,
      endedEarlyByMemberChange: memberChanged,
      allReached,
      members: memberResults,
    };
  }
  const total = members.reduce((sum, m) => {
    const val = typeof m.value === 'number' && Number.isFinite(m.value) && m.value > 0 ? Math.floor(m.value) : 0;
    return sum + val;
  }, 0);
  const reached = !memberChanged && total >= rule.target;
  return {
    kind: 'challenge_team',
    unit: rule.unit,
    target: rule.target,
    endedEarlyByMemberChange: memberChanged,
    total,
    reached,
    progressPercent: percent(total, rule.target),
  };
}
