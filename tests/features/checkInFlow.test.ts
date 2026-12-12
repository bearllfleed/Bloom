import type { ProjectEntity } from '@/domain/types';
import { useCelebration } from '@/features/today/celebration';
import { checkInWithFeedback, editLatestNote } from '@/features/today/checkInFlow';
import { openNoteSheet } from '@/features/today/NoteSheet';
import { checkinService } from '@/services/checkinService';
import { getDayOverview } from '@/services/queries';

jest.mock('@/platform/haptics', () => ({ haptics: {} }));
jest.mock('@/features/today/NoteSheet', () => ({ openNoteSheet: jest.fn() }));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { toast: jest.fn() } }));
jest.mock('@/services/queries', () => ({ getDayOverview: jest.fn() }));
jest.mock('@/services/checkinService', () => ({ checkinService: { checkIn: jest.fn(), getRecord: jest.fn() } }));

const date = '2026-12-12';
const project = { id: 'p1', name: '早睡', unit: '次', noteEnabled: false } as ProjectEntity;
const result = { ok: true, checkinId: 'c1', countAfter: 1, target: 1, completing: true, perfect: 'today' } as const;

describe('打卡反馈', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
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
