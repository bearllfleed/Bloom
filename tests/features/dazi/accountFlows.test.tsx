import { act, useSyncExternalStore } from 'react';
import { createRoot } from 'test-renderer';

import type { RecoveryOverviewData } from '@/domain/dazi/recoveryContract';
import { AccountDevicesScreen } from '@/features/dazi/account/AccountDevicesScreen';
import { AccountHomeScreen } from '@/features/dazi/account/AccountHomeScreen';
import { RecoveryNestDetailScreen } from '@/features/dazi/account/RecoveryNestDetailScreen';
import type { AccountClient, AccountClientState } from '@/features/dazi/account/types';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockWindow = { width: 390, height: 844, fontScale: 1 };

let mockAccountState: AccountClientState;
const mockListeners = new Set<() => void>();
const mockUseSyncExternalStore = useSyncExternalStore;

function setAccountState(next: AccountClientState) {
  mockAccountState = next;
  mockListeners.forEach((l) => l());
}

const mockAccountClient: jest.Mocked<AccountClient> = {
  getState: jest.fn(() => mockAccountState),
  subscribe: jest.fn((listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  }),
  restore: jest.fn(async () => {}),
  requestCode: jest.fn(async () => ({
    challengeId: 'ch-login-1',
    expiresAt: Date.parse('2026-12-15T12:15:00+08:00'),
    retryAfterSeconds: 30,
  })),
  verifyCode: jest.fn(async () => {}),
  refreshOverview: jest.fn(async () => {}),
  revokeDevice: jest.fn(async () => {}),
  logout: jest.fn(async () => {}),
};

jest.mock(
  '@/services/dazi/accountClient',
  () => ({
    get accountClient() {
      return mockAccountClient;
    },
    useAccountState: () =>
      mockUseSyncExternalStore(
        (listener: () => void) => {
          mockListeners.add(listener);
          return () => mockListeners.delete(listener);
        },
        () => mockAccountState,
        () => mockAccountState,
      ),
  }),
  { virtual: true },
);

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

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
}));

