/**
 * 创建/编辑项目、频率与时长面板、图标选择、我的项目、项目详情、确认框（由 i18n 动态驱动）。
 */
import { formatUnit } from '@/domain/project';
import { translate, translateArray } from '@/i18n/core';

const tp = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'project', ...opts });
const ts = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'settings', ...opts });
const tt = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'today', ...opts });

export const formCopy = {
  get newTitle() {
    return tp('form.newTitle');
  },
  editTitle: (name: string) => tp('form.editTitle', { name }),
  get namePlaceholder() {
    return tp('form.namePlaceholder');
  },
  get nameEmpty() {
    return tp('form.nameEmpty');
  },
  nameMax: 20,
  get changeIcon() {
    return tp('form.changeIcon');
  },
  get frequency() {
    return tp('form.frequency');
  },
  get startDate() {
    return tp('form.startDate');
  },
  get duration() {
    return tp('form.duration');
  },
  get motto() {
    return tp('form.motto');
  },
  mottoMax: 40,
  get shuffle() {
    return tp('form.shuffle');
  },
  get note() {
    return tp('form.note');
  },
  get create() {
    return tp('form.create');
  },
  get save() {
    return tp('form.save');
  },
  get ruleChangeHint() {
    return tp('form.ruleChangeHint');
  },
  earliestRecord: (dateLabel: string) => tp('form.earliestRecord', { date: dateLabel }),
  get graduatedLocked() {
    return tp('form.graduatedLocked');
  },
  get close() {
    return tp('form.close');
  },
};

export const frequencyCopy = {
  get title() {
    return tp('frequency.title');
  },
  get daily() {
    return tp('frequency.daily');
  },
  get weekly() {
    return tp('frequency.weekly');
  },
  get monthly() {
    return tp('frequency.monthly');
  },
  get fixedWeekdays() {
    return tp('frequency.fixedWeekdays');
  },
  get fixedDates() {
    return tp('frequency.fixedDates');
  },
  get anyDays() {
    return tp('frequency.anyDays');
  },
  get totalTimes() {
    return tp('frequency.totalTimes');
  },
  get perWeek() {
    return tp('frequency.perWeek');
  },
  get perMonth() {
    return tp('frequency.perMonth');
  },
  get days() {
    return tp('frequency.days');
  },
  get timesPerDay() {
    return tp('frequency.timesPerDay');
  },
  get unit() {
    return tp('frequency.unit');
  },
  get customUnit() {
    return tp('frequency.customUnit');
  },
  get customUnitTitle() {
    return tp('frequency.customUnitTitle');
  },
  customUnitMax: 10,
  get needOneDay() {
    return tp('frequency.needOneDay');
  },
  get monthEnd() {
    return tp('frequency.monthEnd');
  },
  get done() {
    return tp('frequency.done');
  },
};

export function getUnitOptions(): readonly string[] {
  return translateArray('units.options', { ns: 'project' });
}

export const UNIT_OPTIONS: readonly string[] = new Proxy([] as string[], {
  get(_target, prop, receiver) {
    const list = translateArray('units.options', { ns: 'project' });
    const value = Reflect.get(list, prop, receiver);
    return typeof value === 'function' ? value.bind(list) : value;
  },
});

export const scheduleCopy = {
  get startTitle() {
    return tp('schedule.startTitle');
  },
  get durationTitle() {
    return tp('schedule.durationTitle');
  },
  get today() {
    return tp('schedule.today');
  },
  get tomorrow() {
    return tp('schedule.tomorrow');
  },
  get nextMonday() {
    return tp('schedule.nextMonday');
  },
  get pickDate() {
    return tp('schedule.pickDate');
  },
  get pickEnd() {
    return tp('schedule.pickEnd');
  },
  get passed() {
    return tp('schedule.passed');
  },
  get tooFar() {
    return tp('schedule.tooFar');
  },
  get done() {
    return tp('schedule.done');
  },
};

export const iconPickerCopy = {
  get search() {
    return tp('iconPicker.search');
  },
  get recent() {
    return tp('iconPicker.recent');
  },
  get recentTitle() {
    return tp('iconPicker.recentTitle');
  },
  get empty() {
    return tp('iconPicker.empty');
  },
};

export const confirmCopy = {
  get discardTitle() {
    return tp('confirm.discardTitle');
  },
  get discardConfirm() {
    return tp('confirm.discardConfirm');
  },
  get discardCancel() {
    return tp('confirm.discardCancel');
  },
  deleteTitle: (name: string) => tp('confirm.deleteTitle', { name }),
  deleteMessage: (n: number) => tp('confirm.deleteMessage', { count: n }),
  get deleteConfirm() {
    return tp('confirm.deleteConfirm');
  },
  get deleteCancel() {
    return tp('confirm.deleteCancel');
  },
};

