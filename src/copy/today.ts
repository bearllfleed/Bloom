/**
 * 今日页、提示与撤销条、不可打卡原因（由 today 语言包动态驱动）。
 */
import { formatUnit } from '@/domain/project';
import type { CheckInBlockReason } from '@/domain/rule';
import { translate } from '@/i18n/core';

const t = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'today', ...opts });

export const todayCopy = {
  get backToToday() {
    return t('backToToday');
  },
  get allDone() {
    return t('allDone');
  },
  get allDoneOther() {
    return t('allDoneOther');
  },
  get perfectBanner() {
    return t('perfectBanner');
  },
  get emptyNoProjects() {
    return t('emptyNoProjects');
  },
  get emptyNoProjectsAction() {
    return t('emptyNoProjectsAction');
  },
  get emptyRestDay() {
    return t('emptyRestDay');
  },
  get emptyRestDayOther() {
    return t('emptyRestDayOther');
  },
  get emptyRestDayAction() {
    return t('emptyRestDayAction');
  },
  get emptyBeforeAll() {
    return t('emptyBeforeAll');
  },
  get menuUndo() {
    return t('menuUndo');
  },
  get undoAll() {
    return t('undoAll');
  },
  get cancel() {
    return t('cancel');
  },
  undoSummary: (date: string, count: number) => t('undoSummary', { date, count }),
  undoResult: (name: string, count: number) => t('undoResult', { name, count }),
  get restore() {
    return t('restore');
  },
  get checkInHint() {
    return t('checkInHint');
  },
  get undoHint() {
    return t('undoHint');
  },
  get undoOptionsHint() {
    return t('undoOptionsHint');
  },
  get menuNote() {
    return t('menuNote');
  },
  get menuDetail() {
    return t('menuDetail');
  },
  get history() {
    return t('history');
  },
  get newProject() {
    return t('newProject');
  },
  get monthView() {
    return t('monthView');
  },
  get weekView() {
    return t('weekView');
  },
};

/** 列表标题行 */
export function listTitle(opts: {
  date: string;
  today: string;
  yesterday: string;
  dateLabel: string;
  completed: number;
  planned: number;
  visibleCount: number;
  perfect: boolean;
}): string {
  const { date, today, yesterday, dateLabel, completed, planned, visibleCount, perfect } = opts;
  if (date > today) return t('futurePlans', { date: dateLabel, count: visibleCount });
  if (perfect) return date === today ? todayCopy.allDone : todayCopy.allDoneOther;
  const prefix = date === today ? t('todayLabel') : date === yesterday ? t('yesterdayLabel') : dateLabel;
  return t('listProgress', { prefix, completed, planned });
}

export const toastCopy = {
  get undo() {
    return t('toast.undo');
  },
  get undoDone() {
    return t('toast.undoDone');
  },
  checkedIn: (name: string) => t('toast.checkedIn', { name }),
  multiCheckedIn: (name: string, n: number, total: number, unit: string) =>
    t('toast.multiCheckedIn', { name, done: n, total, unit: formatUnit(unit, total) }),
  timesCheckedIn: (name: string, n: number, unit: string) =>
    t('toast.timesCheckedIn', { name, count: n, unit: formatUnit(unit, n) }),
  paused: (name: string) => t('toast.paused', { name }),
  resumed: (name: string) => t('toast.resumed', { name }),
  deletedProject: (name: string) => t('toast.deletedProject', { name }),
  get deletedRecord() {
    return t('toast.deletedRecord');
  },
  get noteSaved() {
    return t('toast.noteSaved');
  },
  get saved() {
    return t('toast.saved');
  },
  futureStart: (name: string, dateLabel: string) => t('toast.futureStart', { name, date: dateLabel }),
  get writeFailed() {
    return t('toast.writeFailed');
  },
  tooLong: (n: number) => t('toast.tooLong', { count: n }),
};

export const blockReasonCopy: Record<CheckInBlockReason, string> = {
  get future() {
    return t('blockReason.future');
  },
  get beforeStart() {
    return t('blockReason.beforeStart');
  },
  get afterEnd() {
    return t('blockReason.afterEnd');
  },
  get afterGraduation() {
    return t('blockReason.afterGraduation');
  },
  get paused() {
    return t('blockReason.paused');
  },
  get notPlanDay() {
    return t('blockReason.notPlanDay');
  },
  get dailyFull() {
    return t('blockReason.dailyFull');
  },
};

export const noteCopy = {
  title: (name: string) => t('note.title', { name }),
  titleOn: (dateLabel: string, name: string) => t('note.titleOn', { date: dateLabel, name }),
  get placeholder() {
    return t('note.placeholder');
  },
  get skip() {
    return t('note.skip');
  },
  get save() {
    return t('note.save');
  },
  maxLength: 200,
};