jest.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  Pressable: 'Pressable',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn(), isVisible: () => false },
  useWindowDimensions: () => mockWindow,
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'ios' },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useAnimatedStyle: () => ({}),
  useSharedValue: (v: unknown) => ({ value: v }),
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
  useMotionReduced: () => false,
  springs: { gentle: {}, bouncy: {} },
}));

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
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/TextField', () => ({ TextField: 'TextField' }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardForm: 'KeyboardForm',
  KeyboardScrollView: 'KeyboardScrollView',
}));
jest.mock('@/ui/components/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/ui/illustrations/Duoduo', () => ({ Duoduo: 'Duoduo' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/icons/ProjectIcon', () => ({ ProjectIcon: 'ProjectIcon' }));

function allText(root: ReturnType<typeof createRoot>): string {
  return root.container
    .queryAll((node) => node.type === 'AppText')
    .map((node) => {
      const children = node.props.children;
      return Array.isArray(children) ? children.join('') : String(children ?? '');
    })
    .join('\n');
}

function findButton(root: ReturnType<typeof createRoot>, label: string) {
  return root.container.queryAll((node) => node.type === 'CandyButton').find((node) => node.props.label === label);
}

function sampleOverview(): RecoveryOverviewData {
  return {
    deviceRole: 'read_only',
    currentDeviceId: 'dev-cur-secret-1',
    syncOwnerDevice: {
      deviceId: 'dev-old-secret-2',
      label: 'iPhone 15 旧机',
      platform: 'ios',
      role: 'sync_owner',
      lastSeenAt: Date.parse('2026-12-15T09:30:00+08:00'),
    },
    devices: [
      {
        deviceId: 'dev-cur-secret-1',
        label: 'Pixel 9 新机',
        platform: 'android',
        role: 'read_only',
        lastSeenAt: Date.parse('2026-12-15T12:00:00+08:00'),
      },
      {
        deviceId: 'dev-old-secret-2',
        label: 'iPhone 15 旧机',
        platform: 'ios',
        role: 'sync_owner',
        lastSeenAt: Date.parse('2026-12-15T09:30:00+08:00'),
      },
      {
        deviceId: 'dev-revoked-secret-3',
        label: 'iPad mini 备用',
        platform: 'ios',
        role: 'revoked',
        lastSeenAt: Date.parse('2026-12-10T10:00:00+08:00'),
        revokedAt: Date.parse('2026-12-11T10:00:00+08:00'),
      },
    ],
    entitlement: {
      tier: 'free',
      crossNestShareAllowed: false,
      maxJoinedNests: 2,
      maxNestCapacity: 6,
      resolvedAt: Date.parse('2026-12-15T12:00:00+08:00'),
    },
    nests: [
      {
        id: 'nest-fantuan',
        name: '饭团小窝',
        pet: 'cat',
        petName: '饭团',
        me: 'm-me',
        createdAt: Date.parse('2026-12-01T08:00:00+08:00'),
        members: [
          { id: 'm-me', alias: '小满', owner: true },
          { id: 'm-friend', alias: '阿杰', owner: false },
        ],
        footprints: 13,
        pawDate: '2026-12-15',
        messages: [{ id: 'msg-1', from: 'm-friend', rowId: 'row-water', reaction: 'flower', date: '2026-12-15' }],
        rows: [
          {
            id: 'row-water',
            participants: [
              {
                memberId: 'm-me',
                visibility: 'detail',
                name: '喝水',
                kind: 'amount',
                progress: { date: '2026-12-15', percent: 75, detail: { value: 1500, target: 2000, unit: '毫升' } },
                revision: 5,
                syncState: 'active',
              },
              {
                memberId: 'm-friend',
                visibility: 'percent',
                name: '喝水',
                kind: 'amount',
                progress: { date: '2026-12-15', percent: 60 },
                revision: 4,
                syncState: 'active',
              },
            ],
          },
          {
            id: 'row-private-secret',
            participants: [
              {
                memberId: 'm-friend',
                visibility: 'private',
                progress: { date: '2026-12-15', percent: 50 },
                revision: 2,
                syncState: 'active',
              },
            ],
          },
          {
            id: 'row-paused-secret',
            participants: [
              {
                memberId: 'm-friend',
                visibility: 'private',
                revision: 3,
                syncState: 'paused',
              },
            ],
          },
        ],
      },
    ],
    grants: [
      {
        nestId: 'nest-fantuan',
        nestName: '饭团小窝',
        memberCount: 2,
        rowId: 'row-water',
        projectKey: 'pk-secret-key-999',
        grantId: 'grant-secret-id-888',
        grantVersion: 2,
        syncState: 'active',
        revision: 5,
        acceptedEpoch: 0,
        visibility: 'detail',
        name: '喝水',
        kind: 'amount',
        updatedAt: Date.parse('2026-12-15T12:00:00+08:00'),
      },
    ],
  };
}

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockWindow = { width: 390, height: 844, fontScale: 1 };
  useOverlayStore.setState({ sheets: [], toast: null, menu: null, dialog: null });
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
  jest.useRealTimers();
});

function assertNoBannedJargon(text: string) {
  for (const banned of ['M1', 'M2', 'V2', 'V3', '隔离', '凭据', '显式', '服务端', 'Apple', 'apple']) {
    expect(text).not.toContain(banned);
  }
}

test('无服务、恢复中、离线重试与空数据态完整呈现且不出现内部术语', async () => {
  // 1. 无服务
  setAccountState({ ...mockAccountState, configured: false });
  await act(async () => root.render(<AccountHomeScreen from="welcome" />));
  expect(mockAccountClient.restore).toHaveBeenCalled();
  const unconfiguredText = allText(root);
  expect(unconfiguredText).toContain('暂未开启搭子账号');
  assertNoBannedJargon(unconfiguredText);
  expect(findButton(root, '导入个人备份（.bloom）')).toBeDefined();
  expect(findButton(root, '继续单机使用')).toBeDefined();

  // 2. 恢复中
  await act(async () => {
    setAccountState({ ...mockAccountState, configured: true, restoring: true });
  });
  expect(allText(root)).toContain('正在检查账号状态…');

  // 3. 离线错误重试（仅展示一处错误提示，不重复堆叠）
  await act(async () => {
    setAccountState({ ...mockAccountState, restoring: false, error: '当前离线，无法连接账号服务' });
  });
  const errorAlerts = root.container.queryAll((n) => n.props.accessibilityRole === 'alert');
  expect(errorAlerts).toHaveLength(1);
  expect(allText(root)).toContain('当前离线，无法连接账号服务');

  // 4. 已登录无小窝空态（绝无接管/创建/同步按钮，且仅一处简短只读说明）
  await act(async () => {
    setAccountState({
      configured: true,
      busy: false,
      restoring: false,
      error: null,
      identity: { subject: 'sub-secret-999', deviceId: 'dev-cur-secret-1', maskedEmail: 'a***@example.com' },
      overview: { ...sampleOverview(), nests: [] },
    });
  });
  const emptyText = allText(root);
  expect(emptyText).toContain('还没有找回的小窝');
  expect(emptyText).toContain('当前仅支持只读查看找回的小窝与设备，暂不支持同步或修改。');
  assertNoBannedJargon(emptyText);
  expect(emptyText).not.toContain('sub-secret-999');
  expect(emptyText).not.toContain('dev-cur-secret-1');
  expect(findButton(root, '接管同步')).toBeUndefined();
  await act(async () => findButton(root, '刷新小窝')?.props.onPress());
  expect(mockAccountClient.refreshOverview).toHaveBeenCalledTimes(1);
});

test('邮箱登录、注册、找回（确认后退出其他设备）、验证码倒计时、单处报错、本地测试邮箱文件提示与退出切号', async () => {
  await act(async () => root.render(<AccountHomeScreen />));
  const initialText = allText(root);
  expect(initialText).toContain('不会发送真实邮件，验证码也不会写入日志');
  expect(initialText).toContain('本机受限测试邮箱文件');
  expect(initialText).not.toContain('测试日志');
  assertNoBannedJargon(initialText);

  // 邮箱格式校验错误
  const emailField = root.container.queryAll((n) => n.type === 'TextField')[0];
  await act(async () => emailField.props.onChangeText('bad-email'));
  await act(async () => findButton(root, '获取验证码')?.props.onPress());
  expect(allText(root)).toContain('请输入正确的邮箱格式');
  expect(mockAccountClient.requestCode).not.toHaveBeenCalled();

  // 切换到注册
  const seg = root.container.queryAll((n) => n.type === 'SegmentedControl')[0];
  await act(async () => seg.props.onChange('register'));
  expect(allText(root)).toContain('注册一个新的邮箱账号');

  await act(async () =>
    root.container.queryAll((n) => n.type === 'TextField')[0].props.onChangeText('new@example.com'),
  );
  await act(async () => findButton(root, '获取验证码')?.props.onPress());
  expect(mockAccountClient.requestCode).toHaveBeenCalledWith('new@example.com', 'register');
  const requestedText = allText(root);
  expect(requestedText).toContain('若该请求符合条件，验证码会写入本机受限测试邮箱文件');
  expect(requestedText).not.toContain('测试日志');
  expect(requestedText).not.toContain('已生成本地测试验证码');

  // 倒计时从 30s 开始，推进 30s 后允许重获
  expect(findButton(root, '30 秒后可重新获取')?.props.disabled).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(30_000);
  });
  expect(findButton(root, '重新获取验证码')?.props.disabled).toBe(false);

  // 切换到找回模式：明确提示其他设备退出且不删旧机记录
  await act(async () => seg.props.onChange('recover'));
  expect(allText(root)).toContain('让其他设备上的登录全部退出，但不会删除旧手机里的本地记录');

  // 错误发生时，即使 accountState.error 也同步被设置，界面上也只展示一处错误提示
  mockAccountClient.requestCode.mockImplementationOnce(async () => {
    setAccountState({ ...mockAccountState, error: '请求过于频繁，请稍后再试' });
    throw new Error('请求过于频繁，请稍后再试');
  });
  await act(async () => findButton(root, '获取验证码')?.props.onPress());
  expect(root.container.queryAll((n) => n.props.accessibilityRole === 'alert')).toHaveLength(1);
  expect(allText(root)).toContain('请求过于频繁，请稍后再试');

  await act(async () => {
    setAccountState({ ...mockAccountState, error: null });
  });
  await act(async () => findButton(root, '获取验证码')?.props.onPress());
  expect(mockAccountClient.requestCode).toHaveBeenLastCalledWith('new@example.com', 'recover');

  const codeField = root.container.queryAll((n) => n.type === 'TextField')[1];
  await act(async () => codeField.props.onChangeText('654321'));

  // 找回点击提交后必须先弹二次确认框，保留旧机记录说明
  const recoverConfirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(false);
  await act(async () => findButton(root, '验证找回并退出其他设备')?.props.onPress());
  expect(recoverConfirmSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      title: '确认找回并退出其他设备？',
    }),
  );
  expect(mockAccountClient.verifyCode).not.toHaveBeenCalled();

  recoverConfirmSpy.mockResolvedValueOnce(true);
  await act(async () => findButton(root, '验证找回并退出其他设备')?.props.onPress());
  expect(mockAccountClient.verifyCode).toHaveBeenCalledWith('ch-login-1', '654321');

  // 模拟登录完成状态并退出切号
  await act(async () => {
    setAccountState({
      configured: true,
      busy: false,
      restoring: false,
      error: null,
      identity: { subject: 'sub-secret-999', deviceId: 'dev-cur-secret-1', maskedEmail: 'n***@example.com' },
      overview: sampleOverview(),
    });
  });

  // 不泄露原始邮箱、内部 ID 或内部术语
  const authedText = allText(root);
  expect(authedText).toContain('n***@example.com');
  expect(authedText).not.toContain('new@example.com');
  expect(authedText).not.toContain('sub-secret-999');
  assertNoBannedJargon(authedText);

  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(true);
  await act(async () => findButton(root, '退出 / 切换账号')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalled();
  expect(mockAccountClient.logout).toHaveBeenCalledTimes(1);
});

