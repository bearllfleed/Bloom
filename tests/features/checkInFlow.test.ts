import type { ProjectEntity } from '@/domain/types';
import { useCelebration } from '@/features/today/celebration';
import { checkInWithFeedback, editLatestNote, undoDayCheckIns, undoLatestCheckIn } from '@/features/today/checkInFlow';
import { openNoteSheet } from '@/features/today/NoteSheet';
import { playSound } from '@/platform/sound';
import { checkinService } from '@/services/checkinService';
import { getDayOverview } from '@/services/queries';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';

jest.mock('@/platform/haptics', () => ({ haptics: {} }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn() }));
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
  },
}));

const date = '2026-12-12';
const project = { id: 'p1', name: '早睡', unit: '次', noteEnabled: false } as ProjectEntity;
const result = { ok: true, checkinId: 'c1', countAfter: 1, target: 1, completing: true, perfect: 'today' } as const;

describe('打卡反馈', () => {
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

  it('仅成功写入的打卡播放一次音效，重复点击和写入失败不播放', () => {
    checkInWithFeedback(project, date);
    jest.mocked(checkinService.checkIn).mockReturnValueOnce({ ok: false, reason: 'tooFast' });
    checkInWithFeedback(project, date);
    jest.mocked(checkinService.checkIn).mockReturnValueOnce({ ok: false, reason: 'writeFailed' });
    checkInWithFeedback(project, date);
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenCalledWith('checkIn');
  });

  it('撤销条和菜单都只在成功撤销后播放短音', () => {
    const record = checkinService.getRecord(result.checkinId);
    jest.mocked(checkinService.undo).mockReturnValueOnce(record).mockReturnValue(null);
    jest.mocked(checkinService.undoLatest).mockReturnValueOnce(record).mockReturnValue(null);
    checkInWithFeedback(project, date);
    const undo = useOverlayStore.getState().toast?.onAction;
    undo?.();
    undo?.();
    undoLatestCheckIn(project.id, date);
    undoLatestCheckIn(project.id, date);
    expect(jest.mocked(playSound).mock.calls.flat()).toEqual(['checkIn', 'undo', 'undo']);
  });

  it('撤销全部仅发出一次撤销音，五秒内可恢复整组记录', () => {
    const record = checkinService.getRecord('c1')!;
    const records = [record, { ...record, id: 'c2', note: '两杯' }];
    jest.mocked(checkinService.undoDay).mockReturnValue(records);
    jest.mocked(checkinService.restoreDay).mockReturnValue(true);
    undoDayCheckIns(project, date);
    expect(checkinService.undoDay).toHaveBeenCalledWith(project.id, date);
    expect(playSound).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenCalledWith('undo');
    const toast = useOverlayStore.getState().toast;
    expect(toast).toMatchObject({ durationMs: 5000, actionLabel: '恢复' });
    toast?.onAction?.();
    expect(checkinService.restoreDay).toHaveBeenCalledWith(records);
  });

  it.each([true, false])('成绩面板等待撤销选项关闭后再判断记录是否保留：%s', (keep) => {
    checkInWithFeedback({ ...project, noteEnabled: true }, date);
    const close = overlay.openSheet(() => null);
    jest.advanceTimersByTime(800);
    expect(openNoteSheet).not.toHaveBeenCalled();
    if (!keep) jest.mocked(checkinService.getRecord).mockReturnValue(null);
    close();
    expect(openNoteSheet).toHaveBeenCalledTimes(keep ? 1 : 0);
  });

  it('关掉记录成绩后，打卡完成和手动编辑都不弹出成绩面板', () => {
    checkInWithFeedback(project, date);
    jest.runAllTimers();
    editLatestNote(project, date);
    expect(openNoteSheet).not.toHaveBeenCalled();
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

  it.each([true, false])('撤销后不弹成绩面板也不庆祝，成绩开关 %s', (noteEnabled) => {
    checkInWithFeedback({ ...project, noteEnabled }, date);
    jest.mocked(checkinService.getRecord).mockReturnValue(null);
    jest.runAllTimers();
    expect(openNoteSheet).not.toHaveBeenCalled();
    expect(useCelebration.getState().popToken).toBe(0);
  });

  it('成绩面板关闭时重新判断当天是否仍然全勤', () => {
    checkInWithFeedback({ ...project, noteEnabled: true }, date);
    jest.advanceTimersByTime(920);
    expect(useCelebration.getState().popToken).toBe(0);
    jest.mocked(getDayOverview).mockReturnValue({ planned: 2, completed: 1, required: 2, isPerfect: false, level: 2 });
    jest.mocked(openNoteSheet).mock.calls[0][0].onClosed?.();
    expect(useCelebration.getState().popToken).toBe(0);
  });
});
