/**
 * 心情手账与详情用的标题规则（第 3 期 3-8、3-9）。
 * 编辑页与详情标题为"11月22日 · 这一天"；
 * 项目被删除后名称快照仍在，界面附加"（已删除的项目）"。
 */
import { formatMonthDay } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { translate } from '@/i18n';

import { moodCopy } from '@/copy/phase3';

/** 编辑页与详情的标题 */
export function moodHeading(date: LocalDate): string {
  return `${formatMonthDay(date)} · ${moodCopy.dayTitle}`;
}

/** 项目名展示：项目还在用快照名，已删除时附加提示 */
export function moodProjectLabel(snapshot: string, projectExists: boolean): string {
  return projectExists ? snapshot : `${snapshot}${moodCopy.deletedProject}`;
}

/** 手账月份吸顶标题：2026年11月 · 8 篇 */
export function journalMonthTitle(label: string, count: number): string {
  return translate('journal.monthTitle', { ns: 'mood', label, count });
}
