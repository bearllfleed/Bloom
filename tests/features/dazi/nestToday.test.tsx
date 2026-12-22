import { act, createElement, Fragment } from 'react';
import { createRoot } from 'test-renderer';

import type { Nest, NestClient, NestState } from '@/domain/dazi/nest';
import type { ProjectEntity } from '@/domain/types';
import TodayScreen from '@/app/(tabs)/index';
import NestTabScreen from '@/app/(tabs)/nest';
import { markMessagesSeen, resetSeenMessages } from '@/features/dazi/nest/localDraft';
import { NestTabView } from '@/features/dazi/nest/NestTabView';
import {
  buildLinkedNestsMap,
  formatNestMessageText,
  hasUnseenNestMessages,
  openLinkedNestsSheet,
  pickLatestTodayActivity,
  useNestPawBump,
} from '@/features/today/NestTodayFeed';
import { TodayCard } from '@/features/today/TodayCard';
import { TodayHeader } from '@/features/today/TodayHeader';
import { events } from '@/services/events';
import { getDayRecords, getDayView, type DayItem } from '@/services/queries';
import { useOverlayStore } from '@/stores/overlayQueue';
import { useTodayStore } from '@/stores/todayStore';

const mockPush = jest.fn();
const mockNavigate = jest.fn();
let mockDevToolsEnabled = true;
let mockParams: Record<string, string | undefined> = {};

let nestState: NestState;
const listeners = new Set<() => void>();
function setNestState(next: NestState) {
  nestState = next;
  listeners.forEach((l) => l());
}

const mockNestClient: jest.Mocked<NestClient> = {
  getState: jest.fn(() => nestState),
  subscribe: jest.fn((listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }),
  connect: jest.fn(async () => {}),
  disconnect: jest.fn(async () => {}),
  refresh: jest.fn(async () => {}),
  projects: jest.fn(() => []),
  send: jest.fn(async () => ({
    subject: 'sub-1',
    pro: false,
    allowReminders: true,
    nests: nestState.nests,
    ownKeys: [],
  })),
  publish: jest.fn(async () => {}),
  setVisibility: jest.fn(async () => {}),
  unshare: jest.fn(async () => {}),
};

const mockOpenNestProjects = jest.fn();
jest.mock('@/features/dazi/project/NestProjects', () => ({
  openNestProjects: (...args: unknown[]) => mockOpenNestProjects(...args),
}));

jest.mock(
  '@/services/dazi/nestClient',
  () => ({
    get nestClient() {
      return mockNestClient;
    },
  }),
  { virtual: true },
);

jest.mock(
  '@/services/dazi/accountClient',
  () => ({
    accountClient: {
      restore: jest.fn(async () => {}),
    },
    useAccountState: () => ({
      configured: false,
      busy: false,
      restoring: false,
      identity: null,
      overview: null,
      error: null,
    }),
  }),
  { virtual: true },
);

jest.mock('@/features/dazi/nest/NestHome', () => ({
  NestHome: 'NestHome',
}));

jest.mock('@/platform/appVariant', () => ({
  get isDevToolsEnabled() {
    return mockDevToolsEnabled;
  },
}));

jest.mock('@/platform/clock', () => ({
  clock: {
    now: () => Date.parse('2026-12-13T09:41:00+08:00'),
    today: () => '2026-12-13',
    subscribe: () => () => {},
  },
}));