test('设备列表含当前标识与撤销其他设备二次验证且不外露 deviceId 与内部术语', async () => {
  setAccountState({
    configured: true,
    busy: false,
    restoring: false,
    error: null,
    identity: { subject: 'sub-secret-999', deviceId: 'dev-cur-secret-1', maskedEmail: 'a***@example.com' },
    overview: sampleOverview(),
  });

  await act(async () => root.render(<AccountDevicesScreen />));
  const text = allText(root);
  expect(text).toContain('Pixel 9 新机');
  expect(text).toContain('当前设备');
  expect(text).toContain('iPhone 15 旧机');
  expect(text).toContain('同步设备');
  expect(text).toContain('iPad mini 备用');
  expect(text).toContain('已退出');
  expect(text).toContain('无法远程清空对方手机里的本地记录');
  assertNoBannedJargon(text);
  // 绝不外露内部 deviceId 或 subject
  expect(text).not.toContain('dev-cur-secret-1');
  expect(text).not.toContain('dev-old-secret-2');
  expect(text).not.toContain('sub-secret-999');

  // 只有一个未退出的非当前设备显示撤销按钮
  const revokeButtons = root.container.queryAll((n) => n.type === 'CandyButton' && n.props.label === '撤销此设备');
  expect(revokeButtons).toHaveLength(1);

  await act(async () => revokeButtons[0].props.onPress());
  expect(allText(root)).toContain('二次验证：退出「iPhone 15 旧机」');

  const emailInput = root.container.queryAll((n) => n.type === 'TextField')[0];
  await act(async () => emailInput.props.onChangeText('alice@example.com'));
  await act(async () => findButton(root, '获取验证码')?.props.onPress());
  expect(mockAccountClient.requestCode).toHaveBeenCalledWith('alice@example.com', 'revoke');
  const revokeText = allText(root);
  expect(revokeText).toContain('若该邮箱与当前账号一致，验证码会写入本机受限测试邮箱文件');
  expect(revokeText).not.toContain('测试日志');

  const codeInput = root.container.queryAll((n) => n.type === 'TextField')[1];
  await act(async () => codeInput.props.onChangeText('889900'));
  await act(async () => findButton(root, '确认退出该设备')?.props.onPress());
  expect(mockAccountClient.revokeDevice).toHaveBeenCalledWith('dev-old-secret-2', 'ch-login-1', '889900');
});

