/**
 * 搭子小窝 V2 本机投影与校验：
 * - 枚举现有个人项目（禁用健康关联、暂停、毕业、名称/单位非法项目），在本机预览可带 detail
 * - 统一归一化计数、计量（含精度）、计时（秒转分钟）、周期进度（weeklyDays/weeklyTimes/monthlyDays/monthlyTimes）
 * - 未真实达标时不四舍五入为 100%（最多 99%）
 * - 严格按 visibility（private / percent / detail）剥离未授权字段，避免改名静默公开
 */
import type { StoredNestBinding } from '@/data/dazi/nestRepo';
import type { NestChoice, ProjectKind, SharedProjectTemplate, Snapshot, Visibility } from '@/domain/dazi/nest';
import { formatValue } from '@/domain/quantity';
import { periodContaining, periodProgressFor, periodTypeOf, ruleForPeriod, ruleOn } from '@/domain/rule';
import type { FrequencyRule, LocalDate, ProjectEntity, WeekStart } from '@/domain/types';
import { translate } from '@/i18n/core';
import type { ProjectDraft } from '@/services/projectService';

const t = (key: string, opts?: Record<string, unknown>) =>
  translate(`service.nestProjection.${key}`, { ns: 'dazi', ...opts });

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
export const MAX_TEAM_NAME_LEN = 12;
export const MAX_PET_NAME_LEN = 8;
export const MAX_PROJECT_NAME_LEN = 60;
export const MAX_UNIT_LEN = 20;
const MAX_DETAIL_NUMBER = 1_000_000_000;

export function validateBoundedText(
  raw: unknown,
  maxLen: number,
  label: string,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || CONTROL_CHAR_RE.test(raw)) {
    return { ok: false, error: t('invalidFormat', { label }) };
  }
  const trimmed = raw.trim();
  const len = [...trimmed].length;
  if (len < 1 || len > maxLen) {
    return { ok: false, error: t('lengthRange', { label, max: maxLen }) };
  }
  return { ok: true, value: trimmed };
}

export function extractProjectTemplate(project: ProjectEntity, today: LocalDate): SharedProjectTemplate | null {
  const nameRes = validateBoundedText(project.name, MAX_PROJECT_NAME_LEN, t('labelProjectName'));
  if (!nameRes.ok) return null;
  const effectiveDate = today < project.startDate ? project.startDate : today;
  const rule = ruleOn(project.ruleVersions, effectiveDate);
  const unitRes = validateProjectUnit(project, rule);
  if (!unitRes.ok) return null;
  const clonedRule: FrequencyRule = {
    ...rule,
    ...(rule.measure ? { measure: { ...rule.measure } } : {}),
    ...('weekdays' in rule && rule.weekdays ? { weekdays: [...rule.weekdays] } : {}),
    ...('dates' in rule && rule.dates ? { dates: [...rule.dates] } : {}),
  } as FrequencyRule;
  const presets = project.options?.presets?.filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
  return {
    name: nameRes.value,
    iconId: project.iconId,
    colorId: project.colorId,
    unit: project.unit.trim() || unitRes.unit,
    rule: clonedRule,
    ...(project.options?.slot && project.options.slot !== 'any' ? { slot: project.options.slot } : {}),
    ...(presets && presets.length > 0 ? { presets: presets.slice(0, 8) } : {}),
  };
}

export function templateToProjectDraft(template: SharedProjectTemplate, today: LocalDate): ProjectDraft {
  return {
    name: template.name.trim(),
    iconId: template.iconId,
    colorId: template.colorId,
    motto: '',
    unit: template.unit,
    noteEnabled: false,
    rule: template.rule,
    startDate: today,
    endDate: null,
    durationPreset: null,
    reminders: [],
    remindSkipDone: false,
    remindSkipPeriodMet: false,
    ...(template.slot || template.presets
      ? {
          options: {
            ...(template.slot ? { slot: template.slot } : {}),
            ...(template.presets ? { presets: [...template.presets] } : {}),
          },
        }
      : {}),
  };
}

export function projectKindOf(project: ProjectEntity, today: LocalDate): ProjectKind {
  const effectiveDate = today < project.startDate ? project.startDate : today;
  const rule = ruleOn(project.ruleVersions, effectiveDate);
  if (rule.measure?.mode === 'duration') return 'seconds';
  if (rule.measure?.mode === 'amount') return 'amount';
  return 'count';
}

