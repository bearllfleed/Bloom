import { act, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import type { FocusSession } from '@/domain/focus';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { openAmount } from '@/features/today/AmountSheet';
import { TodayCard } from '@/features/today/TodayCard';
import { blockedFeedback, checkInWithFeedback, undoLatestCheckIn } from '@/features/today/checkInFlow';
import { playSound } from '@/platform/sound';
import type { DayItem } from '@/services/queries';
import { useOverlayStore } from '@/stores/overlayQueue';
import { CandyButton } from '@/ui/components/CandyButton';

const mockPush = jest.fn();
let mockNow = 1765500000000;
let mockSession: FocusSession | null = null;
const mockSwipeClose = jest.fn();

jest.mock('@/features/today/AmountSheet', () => ({ openAmount: jest.fn() }));
jest.mock('@/features/detail/DayRecordsSheet', () => ({ openDayRecords: jest.fn() }));
jest.mock('@/services/healthWaterService', () => ({ healthWaterService: { day: () => null } }));
jest.mock('@/services/focusService', () => ({
  useFocusSession: (selector: (s: { session: FocusSession | null }) => unknown) => selector({ session: mockSession }),
  focusService: {
    elapsed: (session: FocusSession, now: number) =>
      Math.max(0, Math.floor((now - (session.intervals[0]?.start ?? now)) / 1000)),
  },
}));
jest.mock('@/platform/clock', () => ({ clock: { now: () => mockNow, today: () => '2026-12-12' } }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native', () => ({
  View: 'View',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
}));
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  default: ({
    children,
    renderRightActions,
  }: {
    children: ReactNode;
    renderRightActions?: (
      progress: { value: number },
      translation: { value: number },
      methods: { close: () => void },
    ) => ReactNode;
  }) => (
    <>
      {children}
      {renderRightActions ? renderRightActions({ value: 1 }, { value: -180 }, { close: mockSwipeClose }) : null}
    </>
  ),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ ref, children }: { ref?: { current: unknown }; children: ReactNode }) => {
      if (ref) ref.current = { measureInWindow: (callback: (...args: number[]) => void) => callback(0, 10, 320, 80) };
      return children;
    },
  },
  Easing: { out: () => () => 0, back: () => () => 0, quad: () => 0 },
  useAnimatedReaction: () => {},
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
  withSequence: jest.fn(),
  withTiming: jest.fn(),
}));
jest.mock('@/platform/feedback', () => ({ feedback: { select: jest.fn(), longPressMenu: jest.fn() } }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn() }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {}, surfaces: {}, scheme: 'light' }) }));
jest.mock('@/ui/motion', () => ({ useMotionReduced: () => true, timing: { press: {}, release: {} } }));
jest.mock('@/ui/motion/pressTrace', () => ({ samplePress: jest.fn() }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/ProjectBadge', () => ({ projectColorOf: () => ({ base: '#405B3F' }) }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/features/today/checkInFlow', () => ({
  blockedFeedback: jest.fn(),
  checkInWithFeedback: jest.fn(),
  undoDayCheckIns: jest.fn(),
  undoLatestCheckIn: jest.fn(),
  editLatestNote: jest.fn(),
}));

const today = '2026-12-12';
const project = { id: 'water', name: '喝水', unit: '杯', noteEnabled: false };
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  mockNow = 1765500000000;
  mockSession = null;
  useOverlayStore.setState({ sheets: [], toast: null, menu: null });
  root = createRoot();
});

afterEach(async () => {
  jest.useRealTimers();
  await act(async () => root.unmount());
});

function buttons() {
  return root.container.queryAll((node) => node.type === 'Pressable').map((node) => node.props);
}