const mockKvStore = new Map<string, string>();
jest.mock('@/platform/kv', () => ({
  kv: {
    getString: (k: string) => mockKvStore.get(k),
    set: (k: string, v: string) => mockKvStore.set(k, String(v)),
    getJSON: <T,>(k: string): T | undefined => {
      const raw = mockKvStore.get(k);
      return raw ? (JSON.parse(raw) as T) : undefined;
    },
    setJSON: (k: string, v: unknown) => mockKvStore.set(k, JSON.stringify(v)),
    delete: (k: string) => mockKvStore.delete(k),
  },
}));
jest.mock('@/platform/haptics', () => ({
  haptics: { warning: jest.fn(), selection: jest.fn(), light: jest.fn(), soft: jest.fn() },
}));
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  default: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/platform/sound', () => ({
  playSound: jest.fn(),
  stopSounds: jest.fn(),
  releaseSounds: jest.fn(),
  setSoundFocusRunning: jest.fn(),
}));
jest.mock('@/services/focusService', () => ({
  useFocusSession: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = { session: null, error: null, lastCompleted: null };
    return selector ? selector(state) : state;
  },
  focusService: { clearCompleted: jest.fn() },
}));
jest.mock('@/stores/tabNavigation', () => ({
  useTabNavigation: (selector: (s: { scrollTopToken: Record<string, number> }) => unknown) =>
    selector({ scrollTopToken: { today: 0, nest: 0, stats: 0, achievements: 0 } }),
}));
jest.mock('@/services/healthWaterService', () => ({
  healthWaterService: { day: () => null },
  waterBinding: () => null,
}));
jest.mock('@/services/moodService', () => ({ moodService: { getForDate: () => null } }));
jest.mock('@/features/today/AmountSheet', () => ({ openAmount: jest.fn() }));
jest.mock('@/features/detail/DayRecordsSheet', () => ({ openDayRecords: jest.fn() }));
jest.mock('@/features/today/checkInFlow', () => ({
  blockedFeedback: jest.fn(),
  checkInWithFeedback: jest.fn(() => true),
  undoDayCheckIns: jest.fn(),
  undoLatestCheckIn: jest.fn(),
  editLatestNote: jest.fn(),
}));

const mockCheckInWithFeedback = jest.requireMock('@/features/today/checkInFlow').checkInWithFeedback as jest.Mock;

let mockDayCompleted = false;
const sampleProject = {
  id: 'p-water',
  name: '喝水',
  unit: '杯',
  motto: '多喝水',
  colorId: 'mint',
  iconId: 'water',
} as ProjectEntity;

jest.mock('@/services/queries', () => ({
  getDayView: jest.fn(() => ({
    date: '2026-12-13',
    today: '2026-12-13',
    items: [
      {
        project: sampleProject,
        state: { count: 1, target: 4, dayCompleted: false, tapAction: 'checkIn', bloomed: false, met: false },
        lastCheckedAt: null,
      },
    ],
    overview: { planned: 1, completed: 0, required: 1, isPerfect: false, level: 0 },
    empty: null,
  })),
  getCalendarBounds: jest.fn(() => ({ min: '2026-12-01', max: '2027-12-01' })),
  getDayRecords: jest.fn(() => ({
    project: sampleProject,
    date: '2026-12-13',
    records: [],
    state: { dayCompleted: mockDayCompleted },
    inRange: true,
  })),
}));

jest.mock('@/features/common/useLiveQuery', () => ({
  useLiveQuery: (fn: () => unknown) => fn(),
}));

jest.mock('@/stores/prefsStore', () => ({
  usePrefs: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      nickname: '小满',
      calendarMode: 'week',
      calendarHome: 'week',
      weekStart: 1,
      update: jest.fn(),
    }),
}));

jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  useRouter: () => ({ push: mockPush, navigate: mockNavigate }),
  useLocalSearchParams: () => mockParams,
  Redirect: 'Redirect',
}));

const mockCreateElement = createElement;
const mockFragment = Fragment;
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: ({
    ListHeaderComponent,
    data,
    renderItem,
  }: {
    ListHeaderComponent?: React.ReactNode;
    data?: DayItem[];
    renderItem?: (info: { item: DayItem; index: number }) => React.ReactNode;
  }) =>
    mockCreateElement(
      mockFragment,
      null,
      ListHeaderComponent,
      (data ?? []).map((item, index) =>
        mockCreateElement('View', { key: item.project.id }, renderItem?.({ item, index })),
      ),
    ),
  Pressable: 'Pressable',
  Image: 'Image',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  Platform: { OS: 'ios', select: (spec: Record<string, unknown>) => spec.ios ?? spec.default },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, absoluteFill: {} },
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: 'GestureDetector',
  usePanGesture: (config: unknown) => config,
}));