export function validateProjectUnit(
  project: ProjectEntity,
  rule: FrequencyRule,
): { ok: true; unit: string } | { ok: false; error: string } {
  if (typeof project.unit !== 'string' || CONTROL_CHAR_RE.test(project.unit)) {
    return { ok: false, error: t('invalidUnitFormat') };
  }
  const trimmed = project.unit.trim();
  if (rule.measure?.mode === 'amount') {
    if (!trimmed) {
      return { ok: false, error: t('amountUnitRequired') };
    }
    if ([...trimmed].length > MAX_UNIT_LEN) {
      return { ok: false, error: t('unitLengthRange', { max: MAX_UNIT_LEN }) };
    }
    return { ok: true, unit: trimmed };
  }
  const unit =
    trimmed || translate(rule.measure?.mode === 'duration' ? 'units.minutes' : 'units.times', { ns: 'dazi' });
  if ([...unit].length > MAX_UNIT_LEN) {
    return { ok: false, error: t('unitLengthRange', { max: MAX_UNIT_LEN }) };
  }
  return { ok: true, unit };
}

export function computeSafePercent(achieved: number, target: number): number {
  if (!Number.isFinite(achieved) || !Number.isFinite(target) || achieved <= 0 || target <= 0) {
    return 0;
  }
  if (achieved >= target) {
    return 100;
  }
  const rounded = Math.round((achieved / target) * 100);
  if (rounded <= 0) return 0;
  return Math.min(99, rounded);
}

export function computeProjectSnapshot(params: {
  project: ProjectEntity;
  date: LocalDate;
  weekStart: WeekStart;
  dailyCounts: ReadonlyMap<LocalDate, number>;
}): { ok: true; kind: ProjectKind; name: string; unit: string; snapshot: Snapshot } | { ok: false; error: string } {
  const { project, date, weekStart, dailyCounts } = params;
  const nameRes = validateBoundedText(project.name, MAX_PROJECT_NAME_LEN, t('labelProjectName'));
  if (!nameRes.ok) return nameRes;

  const effectiveDate = date < project.startDate ? project.startDate : date;
  const rule = ruleOn(project.ruleVersions, effectiveDate);
  const kind = projectKindOf(project, date);

  const unitRes = validateProjectUnit(project, rule);
  if (!unitRes.ok) return unitRes;

  const safeCounts = new Map<LocalDate, number>();
  for (const [d, v] of dailyCounts) {
    if (d <= date && typeof v === 'number' && Number.isFinite(v) && v > 0) {
      safeCounts.set(d, v);
    }
  }

  const pType = periodTypeOf(rule);
  let achievedRaw = 0;
  let targetRaw = 0;
  let detailUnit = unitRes.unit;
  let measureForFormat = rule.measure;

  if (pType === 'day') {
    achievedRaw = safeCounts.get(date) ?? 0;
    targetRaw = (rule as { timesPerDay: number }).timesPerDay;
  } else {
    const period = periodContaining(pType, date, { weekStart });
    const periodRule = ruleForPeriod(project, period);
    const periodProg = periodProgressFor(project, periodRule, period, safeCounts);
    measureForFormat = periodProg.unit === 'days' ? undefined : periodRule.measure;
    if (periodProg.target <= 0) {
      achievedRaw = 0;
      targetRaw =
        'days' in periodRule ? periodRule.days : 'times' in periodRule ? periodRule.times : periodRule.timesPerDay;
    } else {
      achievedRaw = periodProg.achieved;
      targetRaw = periodProg.target;
    }
    detailUnit = periodProg.unit === 'days' ? translate('units.days', { ns: 'dazi' }) : unitRes.unit;
  }

  const percent = computeSafePercent(achievedRaw, targetRaw);
  const rawDisplayValue = measureForFormat ? Number(formatValue(achievedRaw, measureForFormat)) : achievedRaw;
  const rawDisplayTarget = measureForFormat ? Number(formatValue(targetRaw, measureForFormat)) : targetRaw;

  if (
    !Number.isFinite(rawDisplayTarget) ||
    rawDisplayTarget <= 0 ||
    rawDisplayTarget > MAX_DETAIL_NUMBER ||
    !Number.isFinite(rawDisplayValue)
  ) {
    return { ok: false, error: t('targetOutOfRange') };
  }

  const value = Math.min(MAX_DETAIL_NUMBER, Math.max(0, rawDisplayValue));
  return {
    ok: true,
    kind,
    name: nameRes.value,
    unit: unitRes.unit,
    snapshot: {
      date,
      percent,
      detail: {
        value,
        target: rawDisplayTarget,
        unit: detailUnit,
      },
    },
  };
}

