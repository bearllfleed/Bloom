import { act } from 'react';
import { createRoot } from 'test-renderer';

import { TodayCard } from '@/features/today/TodayCard';
import { blockedFeedback, checkInWithFeedback, undoDayCheckIns, undoLatestCheckIn } from '@/features/today/checkInFlow';
import { playSound } from '@/platform/sound';
import type { DayItem } from '@/services/queries';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';
import { CandyButton } from '@/ui/components/CandyButton';

jest.mock('@/features/today/AmountSheet', () => ({ openAmount: jest.fn() }));
jest.mock('@/features/detail/DayRecordsSheet', () => ({ openDayRecords: jest.fn() }));
jest.mock('@/services/healthWaterService', () => ({ healthWaterService: { day: () => null } }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native', () => ({
  View: 'View',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  StyleSheet: { create: (styles: unknown) => styles },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ ref, children }: { ref?: { current: unknown }; children: React.ReactNode }) => {
      if (ref) ref.current = { measureInWindow: (callback: (...args: number[]) => void) => callback(0, 10, 320, 80) };
      return children;
    },
  },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
}));
jest.mock('@/platform/haptics', () => ({ haptics: { warning: jest.fn() } }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn() }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {}, surfaces: {} }) }));
jest.mock('@/ui/motion', () => ({ useMotionReduced: () => true }));
jest.mock('@/ui/motion/pressTrace', () => ({ samplePress: jest.fn() }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/BloomButton', () => ({ BloomButton: 'BloomButton' }));
jest.mock('@/ui/components/RippleFill', () => ({ RippleFill: 'RippleFill' }));
jest.mock('@/ui/components/ProjectBadge', () => ({ ProjectBadge: 'Badge', projectColorOf: () => ({}) }));
jest.mock('@/features/today/checkInFlow', () => ({
  blockedFeedback: jest.fn(),
  checkInWithFeedback: jest.fn(),
  undoDayCheckIns: jest.fn(),
  undoLatestCheckIn: jest.fn(),
}));

const today = '2026-12-12';
const project = { id: 'water', name: '喝水', unit: '杯', noteEnabled: false };
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  useOverlayStore.setState({ sheets: [], toast: null, menu: null });
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

function buttons() {
  return root.container.queryAll((node) => node.type === 'Pressable').map((node) => node.props);
}

async function card(count: number, target: number | null, date = today, onOpenDetail?: () => void) {
  const item = {
    project,
    state: { count, target, dayCompleted: count === target, tapAction: count === target ? 'menu' : 'checkIn' },
    lastCheckedAt: count ? Date.parse('2026-12-12T10:00:00+08:00') : null,
  } as DayItem;
  await act(async () => root.render(<TodayCard item={item} date={date} today={today} onOpenDetail={onOpenDetail} />));
  return buttons()[0];
}

test('标题显示所选日的打卡次数，完成、撤销和切换日期时同步更新', async () => {
  const labels = () => root.container.queryAll((node) => node.type === 'AppText').map((node) => node.props.children);
  await card(14, 15);
  expect(labels()).toEqual(['喝水', '×14', '还差 1 杯']);
  const complete = await card(15, 15);
  expect(labels()).toEqual(['喝水', '×15', expect.stringMatching(/^已完成 /)]);
  expect(complete.accessibilityLabel).toContain('当天已打卡 15 次');
  await card(14, 15);
  expect(labels()).toContain('×14');
  await card(4, null, '2026-12-11');
  expect(labels()).toContain('×4');
  await card(0, 15);
  expect(labels()).toEqual(['喝水', '今天 0/15 杯']);
  await card(1, 1);
  expect(labels()).toEqual(['喝水', expect.stringMatching(/^已完成 /)]);
});

test('今日整卡点击逐次打卡，单次完成后直接撤销，长按不再打卡', async () => {
  (await card(0, 1)).onPress();
  (await card(1, 3)).onPress();
  expect(checkInWithFeedback).toHaveBeenCalledTimes(2);
  const complete = await card(1, 1);
  complete.onLongPress();
  expect(useOverlayStore.getState().menu?.items.map(({ label }) => label)).toEqual(['撤销一次', '查看详情']);
  expect(undoLatestCheckIn).not.toHaveBeenCalled();
  complete.onPress();
  expect(undoLatestCheckIn).toHaveBeenCalledWith(project.id, today);
  expect(useOverlayStore.getState().sheets).toHaveLength(0);
});

test.each(['撤销一次', '撤销全部', '取消'])('多次完成后显示三项，%s 只处理一次', async (choice) => {
  overlay.toast('已打卡');
  (await card(3, 3)).onPress();
  expect(useOverlayStore.getState().toast).toBeNull();
  const close = jest.fn();
  await act(async () => root.render(useOverlayStore.getState().sheets[0].render(close)));
  expect(buttons().map((button) => button.accessibilityLabel)).toEqual(['撤销一次', '撤销全部', '取消']);
  const button = buttons().find((entry) => entry.accessibilityLabel === choice)!;
  button.onPress();
  button.onPress();
  expect(close).toHaveBeenCalledTimes(1);
  expect(undoDayCheckIns).toHaveBeenCalledTimes(choice === '撤销全部' ? 1 : 0);
  expect(undoLatestCheckIn).toHaveBeenCalledTimes(choice === '撤销一次' ? 1 : 0);
  expect(playSound).not.toHaveBeenCalled();
});

test('未来日只提示，统计页卡片进入详情，过去日期允许补卡', async () => {
  (await card(0, 1, '2026-12-13')).onPress();
  expect(blockedFeedback).toHaveBeenCalledWith('future');
  const detail = jest.fn();
  (await card(0, 1, today, detail)).onPress();
  expect(detail).toHaveBeenCalledTimes(1);
  expect(checkInWithFeedback).not.toHaveBeenCalled();
  (await card(0, 1, '2026-12-11')).onPress();
  expect(checkInWithFeedback).toHaveBeenCalledWith(project, '2026-12-11', expect.any(Function));
});

test('仅可用的主按钮播放主音，次按钮、禁用与加载中不响', async () => {
  const action = jest.fn();
  await act(async () =>
    root.render(
      <>
        <CandyButton label="保存" onPress={action} />
        <CandyButton label="稍后" variant="secondary" onPress={action} />
        <CandyButton label="不可用" disabled onPress={action} />
        <CandyButton label="提交中" loading onPress={action} />
      </>,
    ),
  );
  buttons().forEach((button) => button.onPress());
  expect(action).toHaveBeenCalledTimes(2);
  expect(playSound).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledWith('primary');
});
