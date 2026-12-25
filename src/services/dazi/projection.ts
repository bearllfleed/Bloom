/**
 * 搭子本机投影与项目校验：
 * - 个人项目枚举（禁用健康关联项目、未激活项目、已绑定其他活动小队的项目）
 * - 仅将本轮收到开局快照并建立基线之后的真实新增 checkin / focus 投影为最小 Progress
 * - 严格禁止回填旧记录/编辑旧记录、禁止在 private 模式泄漏目标天数或项目名称
 */
import { openWindowBounds, queryDaziOpenCheckins, type DaziProjectedRecord } from '@/data/dazi/projectionQuery';
import { projectRepo } from '@/data/repositories/projectRepo';
import type { StoredBinding } from '@/data/dazi/repo';
import type { Choice, LocalTeam, Progress, Rule, Team } from '@/domain/dazi/contract';
import { beijingDate, canSubmit, compatible, mondayOf, percent, shiftDay } from '@/domain/dazi/rules';
import { ruleOn } from '@/domain/rule';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { translate } from '@/i18n/core';
import { waterBinding } from '@/services/healthWaterService';

const t = (key: string) => translate(`service.projection.${key}`, { ns: 'dazi' });

export function projectKindOf(project: ProjectEntity, today: LocalDate): Choice['kind'] {
  const rule = ruleOn(project.ruleVersions, today < project.startDate ? project.startDate : today);
  if (rule.measure?.mode === 'duration') return 'seconds';
  if (rule.measure?.mode === 'amount') return 'amount';
  return 'count';
}

export function listProjectChoices(
  localTeams: Record<string, LocalTeam>,
  teams: readonly Team[],
  today: LocalDate,
): Choice[] {
  let entities: ProjectEntity[];
  let healthProjectId: string | undefined;
  try {
    entities = projectRepo.listEntities();
    healthProjectId = waterBinding()?.projectId;
  } catch {
    return [];
  }

  const activeBoundProjects = new Set<string>();
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  for (const [teamId, local] of Object.entries(localTeams)) {
    if (local.stopped || !local.binding?.projectId) continue;
    const team = teamMap.get(teamId);
    if (team && team.phase !== 'ended') {
      activeBoundProjects.add(local.binding.projectId);
    }
  }

  return entities.map((project) => {
    const kind = projectKindOf(project, today);
    let unavailable: string | undefined;
    if (healthProjectId === project.id) {
      unavailable = t('unavailableHealth');
    } else if (project.status === 'paused') {
      unavailable = t('unavailablePaused');
    } else if (project.status === 'graduated') {
      unavailable = t('unavailableGraduated');
    } else if (activeBoundProjects.has(project.id)) {
      unavailable = t('unavailableOtherTeam');
    }
    return {
      id: project.id,
      name: project.name,
      kind,
      ...(unavailable ? { unavailable } : {}),
    };
  });
}

export function validateProjectBinding(params: {
  team: Team;
  projectId: string;
  weeklyDays?: number;
  today: LocalDate;
  localTeams: Record<string, LocalTeam>;
  teams: readonly Team[];
}): { ok: true; kind: Choice['kind']; weeklyDays?: number } | { ok: false; error: string } {
  const { team, projectId, weeklyDays, today, localTeams, teams } = params;
  if (!projectId) return { ok: false, error: t('selectProject') };

  const project = projectRepo.getEntity(projectId);
  if (!project) return { ok: false, error: t('projectNotFound') };
  if (project.status === 'paused') return { ok: false, error: t('pausedCannotShare') };
  if (project.status === 'graduated') return { ok: false, error: t('graduatedCannotShare') };
  if (waterBinding()?.projectId === projectId) {
    return { ok: false, error: t('healthCannotShare') };
  }

  const kind = projectKindOf(project, today);
  if (!compatible(team.rule, kind)) {
    return { ok: false, error: t('kindIncompatible') };
  }

  const teamMap = new Map(teams.map((t) => [t.id, t]));
  for (const [otherTeamId, local] of Object.entries(localTeams)) {
    if (otherTeamId === team.id || local.stopped || local.binding?.projectId !== projectId) continue;
    const other = teamMap.get(otherTeamId);
    if (other && other.phase !== 'ended') {
      return { ok: false, error: t('multipleTeamsConflict') };
    }
  }

  if (team.rule.mode === 'private') {
    if (weeklyDays === undefined || !Number.isInteger(weeklyDays) || weeklyDays < 1 || weeklyDays > 7) {
      return { ok: false, error: t('weeklyDaysRange') };
    }
    return { ok: true, kind, weeklyDays };
  }

  return { ok: true, kind };
}

export function isBoundProjectStillValid(
  binding: StoredBinding,
  rule: Rule,
  today: LocalDate,
): { valid: true } | { valid: false; reason: string; permanent: boolean } {
  const project = projectRepo.getEntity(binding.projectId);
  if (!project) {
    return { valid: false, reason: t('boundDeleted'), permanent: true };
  }
  if (waterBinding()?.projectId === binding.projectId) {
    return {
      valid: false,
      reason: t('boundHealth'),
      permanent: true,
    };
  }
  if (project.status === 'graduated') {
    return { valid: false, reason: t('boundGraduated'), permanent: true };
  }
  const kind = projectKindOf(project, today);
  if (!compatible(rule, kind)) {
    return { valid: false, reason: t('boundKindIncompatible'), permanent: true };
  }
  if (project.status === 'paused') {
    return { valid: false, reason: t('boundPaused'), permanent: true };
  }
  return { valid: true };
}

