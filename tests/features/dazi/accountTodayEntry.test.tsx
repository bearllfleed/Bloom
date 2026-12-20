import { act, useSyncExternalStore } from 'react';
import { createRoot } from 'test-renderer';

import TodayScreen from '@/app/(tabs)/index';
import NestTabScreen from '@/app/(tabs)/nest';
import type { NestState } from '@/domain/dazi/nest';
import type { AccountClient, AccountClientState } from '@/features/dazi/account/types';

const mockPush = jest.fn();
let mockDevToolsEnabled = true;
let mockParams: Record<string, string | undefined> = {};

let mockAccountState: AccountClientState;
const mockAccountListeners = new Set<() => void>();
const mockUseSyncExternalStore = useSyncExternalStore;

const mockAccountClient: jest.Mocked<AccountClient> = {
  getState: jest.fn(() => mockAccountState),
  subscribe: jest.fn((listener: () => void) => {
    mockAccountListeners.add(listener);
    return () => mockAccountListeners.delete(listener);
  }),
  restore: jest.fn(async () => {}),
  requestCode: jest.fn(async () => ({
    challengeId: 'ch-1',
    expiresAt: Date.parse('2026-12-15T12:15:00+08:00'),
    retryAfterSeconds: 60,
  })),
  verifyCode: jest.fn(async () => {}),
  refreshOverview: jest.fn(async () => {}),
  revokeDevice: jest.fn(async () => {}),
  logout: jest.fn(async () => {}),
};

const mockNestState: NestState = {
  configured: true,
  connected: false,
  offline: false,
  busy: false,
  pro: false,
  allowReminders: true,
  nests: [],
  bindings: [],
};

jest.mock('@/platform/appVariant', () => ({
  get isDevToolsEnabled() {
    return mockDevToolsEnabled;
  },
}));

jest.mock(
  '@/services/dazi/accountClient',
  () => ({
    get accountClient() {
      return mockAccountClient;
    },
    useAccountState: () =>
      mockUseSyncExternalStore(
        (listener: () => void) => {
          mockAccountListeners.add(listener);
          return () => mockAccountListeners.delete(listener);
        },
        () => mockAccountState,
        () => mockAccountState,
      ),
  }),
  { virtual: true },
);

jest.mock('@/features/dazi/nest/useNestClient', () => ({
  useNestState: () => mockNestState,
}));

jest.mock('@/features/dazi/nest/NestHome', () => ({
  NestHome: 'NestHome',
}));

jest.mock('@/features/dazi/nest/localDraft', () => ({
  markMessagesSeen: jest.fn(),
  useSeenMessageCheck: () => () => true,
}));

jest.mock('@/features/dazi/project/NestPetAvatar', () => ({
  NestPetAvatar: 'NestPetAvatar',
}));

jest.mock('@/features/today/NestTodayFeed', () => ({
  NestActivityBanner: 'NestActivityBanner',
  NestPawBanner: 'NestPawBanner',
  buildLinkedNestsMap: () => new Map(),
  hasUnseenNestMessages: () => false,
  openLinkedNestsSheet: jest.fn(),
  pickLatestTodayActivity: () => null,
  useNestPawBump: () => null,
}));

jest.mock('@/features/today/Calendar', () => ({ Calendar: 'Calendar' }));
jest.mock('@/features/today/TodayCard', () => ({ TodayCard: 'TodayCard' }));
jest.mock('@/features/today/TodayEmpty', () => ({ TodayEmpty: 'TodayEmpty' }));
jest.mock('@/features/today/TodayHeader', () => ({ TODAY_HEADER_HEIGHT: 62, TodayHeader: 'TodayHeader' }));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({
  GlassSurface: 'GlassSurface',
  GlassGroup: 'GlassGroup',
}));
jest.mock('@/features/today/PerfectDay', () => ({
  PerfectDayLayer: 'PerfectDayLayer',
  useDayFlight: () => ({
    root: { current: null },
    mark: { current: null },
    path: null,
    start: jest.fn(),
    cancel: jest.fn(),
  }),
}));
jest.mock('@/features/today/celebration', () => ({
  usePlanted: (s: (x: { projectId: string | null; clear: () => void }) => unknown) =>
    s({ projectId: null, clear: jest.fn() }),
}));
jest.mock('@/features/mood/MoodFace', () => ({ MoodFaceIcon: 'MoodFaceIcon' }));
jest.mock('@/features/mood/links', () => ({ readMoodPath: () => '/mood', writeMoodPath: () => '/mood/editor' }));
jest.mock('@/services/queries', () => ({
  getDayView: () => ({
    date: '2026-12-15',
    today: '2026-12-15',
    items: [],
    overview: { planned: 0, completed: 0, required: 0, isPerfect: false, level: 0 },
    empty: 'noProjects',
  }),
  getCalendarBounds: () => ({ min: '2026-12-01', max: '2027-12-01' }),
}));
jest.mock('@/services/moodService', () => ({ moodService: { getForDate: () => null } }));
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
jest.mock('@/platform/feedback', () => ({
  feedback: { petAnimal: jest.fn(), checkIn: jest.fn(), undo: jest.fn() },
}));
jest.mock('@/features/common/useLiveQuery', () => ({ useLiveQuery: (fn: () => unknown) => fn() }));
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
jest.mock('@/stores/todayStore', () => ({
  useTodayStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      selectedDate: '2026-12-15',
      jumpToken: 0,
      focusProjectId: null,
      focusToken: 0,
      select: jest.fn(),
      backToToday: jest.fn(),
    }),
}));