export function stripSnapshotForVisibility(snapshot: Snapshot, visibility: Visibility): Snapshot {
  if (visibility === 'detail' && snapshot.detail) {
    return {
      date: snapshot.date,
      percent: snapshot.percent,
      detail: { ...snapshot.detail },
    };
  }
  return {
    date: snapshot.date,
    percent: snapshot.percent,
  };
}

export function isSameSnapshot(a: Snapshot | null, b: Snapshot | null): boolean {
  if (!a || !b) return a === b;
  if (a.date !== b.date || a.percent !== b.percent) return false;
  if (!a.detail && !b.detail) return true;
  if (!a.detail || !b.detail) return false;
  return a.detail.value === b.detail.value && a.detail.target === b.detail.target && a.detail.unit === b.detail.unit;
}

export function listNestChoices(params: {
  entities: readonly ProjectEntity[];
  healthProjectId: string | undefined;
  today: LocalDate;
  weekStart: WeekStart;
  readDailyCounts: (project: ProjectEntity, date: LocalDate, weekStart: WeekStart) => ReadonlyMap<LocalDate, number>;
}): NestChoice[] {
  const { entities, healthProjectId, today, weekStart, readDailyCounts } = params;
  return entities.map((project) => {
    const kind = projectKindOf(project, today);
    const effectiveDate = today < project.startDate ? project.startDate : today;
    const rule = ruleOn(project.ruleVersions, effectiveDate);
    const nameRes = validateBoundedText(project.name, MAX_PROJECT_NAME_LEN, t('labelProjectName'));
    const unitRes = validateProjectUnit(project, rule);

    let unavailable: string | undefined;
    if (healthProjectId === project.id) {
      unavailable = t('unavailableHealth');
    } else if (project.status === 'paused') {
      unavailable = t('unavailablePaused');
    } else if (project.status === 'graduated') {
      unavailable = t('unavailableGraduated');
    } else if (!nameRes.ok) {
      unavailable = nameRes.error;
    } else if (!unitRes.ok) {
      unavailable = unitRes.error;
    }

    if (unavailable) {
      return {
        id: project.id,
        name: project.name,
        kind,
        unavailable,
      };
    }

    let progress: Snapshot | undefined;
    try {
      const counts = readDailyCounts(project, today, weekStart);
      const computed = computeProjectSnapshot({ project, date: today, weekStart, dailyCounts: counts });
      if (computed.ok) {
        progress = computed.snapshot;
      } else {
        unavailable = computed.error;
      }
    } catch {
      progress = undefined;
    }

    const period = periodTypeOf(rule);
    const template = !unavailable ? (extractProjectTemplate(project, today) ?? undefined) : undefined;
    return {
      startDate: project.startDate,
      periodType: period,
      weekStart: period === 'week' ? weekStart : undefined,
      precision: rule.measure?.precision ?? 0,
      periodEnd: period === 'day' ? today : periodContaining(period, today, { weekStart }).end,
      id: project.id,
      iconId: project.iconId,
      name: nameRes.ok ? nameRes.value : project.name,
      kind,
      ...(template ? { template } : {}),
      ...(unavailable ? { unavailable } : {}),
      ...(progress && !unavailable ? { progress } : {}),
    };
  });
}

export function isBoundProjectStillValid(params: {
  binding: StoredNestBinding;
  project: ProjectEntity | null;
  healthProjectId: string | undefined;
  today: LocalDate;
}): { valid: true } | { valid: false; reason: string } {
  const { binding, project, healthProjectId, today } = params;
  if (!project) {
    return { valid: false, reason: t('boundDeleted') };
  }
  if (healthProjectId === binding.projectId) {
    return {
      valid: false,
      reason: t('boundHealth'),
    };
  }
  if (project.status === 'graduated') {
    return { valid: false, reason: t('boundGraduated') };
  }
  if (project.status === 'paused') {
    return { valid: false, reason: t('boundPaused') };
  }
  const kind = projectKindOf(project, today);
  if (binding.visibility !== 'private' && binding.sharedKind && binding.sharedKind !== kind) {
    return { valid: false, reason: t('boundKindIncompatible') };
  }
  const effectiveDate = today < project.startDate ? project.startDate : today;
  const rule = ruleOn(project.ruleVersions, effectiveDate);
  const unitRes = validateProjectUnit(project, rule);
  if (!unitRes.ok) {
    return { valid: false, reason: unitRes.error };
  }
  return { valid: true };
}
