import { act, useSyncExternalStore } from 'react';
import { createRoot } from 'test-renderer';

import type { NestState } from '@/domain/dazi/nest';
import type { AccountClient, AccountClientState } from '@/features/dazi/account/types';
import DaziAccountRoute from '@/app/dazi/account';
import DaziDevicesRoute from '@/app/dazi/devices';
import MeScreen from '@/app/me';
import PreferencesScreen from '@/app/settings/preferences';
import WelcomeScreen from '@/app/welcome';
import { NestHomeScreen } from '@/features/dazi/nest/NestHomeScreen';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockNavigate = jest.fn();

let mockDevToolsEnabled = true;
let mockSearchParams: Record<string, string | undefined> = {};

let mockAccountState: AccountClientState;
const mockAccountListeners = new Set<() => void>();
const mockUseSyncExternalStore = useSyncExternalStore;

function setAccountState(next: AccountClientState) {
  mockAccountState = next;
  mockAccountListeners.forEach((l) => l());
}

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
  useSeenMessageCheck: () => () => true,
}));

jest.mock('@/features/common/useLiveQuery', () => ({
  useLiveQuery: (fn: () => unknown) => fn(),
}));

jest.mock('@/services/lifecycleService', () => ({
  companionDays: () => 12,
}));

jest.mock('@/services/backupService', () => ({
  backupService: {
    status: () => ({ due: false, label: '3 天前', daysAgo: 3 }),
  },
}));

jest.mock('@/services/changelogService', () => ({
  markChangelogSeen: jest.fn(),
}));

jest.mock('@/features/settings/ProfileSheet', () => ({
  openProfileSheet: jest.fn(),
}));

jest.mock('@/platform/notifications', () => ({
  notifications: {
    permission: jest.fn(async () => 'granted'),
  },
}));

jest.mock('@/platform/clock', () => ({
  clock: {
    now: () => Date.parse('2026-12-15T12:00:00+08:00'),
    today: () => '2026-12-15',
    subscribe: () => () => {},
  },
}));

jest.mock('@/platform/haptics', () => ({
  haptics: { selection: jest.fn(), warning: jest.fn(), success: jest.fn() },
}));

jest.mock('@/platform/kv', () => ({
  kv: { getString: () => undefined, setString: jest.fn() },
}));
jest.mock('@/platform/sound', () => ({
  playSound: jest.fn(),
  stopSounds: jest.fn(),
  releaseSounds: jest.fn(),
  setSoundFocusRunning: jest.fn(),
}));
jest.mock('@/services/reminderService', () => ({
  reminderService: { kick: jest.fn() },
}));
const mockUpdatePrefs = jest.fn();
jest.mock('@/stores/prefsStore', () => ({
  usePrefs: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      nickname: '小鹿',
      avatarId: 'plain',
      appearance: 'system',
      themeColor: 'sage',
      customTheme: null,
      weekStart: 1,
      dayEndHour: 0,
      calendarHome: 'remember',
      haptics: true,
      sound: false,
      update: mockUpdatePrefs,
    };
    return selector ? selector(state) : state;
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, navigate: mockNavigate }),
  useLocalSearchParams: () => mockSearchParams,
  Redirect: 'Redirect',
  Stack: 'Stack',
}));

jest.mock('react-native', () => ({
  View: 'View',
  Image: 'Image',
  ScrollView: 'ScrollView',
  Pressable: 'Pressable',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  RefreshControl: 'RefreshControl',
  Keyboard: { dismiss: jest.fn(), isVisible: () => false },
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'ios' },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { delay: () => ({ duration: () => undefined }) },
  useAnimatedStyle: () => ({}),
  useSharedValue: (v: unknown) => ({ value: v }),
  withDelay: (_d: unknown, v: unknown) => v,
  withSequence: (...args: unknown[]) => args[0],
  withSpring: (v: unknown) => v,
  withTiming: (v: unknown) => v,
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  G: 'G',
  Path: 'Path',
  Rect: 'Rect',
}));

jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => true,
  springs: { gentle: {}, bouncy: {} },
}));
jest.mock('@/ui/motion/idle', () => ({ useIdleMotion: () => false }));
jest.mock('@/ui/motion/useKeyboardHeight', () => ({ useKeyboardHeight: () => 0 }));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'light',
    colors: {
      background: '#F5F6F4',
      card: '#FFFFFF',
      sunken: '#EFEFEF',
      hairline: '#DDDDDD',
      cardEdge: '#DDDDDD',
      text: '#111111',
      textSecondary: '#555555',
      textMuted: '#888888',
      link: '#2F6F5E',
      primary: '#2F6F5E',
      primaryEdge: '#235346',
      onPrimary: '#FFFFFF',
      accent: '#2F6F5E',
      accentSoft: '#E2F0EC',
      accentSofter: '#EEF7F4',
      weak: '#EEEEEE',
      warning: '#D98A1A',
      danger: '#D64545',
      success: '#2F8F6B',
    },
    surfaces: {},
  }),
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/DotPaper', () => ({ DotPaper: 'DotPaper' }));
jest.mock('@/ui/components/StickerCard', () => ({ StickerCard: 'StickerCard' }));
jest.mock('@/ui/components/TopBar', () => ({ TopBar: 'TopBar', RoundIconButton: 'RoundIconButton' }));
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'ListRow' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/CandySwitch', () => ({ CandySwitch: 'CandySwitch' }));
jest.mock('@/ui/components/TextField', () => ({ TextField: 'TextField' }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardForm: 'KeyboardForm',
  KeyboardScrollView: 'KeyboardScrollView',
}));
jest.mock('@/ui/components/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/ui/illustrations/Duoduo', () => ({ Duoduo: 'Duoduo' }));
jest.mock('@/ui/illustrations/DuoduoAvatar', () => ({ DuoduoAvatar: 'DuoduoAvatar' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/icons/ProjectIcon', () => ({ ProjectIcon: 'ProjectIcon' }));
jest.mock('@/ui/windowJournal/SketchPrimitives', () => ({
  SketchBox: 'SketchBox',
  SketchButton: 'SketchButton',
  SketchInputBox: 'SketchInputBox',
  SketchTabs: 'SketchTabs',
  SketchRow: 'SketchRow',
  SketchChip: 'SketchChip',
  SketchUnderline: 'SketchUnderline',
  WashiTape: 'WashiTape',
  useSketchPalette: () => ({
    cardFill: '#FFFBF2',
    ink: '#ccc',
    inkSoft: '#ddd',
    trackFill: '#eee',
    mossMid: '#51694B',
  }),
}));

function findButton(root: ReturnType<typeof createRoot>, label: string) {
  return root.container
    .queryAll((node) => node.type === 'CandyButton' || node.type === 'SketchButton')
    .find((node) => node.props.label === label);
}

function findListRow(root: ReturnType<typeof createRoot>, label: string) {
  return root.container
    .queryAll((node) => node.type === 'ListRow' || node.type === 'SketchRow')
    .find((node) => node.props.label === label);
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
  mockSearchParams = {};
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

test('welcome 页在开发门控开启时提供不干扰单机的找回入口，关闭时不暴露', async () => {
  await act(async () => root.render(<WelcomeScreen />));
  const recoverBtn = findButton(root, '换手机了？找回原来的小窝');
  expect(recoverBtn).toBeDefined();
  expect(recoverBtn?.props.variant).toBe('text');
  const input = root.container.queryAll((n) => n.type === 'TextField')[0]!;
  for (const invalid of ['', '   ', '　\u200b']) {
    await act(async () => input.props.onChangeText(invalid));
    expect(findButton(root, '开始使用')?.props.disabled).toBe(true);
    await act(async () => findButton(root, '开始使用')?.props.onPress());
    await act(async () => findButton(root, '换手机了？找回原来的小窝')?.props.onPress());
    expect(mockUpdatePrefs).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  }
  await act(async () => input.props.onChangeText(' 小雨 '));
  await act(async () => findButton(root, '换手机了？找回原来的小窝')?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/account?from=welcome');

  // 单机主按钮不受影响
  await act(async () => findButton(root, '开始使用')?.props.onPress());
  expect(mockUpdatePrefs).toHaveBeenCalledWith({ nickname: '小雨', onboarded: true });
  expect(mockUpdatePrefs).toHaveBeenCalledTimes(2);

  // 关闭开发门控后不展示搭子入口
  mockDevToolsEnabled = false;
  await act(async () => root.render(<WelcomeScreen />));
  expect(findButton(root, '换手机了？找回原来的小窝')).toBeUndefined();
});

test('我的页展示独立搭子账号入口而非测试小窝，偏好设置同步反映脱敏状态并受门控保护', async () => {
  await act(async () => root.render(<MeScreen />));
  expect(findListRow(root, '日芽 Pro')).toBeDefined();
  expect(findListRow(root, '测试小窝')).toBeUndefined();
  const meAccountRow = findListRow(root, '搭子账号');
  expect(meAccountRow).toBeDefined();
  expect(meAccountRow?.props.value).toBe('登录 / 找回');
  await act(async () => meAccountRow?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/account');
  mockPush.mockClear();

  // 偏好设置同样反映搭子账号状态，且外观只保留浅色/深色/跟随系统（不含主题色选择器）
  await act(async () => root.render(<PreferencesScreen />));
  expect(mockAccountClient.restore).toHaveBeenCalled();
  expect(root.container.queryAll((n) => n.props?.accessibilityRole === 'radiogroup')).toHaveLength(0);
  const prefTexts = root.container
    .queryAll((n) => n.type === 'AppText')
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')))
    .join('\n');
  expect(prefTexts).not.toContain('主题色');

  const accountRow = findListRow(root, '搭子账号');
  expect(accountRow).toBeDefined();
  expect(accountRow?.props.value).toBe('登录 / 找回');
  await act(async () => accountRow?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/account');

  // 检查中 -> 已登录脱敏邮箱 -> 未开启
  await act(async () => {
    setAccountState({ ...mockAccountState, restoring: true });
  });
  expect(findListRow(root, '搭子账号')?.props.value).toBe('检查中…');

  await act(async () => {
    setAccountState({
      ...mockAccountState,
      restoring: false,
      identity: { subject: 'sub-secret', deviceId: 'dev-secret', maskedEmail: 'a***@example.com' },
    });
  });
  expect(findListRow(root, '搭子账号')?.props.value).toBe('a***@example.com');

  await act(async () => {
    setAccountState({ ...mockAccountState, configured: false, identity: null });
  });
  expect(findListRow(root, '搭子账号')?.props.value).toBe('未开启');

  // 门控关闭时两处都彻底隐藏
  mockDevToolsEnabled = false;
  await act(async () => root.render(<PreferencesScreen />));
  expect(findListRow(root, '搭子账号')).toBeUndefined();
  await act(async () => root.render(<MeScreen />));
  expect(findListRow(root, '日芽 Pro')).toBeUndefined();
  expect(findListRow(root, '搭子账号')).toBeUndefined();
});

test('NestHomeScreen 不展示账号横幅，所有账号路由受开发门控保护', async () => {
  await act(async () => root.render(<NestHomeScreen />));
  expect(findPressable(root, '找回小窝与搭子账号')).toBeUndefined();

  mockDevToolsEnabled = false;
  mockSearchParams = { id: 'nest-1' };
  for (const el of [<DaziAccountRoute key="acc" />, <DaziDevicesRoute key="dev" />]) {
    await act(async () => root.render(el));
    const redirect = root.container.queryAll((n) => n.type === 'Redirect')[0];
    expect(redirect?.props.href).toBe('/');
  }
});
