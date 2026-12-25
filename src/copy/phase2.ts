/**
 * 第 2 期文案：提醒、统计、毕业、备份、偏好（由 settings / stats 语言包动态驱动）。
 */
import { formatUnit } from '@/domain/project';
import { translate } from '@/i18n/core';

const ts = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'settings', ...opts });
const tstat = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'stats', ...opts });

export const reminderCopy = {
  get row() {
    return ts('reminder.row');
  },
  get unset() {
    return ts('reminder.unset');
  },
  get off() {
    return ts('reminder.off');
  },
  get permissionOff() {
    return ts('reminder.permissionOff');
  },
  get title() {
    return ts('reminder.title');
  },
  get add() {
    return ts('reminder.add');
  },
  get duplicate() {
    return ts('reminder.duplicate');
  },
  get skipDone() {
    return ts('reminder.skipDone');
  },
  get skipPeriod() {
    return ts('reminder.skipPeriod');
  },
  get skipPeriodMonth() {
    return ts('reminder.skipPeriodMonth');
  },
  get hour() {
    return ts('reminder.hour');
  },
  get minute() {
    return ts('reminder.minute');
  },
  get addThis() {
    return ts('reminder.addThis');
  },
  get done() {
    return ts('reminder.done');
  },
  get primerTitle() {
    return ts('reminder.primerTitle');
  },
  get primerMessage() {
    return ts('reminder.primerMessage');
  },
  get primerYes() {
    return ts('reminder.primerYes');
  },
  get primerNo() {
    return ts('reminder.primerNo');
  },
  weekdays: (days: string) => ts('reminder.weekdays', { days }),
  monthDates: (dates: string) => ts('reminder.monthDates', { dates }),
  get checkTitle() {
    return ts('reminder.checkTitle');
  },
  get ready() {
    return ts('reminder.ready');
  },
  get readyDetail() {
    return ts('reminder.readyDetail');
  },
  problem: (n: number) => ts('reminder.problem', { count: n }),
  get permission() {
    return ts('reminder.permission');
  },
  get permissionOn() {
    return ts('reminder.permissionOn');
  },
  get permissionGo() {
    return ts('reminder.permissionGo');
  },
  get exact() {
    return ts('reminder.exact');
  },
  get exactOn() {
    return ts('reminder.exactOn');
  },
  background: (brand: string) => ts('reminder.background', { brand }),
  get focusNote() {
    return ts('reminder.focusNote');
  },
  get evening() {
    return ts('reminder.evening');
  },
  get test() {
    return ts('reminder.test');
  },
  get testToast() {
    return ts('reminder.testToast');
  },
  get upcoming() {
    return ts('reminder.upcoming');
  },
  get noneUpcoming() {
    return ts('reminder.noneUpcoming');
  },
  get crowded() {
    return ts('reminder.crowded');
  },
  get today() {
    return ts('reminder.today');
  },
  get tomorrow() {
    return ts('reminder.tomorrow');
  },
};

export const statsCopy = {
  get title() {
    return tstat('title');
  },
  get records() {
    return tstat('records');
  },
  get overview() {
    return tstat('overview');
  },
  get month() {
    return tstat('month');
  },
  get year() {
    return tstat('year');
  },
  get active() {
    return tstat('active');
  },
  get recordDays() {
    return tstat('recordDays');
  },
  get total() {
    return tstat('total');
  },
  get best() {
    return tstat('best');
  },
  get unitCount() {
    return tstat('unitCount');
  },
  get unitDay() {
    return tstat('unitDay');
  },
  get unitTimes() {
    return tstat('unitTimes');
  },
  get garden() {
    return tstat('garden');
  },
  get weeks() {
    return tstat('weeks');
  },
  get habit() {
    return tstat('habit');
  },
  get habitEmpty() {
    return tstat('habitEmpty');
  },
  busiestDay: (weekday: string) => tstat('busiestDay', { weekday }),
  get monthCheckins() {
    return tstat('monthCheckins');
  },
  get perfect() {
    return tstat('perfect');
  },
  get rate() {
    return tstat('rate');
  },
  vsLast: (n: number) => tstat('vsLast', { signed: `${n > 0 ? '+' : ''}${n}` }),
  get ranking() {
    return tstat('ranking');
  },
  get highlight() {
    return tstat('highlight');
  },
  get graduated() {
    return tstat('graduated');
  },
  get empty() {
    return tstat('empty');
  },
  get emptyAction() {
    return tstat('emptyAction');
  },
  weekPoint: (week: number, count: number) => tstat('weekPoint', { week, count }),
  heatCaption: (date: string, done: number, planned: number) => tstat('heatCaption', { date, done, planned }),
};