export const projectsCopy = {
  get title() {
    return tp('list.title');
  },
  get sort() {
    return tp('list.sort');
  },
  get sortDone() {
    return tp('list.sortDone');
  },
  get groupActive() {
    return tp('list.groupActive');
  },
  get groupPaused() {
    return tp('list.groupPaused');
  },
  get groupGraduated() {
    return tp('list.groupGraduated');
  },
  get emptyActive() {
    return tp('list.emptyActive');
  },
  get emptyActiveAction() {
    return tp('list.emptyActiveAction');
  },
  get emptyPaused() {
    return tp('list.emptyPaused');
  },
  get emptyGraduated() {
    return tp('list.emptyGraduated');
  },
  get monthDone() {
    return tp('list.monthDone');
  },
  get streak() {
    return tp('list.streak');
  },
  get bestStreak() {
    return tp('list.bestStreak');
  },
  get rate() {
    return tp('list.rate');
  },
  get total() {
    return tp('list.total');
  },
  get statusActive() {
    return tp('list.statusActive');
  },
  startedOn: (date: string) => tp('list.startedOn', { date }),
  startsIn: (n: number) => tp('list.startsIn', { count: n }),
  startsOn: (date: string) => tp('list.startsOn', { date }),
  pausedFor: (n: number) => tp('list.pausedFor', { count: n }),
  get pausedTomorrow() {
    return tp('list.pausedTomorrow');
  },
  get graduatedRibbon() {
    return tp('list.graduatedRibbon');
  },
  journey: (day: number, total: number) => tp('list.journey', { day, total }),
  get edit() {
    return tp('list.edit');
  },
  get pause() {
    return tp('list.pause');
  },
  get resume() {
    return tp('list.resume');
  },
  get delete() {
    return tp('list.delete');
  },
};

export const detailCopy = {
  get title() {
    return tp('detail.title');
  },
  get more() {
    return tp('detail.more');
  },
  get recent() {
    return tp('detail.recent');
  },
  get seeAll() {
    return tp('detail.seeAll');
  },
  get noRecent() {
    return tp('detail.noRecent');
  },
  get checkIn() {
    return tp('detail.checkIn');
  },
  get checkAgain() {
    return tp('detail.checkAgain');
  },
  completed: (done: number, target: number) => tp('detail.completed', { done, target }),
  timesOnDay: (n: number, unit: string) => tp('detail.timesOnDay', { count: n, unit: formatUnit(unit, n) }),
  get notDone() {
    return tp('detail.notDone');
  },
};

export const historyCopy = {
  get title() {
    return tp('history.title');
  },
  get all() {
    return tp('history.all');
  },
  monthTitle: (label: string, n: number) => tp('history.monthTitle', { label, count: n }),
  get empty() {
    return tp('history.empty');
  },
  get emptyAction() {
    return tp('history.emptyAction');
  },
  get emptyFiltered() {
    return tp('history.emptyFiltered');
  },
  get delete() {
    return tp('history.delete');
  },
  get detailTitle() {
    return tp('history.detailTitle');
  },
  get project() {
    return tp('history.project');
  },
  get belongsTo() {
    return tp('history.belongsTo');
  },
  get checkedAt() {
    return tp('history.checkedAt');
  },
  get source() {
    return tp('history.source');
  },
  get sourceWidget() {
    return tp('history.sourceWidget');
  },
  get sourceNotification() {
    return tp('history.sourceNotification');
  },
  get note() {
    return tp('history.note');
  },
  get notePlaceholder() {
    return tp('history.notePlaceholder');
  },
  get saveNote() {
    return tp('history.saveNote');
  },
  get deleteRecord() {
    return tp('history.deleteRecord');
  },
  get deleteRecordTitle() {
    return tp('history.deleteRecordTitle');
  },
  deleteRecordMessage: (name: string, date: string) => tp('history.deleteRecordMessage', { name, date }),
};

export const meCopy = {
  companion: (n: number) => ts('me.companion', { count: n }),
  get noNickname() {
    return ts('me.noNickname');
  },
  get edit() {
    return ts('me.edit');
  },
  get editTitle() {
    return ts('me.editTitle');
  },
  get nicknamePlaceholder() {
    return ts('me.nicknamePlaceholder');
  },
  nicknameMax: 10,
  get avatar() {
    return ts('me.avatar');
  },
  get save() {
    return ts('me.save');
  },
  get history() {
    return ts('me.history');
  },
  get about() {
    return ts('me.about');
  },
  get devTools() {
    return ts('me.devTools');
  },
};

export const welcomeCopy = {
  get title() {
    return tt('welcome.title');
  },
  get message() {
    return tt('welcome.message');
  },
  get placeholder() {
    return tt('welcome.placeholder');
  },
  get start() {
    return tt('welcome.start');
  },
};

export const changelogCopy = {
  get title() {
    return ts('changelog.title');
  },
  get ok() {
    return ts('changelog.ok');
  },
  get entry() {
    return ts('changelog.entry');
  },
};