test('原小窝只读列表与详情完整展示成员角色、宠物、脚印、互动与按权限进度，无敏感外露与内部术语', async () => {
  mockWindow = { width: 320, height: 640, fontScale: 1.3 };
  setAccountState({
    configured: true,
    busy: false,
    restoring: false,
    error: null,
    identity: { subject: 'sub-secret-999', deviceId: 'dev-cur-secret-1', maskedEmail: 'a***@example.com' },
    overview: sampleOverview(),
  });

  await act(async () => root.render(<AccountHomeScreen />));
  expect(allText(root)).toContain('饭团小窝');
  expect(allText(root)).toContain('13 脚印');
  const nestCard = root.container.queryAll((n) => n.type === 'StickerCard' && typeof n.props.onPress === 'function')[0];
  await act(async () => nestCard.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dazi/recovery-nest/[id]', params: { id: 'nest-fantuan' } });

  await act(async () => root.render(<RecoveryNestDetailScreen nestId="nest-fantuan" />));
  const detailText = allText(root);
  expect(detailText).toContain('共同脚印 13 枚');
  expect(detailText).toContain('小满（我）');
  expect(detailText).toContain('窝主');
  expect(detailText).toContain('阿杰');
  expect(detailText).toContain('成员');
  expect(detailText).toContain('1500 / 2000 毫升');
  expect(detailText).toContain('60%');
  expect(detailText).toContain('私人项目');
  expect(detailText).toContain('50%');
  expect(detailText).toContain('暂未更新');
  expect(detailText).toContain('送给你一朵小花');
  assertNoBannedJargon(detailText);

  // 敏感内部键/身份字段绝对不能外露
  expect(detailText).not.toContain('pk-secret-key-999');
  expect(detailText).not.toContain('grant-secret-id-888');
  expect(detailText).not.toContain('sub-secret-999');
  expect(detailText).not.toContain('dev-cur-secret-1');
  // 禁止出现写操作按钮
  expect(findButton(root, '接管同步')).toBeUndefined();
  expect(findButton(root, '送花')).toBeUndefined();
});
