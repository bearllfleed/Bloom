import type { ProjectEntity } from '@/domain/types';
import { useCelebration } from '@/features/today/celebration';
import { checkInWithFeedback, undoDayCheckIns, undoLatestCheckIn } from '@/features/today/checkInFlow';
import { openNoteSheet } from '@/features/today/NoteSheet';
import { feedback } from '@/platform/feedback';
import { checkinService } from '@/services/checkinService';
import { getDayOverview } from '@/services/queries';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';

jest.mock('@/platform/clock', () => ({ clock: { today: () => '2026-12-12', now: () => 1765500000000 } }));
jest.mock('@/platform/feedback', () => ({
  feedback: {
    checkIn: jest.fn(),
    undo: jest.fn(),
    mutateSuccess: jest.fn(),
    error: jest.fn(),
  },
}));
jest.mock('@/features/today/NoteSheet', () => ({ openNoteSheet: jest.fn() }));
jest.mock('react-native', () => ({ Keyboard: { dismiss: jest.fn() } }));
jest.mock('@/services/queries', () => ({ getDayOverview: jest.fn() }));
jest.mock('@/services/checkinService', () => ({
  checkinService: {
    checkIn: jest.fn(),
    getRecord: jest.fn(),
    undo: jest.fn(),
    undoLatest: jest.fn(),
    undoDay: jest.fn(),
    restoreDay: jest.fn(),
    restoreRecord: jest.fn(),
  },
}));

const date = '2026-12-12';
const project = { id: 'p1', name: '早睡', unit: '次', noteEnabled: false } as ProjectEntity;
const result = { ok: true, checkinId: 'c1', countAfter: 1, target: 1, completing: true, perfect: 'today' } as const;

describe('打卡统一反馈流程', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    useOverlayStore.setState({ toast: null, sheets: [] });
    useCelebration.setState({ fullToken: 0, popToken: 0, popDate: null });
    jest.mocked(checkinService.checkIn).mockReturnValue(result);
    jest
      .mocked(checkinService.getRecord)
      .mockReturnValue({ id: 'c1', projectId: 'p1', date, checkedAt: 1, createdAt: 1, source: 'app', note: null });
    jest.mocked(getDayOverview).mockReturnValue({ planned: 1, completed: 1, required: 1, isPerfect: true, level: 4 });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('仅成功写入的打卡走统一反馈，防抖静默，写入失败给错误反馈', () => {
    checkInWithFeedback(project, date);
    jest.mocked(checkinService.checkIn).mockReturnValueOnce({ ok: false, reason: 'tooFast' });
    checkInWithFeedback(project, date);
    jest.mocked(checkinService.checkIn).mockReturnValueOnce({ ok: false, reason: 'writeFailed' });
    checkInWithFeedback(project, date);
    expect(feedback.checkIn).toHaveBeenCalledTimes(1);
    expect(feedback.checkIn).toHaveBeenCalledWith({
      projectId: 'p1',
      date,
      today: '2026-12-12',
      completing: true,
      perfect: 'today',
    });
    expect(feedback.error).toHaveBeenCalledTimes(1);
  });

  it('撤销条防重复点击且仅成功撤销触发 undo 反馈，带备注撤销给 5 秒恢复', () => {
    const record = checkinService.getRecord(result.checkinId)!;
    const notedRecord = { ...record, note: '22:30 入睡' };
    jest.mocked(checkinService.undo).mockReturnValueOnce(notedRecord).mockReturnValue(null);
    jest.mocked(checkinService.undoLatest).mockReturnValueOnce(record).mockReturnValue(null);
    checkInWithFeedback(project, date);
    const undo = useOverlayStore.getState().toast?.onAction;
    undo?.();
    undo?.();
    expect(checkinService.undo).toHaveBeenCalledTimes(1);
    expect(useOverlayStore.getState().toast).toMatchObject({ actionLabel: '恢复', durationMs: 5000 });
    useOverlayStore.getState().toast?.onAction?.();
    expect(checkinService.restoreRecord).toHaveBeenCalledWith(notedRecord);

    undoLatestCheckIn(project.id, date);
    undoLatestCheckIn(project.id, date);
    expect(feedback.undo).toHaveBeenCalledTimes(2);
  });

  it('撤销全部仅触发一次 undo 反馈，五秒内可恢复整组记录', () => {
    const record = checkinService.getRecord('c1')!;
    const records = [record, { ...record, id: 'c2', note: '两杯' }];
    jest.mocked(checkinService.undoDay).mockReturnValue(records);
    jest.mocked(checkinService.restoreDay).mockReturnValue(true);
    undoDayCheckIns(project, date);
    expect(checkinService.undoDay).toHaveBeenCalledWith(project.id, date);
    expect(feedback.undo).toHaveBeenCalledTimes(1);
    const toast = useOverlayStore.getState().toast;
    expect(toast).toMatchObject({ durationMs: 5000, actionLabel: '恢复' });
    toast?.onAction?.();
    expect(checkinService.restoreDay).toHaveBeenCalledWith(records);
  });

  it('打卡完成不再自动弹出成绩面板，且直接正常安排全勤庆祝', () => {
    checkInWithFeedback({ ...project, noteEnabled: true }, date);
    jest.runAllTimers();
    expect(openNoteSheet).not.toHaveBeenCalled();
    expect(useCelebration.getState()).toMatchObject({ fullToken: 1, popDate: null });
  });

  it('仅当天首次全勤触发微光，日历反馈结束后不再重播', () => {
    const fly = jest.fn();
    checkInWithFeedback(project, date, fly);
    expect(fly).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(820);
    expect(useCelebration.getState()).toMatchObject({ fullToken: 1, popDate: date });
    jest.runAllTimers();
    expect(useCelebration.getState().popDate).toBeNull();
    jest.mocked(checkinService.checkIn).mockReturnValue({ ...result, perfect: 'past' });
    checkInWithFeedback(project, date, fly);
    jest.runAllTimers();
    expect(fly).toHaveBeenCalledTimes(1);
    expect(useCelebration.getState()).toMatchObject({ fullToken: 1, popToken: 2 });
  });

  it('撤销后不触发全勤庆祝', () => {
    checkInWithFeedback(project, date);
    jest.mocked(checkinService.getRecord).mockReturnValue(null);
    jest.runAllTimers();
    expect(openNoteSheet).not.toHaveBeenCalled();
    expect(useCelebration.getState().popToken).toBe(0);
  });

  it('其他底部面板关闭后再判断当天是否仍然全勤', () => {
    checkInWithFeedback(project, date);
    const close = overlay.openSheet(() => null);
    jest.advanceTimersByTime(800);
    expect(useCelebration.getState().popToken).toBe(0);
    jest.mocked(getDayOverview).mockReturnValue({ planned: 2, completed: 1, required: 2, isPerfect: false, level: 2 });
    close();
    expect(useCelebration.getState().popToken).toBe(0);
  });
});