jest.mock('@/platform/clock', () => ({
  clock: {
    now: () => Date.parse('2026-12-15T12:00:00+08:00'),
    today: () => '2026-12-15',
    subscribe: () => () => {},
  },
}));
jest.mock('@/platform/haptics', () => ({ haptics: { selection: jest.fn(), warning: jest.fn() } }));
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  useRouter: () => ({ push: mockPush, navigate: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  Redirect: 'Redirect',
}));
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: 'FlatList',
  Pressable: 'Pressable',
  Image: 'Image',
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: 'GestureDetector',
  usePanGesture: (c: unknown) => c,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView', FlatList: 'FlatList', ScrollView: 'ScrollView' },
  Extrapolation: { CLAMP: 'clamp' },
  ZoomIn: { duration: () => undefined },
  interpolate: (_v: number, _i: number[], o: number[]) => o[0]!,
  interpolateColor: (_v: number, _i: number[], o: string[]) => o[0]!,
  useAnimatedScrollHandler: () => jest.fn(),
  useAnimatedStyle: () => ({}),
  useSharedValue: (v: unknown) => ({ value: v }),
}));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/ui/motion', () => ({ useMotionReduced: () => true }));
jest.mock('@/ui/motion/ContentTransition', () => ({ ContentTransition: 'ContentTransition' }));
jest.mock('@/ui/motion/useCommitPerfTrace', () => ({ useCommitPerfTrace: () => jest.fn() }));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'light',
    colors: {
      background: '#F5F6F4',
      card: '#FFFFFF',
      cardEdge: '#DDDDDD',
      hairline: '#DDDDDD',
      link: '#2F6F5E',
      textMuted: '#888888',
    },
  }),
}));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/DotPaper', () => ({ DotPaper: 'DotPaper' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));
jest.mock('@/ui/windowJournal/WindowScene', () => ({ WindowScene: 'WindowScene' }));

function allText(root: ReturnType<typeof createRoot>): string {
  return root.container
    .queryAll((node) => node.type === 'AppText')
    .map((node) => {
      const children = node.props.children;
      return Array.isArray(children) ? children.join('') : String(children ?? '');
    })
    .join('\n');
}

function findPressable(root: ReturnType<typeof createRoot>, label: string) {
  return root.container
    .queryAll((node) => node.type === 'Pressable')
    .find((node) => node.props.accessibilityLabel === label);
}

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  mockDevToolsEnabled = true;
  mockParams = {};
  mockAccountState = {
    configured: true,
    busy: false,
    restoring: false,
    identity: null,
    overview: null,
    error: null,
  };
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

test('今日页个人视图不干扰单机，搭子一级页签不再堆叠账号横幅或测试身份说明', async () => {
  await act(async () => root.render(<TodayScreen />));
  expect(findPressable(root, '找回小窝与搭子账号')).toBeUndefined();
  expect(root.container.queryAll((n) => n.type === 'SegmentedControl')).toHaveLength(0);

  // 搭子一级页签直接展示 NestHome，不出现账号横幅或测试身份说明
  await act(async () => root.render(<NestTabScreen />));
  expect(root.container.queryAll((n) => n.type === 'NestHome')).toHaveLength(1);
  expect(findPressable(root, '找回小窝与搭子账号')).toBeUndefined();
  const text = allText(root);
  expect(text).not.toContain('测试小窝与邮箱账号分开使用');
  expect(text).not.toContain('换手机了？');

  // 门控关闭时搭子一级页签重定向回首页
  mockDevToolsEnabled = false;
  await act(async () => root.render(<NestTabScreen />));
  expect(root.container.queryAll((n) => n.type === 'NestHome')).toHaveLength(0);
  expect(root.container.queryAll((n) => n.type === 'Redirect')[0]?.props.href).toBe('/');
});