jest.mock('react-native-reanimated', () => {
  const AnimatedFlatList = ({
    ListHeaderComponent,
    data,
    renderItem,
  }: {
    ListHeaderComponent?: React.ReactNode;
    data?: DayItem[];
    renderItem?: (info: { item: DayItem; index: number }) => React.ReactNode;
  }) =>
    mockCreateElement(
      mockFragment,
      null,
      ListHeaderComponent,
      (data ?? []).map((item, index) =>
        mockCreateElement('View', { key: item.project.id }, renderItem?.({ item, index })),
      ),
    );
  return {
    __esModule: true,
    default: { View: 'AnimatedView', FlatList: AnimatedFlatList, ScrollView: 'ScrollView' },
    Extrapolation: { CLAMP: 'clamp' },
    ZoomIn: { duration: () => undefined },
    FadeInUp: { duration: () => undefined },
    FadeOutUp: { duration: () => undefined },
    interpolate: (v: number, input: number[], output: number[]) =>
      v <= input[0]! ? output[0]! : output[output.length - 1]!,
    interpolateColor: (p: number, _input: number[], output: string[]) =>
      p >= 1 ? output[output.length - 1]! : output[0]!,
    useAnimatedScrollHandler: () => jest.fn(),
    useAnimatedStyle: () => ({}),
    useSharedValue: (v: unknown) => ({ value: v }),
    withSequence: jest.fn(),
    withTiming: jest.fn(),
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Svg: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  G: 'G',
  Path: 'Path',
}));

jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'light',
    colors: {
      background: '#F8F8FA',
      card: '#FFFFFF',
      sunken: '#F2F3F5',
      hairline: '#E2E4E8',
      cardEdge: '#E2E4E8',
      text: '#1A1D1C',
      textSecondary: '#555A58',
      textMuted: '#888E8B',
      link: '#2F6F5E',
      accent: '#2F6F5E',
      accentSoft: '#E2F0EC',
      accentSofter: '#EEF7F4',
      danger: '#D64545',
    },
    surfaces: {},
  }),
}));