export const graduationCopy = {
  get early() {
    return tstat('graduation.early');
  },
  earlyTitle: (name: string) => tstat('graduation.earlyTitle', { name }),
  get earlyMessage() {
    return tstat('graduation.earlyMessage');
  },
  get earlyConfirm() {
    return tstat('graduation.earlyConfirm');
  },
  get earlyCancel() {
    return tstat('graduation.earlyCancel');
  },
  get review() {
    return tstat('graduation.review');
  },
  get again() {
    return tstat('graduation.again');
  },
  againTitle: (name: string) => tstat('graduation.againTitle', { name }),
  get certificate() {
    return tstat('graduation.certificate');
  },
  awardedTo: (name: string) => tstat('graduation.awardedTo', { name: name || tstat('graduation.awardedYou') }),
  days: (n: number) => tstat('graduation.days', { count: n }),
  get doneDays() {
    return tstat('graduation.doneDays');
  },
  get rate() {
    return tstat('graduation.rate');
  },
  get best() {
    return tstat('graduation.best');
  },
  get full() {
    return tstat('graduation.full');
  },
  get solid() {
    return tstat('graduation.solid');
  },
  get gentle() {
    return tstat('graduation.gentle');
  },
  get lookBack() {
    return tstat('graduation.lookBack');
  },
  get keep() {
    return tstat('graduation.keep');
  },
  more: (n: number) => tstat('graduation.more', { count: n }),
  journey: (name: string) => tstat('graduation.journey', { name }),
  get planted() {
    return tstat('graduation.planted');
  },
  get firstFlower() {
    return tstat('graduation.firstFlower');
  },
  bestRun: (n: number) => tstat('graduation.bestRun', { count: n }),
  get monthGarden() {
    return tstat('graduation.monthGarden');
  },
  get graduated() {
    return tstat('graduation.graduated');
  },
  seeRecords: (n: number) => tstat('graduation.seeRecords', { count: n }),
  monthDone: (n: number, unit: string) => tstat('graduation.monthDone', { count: n, unit: formatUnit(unit, n) }),
  get notes() {
    return tstat('graduation.notes');
  },
  get allNotes() {
    return tstat('graduation.allNotes');
  },
  vineLeft: (done: number, total: number, left: number) => tstat('graduation.vineLeft', { done, total, left }),
  vineDone: (total: number) => tstat('graduation.vineDone', { total }),
};

