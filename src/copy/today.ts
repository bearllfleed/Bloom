/**
 * 今日页、提示与撤销条、不可打卡原因。
 */
import type { CheckInBlockReason } from '@/domain/rule';

export const todayCopy = {
  backToToday: '回到今天',
  allDone: '今日目标已全部完成',
  allDoneOther: '这一天已全部完成',
  perfectBanner: '今日目标已全部完成',
  emptyNoProjects: '还没有习惯项目',
  emptyNoProjectsAction: '新建项目',
  emptyRestDay: '今天没有安排，好好休息一下',
  emptyRestDayOther: '这天没有安排，好好休息一下',
  emptyRestDayAction: '查看全部项目',
  emptyBeforeAll: '这一天还没有创建项目',
  menuUndo: '撤销一次',
  undoAll: '撤销全部',
  cancel: '取消',
  undoSummary: (date: string, count: number) => `${date} · 已打卡 ${count} 次`,
  undoResult: (name: string, count: number) => `「${name}」已撤销 ${count} 次打卡`,
  restore: '恢复',
  checkInHint: '轻点打卡，长按查看更多操作',
  undoHint: '轻点撤销打卡，长按查看更多操作',
  undoOptionsHint: '轻点选择撤销次数，长按查看更多操作',
  menuNote: '记录成绩',
  menuDetail: '查看详情',
  history: '打卡记录',
  newProject: '新建项目',
  monthView: '切换到周视图',
  weekView: '切换到月视图',
} as const;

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
  if (date > today) return `${dateLabel} · 有 ${visibleCount} 个计划`;
  if (perfect) return date === today ? todayCopy.allDone : todayCopy.allDoneOther;
  const prefix = date === today ? '今天' : date === yesterday ? '昨天' : dateLabel;
  return `${prefix} · 完成 ${completed}/${planned}`;
}

export const toastCopy = {
  undo: '撤销',
  undoDone: '已撤销一次打卡',
  checkedIn: (name: string) => `${name} · 已打卡`,
  multiCheckedIn: (name: string, n: number, total: number, unit: string) => `${name} · ${n}/${total} ${unit}`,
  timesCheckedIn: (name: string, n: number, unit: string) => `${name} · 本次第 ${n} ${unit}`,
  paused: (name: string) => `「${name}」已暂停`,
  resumed: (name: string) => `「${name}」已恢复`,
  deletedProject: (name: string) => `已删除「${name}」`,
  deletedRecord: '已删除这条记录',
  noteSaved: '已保存',
  saved: '已保存',
  futureStart: (name: string, dateLabel: string) => `「${name}」将于 ${dateLabel} 开始`,
  writeFailed: '操作未成功，请再试一次',
  tooLong: (n: number) => `最多 ${n} 字`,
} as const;

export const blockReasonCopy: Record<CheckInBlockReason, string> = {
  future: '还没到这一天',
  beforeStart: '这天项目还未开始',
  afterEnd: '这个项目已结束',
  afterGraduation: '这个项目已毕业',
  paused: '这天处于暂停中',
  notPlanDay: '不在计划日内',
  dailyFull: '今日次数已达上限',
};

export const noteCopy = {
  title: (name: string) => `今日记录 · ${name}`,
  titleOn: (dateLabel: string, name: string) => `${dateLabel}的记录 · ${name}`,
  placeholder: '记下今天的数据或感受',
  skip: '跳过',
  save: '保存',
  maxLength: 200,
} as const;