export interface ComputedProjection {
  progressPayload: Omit<Progress, 'revision'>;
  nextConfirmedDays: Record<string, number>;
  nextConfirmedPercentages: Record<string, number>;
}

function isPositiveInteger(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function maxDateStr(a: string, b: string): string {
  return a >= b ? a : b;
}

function minDateStr(a: string, b: string): string {
  return a <= b ? a : b;
}

export function computeTeamProjection(params: {
  binding: StoredBinding;
  rule: Rule;
  excludedIds: ReadonlySet<string>;
  now: number;
  checkins?: readonly DaziProjectedRecord[];
}): ComputedProjection | null {
  const { binding, rule, excludedIds, now } = params;
  if (!binding.baselineEstablished || binding.baselineAt === null || !binding.roundStart || binding.stopped) {
    return null;
  }

  const confirmedDays = binding.confirmedDays;
  const attemptedDays = binding.attemptedDays;
  const roundStart = binding.roundStart;
  const baselineAt = binding.baselineAt;
  const bounds = openWindowBounds(rule, roundStart, now);
  const records =
    params.checkins ??
    queryDaziOpenCheckins({
      projectId: binding.projectId,
      minDate: bounds.minDate,
      maxDate: bounds.maxDate,
      baselineAt,
    });

  const postSums = new Map<string, number>();
  for (const record of records) {
    if (excludedIds.has(record.id)) continue;
    if (record.createdAt < baselineAt) continue;
    if (record.date < roundStart) continue;
    const rawVal = record.valueMinor ?? 1;
    if (!isPositiveInteger(rawVal)) continue;
    if (!canSubmit(rule, roundStart, record.date, now)) continue;
    postSums.set(record.date, (postSums.get(record.date) ?? 0) + rawVal);
  }

  const isBinaryMode = rule.mode !== 'challenge' || rule.unit === 'days';

  const dayValueOf = (date: string): number => {
    const frozen = binding.frozenDays[date] ?? 0;
    const post = postSums.get(date) ?? 0;
    if (isBinaryMode) {
      return frozen > 0 || post > 0 ? 1 : 0;
    }
    return frozen + post;
  };

  const todayBj = beijingDate(now);
  const candidateDates = new Set<string>();
  const scanStart = maxDateStr(roundStart, shiftDay(todayBj, -45));
  const scanEnd = shiftDay(todayBj, 1);
  for (let d = scanStart; d <= scanEnd; d = shiftDay(d, 1)) {
    if (canSubmit(rule, roundStart, d, now)) candidateDates.add(d);
  }
  for (const d of postSums.keys()) {
    if (d >= roundStart && canSubmit(rule, roundStart, d, now)) candidateDates.add(d);
  }
  for (const d of Object.keys(binding.frozenDays)) {
    if (d >= roundStart && canSubmit(rule, roundStart, d, now)) candidateDates.add(d);
  }
  for (const d of Object.keys(confirmedDays)) {
    if (d >= roundStart && canSubmit(rule, roundStart, d, now)) candidateDates.add(d);
  }
  for (const d of Object.keys(attemptedDays)) {
    if (d >= roundStart && canSubmit(rule, roundStart, d, now)) candidateDates.add(d);
  }

  const sortedOpenDates = [...candidateDates].sort();
  const daysToSend: { date: string; value: number }[] = [];
  const nextConfirmedDays: Record<string, number> = { ...confirmedDays };

  for (const date of sortedOpenDates) {
    const value = dayValueOf(date);
    const confirmed = confirmedDays[date] ?? 0;
    const attempted = attemptedDays[date];
    // 对比 confirmed 与 attempted 两者并集：只要和已确认不同，或和已尝试但未收到的回执不同，就必须原子下发当前绝对值
    if (value !== confirmed || (attempted !== undefined && value !== attempted)) {
      daysToSend.push({ date, value });
    }
    if (value > 0) nextConfirmedDays[date] = value;
    else delete nextConfirmedDays[date];
  }

  if (daysToSend.length === 0) {
    return null;
  }

  let percentagesToSend: { monday: string; value: number }[] | undefined;
  const nextConfirmedPercentages: Record<string, number> = { ...binding.confirmedPercentages };

  if (rule.mode === 'private') {
    const weeklyTarget = binding.weeklyDays;
    if (!weeklyTarget || !Number.isInteger(weeklyTarget) || weeklyTarget < 1 || weeklyTarget > 7) {
      return null;
    }
    // percentages 必须与本次 days 所涉及的周一集合完全一致，每个受影响周一个百分比
    const affectedMondays = new Set<string>();
    for (const item of daysToSend) {
      affectedMondays.add(mondayOf(item.date));
    }

    const sortedMondays = [...affectedMondays].sort();
    percentagesToSend = [];
    for (const monday of sortedMondays) {
      const weekEnd = shiftDay(monday, 6);
      const from = maxDateStr(roundStart, monday);
      const to = minDateStr(weekEnd, scanEnd);
      let activeDaysInWeek = 0;
      for (let d = from; d <= to; d = shiftDay(d, 1)) {
        const val = canSubmit(rule, roundStart, d, now) ? dayValueOf(d) : (nextConfirmedDays[d] ?? 0);
        if (val > 0) activeDaysInWeek += 1;
      }
      const pct = Math.max(0, Math.min(100, Math.round(percent(activeDaysInWeek, weeklyTarget))));
      percentagesToSend.push({ monday, value: pct });
      nextConfirmedPercentages[monday] = pct;
    }
  }

  return {
    progressPayload: {
      days: daysToSend,
      ...(rule.mode === 'private' && percentagesToSend ? { percentages: percentagesToSend } : {}),
    },
    nextConfirmedDays,
    nextConfirmedPercentages,
  };
}
