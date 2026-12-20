import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import { playSound, stopSounds } from '@/platform/sound';

let mockNow = 10_000;

jest.mock('@/platform/monotonicNow', () => ({
  monotonicNow: () => mockNow,
}));

jest.mock('@/platform/haptics', () => ({
  haptics: {
    selection: jest.fn(),
    light: jest.fn(),
    soft: jest.fn(),
    success: jest.fn(),
    warning: jest.fn(),
  },
  resetHapticsThrottle: jest.fn(),
}));

jest.mock('@/platform/sound', () => ({
  playSound: jest.fn().mockResolvedValue(true),
  stopSounds: jest.fn(),
  releaseSounds: jest.fn(),
  setSoundFocusRunning: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockNow = 10_000;
  feedback._resetForTest();
});

it('全勤优先级高于达标：同时触发只播一次满窗触感与满窗音', () => {
  const outcome = feedback.checkIn({
    projectId: 'p-water',
    date: '2026-12-19',
    today: '2026-12-19',
    completing: true,
    perfect: 'today',
  });
  expect(outcome).toBe('fullWindow');
  expect(haptics.success).toHaveBeenCalledTimes(1);
  expect(haptics.light).not.toHaveBeenCalled();
  expect(playSound).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledWith('fullWindow');
});

it('首次达标播开花，撤销后同周期再次达标只轻触不重播开花音', () => {
  const first = feedback.checkIn({
    projectId: 'p-water',
    date: '2026-12-19',
    today: '2026-12-19',
    periodKey: '2026-12-19',
    completing: true,
    perfect: 'none',
  });
  expect(first).toBe('bloom');
  expect(haptics.light).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledWith('bloom');

  // 撤销：立即停旧音 + 柔触
  feedback.undo();
  expect(stopSounds).toHaveBeenCalledTimes(1);
  expect(haptics.soft).toHaveBeenCalledTimes(1);

  // 同周期重达标：不重播开花音
  mockNow += 500;
  const second = feedback.checkIn({
    projectId: 'p-water',
    date: '2026-12-19',
    today: '2026-12-19',
    periodKey: '2026-12-19',
    completing: true,
    perfect: 'none',
  });
  expect(second).toBe('increment');
  expect(haptics.light).toHaveBeenCalledTimes(2);
  expect(playSound).toHaveBeenCalledTimes(1);
});

it('历史补录不播开花和满窗音效，仅给轻触', () => {
  const outcome = feedback.checkIn({
    projectId: 'p-book',
    date: '2026-12-18',
    today: '2026-12-19',
    completing: true,
    perfect: 'past',
  });
  expect(outcome).toBe('backfill');
  expect(haptics.light).toHaveBeenCalledTimes(1);
  expect(haptics.success).not.toHaveBeenCalled();
  expect(playSound).not.toHaveBeenCalled();
});

it('连点普通打卡 160ms 节流，拖拽槽位 100ms 节流，摸宠物与同类错误 2s 冷却', () => {
  feedback.checkIn({
    projectId: 'p-water',
    date: '2026-12-19',
    today: '2026-12-19',
    completing: false,
    perfect: 'none',
  });
  mockNow += 80;
  feedback.checkIn({
    projectId: 'p-water',
    date: '2026-12-19',
    today: '2026-12-19',
    completing: false,
    perfect: 'none',
  });
  expect(haptics.light).toHaveBeenCalledTimes(1);

  mockNow += 120;
  feedback.checkIn({
    projectId: 'p-water',
    date: '2026-12-19',
    today: '2026-12-19',
    completing: false,
    perfect: 'none',
  });
  expect(haptics.light).toHaveBeenCalledTimes(2);

  // 拖拽槽位 100ms 独立节流
  feedback.dragSlot();
  mockNow += 50;
  feedback.dragSlot();
  expect(haptics.selection).toHaveBeenCalledTimes(1);
  mockNow += 60;
  feedback.dragSlot();
  expect(haptics.selection).toHaveBeenCalledTimes(2);

  // 摸宠物 2 秒冷却
  expect(feedback.petAnimal()).toBe(true);
  mockNow += 1000;
  expect(feedback.petAnimal()).toBe(false);
  mockNow += 1100;
  expect(feedback.petAnimal()).toBe(true);
  expect(haptics.soft).toHaveBeenCalledTimes(2);

  // 同类错误 2 秒冷却，不同错误独立触发
  expect(feedback.error('form-empty')).toBe(true);
  mockNow += 500;
  expect(feedback.error('form-empty')).toBe(false);
  expect(feedback.error('network-fail')).toBe(true);
  mockNow += 1600;
  expect(feedback.error('form-empty')).toBe(true);
  expect(haptics.warning).toHaveBeenCalledTimes(3);
});

it('送花按 requestId 去重，揭开新画按批次去重，专注自动到点按场次去重', () => {
  feedback.sendFlower('req-1');
  feedback.sendFlower('req-1');
  expect(playSound).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledWith('sendFlower');

  expect(feedback.revealNewPrint('batch-1')).toBe(true);
  expect(feedback.revealNewPrint('batch-1')).toBe(false);
  expect(playSound).toHaveBeenCalledWith('openPrint');

  expect(feedback.focusAutoFinish('sess-1')).toBe(true);
  expect(feedback.focusAutoFinish('sess-1')).toBe(false);
  expect(playSound).toHaveBeenCalledWith('lampOut', { bypassThrottle: true, bypassFocusMute: true });
});

it('主动击掌成功的重复回执只出现一次轻拍与柔触', () => {
  feedback.highFive('ack');
  feedback.highFive('ack');
  expect(haptics.soft).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledWith('highFive');
});
