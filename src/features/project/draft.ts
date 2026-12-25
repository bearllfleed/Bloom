/**
 * 创建/编辑表单的草稿：默认值、模板预填、从已有项目带出、是否有改动。
 * 默认值：每天 1 次、今天开始、一直坚持、星星图标、鼠尾草色、随机鼓励语、不记成绩、单位"次"。
 */
import { addDays, diffDays } from '@/domain/date';
import { defaultCountUnit, endDateForPreset, isSameRule, type DurationPreset } from '@/domain/project';
import { ruleOn } from '@/domain/rule';
import type { FrequencyRule, Measurement, ProjectEntity } from '@/domain/types';
import { randomEncouragement } from '@/copy/encouragement';
import type { ProjectTemplate } from '@/copy/templates';
import { translate } from '@/i18n/core';
import type { ProjectDraft, ReminderDraft } from '@/services/projectService';

const REMINDER_DEFAULTS = {
  reminders: [] as ReminderDraft[],
  remindSkipDone: true,
  remindSkipPeriodMet: true,
};

export function defaultDraft(today: string): ProjectDraft {
  return {
    name: '',
    iconId: 'collect/star',
    colorId: 'mint',
    motto: randomEncouragement(),
    unit: defaultCountUnit(2),
    noteEnabled: false,
    rule: { kind: 'daily', timesPerDay: 1 },
    startDate: today,
    endDate: null,
    durationPreset: 'forever',
    ...REMINDER_DEFAULTS,
  };
}

export function applyTemplate(draft: ProjectDraft, template: ProjectTemplate): ProjectDraft {
  return {
    ...draft,
    name: template.name,
    iconId: template.iconId,
    colorId: template.colorId,
    rule: template.rule,
    unit: template.unit,
    motto: template.motto,
    reminders: template.reminderTimes?.map((time) => ({ time, enabled: true })) ?? draft.reminders,
  };
}

function amountDefault({ name, iconId }: ProjectDraft) {
  if (/跑步|慢跑|长跑|長跑|骑行|騎行|run|jog|cycl/i.test(name))
    return { unit: translate('units.km', { ns: 'project' }), target: 3, quick: 1 };
  if (/散步|走路|步行|walk|step/i.test(name) || iconId === 'sport/sneaker')
    return { unit: translate('units.step', { ns: 'project' }), target: 8000, quick: 1000 };
  if (/单词|單字|vocab|word/i.test(name) || iconId === 'study/word-card')
    return { unit: translate('units.word', { ns: 'project' }), target: 20, quick: 5 };
  if (/阅读|閱讀|读书|讀書|看书|看書|read|book/i.test(name) || iconId === 'study/book')
    return { unit: translate('units.page', { ns: 'project' }), target: 20, quick: 5 };
  if (
    /喝水|饮水|飲水|water|hydrat/i.test(name) ||
    iconId === 'health/water-cup' ||
    (!name.trim() && iconId === 'collect/star')
  )
    return { unit: translate('units.ml', { ns: 'project' }), target: 2000, quick: 250 };
  return { unit: defaultCountUnit(2), target: 1, quick: 1 };
}

/** 只在切换记录方式时生成新目标，已有目标直接打开原草稿。 */
export function switchRecordMode(draft: ProjectDraft, mode: 'count' | Measurement['mode']): ProjectDraft {
  const { rule } = draft;
  if ((rule.measure?.mode ?? 'count') === mode) return draft;
  const { unit, target, quick } =
    mode === 'amount'
      ? amountDefault(draft)
      : mode === 'duration'
        ? {
            unit: translate('units.minute', { ns: 'project', count: 30 }),
            target: draft.iconId === 'study/book' ? 1500 : 1800,
            quick: undefined,
          }
        : { unit: defaultCountUnit(2), target: 1, quick: undefined };
  const measure: Measurement | undefined = mode === 'count' ? undefined : { mode, precision: 0, quick };
  const next: FrequencyRule =
    'times' in rule
      ? { ...rule, times: target, measure }
      : rule.kind === 'weekdays'
        ? { ...rule, timesPerDay: target, measure }
        : { kind: 'daily', timesPerDay: target, measure };
  return { ...draft, unit, rule: next, options: { ...draft.options, presets: [] } };
}

export function draftFromProject(project: ProjectEntity, today: string): ProjectDraft {
  const ruleDate = today < project.startDate ? project.startDate : today;
  return {
    name: project.name,
    options: project.options,
    iconId: project.iconId,
    colorId: project.colorId,
    motto: project.motto,
    unit: project.unit,
    noteEnabled: project.noteEnabled,
    rule: project.ruleVersions.at(-1)?.rule ?? ruleOn(project.ruleVersions, ruleDate),
    startDate: project.startDate,
    endDate: project.endDate,
    durationPreset: project.durationPreset,
    reminders: project.reminders.map((slot) => ({ time: slot.time, enabled: slot.enabled })),
    remindSkipDone: project.remindSkipDone,
    remindSkipPeriodMet: project.remindSkipPeriodMet,
  };
}

/** 再来一轮：今天开始，时长与原来相同，其余设置照搬 */
export function anotherRoundDraft(project: ProjectEntity, today: string): ProjectDraft {
  const base = draftFromProject(project, today);
  const preset = project.durationPreset as DurationPreset | null;
  let endDate: string | null = null;
  if (project.endDate) {
    if (preset && preset !== 'custom') endDate = endDateForPreset(preset, today);
    else endDate = addDays(today, diffDays(project.startDate, project.endDate));
  }
  return {
    ...base,
    startDate: today,
    endDate,
    durationPreset: preset ?? (endDate ? 'custom' : 'forever'),
    previousProjectId: project.id,
  };
}

function sameReminders(a: readonly ReminderDraft[], b: readonly ReminderDraft[]): boolean {
  return (
    a.length === b.length && a.every((slot, index) => slot.time === b[index].time && slot.enabled === b[index].enabled)
  );
}

export function isDraftDirty(a: ProjectDraft, b: ProjectDraft): boolean {
  return (
    JSON.stringify(a.options ?? {}) !== JSON.stringify(b.options ?? {}) ||
    a.name !== b.name ||
    a.iconId !== b.iconId ||
    a.colorId !== b.colorId ||
    a.motto !== b.motto ||
    a.unit !== b.unit ||
    a.noteEnabled !== b.noteEnabled ||
    a.startDate !== b.startDate ||
    a.endDate !== b.endDate ||
    a.remindSkipDone !== b.remindSkipDone ||
    a.remindSkipPeriodMet !== b.remindSkipPeriodMet ||
    !sameReminders(a.reminders, b.reminders) ||
    !isSameRule(a.rule, b.rule)
  );
}
