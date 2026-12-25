/**
 * 单条记录的删除（5 秒撤销）与补卡时间写法。
 */
import { formatClock, formatMonthDay, localDateFromTimestamp } from '@/domain/date';
import { formatUnit } from '@/domain/project';
import { ruleOn } from '@/domain/rule';
import { formatValue } from '@/domain/quantity';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import { toastCopy } from '@/copy/today';
import { translate } from '@/i18n/core';
import { feedback } from '@/platform/feedback';
import { checkinService } from '@/services/checkinService';
import { overlay } from '@/stores/overlayQueue';

export function deleteRecordWithUndo(recordId: string): void {
  const removed = checkinService.deleteRecord(recordId);
  if (!removed) return;
  feedback.softState();
  overlay.toast(toastCopy.deletedRecord, {
    actionLabel: toastCopy.undo,
    onAction: () => {
      checkinService.restoreRecord(removed);
      feedback.mutateSuccess();
    },
    durationMs: 5000,
  });
}

/** 归属日期与实际打卡不在同一天时写"11月20日 07:56"，否则只写"07:56" */
export function recordTimeLabel(record: CheckinRecord): string {
  const actual = localDateFromTimestamp(record.checkedAt);
  return actual === record.date
    ? formatClock(record.checkedAt)
    : `${formatMonthDay(actual)} ${formatClock(record.checkedAt)}`;
}

/** 按记录归属日的规则还原计量，专注记录比写入入口更具体。 */
export function recordSummary(record: CheckinRecord, project: ProjectEntity): string {
  const measure = ruleOn(project.ruleVersions, record.date)?.measure;
  const source = record.sessionId
    ? translate('source.focus', { ns: 'project' })
    : record.source === 'widget'
      ? translate('source.widget', { ns: 'project' })
      : record.source === 'notification'
        ? translate('source.notification', { ns: 'project' })
        : translate('source.manual', { ns: 'project' });
  const amount = record.valueMinor ?? 1;
  const unit = measure ? project.unit : formatUnit(project.unit, amount);
  return (measure ? formatValue(amount, measure) : String(amount)) + ' ' + unit + ' · ' + source;
}