jest.mock('@/ui/motion', () => ({ useMotionReduced: () => true }));
jest.mock('@/ui/motion/useCommitPerfTrace', () => ({ useCommitPerfTrace: () => jest.fn() }));
jest.mock('@/ui/motion/pressTrace', () => ({ samplePress: jest.fn() }));
jest.mock('@/ui/motion/ContentTransition', () => ({ ContentTransition: 'ContentTransition' }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/DotPaper', () => ({ DotPaper: 'DotPaper' }));
jest.mock('@/ui/components/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'ListRow' }));
jest.mock('@/ui/components/StickerCard', () => ({
  StickerCard: ({
    children,
    onPress,
    accessibilityLabel,
  }: {
    children: React.ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
  }) => mockCreateElement('Pressable', { onPress, accessibilityLabel }, children),
}));
jest.mock('@/ui/components/TopBar', () => ({ RoundIconButton: 'RoundIconButton' }));
jest.mock('@/ui/components/BloomButton', () => ({ BloomButton: 'BloomButton' }));
jest.mock('@/ui/components/RippleFill', () => ({ RippleFill: 'RippleFill' }));
jest.mock('@/ui/components/ProjectBadge', () => ({
  ProjectBadge: 'ProjectBadge',
  projectColorOf: () => ({ base: '#5CB89A', deep: '#2F6F5E', tint: '#E7F4EE' }),
}));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/SproutMark', () => ({ SproutMark: 'SproutMark' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));
jest.mock('@/ui/windowJournal/WindowScene', () => ({ WindowScene: 'WindowScene' }));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({
  GlassSurface: 'GlassSurface',
  GlassGroup: 'GlassGroup',
}));
jest.mock('@/features/today/Calendar', () => ({ Calendar: 'Calendar' }));
jest.mock('@/features/today/PerfectDay', () => ({
  PerfectDayLayer: 'PerfectDayLayer',
  useDayFlight: () => ({
    root: { current: null },
    mark: { current: null },
    path: {},
    start: jest.fn(),
    cancel: jest.fn(),
  }),
}));
jest.mock('@/features/today/TodayEmpty', () => ({ TodayEmpty: 'TodayEmpty' }));

function makeNest(overrides: Partial<Nest> = {}): Nest {
  return {
    id: 'nest-1',
    name: '两个小懒蛋',
    pet: 'cat',
    petName: '饭团',
    me: 'm1',
    createdAt: 1000,
    members: [
      { id: 'm1', alias: '小满', owner: true },
      { id: 'm2', alias: '小雨', owner: false },
    ],
    rows: [
      {
        id: 'row-water',
        participants: [
          {
            memberId: 'm1',
            visibility: 'percent',
            name: '喝水',
            kind: 'amount',
            progress: { date: '2026-12-13', percent: 25 },
            revision: 1,
          },
          {
            memberId: 'm2',
            visibility: 'percent',
            name: '喝水',
            kind: 'amount',
            progress: { date: '2026-12-13', percent: 100 },
            revision: 1,
          },
        ],
      },
    ],
    footprints: 10,
    messages: [{ id: 'msg-1', from: 'm2', rowId: 'row-water', reaction: 'flower', date: '2026-12-13' }],
    ...overrides,
  };
}

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockDevToolsEnabled = true;
  mockParams = {};
  mockDayCompleted = false;
  resetSeenMessages();
  useOverlayStore.setState({ sheets: [], toast: null, menu: null, dialog: null });
  useTodayStore.setState({
    selectedDate: '2026-12-13',
    followsToday: true,
    jumpToken: 0,
    focusProjectId: null,
    focusToken: 0,
  });
  nestState = {
    configured: true,
    connected: true,
    offline: false,
    busy: false,
    pro: false,
    allowReminders: true,
    nests: [makeNest()],
    bindings: [{ projectId: 'p-water', nestId: 'nest-1', rowId: 'row-water', visibility: 'percent' }],
  };
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

test('开发门控关闭时今日顶栏仅保留新建与我的入口，搭子页签重定向回首页', async () => {
  mockDevToolsEnabled = false;
  await act(async () => root.render(<TodayScreen />));
  expect(root.container.queryAll((n) => n.type === 'SegmentedControl')).toHaveLength(0);
  expect(root.container.queryAll((n) => n.type === 'NestHome')).toHaveLength(0);
  const labels = root.container
    .queryAll((n) => n.type === 'Pressable')
    .map((n) => n.props.accessibilityLabel)
    .filter(Boolean);
  expect(labels).toContain('新建项目');
  expect(labels).toContain('我的');

  await act(async () => root.render(<NestTabScreen />));
  expect(root.container.queryAll((n) => n.type === 'Redirect')[0]?.props.href).toBe('/');
});

test('搭子一级页签与 NestHome 遵循对接约定：传递未读态、递增 actionKey 且回跳个人项目', async () => {
  setNestState({ ...nestState, connected: false, nests: [], bindings: [] });
  await act(async () => root.render(<NestTabView />));
  let nestHome = root.container.queryAll((n) => n.type === 'NestHome')[0];
  expect(nestHome.props.inTabBar).toBe(true);
  expect(nestHome.props.showInlineHeader).toBe(true);
  expect(nestHome.props.hasUnreadMessages).toBe(false);
  expect(nestHome.props.actionKey).toBe(0);

  // 连接并有小窝后反映未读消息，并支持打开消息/更多菜单
  await act(async () => setNestState({ ...nestState, connected: true, nests: [makeNest()] }));
  nestHome = root.container.queryAll((n) => n.type === 'NestHome')[0];
  expect(nestHome.props.hasUnreadMessages).toBe(true);

  await act(async () => nestHome.props.onPressInbox());
  nestHome = root.container.queryAll((n) => n.type === 'NestHome')[0];
  expect(nestHome.props).toMatchObject({ action: 'inbox', actionKey: 1, hasUnreadMessages: false });

  await act(async () => nestHome.props.onPressMenu());
  nestHome = root.container.queryAll((n) => n.type === 'NestHome')[0];
  expect(nestHome.props).toMatchObject({ action: 'menu', actionKey: 2 });

  // 从搭子项目点回今日，聚焦对应个人项目并跳转首页
  await act(async () => nestHome.props.onGoToProject('p-water'));
  expect(useTodayStore.getState().focusProjectId).toBe('p-water');
  expect(mockNavigate).toHaveBeenCalledWith('/');
});

test('TodayHeader 在常规与收起态正确切换品牌标题与短日期标题', async () => {
  await act(async () => root.render(<TodayHeader today="2026-12-13" selectedDate="2026-12-13" />));
  expect(root.container.queryAll((n) => n.props.accessibilityLabel === '日芽')).toHaveLength(1);
  expect(root.container.queryAll((n) => n.type === 'SproutMark')).toHaveLength(1);

  await act(async () => root.render(<TodayHeader today="2026-12-13" selectedDate="2026-12-13" compact />));
  expect(root.container.queryAll((n) => n.props.accessibilityLabel === '日芽')).toHaveLength(0);
  expect(root.container.queryAll((n) => n.props.accessibilityRole === 'header')).toHaveLength(1);
});

test('今日页动态条共享 localDraft 已读状态，点开后跳转搭子收件箱', async () => {
  const seenIds = new Set<string>();
  const isSeen = (id: string) => seenIds.has(id);
  expect(hasUnseenNestMessages(nestState, '2026-12-13', isSeen)).toBe(true);
  expect(pickLatestTodayActivity(nestState, '2026-12-13', isSeen)?.text).toBe('小雨送给你一朵小花');
  expect(
    formatNestMessageText(
      { id: 'm2', from: 'm2', rowId: 'row-water', reaction: 'encourage', phrase: 2, date: '2026-12-13' },
      makeNest(),
    ),
  ).toBe('小雨送来鼓励「一起加油呀！」');
  expect(
    formatNestMessageText(
      { id: 'm3', from: 'm2', rowId: 'row-water', reaction: 'encourage', text: '下班一起散步吗？', date: '2026-12-13' },
      makeNest(),
    ),
  ).toBe('小雨：「下班一起散步吗？」');

  // 模拟独立小窝页面已标记 msg-1 已读：今日页动态条应立即消失
  await act(async () => root.render(<TodayScreen />));
  expect(
    root.container
      .queryAll((n) => n.type === 'Pressable')
      .find((n) => String(n.props.accessibilityLabel ?? '').includes('小雨送给你一朵小花')),
  ).toBeDefined();
  await act(async () => markMessagesSeen(['msg-1']));
  expect(
    root.container
      .queryAll((n) => n.type === 'Pressable')
      .find((n) => String(n.props.accessibilityLabel ?? '').includes('小雨送给你一朵小花')),
  ).toBeUndefined();

  // 重置已读后再次点击动态条，跳转至搭子收件箱
  await act(async () => resetSeenMessages());
  const activityBtn = root.container
    .queryAll((n) => n.type === 'Pressable')
    .find((n) => String(n.props.accessibilityLabel ?? '').includes('小雨送给你一朵小花'));
  expect(activityBtn).toBeDefined();
  await act(async () => activityBtn?.props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/dazi', params: { inbox: '1', nestId: 'nest-1' } });
});

test('我的卡片已分享小头像拥有独立热区，点击不触发打卡', async () => {
  const item = (getDayView('2026-12-13') as { items: DayItem[] }).items[0];
  const linked = Array.from(buildLinkedNestsMap(nestState).get('p-water') ?? []);
  const onPressLinked = jest.fn();

  await act(async () =>
    root.render(
      <TodayCard
        item={item}
        date="2026-12-13"
        today="2026-12-13"
        linkedNests={linked}
        onPressLinkedNests={onPressLinked}
      />,
    ),
  );

  const badgeHotspot = root.container
    .queryAll((n) => n.type === 'Pressable')
    .find((n) => n.props.accessibilityLabel === '查看「喝水」关联搭子');
  expect(badgeHotspot).toBeDefined();

  await act(async () => badgeHotspot?.props.onPress({ stopPropagation: jest.fn() }));
  expect(onPressLinked).toHaveBeenCalledWith(sampleProject);
  expect(mockCheckInWithFeedback).not.toHaveBeenCalled();

  // 打开关联搭子面板后可跳转小窝或管理关联
  const onOpenNest = jest.fn();
  openLinkedNestsSheet(sampleProject, linked, onOpenNest);
  const sheet = useOverlayStore.getState().sheets[0];
  await act(async () => root.render(sheet.render(jest.fn())));
  const manageBtn = root.container.queryAll((n) => n.type === 'CandyButton').find((n) => n.props.label === '管理关联');
  await act(async () => manageBtn?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'share', projectId: 'p-water' });
});

test('碰爪反馈在首次达标时非阻塞提示且不覆盖撤销条，撤销后收起且同日不重复提示', async () => {
  let currentBanner: ReturnType<typeof useNestPawBump> = null;
  function Probe({ state }: { state: NestState }) {
    currentBanner = useNestPawBump('2026-12-13', state);
    return null;
  }

  // 初次连接且已有历史 pawDate 时不误触发（独立挂载实例）
  const probeRoot = createRoot();
  const alreadyBumped = { ...nestState, nests: [makeNest({ pawDate: '2026-12-13' })] };
  await act(async () => probeRoot.render(<Probe state={alreadyBumped} />));
  expect(currentBanner).toBeNull();
  await act(async () => probeRoot.unmount());

  // 正常未碰爪状态挂载
  await act(async () => root.render(<Probe state={nestState} />));
  expect(currentBanner).toBeNull();

  // 模拟保留了原撤销 Toast
  useOverlayStore.getState().toast !== null ||
    useOverlayStore.setState({ toast: { id: 1, message: '喝水 · 已打卡', actionLabel: '撤销', durationMs: 3000 } });

  // 本地打卡完成项目且搭子已完成 -> 触发碰爪，且不覆盖原撤销 Toast
  mockDayCompleted = true;
  expect(getDayRecords('p-water', '2026-12-13')?.state.dayCompleted).toBe(true);
  await act(async () => events.emit({ type: 'checkinChanged', projectId: 'p-water', date: '2026-12-13' }));
  expect(currentBanner).toEqual({ nestId: 'nest-1', petName: '饭团', pet: 'cat' });
  expect(useOverlayStore.getState().toast?.actionLabel).toBe('撤销');

  // 撤销打卡后立即收起碰爪条
  mockDayCompleted = false;
  await act(async () => events.emit({ type: 'checkinChanged', projectId: 'p-water', date: '2026-12-13' }));
  expect(currentBanner).toBeNull();

  // 同一天再次完成不重复弹碰爪
  mockDayCompleted = true;
  await act(async () => events.emit({ type: 'checkinChanged', projectId: 'p-water', date: '2026-12-13' }));
  expect(currentBanner).toBeNull();
});