export const backupCopy = {
  get title() {
    return ts('backup.title');
  },
  get headline() {
    return ts('backup.headline');
  },
  get detail() {
    return ts('backup.detail');
  },
  get never() {
    return ts('backup.never');
  },
  last: (label: string) => ts('backup.last', { label }),
  get due() {
    return ts('backup.due');
  },
  get export() {
    return ts('backup.export');
  },
  get restore() {
    return ts('backup.restore');
  },
  get csv() {
    return ts('backup.csv');
  },
  get snapshots() {
    return ts('backup.snapshots');
  },
  get reminder() {
    return ts('backup.reminder');
  },
  get packing() {
    return ts('backup.packing');
  },
  get save() {
    return ts('backup.save');
  },
  get share() {
    return ts('backup.share');
  },
  get saved() {
    return ts('backup.saved');
  },
  counts: (projects: number, records: number) => ts('backup.counts', { projects, records }),
  get every7() {
    return ts('backup.every7');
  },
  get every14() {
    return ts('backup.every14');
  },
  get every30() {
    return ts('backup.every30');
  },
  get neverRemind() {
    return ts('backup.neverRemind');
  },
  get snapshotEmpty() {
    return ts('backup.snapshotEmpty');
  },
  get preimport() {
    return ts('backup.preimport');
  },
  get weekly() {
    return ts('backup.weekly');
  },
  get importTitle() {
    return ts('backup.importTitle');
  },
  from: (platform: string) =>
    platform === 'ios'
      ? ts('backup.fromIos')
      : platform === 'android'
        ? ts('backup.fromAndroid')
        : ts('backup.fromLocal'),
  get replaceHint() {
    return ts('backup.replaceHint');
  },
  get autoHint() {
    return ts('backup.autoHint');
  },
  get replace() {
    return ts('backup.replace');
  },
  get cancel() {
    return ts('backup.cancel');
  },
  get restoring() {
    return ts('backup.restoring');
  },
  get welcome() {
    return ts('backup.welcome');
  },
  get goSee() {
    return ts('backup.goSee');
  },
  get failed() {
    return ts('backup.failed');
  },
  get cleanupFailedTitle() {
    return ts('backup.cleanupFailedTitle');
  },
  get uncertainFailedTitle() {
    return ts('backup.uncertainFailedTitle');
  },
  get recoveryPendingTitle() {
    return ts('backup.recoveryPendingTitle');
  },
  get retryRecover() {
    return ts('backup.retryRecover');
  },
  get rolledBackDetail() {
    return ts('backup.rolledBackDetail');
  },
  get pendingRecoveryBanner() {
    return ts('backup.pendingRecoveryBanner');
  },
  get logs() {
    return ts('backup.logs');
  },
  get ok() {
    return ts('backup.ok');
  },
  moods: (moods: number, photos: number) => ts('backup.moods', { moods, photos }),
};

export const prefsCopy = {
  get title() {
    return ts('prefs.title');
  },
  get appearance() {
    return ts('prefs.appearance');
  },
  get appearanceSystem() {
    return ts('prefs.appearanceSystem');
  },
  get appearanceLight() {
    return ts('prefs.appearanceLight');
  },
  get appearanceDark() {
    return ts('prefs.appearanceDark');
  },
  get appearanceHint() {
    return ts('prefs.appearanceHint');
  },
  get weekStart() {
    return ts('prefs.weekStart');
  },
  get monday() {
    return ts('prefs.monday');
  },
  get sunday() {
    return ts('prefs.sunday');
  },
  get weekHint() {
    return ts('prefs.weekHint');
  },
  get dayEnd() {
    return ts('prefs.dayEnd');
  },
  get dayEndHint() {
    return ts('prefs.dayEndHint');
  },
  get calendar() {
    return ts('prefs.calendar');
  },
  get remember() {
    return ts('prefs.remember');
  },
  get month() {
    return ts('prefs.month');
  },
  get week() {
    return ts('prefs.week');
  },
  get haptics() {
    return ts('prefs.haptics');
  },
  get hapticsHint() {
    return ts('prefs.hapticsHint');
  },
  get sound() {
    return ts('prefs.sound');
  },
  get soundHint() {
    return ts('prefs.soundHint');
  },
  get silentHint() {
    return ts('prefs.silentHint');
  },
};

export const mePhaseCopy = {
  get moods() {
    return ts('me.moods');
  },
  get reminders() {
    return ts('me.reminders');
  },
  get backup() {
    return ts('me.backup');
  },
  get preferences() {
    return ts('me.preferences');
  },
};
