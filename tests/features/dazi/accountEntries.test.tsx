import { act, useSyncExternalStore } from 'react';
import { createRoot } from 'test-renderer';

import type { NestState } from '@/domain/dazi/nest';
import type { AccountClient, AccountClientState } from '@/features/dazi/account/types';
import DaziAccountRoute from '@/app/dazi/account';
import DaziDevicesRoute from '@/app/dazi/devices';
import DaziRecoveryNestDetailRoute from '@/app/dazi/recovery-nest/[id]';
import MeScreen from '@/app/(tabs)/me';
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

const mockUpdatePrefs = jest.fn();
jest.mock('@/stores/prefsStore', () => ({
  usePrefs: (selector: (s: { nickname: string; avatarId: string; update: typeof mockUpdatePrefs }) => unknown) =>
    selector({ nickname: '小鹿', avatarId: 'plain', update: mockUpdatePrefs }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, navigate: mockNavigate }),
  useLocalSearchParams: () => mockSearchParams,
  Redirect: 'Redirect',
  Stack: 'Stack',
}));

jest.mock('react-native', () => ({
  View: 'View',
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

function findButton(root: ReturnType<typeof createRoot>, label: string) {
  return root.container.queryAll((node) => node.type === 'CandyButton').find((node) => node.props.label === label);
}

function findListRow(root: ReturnType<typeof createRoot>, label: string) {
  return root.container.queryAll((node) => node.type === 'ListRow').find((node) => node.props.label === label);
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
  await act(async () => recoverBtn?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/account?from=welcome');

  // 单机主按钮不受影响
  await act(async () => findButton(root, '开始使用')?.props.onPress());
  expect(mockUpdatePrefs).toHaveBeenCalledWith({ nickname: '', onboarded: true });
  expect(mockReplace).toHaveBeenCalledWith('/');

  // 关闭开发门控后不展示搭子入口
  mockDevToolsEnabled = false;
  await act(async () => root.render(<WelcomeScreen />));
  expect(findButton(root, '换手机了？找回原来的小窝')).toBeUndefined();
});

test('我的页挂载调用 restore，搭子账号与测试小窝入口分开展示并反映脱敏状态', async () => {
  await act(async () => root.render(<MeScreen />));
  expect(mockAccountClient.restore).toHaveBeenCalledTimes(1);

  const testNestRow = findListRow(root, '测试小窝');
  const accountRow = findListRow(root, '搭子账号');
  expect(testNestRow).toBeDefined();
  expect(testNestRow?.props.value).toBe('搭子体验');
  expect(accountRow).toBeDefined();
  expect(accountRow?.props.value).toBe('找回小窝');

  await act(async () => testNestRow?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi');
  await act(async () => accountRow?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/account');

  // 恢复中 -> 已登录脱敏邮箱 -> 未配置
  await act(async () => {
    setAccountState({ ...mockAccountState, restoring: true });
  });
  expect(findListRow(root, '搭子账号')?.props.value).toBe('恢复中…');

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
  expect(findListRow(root, '搭子账号')?.props.value).toBe('未配置');

  // 门控关闭时彻底隐藏
  mockDevToolsEnabled = false;
  await act(async () => root.render(<MeScreen />));
  expect(findListRow(root, '测试小窝')).toBeUndefined();
  expect(findListRow(root, '搭子账号')).toBeUndefined();
});

test('NestHomeScreen 提供适配登录态的账号入口，所有账号路由受开发门控保护', async () => {
  await act(async () => root.render(<NestHomeScreen />));
  expect(mockAccountClient.restore).toHaveBeenCalled();
  const entry = findPressable(root, '找回小窝与搭子账号');
  expect(entry).toBeDefined();
  await act(async () => entry?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/account');

  await act(async () => {
    setAccountState({
      ...mockAccountState,
      identity: { subject: 'sub-secret', deviceId: 'dev-secret', maskedEmail: 'a***@example.com' },
    });
  });
  expect(findPressable(root, '搭子账号，a***@example.com')).toBeDefined();

  mockDevToolsEnabled = false;
  mockSearchParams = { id: 'nest-1' };
  for (const el of [
    <DaziAccountRoute key="acc" />,
    <DaziDevicesRoute key="dev" />,
    <DaziRecoveryNestDetailRoute key="detail" />,
  ]) {
    await act(async () => root.render(el));
    const redirect = root.container.queryAll((n) => n.type === 'Redirect')[0];
    expect(redirect?.props.href).toBe('/');
  }
});