async function card(
  count: number,
  target: number | null,
  date = today,
  onOpenDetail?: () => void,
  measure?: { mode: 'amount' | 'duration'; precision: 0 | 1 | 2; quick?: number },
) {
  const item = {
    project: measure ? { ...project, unit: measure.mode === 'duration' ? '分钟' : '毫升' } : project,
    state: {
      count,
      target,
      dayCompleted: target !== null && count >= target,
      bloomed: target !== null && count >= target,
      tapAction: target !== null && count >= target ? 'menu' : 'checkIn',
      rule: { kind: 'daily', timesPerDay: target ?? 1, ...(measure ? { measure } : {}) },
    },
    lastCheckedAt: count ? Date.parse('2026-12-12T10:00:00+08:00') : null,
  } as DayItem;
  await act(async () => root.render(<TodayCard item={item} date={date} today={today} onOpenDetail={onOpenDetail} />));
  return buttons()[0];
}

test('展示手绘物件、进度文案与右侧动作胶囊，达标后换橙花达标', async () => {
  const rowLabels = () =>
    root.container
      .queryAll((node) => node.type === 'AppText')
      .map((node) => node.props.children)
      .slice(0, 3);
  await card(14, 15);
  expect(rowLabels()).toEqual(['喝水', '14 / 15 杯', '+ 1']);
  await card(15, 15);
  expect(rowLabels()).toEqual(['喝水', '15 / 15 杯', '达标']);
  await card(0, 1);
  expect(rowLabels()).toEqual(['喝水', '每天 1 次', '打卡']);
  await card(1, 1);
  expect(rowLabels()).toEqual(['喝水', '每天 1 次', '达标']);
});

test('取消长按弹窗，改为左滑在右侧展示三个快捷按钮（改数值/明细、撤销、详情）', async () => {
  (await card(0, 1)).onPress();
  (await card(1, 3)).onPress();
  expect(checkInWithFeedback).toHaveBeenCalledTimes(2);

  const amountRow = await card(2000, 2000, today, undefined, { mode: 'amount', precision: 0, quick: 250 });
  expect(amountRow.onLongPress).toBeUndefined();
  const swipeButtons = buttons().slice(1);
  expect(swipeButtons.map((b) => b.accessibilityLabel)).toEqual(['改数值', '撤销', '详情']);

  swipeButtons[0].onPress();
  expect(mockSwipeClose).toHaveBeenCalledTimes(1);
  expect(openAmount).toHaveBeenCalledTimes(1);

  swipeButtons[1].onPress();
  expect(undoLatestCheckIn).toHaveBeenCalledWith(project.id, today);

  swipeButtons[2].onPress();
  expect(mockPush).toHaveBeenCalledWith('/project/water');

  amountRow.onPress();
  expect(openDayRecords).toHaveBeenCalledWith(project.id, today);
});

test('专注运行中时，首页胶囊倒计时每秒实时与专注页同步递减', async () => {
  jest.useFakeTimers();
  mockSession = {
    id: 'focus-1',
    projectId: project.id,
    mode: 'timer',
    target: 25 * 60,
    cutoff: 0,
    timezone: 'Asia/Shanghai',
    intervals: [{ start: mockNow, end: null }],
    status: 'running',
  };
  await card(0, 30 * 60, today, undefined, { mode: 'duration', precision: 0 });
  const textValues = () =>
    root.container.queryAll((node) => node.type === 'AppText').map((node) => node.props.children);
  expect(textValues()).toContain('25:00');

  mockNow += 15 * 1000;
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(textValues()).toContain('24:45');
});

test('未来日只提示，详情模式进入详情，过去日期允许补卡', async () => {
  (await card(0, 1, '2026-12-13')).onPress();
  expect(blockedFeedback).toHaveBeenCalledWith('future');
  const detail = jest.fn();
  (await card(0, 1, today, detail)).onPress();
  expect(detail).toHaveBeenCalledTimes(1);
  expect(checkInWithFeedback).not.toHaveBeenCalled();
  (await card(0, 1, '2026-12-11')).onPress();
  expect(checkInWithFeedback).toHaveBeenCalledWith(project, '2026-12-11', expect.any(Function));
});

test('常规主次按钮默认保持安静，不播放按钮点击音', async () => {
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
  expect(playSound).not.toHaveBeenCalled();
});
