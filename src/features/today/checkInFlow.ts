/**
 * 一次打卡在界面上的完整流程（docs/window-journal/interaction.md & feedback.md）：
 * 写入 → 单次统一声触判决（全勤 > 首次跨目标开花 > 普通轻触/补录）→ 5 秒撤销条 → 成绩面板 → 窗台全勤视觉。
 */
import { formatValue } from '@/domain/quantity';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { blockReasonCopy, toastCopy, todayCopy } from '@/copy/today';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { perfTrace } from '@/platform/perfTrace';
import { checkinService } from '@/services/checkinService';
import { getDayOverview } from '@/services/queries';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';

import { useCelebration } from './celebration';

const CELEBRATE_DELAY_MS = 480;
const UNDO_TOAST_MS = 5000;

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
      overlay.toast(translate('toast.waterHealthActive', { ns: 'today' }));
    } else if (result.reason === 'writeFailed' || result.reason === 'notFound') {
      feedback.error(`checkin:${result.reason}`);
      overlay.toast(translate('toast.checkInFailed', { ns: 'today' }));
    } else {
      overlay.toast(blockReasonCopy[result.reason]);
    }
    return false;
  }

  const today = clock.today();
  feedback.checkIn({
    projectId: project.id,
    date,
    today,
    completing: result.completing,
    perfect: result.perfect,
  });

  const message = result.measure
    ? translate('toast.measureLogged', {
        ns: 'today',
        name: project.name,
        value: formatValue(result.countAfter, result.measure),
        unit: project.unit,
      })
    : result.target !== null && result.target > 1
      ? toastCopy.multiCheckedIn(project.name, Math.min(result.countAfter, result.target), result.target, project.unit)
      : toastCopy.checkedIn(project.name);

  let undoneThisRecord = false;
  const undoThisRecord = () => {
    if (undoneThisRecord) return;
    undoneThisRecord = true;
    const removed = checkinService.undo(result.checkinId);
    if (!removed) return;
    feedback.undo();
    if (removed.note) {
      overlay.toast(translate('toast.undoneRecord', { ns: 'today', name: project.name }), {
        durationMs: UNDO_TOAST_MS,
        actionLabel: todayCopy.restore,
        onAction: () => {
          checkinService.restoreRecord(removed);
          feedback.mutateSuccess();
        },
      });
    }
  };

  overlay.toast(message, {
    durationMs: UNDO_TOAST_MS,
    actionLabel: toastCopy.undo,
    onAction: undoThisRecord,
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

  if (result.perfect !== 'none') {
    scheduleFeedback(CELEBRATE_DELAY_MS, celebrate);
  }
  return true;
}

/** 已完成菜单里的"撤销一次" */
export function undoLatestCheckIn(projectId: string, date: LocalDate): void {
  const removed = checkinService.undoLatest(projectId, date);
  if (!removed) return;
  feedback.undo();
  if (removed.note) {
    overlay.toast(toastCopy.undoDone, {
      durationMs: UNDO_TOAST_MS,
      actionLabel: todayCopy.restore,
      onAction: () => {
        checkinService.restoreRecord(removed);
        feedback.mutateSuccess();
      },
    });
  } else {
    overlay.toast(toastCopy.undoDone);
  }
}

export function undoDayCheckIns(project: ProjectEntity, date: LocalDate): void {
  const records = checkinService.undoDay(project.id, date);
  if (!records.length) return;
  feedback.undo();
  overlay.toast(todayCopy.undoResult(project.name, records.length), {
    durationMs: UNDO_TOAST_MS,
    actionLabel: todayCopy.restore,
    onAction: () => {
      if (checkinService.restoreDay(records)) feedback.mutateSuccess();
      else {
        feedback.error('restore-day');
        overlay.toast(toastCopy.writeFailed);
      }
    },
  });
}

export function blockedFeedback(reason: keyof typeof blockReasonCopy): void {
  overlay.toast(blockReasonCopy[reason]);
}
