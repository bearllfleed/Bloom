/**
 * 一次打卡在界面上的完整流程（第 1 期 1-2"打卡交互"）：
 * 写入 → 撤销条 → 需要时弹成绩面板 → 完美日庆祝（有成绩面板时等面板关闭后再播）。
 * 今日页、项目详情、某天记录面板共用。
 */
import { formatValue } from '@/domain/quantity';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { blockReasonCopy, toastCopy, todayCopy } from '@/copy/today';
import { haptics } from '@/platform/haptics';
import { perfTrace } from '@/platform/perfTrace';
import { playSound } from '@/platform/sound';
import { checkinService } from '@/services/checkinService';
import { getDayOverview, getDayRecords } from '@/services/queries';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';

import { useCelebration } from './celebration';
import { openNoteSheet } from './NoteSheet';

const NOTE_DELAY_MS = 560;
const CELEBRATE_DELAY_MS = 650;

function scheduleFeedback(delay: number, show: () => void) {
  const parentId = useOverlayStore.getState().sheets.at(-1)?.id ?? 0;
  setTimeout(() => {
    const ready = () => {
      const { sheets, menu, dialog } = useOverlayStore.getState();
      return !menu && !dialog && (sheets.at(-1)?.id ?? 0) <= parentId;
    };
    if (ready()) return show();
    const unsubscribe = useOverlayStore.subscribe(() => {
      if (!ready()) return;
      unsubscribe();
      show();
    });
  }, delay);
}

export function checkInWithFeedback(
  project: ProjectEntity,
  date: LocalDate,
  onPerfectToday?: () => void,
  amount?: number,
): boolean {
  const write = perfTrace.begin('interaction.checkin.write');
  const result = checkinService.checkIn(project.id, date, amount);
  perfTrace.end(write);
  if (!result.ok) {
    if (result.reason === 'tooFast') return false;
    if (result.reason === 'chooseWaterSource') {
      overlay.toast('这天正在使用健康饮水量，请先切换为手动记录');
    } else if (result.reason === 'writeFailed' || result.reason === 'notFound') {
      overlay.toast(toastCopy.writeFailed);
    } else {
      haptics.warning();
      overlay.toast(blockReasonCopy[result.reason]);
    }
    return false;
  }

  void playSound('checkIn');
  const message = result.measure
    ? project.name + ' · 已累计 ' + formatValue(result.countAfter, result.measure) + ' ' + project.unit
    : result.target !== null && result.target > 1
      ? toastCopy.multiCheckedIn(project.name, Math.min(result.countAfter, result.target), result.target, project.unit)
      : toastCopy.checkedIn(project.name);
  overlay.toast(message, {
    actionLabel: toastCopy.undo,
    onAction: () => {
      if (checkinService.undo(result.checkinId)) void playSound('undo');
    },
  });

  if (result.perfect === 'today') onPerfectToday?.();
  const stillRecorded = () => checkinService.getRecord(result.checkinId) !== null;
  const celebrate = () => {
    if (result.perfect !== 'none' && stillRecorded() && getDayOverview(date).isPerfect) {
      useCelebration.getState().celebrate(result.perfect, date);
      const token = useCelebration.getState().popToken;
      setTimeout(() => {
        if (useCelebration.getState().popToken === token) useCelebration.setState({ popDate: null });
      }, 800);
    }
  };
  if (result.completing && project.noteEnabled) {
    const toastId = useOverlayStore.getState().toast?.id;
    scheduleFeedback(NOTE_DELAY_MS, () => {
      const record = checkinService.getRecord(result.checkinId);
      if (!record) return;
      if (record.note) return celebrate();
      if (toastId !== undefined) overlay.hideToast(toastId);
      openNoteSheet({ checkinId: result.checkinId, projectName: project.name, date, onClosed: celebrate });
    });
  } else if (result.perfect !== 'none') {
    scheduleFeedback(CELEBRATE_DELAY_MS, celebrate);
  }
  return true;
}

/** 已完成菜单里的"撤销一次" */
export function undoLatestCheckIn(projectId: string, date: LocalDate): void {
  if (!checkinService.undoLatest(projectId, date)) return;
  void playSound('undo');
  overlay.toast(toastCopy.undoDone);
}

export function undoDayCheckIns(project: ProjectEntity, date: LocalDate): void {
  const records = checkinService.undoDay(project.id, date);
  if (!records.length) return;
  void playSound('undo');
  overlay.toast(todayCopy.undoResult(project.name, records.length), {
    durationMs: 5000,
    actionLabel: todayCopy.restore,
    onAction: () => {
      if (!checkinService.restoreDay(records)) overlay.toast(toastCopy.writeFailed);
    },
  });
}

/** 给某天最近一条记录写/改成绩 */
export function editLatestNote(project: ProjectEntity, date: LocalDate): void {
  if (!project.noteEnabled) return;
  const record = getDayRecords(project.id, date)?.records[0];
  if (!record) return;
  openNoteSheet({ checkinId: record.id, projectName: project.name, date, initial: record.note ?? '' });
}

export function blockedFeedback(reason: keyof typeof blockReasonCopy): void {
  overlay.toast(blockReasonCopy[reason]);
}
