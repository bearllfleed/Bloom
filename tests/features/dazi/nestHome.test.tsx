import { act, useEffect, type ReactElement } from 'react';
import { createRoot } from 'test-renderer';

import type { Nest, NestChoice, NestClient, NestInvite, NestState } from '@/domain/dazi/nest';
import DaziCreateRoute from '@/app/dazi/create';
import DaziIndexRoute from '@/app/dazi/index';
import DaziJoinRoute from '@/app/dazi/join';
import DaziNestRoute from '@/app/dazi/[id]';
import DaziPrivacyRoute from '@/app/dazi/privacy';
import { NEST_REFRESH_INTERVAL_MS, NestHome } from '@/features/dazi/nest/NestHome';
import { resetLocalNestDraft, resetSeenMessages } from '@/features/dazi/nest/localDraft';
import { NestCreateScreen } from '@/features/dazi/nest/NestCreateScreen';
import { NestJoinScreen } from '@/features/dazi/nest/NestJoinScreen';
import { NestPrivacyScreen } from '@/features/dazi/nest/NestPrivacyScreen';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockNavigate = jest.fn();
const mockOpenNestProjects = jest.fn();
const mockShare = jest.fn().mockResolvedValue({ action: 'sharedAction' });

let mockSearchParams: Record<string, string | undefined> = {};
let appStateListener: ((state: string) => void) | null = null;
const mockAppState = {
  currentState: 'active',
  addEventListener: jest.fn((_event: string, listener: (state: string) => void) => {
    appStateListener = listener;
    return {
      remove: () => {
        if (appStateListener === listener) appStateListener = null;
      },
    };
  }),
};

let nestState: NestState;
const listeners = new Set<() => void>();
const mockChoices: NestChoice[] = [
  {
    id: 'proj-water',
    name: '喝水',
    kind: 'amount',
    progress: { date: '2026-12-13', percent: 75, detail: { value: 1500, target: 2000, unit: '毫升' } },
  },
  { id: 'proj-book', name: '阅读', kind: 'seconds', progress: { date: '2026-12-13', percent: 40 } },
];

const mockNestClient: jest.Mocked<NestClient> = {
  getState: jest.fn(() => nestState),
  subscribe: jest.fn((listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }),
  connect: jest.fn(async () => {
    setNestState({ ...nestState, connected: true, error: undefined });
  }),
  disconnect: jest.fn(async () => {
    setNestState({ ...nestState, connected: false, nests: [], bindings: [] });
  }),
  refresh: jest.fn(async () => {}),
  projects: jest.fn(() => mockChoices),
  send: jest.fn(async () => ({
    subject: 'sub-1',
    pro: nestState.pro,
    allowReminders: nestState.allowReminders,
    nests: nestState.nests,
    ownKeys: [],
  })),
  publish: jest.fn(async () => {}),
  setVisibility: jest.fn(async () => {}),
  unshare: jest.fn(async () => {}),
};

function setNestState(next: NestState) {
  nestState = next;
  listeners.forEach((listener) => listener());
}

let mockDevToolsEnabled = true;

jest.mock('@/platform/appVariant', () => ({
  get isDevToolsEnabled() {
    return mockDevToolsEnabled;
  },
}));

jest.mock('@/platform/clock', () => ({
  clock: {
    now: () => Date.parse('2026-12-13T12:00:00+08:00'),
    today: () => '2026-12-13',
    subscribe: () => () => {},
  },
}));

jest.mock('@/platform/haptics', () => ({
  haptics: {
    selection: jest.fn(),
    warning: jest.fn(),
    success: jest.fn(),
  },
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

jest.mock('@/features/dazi/project/NestProjects', () => ({
  openNestProjects: (...args: unknown[]) => mockOpenNestProjects(...args),
}));

const mockUseEffect = useEffect;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, navigate: mockNavigate }),
  useLocalSearchParams: () => mockSearchParams,
  useFocusEffect: (cb: () => void | (() => void)) => {
    mockUseEffect(cb, [cb]);
  },
  Redirect: 'Redirect',
  Stack: 'Stack',
}));

jest.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  Pressable: 'Pressable',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn(), isVisible: () => false },
  Share: { share: (...args: unknown[]) => mockShare(...args) },
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  get AppState() {
    return mockAppState;
  },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'ios' },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-reanimated', () => {
  const Animated = { View: 'AnimatedView' };
  return {
    __esModule: true,
    default: Animated,
    useAnimatedStyle: () => ({}),
    useSharedValue: (v: unknown) => ({ value: v }),
    withSequence: (...args: unknown[]) => args[0],
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});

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
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'ListRow' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/CandySwitch', () => ({ CandySwitch: 'CandySwitch' }));
jest.mock('@/ui/components/Chip', () => ({ Chip: 'Chip' }));
jest.mock('@/ui/components/TextField', () => ({ TextField: 'TextField' }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardForm: 'KeyboardForm',
  KeyboardScrollView: 'KeyboardScrollView',
}));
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

function findPressable(root: ReturnType<typeof createRoot>, label: string) {
  return root.container
    .queryAll((node) => node.type === 'Pressable')
    .find((node) => node.props.accessibilityLabel === label);
}

function findRoundButton(root: ReturnType<typeof createRoot>, label: string) {
  return root.container.queryAll((node) => node.type === 'RoundIconButton').find((node) => node.props.label === label);
}

async function renderLatestSheet(sheetRoot: ReturnType<typeof createRoot>) {
  const sheet = useOverlayStore.getState().sheets.at(-1);
  expect(sheet).toBeDefined();
  const close = () => {
    if (sheet) overlay.closeSheet(sheet.id);
  };
  await act(async () => sheetRoot.render(sheet!.render(close) as ReactElement));
}

function sampleNests(): Nest[] {
  return [
    {
      id: 'nest-1',
      name: '早起小窝',
      pet: 'cat',
      petName: '汤圆',
      me: 'm1',
      createdAt: Date.parse('2026-12-01T08:00:00+08:00'),
      members: [
        { id: 'm1', alias: '小鹿', owner: true },
        { id: 'm2', alias: '阿杰', owner: false },
      ],
      rows: [
        {
          id: 'row-water',
          participants: [
            {
              memberId: 'm1',
              visibility: 'detail',
              name: '喝水',
              kind: 'amount',
              progress: { date: '2026-12-13', percent: 75, detail: { value: 1500, target: 2000, unit: '毫升' } },
              revision: 1,
            },
            {
              memberId: 'm2',
              visibility: 'percent',
              name: '喝水',
              kind: 'amount',
              progress: { date: '2026-12-13', percent: 100 },
              revision: 2,
            },
          ],
        },
        {
          id: 'row-private-other',
          participants: [
            {
              memberId: 'm2',
              visibility: 'private',
              progress: { date: '2026-12-13', percent: 50 },
              revision: 1,
            },
          ],
        },
        {
          id: 'row-joinable',
          participants: [
            {
              memberId: 'm2',
              visibility: 'percent',
              name: '晨间瑜伽',
              kind: 'seconds',
              progress: { date: '2026-12-13', percent: 60 },
              revision: 1,
            },
          ],
        },
      ],
      footprints: 13,
      pawDate: '2026-12-13',
      messages: [
        {
          id: 'msg-1',
          from: 'm2',
          rowId: 'row-water',
          reaction: 'flower',
          date: '2026-12-13',
        },
      ],
    },
    {
      id: 'nest-2',
      name: '读书小组',
      pet: 'dog',
      petName: '核桃',
      me: 'm1',
      createdAt: Date.parse('2026-12-10T08:00:00+08:00'),
      members: [{ id: 'm1', alias: '小鹿', owner: true }],
      rows: [],
      footprints: 2,
      messages: [],
    },
  ];
}

let root: ReturnType<typeof createRoot>;
let sheetRoot: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockDevToolsEnabled = true;
  mockSearchParams = {};
  mockAppState.currentState = 'active';
  appStateListener = null;
  resetLocalNestDraft();
  resetSeenMessages();
  useOverlayStore.setState({ sheets: [], toast: null, menu: null, dialog: null });
  nestState = {
    configured: false,
    connected: false,
    offline: false,
    busy: false,
    pro: false,
    allowReminders: true,
    nests: [],
    bindings: [],
  };
  root = createRoot();
  sheetRoot = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
  await act(async () => sheetRoot.unmount());
  jest.useRealTimers();
});

test('未配置态可体验宠物与本机草拟小窝，不发起联网且如实说明公开与私密边界', async () => {
  await act(async () => root.render(<NestHome />));
  const text = allText(root);
  expect(text).toContain('本机体验模式');
  expect(text).toContain('一起住进小窝吧');
  expect(text).toContain('公开名称与比例');
  expect(text).not.toContain('小满');
  expect(mockNestClient.refresh).not.toHaveBeenCalled();

  await act(async () => findButton(root, '先在本机草拟小窝')?.props.onPress());
  await renderLatestSheet(sheetRoot);

  const inputs = sheetRoot.container.queryAll((n) => n.type === 'TextField');
  await act(async () => inputs[0].props.onChangeText('星光小窝'));
  await act(async () => inputs[1].props.onChangeText('豆糕'));
  await act(async () => findButton(sheetRoot, '保存本机草稿')?.props.onPress());

  expect(allText(root)).toContain('本机草拟 · 星光小窝');
  expect(allText(root)).toContain('豆糕');
});

test('已配置未连接时支持安全连接测试身份，顶栏 action=menu/inbox 也有明确响应', async () => {
  setNestState({ ...nestState, configured: true, connected: false });
  await act(async () => root.render(<NestHome action="inbox" actionKey={1} />));

  await renderLatestSheet(sheetRoot);
  expect(allText(sheetRoot)).toContain('请先连接搭子测试身份');

  await act(async () => root.render(<NestHome action="menu" actionKey={2} />));
  await renderLatestSheet(sheetRoot);
  expect(allText(sheetRoot)).toContain('我的搭子');

  const field = root.container.queryAll((n) => n.type === 'TextField')[0];
  expect(field.props.secureTextEntry).toBe(true);
  await act(async () => field.props.onChangeText('nest-dev-token'));
  await act(async () => findButton(root, '连接搭子身份')?.props.onPress());
  expect(mockNestClient.connect).toHaveBeenCalledWith('nest-dev-token');
});

test('空小窝无成员时只展示创建与加入入口，绝不显示邀请按钮', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });
  await act(async () => root.render(<NestHome />));
  const text = allText(root);
  expect(text).toContain('一起住进小窝吧');
  expect(findButton(root, '创建搭子')).toBeDefined();
  expect(findButton(root, '输入邀请码')).toBeDefined();
  expect(findPressable(root, '邀请朋友')).toBeUndefined();
});

test('已连接小窝完整呈现组切换、成员筛选、private 隐藏与禁加入、项目跳转、D 组件联动和 3D 桥接', async () => {
  const nests = sampleNests();
  setNestState({
    ...nestState,
    configured: true,
    connected: true,
    nests,
    bindings: [{ projectId: 'proj-water', nestId: 'nest-1', rowId: 'row-water', visibility: 'detail' }],
  });

  const renderPetVisual = jest.fn(() => null);
  const onGoToProject = jest.fn();

  await act(async () => root.render(<NestHome onGoToProject={onGoToProject} renderPetVisual={renderPetVisual} />));

  expect(renderPetVisual).toHaveBeenCalledWith(
    expect.objectContaining({ pet: 'cat', petName: '汤圆', footprints: 13, action: 'pawBump' }),
  );
  const text = allText(root);
  expect(text).toContain('1500 / 2000 毫升');
  expect(text).toContain('私人项目');
  expect(text).toContain('晨间瑜伽');

  // 全 private 行不开放加入，非 private 未参加行开放加入
  expect(findPressable(root, '我也要坚持 私人项目')).toBeUndefined();
  expect(findPressable(root, '我也要坚持 晨间瑜伽')).toBeDefined();

  // 点击我的行回调 onGoToProject
  await act(async () => findPressable(root, '查看我的项目 喝水')?.props.onPress());
  expect(onGoToProject).toHaveBeenCalledWith('proj-water');

  // D 的项目联动接口：添加 / 加入 / 管理
  await act(async () => findPressable(root, '添加项目')?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'add', nestId: 'nest-1' });

  await act(async () => findPressable(root, '管理喝水')?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'manage', nestId: 'nest-1', rowId: 'row-water' });

  await act(async () => findPressable(root, '我也要坚持 晨间瑜伽')?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'join', nestId: 'nest-1', rowId: 'row-joinable' });

  // 成员筛选：只看小鹿
  await act(async () => findPressable(root, '筛选 小鹿')?.props.onPress());
  expect(allText(root)).toContain('喝水');
  expect(allText(root)).not.toContain('晨间瑜伽');

  // 切换组到读书小组
  await act(async () => findPressable(root, '切换到小窝 读书小组')?.props.onPress());
  expect(allText(root)).toContain('核桃');
  expect(allText(root)).toContain('还没有分享项目');
});

test('互动弹层支持送花/击掌/提醒（100%禁提醒）与鼓励卡，消息收件箱与共同回忆正常展示', async () => {
  const nests = sampleNests();
  setNestState({ ...nestState, configured: true, connected: true, nests });

  await act(async () => root.render(<NestHome />));

  // 阿杰在喝水行已完成 100%，提醒按钮禁用，送花和鼓励卡可发送
  await act(async () => findPressable(root, '和阿杰互动')?.props.onPress());
  await renderLatestSheet(sheetRoot);

  const remindBtn = findPressable(sheetRoot, '轻轻提醒');
  const petRemindBtn = findPressable(sheetRoot, '小猫提醒');
  expect(remindBtn?.props.disabled).toBe(true);
  expect(petRemindBtn?.props.disabled).toBe(true);

  await act(async () => findPressable(sheetRoot, '送花')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({
    type: 'react',
    nestId: 'nest-1',
    rowId: 'row-water',
    memberId: 'm2',
    reaction: 'flower',
  });

  // 打开鼓励卡发送
  await act(async () => findPressable(root, '和阿杰互动')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  await act(async () => findPressable(sheetRoot, '发送鼓励：慢慢来，不着急。')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({
    type: 'react',
    nestId: 'nest-1',
    rowId: 'row-water',
    memberId: 'm2',
    reaction: 'encourage',
    phrase: 1,
  });

  // 共同回忆弹层
  await act(async () => findPressable(root, '查看共同回忆')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  const memText = allText(sheetRoot);
  expect(memText).toContain('共同脚印 13 枚');
  expect(memText).toContain('今天你们在同一个项目上碰爪啦');

  // 消息弹层
  await act(async () => root.render(<NestHome action="inbox" actionKey={1} />));
  await renderLatestSheet(sheetRoot);
  expect(allText(sheetRoot)).toContain('阿杰送给你一朵小花');
});

test('可见时自动 30s 刷新，切后台或离线立即停止刷新', async () => {
  const nests = sampleNests();
  setNestState({ ...nestState, configured: true, connected: true, nests });

  await act(async () => root.render(<NestHome />));
  expect(mockNestClient.refresh).toHaveBeenCalledTimes(1);

  await act(async () => {
    jest.advanceTimersByTime(NEST_REFRESH_INTERVAL_MS);
  });
  expect(mockNestClient.refresh).toHaveBeenCalledTimes(2);

  await act(async () => {
    appStateListener?.('background');
  });
  await act(async () => {
    jest.advanceTimersByTime(NEST_REFRESH_INTERVAL_MS * 2);
  });
  expect(mockNestClient.refresh).toHaveBeenCalledTimes(2);

  await act(async () => {
    setNestState({ ...nestState, offline: true });
    appStateListener?.('active');
  });
  expect(allText(root)).toContain('当前处于离线状态');
  expect(mockNestClient.refresh).toHaveBeenCalledTimes(2);
});

test('邀请弹层支持生成邀请码、仅点击分享时调用系统分享，并支持撤回邀请与退出/移除成员确认', async () => {
  const nests = sampleNests();
  setNestState({ ...nestState, configured: true, connected: true, nests });
  mockNestClient.send.mockResolvedValueOnce({
    subject: 'sub-1',
    pro: false,
    allowReminders: true,
    nests,
    ownKeys: [],
    token: 'INV-8899',
  });

  await act(async () => root.render(<NestHome />));
  await act(async () => findPressable(root, '邀请朋友')?.props.onPress());
  await renderLatestSheet(sheetRoot);

  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'invite', nestId: 'nest-1' });
  expect(mockShare).not.toHaveBeenCalled();

  expect(allText(sheetRoot)).toContain('长按上方邀请码即可复制');
  await act(async () => findButton(sheetRoot, '系统分享')?.props.onPress());
  expect(mockShare).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringMatching(/bloom:\/\/dazi\/join\?token=INV-8899[\s\S]*INV-8899/),
    }),
  );

  await act(async () => findButton(sheetRoot, '撤回当前邀请码')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'revokeInvite', nestId: 'nest-1' });

  // 成员移除确认
  await act(async () => findPressable(root, '成员管理')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(true);
  await act(async () => findButton(sheetRoot, '移除')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
  expect(mockNestClient.send).toHaveBeenCalledWith({
    type: 'removeMember',
    nestId: 'nest-1',
    memberId: 'm2',
  });

  // 房主解散小窝确认
  await act(async () => findRoundButton(root, '小窝管理')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  confirmSpy.mockResolvedValueOnce(true);
  await act(async () => findButton(sheetRoot, '解散小窝')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'disband', nestId: 'nest-1' });
});

test('/dazi/create 携带 projectId 创建成功后打开 openNestProjects(add)，/dazi?projectId=... 连接后打开 share', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });
  mockNestClient.send.mockResolvedValueOnce({
    subject: 'sub-1',
    pro: false,
    allowReminders: true,
    nests: [],
    ownKeys: [],
    nestId: 'nest-created',
  });

  await act(async () => root.render(<NestCreateScreen initialProjectId="proj-water" />));
  const inputs = root.container.queryAll((n) => n.type === 'TextField');
  await act(async () => inputs[0].props.onChangeText('清晨伙伴'));
  await act(async () => inputs[1].props.onChangeText('年糕'));
  await act(async () => findButton(root, '创建小窝')?.props.onPress());

  expect(mockNestClient.send).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'create', name: '清晨伙伴', pet: 'cat', petName: '年糕' }),
  );
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/dazi/[id]', params: { id: 'nest-created' } });
  expect(mockOpenNestProjects).toHaveBeenCalledWith({
    mode: 'add',
    nestId: 'nest-created',
    projectId: 'proj-water',
    onInvite: expect.any(Function),
  });
  const addOptions = mockOpenNestProjects.mock.calls[0][0] as {
    onInvite?: (nest: Nest, offline: boolean) => void;
  };
  await act(async () => addOptions.onInvite?.(sampleNests()[0], false));
  expect(useOverlayStore.getState().sheets).toHaveLength(1);
  useOverlayStore.setState({ sheets: [] });

  // /dazi?projectId=proj-book 在连接成功后打开 openNestProjects(share)
  mockOpenNestProjects.mockClear();
  await act(async () => {
    setNestState({ ...nestState, configured: true, connected: false, nests: [] });
  });
  mockSearchParams = { projectId: 'proj-book' };
  await act(async () => root.render(<DaziIndexRoute />));
  expect(mockOpenNestProjects).not.toHaveBeenCalled();

  await act(async () => {
    setNestState({ ...nestState, configured: true, connected: true, nests: sampleNests() });
  });
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'share', projectId: 'proj-book' });
});

test('/dazi/join 支持预填或手动输入邀请码预览后加入，/dazi/privacy 支持提醒偏好与删除账号', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });
  const invitePreview: NestInvite = {
    name: '跑步搭子窝',
    pet: 'dog',
    petName: '栗子',
    ownerAlias: '小满',
    expiresAt: Date.parse('2026-12-14T12:00:00+08:00'),
  };
  mockNestClient.send
    .mockResolvedValueOnce({
      subject: 'sub-2',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      preview: invitePreview,
    })
    .mockResolvedValueOnce({
      subject: 'sub-2',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      nestId: 'nest-joined',
    });

  await act(async () => root.render(<DaziJoinRoute />));
  const codeField = root.container.queryAll((n) => n.type === 'TextField')[0];
  await act(async () => codeField.props.onChangeText('JOIN-777'));
  await act(async () => findButton(root, '查看邀请')?.props.onPress());

  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'JOIN-777' });
  expect(allText(root)).toContain('跑步搭子窝');
  expect(allText(root)).toContain('小满 和 栗子 等你加入');

  await act(async () => findButton(root, '以「小雨」的身份加入')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'join', token: 'JOIN-777', alias: '小雨' });
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/dazi/[id]', params: { id: 'nest-joined' } });

  // /dazi/privacy
  await act(async () => root.render(<NestPrivacyScreen />));
  const sw = root.container.queryAll((n) => n.type === 'CandySwitch')[0];
  await act(async () => sw.props.onValueChange(false));
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preferences', allowReminders: false });

  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(true);
  await act(async () => findButton(root, '删除搭子账号')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'deleteAccount' });
  expect(mockNestClient.disconnect).toHaveBeenCalled();
});

test('开发门控关闭时所有搭子路由全部重定向回首页', async () => {
  mockDevToolsEnabled = false;
  mockSearchParams = { id: 'nest-1' };

  for (const el of [
    <DaziIndexRoute key="index" />,
    <DaziCreateRoute key="create" />,
    <DaziJoinRoute key="join" />,
    <DaziNestRoute key="id" />,
    <DaziPrivacyRoute key="privacy" />,
  ]) {
    await act(async () => root.render(el));
    const redirect = root.container.queryAll((n) => n.type === 'Redirect')[0];
    expect(redirect?.props.href).toBe('/');
  }
});

test('NestJoinScreen 支持路由直接传入 token 自动预览', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });
  mockNestClient.send.mockResolvedValueOnce({
    subject: 'sub-2',
    pro: false,
    allowReminders: true,
    nests: [],
    ownKeys: [],
    preview: {
      name: '早睡俱乐部',
      pet: 'cat',
      petName: '饭团',
      ownerAlias: '小鹿',
      expiresAt: Date.parse('2026-12-14T20:00:00+08:00'),
    },
  });

  await act(async () => root.render(<NestJoinScreen initialToken="AUTO-99" />));
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'AUTO-99' });
  expect(allText(root)).toContain('早睡俱乐部');
});

test('detail 数值与长单位自适应换行排版（进度条下移第二行），完整展示 0/250/1500 毫升与互动热区', async () => {
  const detailNests: Nest[] = [
    {
      id: 'nest-detail',
      name: '饮水小窝',
      pet: 'cat',
      petName: '汤圆',
      me: 'm1',
      createdAt: Date.parse('2026-12-01T08:00:00+08:00'),
      members: [
        { id: 'm1', alias: '小满', owner: true },
        { id: 'm2', alias: '小雨', owner: false },
        { id: 'm3', alias: '阿杰', owner: false },
      ],
      rows: [
        {
          id: 'row-water',
          participants: [
            {
              memberId: 'm1',
              visibility: 'detail',
              name: '喝水',
              kind: 'amount',
              progress: { date: '2026-12-13', percent: 0, detail: { value: 0, target: 2000, unit: '毫升' } },
              revision: 1,
            },
            {
              memberId: 'm2',
              visibility: 'detail',
              name: '喝水',
              kind: 'amount',
              progress: { date: '2026-12-13', percent: 13, detail: { value: 250, target: 2000, unit: '毫升' } },
              revision: 1,
            },
            {
              memberId: 'm3',
              visibility: 'detail',
              name: '喝水',
              kind: 'amount',
              progress: { date: '2026-12-13', percent: 75, detail: { value: 1500, target: 2000, unit: '毫升' } },
              revision: 1,
            },
          ],
        },
        {
          id: 'row-long-unit',
          participants: [
            {
              memberId: 'm1',
              visibility: 'detail',
              name: '核心训练',
              kind: 'count',
              progress: {
                date: '2026-12-13',
                percent: 60,
                detail: { value: 12, target: 20, unit: '组标准深蹲动作' },
              },
              revision: 1,
            },
          ],
        },
      ],
      footprints: 5,
      messages: [],
    },
  ];
  setNestState({
    ...nestState,
    configured: true,
    connected: true,
    nests: detailNests,
    bindings: [
      { projectId: 'proj-water', nestId: 'nest-detail', rowId: 'row-water', visibility: 'detail' },
      { projectId: 'proj-core', nestId: 'nest-detail', rowId: 'row-long-unit', visibility: 'detail' },
    ],
  });

  const onGoToProject = jest.fn();
  await act(async () => root.render(<NestHome onGoToProject={onGoToProject} />));

  const valueNodes = root.container
    .queryAll((node) => node.type === 'AppText' && node.props.variant === 'numberS')
    .filter((node) => {
      const text = Array.isArray(node.props.children)
        ? node.props.children.join('')
        : String(node.props.children ?? '');
      return text.includes('/');
    });

  expect(valueNodes.length).toBe(4);
  for (const node of valueNodes) {
    // 不得使用 numberOfLines={1} 或 maxWidth 截断数值单位
    expect(node.props.numberOfLines).toBeUndefined();
    expect(node.props.style?.maxWidth).toBeUndefined();
  }

  const text = allText(root);
  expect(text).toContain('0 / 2000 毫升');
  expect(text).toContain('250 / 2000 毫升');
  expect(text).toContain('1500 / 2000 毫升');
  expect(text).toContain('12 / 20 组标准深蹲动作');
  expect(text).toContain('小雨');
  expect(text).toContain('阿杰');

  // 保留无障碍读取数值与互动热区
  const myWaterRow = findPressable(root, '查看我的项目 喝水');
  expect(myWaterRow?.props.accessibilityValue).toEqual({ text: '0 / 2000 毫升' });
  await act(async () => myWaterRow?.props.onPress());
  expect(onGoToProject).toHaveBeenCalledWith('proj-water');

  const friendRow = findPressable(root, '和阿杰互动');
  expect(friendRow?.props.accessibilityValue).toEqual({ text: '1500 / 2000 毫升' });
  await act(async () => friendRow?.props.onPress());
  await renderLatestSheet(sheetRoot);
  expect(allText(sheetRoot)).toContain('给阿杰一点鼓励');
});

test('NestJoinForm 邀请码区分大小写（关闭自动大写）、绑定预览对应码并忽略过时预览回复', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });

  type ReplyPromise = {
    resolve: (value: {
      subject: string;
      pro: boolean;
      allowReminders: boolean;
      nests: Nest[];
      ownKeys: [];
      preview?: NestInvite;
      nestId?: string;
    }) => void;
  };
  const pendingPreviews: Record<string, ReplyPromise> = {};

  mockNestClient.send.mockImplementation((cmd) => {
    if (cmd.type === 'preview') {
      return new Promise((resolve) => {
        pendingPreviews[cmd.token] = { resolve };
      });
    }
    return Promise.resolve({
      subject: 'sub-join',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      nestId: 'nest-bound',
    });
  });

  await act(async () => root.render(<NestJoinScreen />));

  const codeField = root.container.queryAll((n) => n.type === 'TextField')[0];
  expect(codeField.props.autoCapitalize).toBe('none');
  expect(codeField.props.autoCorrect).toBe(false);
  expect(codeField.props.spellCheck).toBe(false);

  // 1) 输入含大小写的邀请码 Slow-aB 发起预览（不自动转大写）
  await act(async () => codeField.props.onChangeText('Slow-aB'));
  await act(async () => findButton(root, '查看邀请')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'Slow-aB' });

  // 2) 在 Slow-aB 预览尚未返回时改码为 Fast-cD 并发起新预览
  await act(async () => codeField.props.onChangeText('Fast-cD'));
  await act(async () => findButton(root, '查看邀请')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'Fast-cD' });

  // 3) Fast-cD 先返回，展示 Fast-cD 的预览
  await act(async () => {
    pendingPreviews['Fast-cD'].resolve({
      subject: 'sub-2',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      preview: {
        name: '快速小窝',
        pet: 'dog',
        petName: '栗子',
        ownerAlias: '小雨',
        expiresAt: Date.parse('2026-12-14T18:00:00+08:00'),
      },
    });
  });
  expect(allText(root)).toContain('快速小窝');

  // 4) 过时的 Slow-aB 晚到返回：必须被忽略，不能覆盖当前 Fast-cD 预览
  await act(async () => {
    pendingPreviews['Slow-aB'].resolve({
      subject: 'sub-2',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      preview: {
        name: '旧小窝误覆盖',
        pet: 'cat',
        petName: '饭团',
        ownerAlias: '小满',
        expiresAt: Date.parse('2026-12-14T18:00:00+08:00'),
      },
    });
  });
  expect(allText(root)).toContain('快速小窝');
  expect(allText(root)).not.toContain('旧小窝误覆盖');

  // 5) 确认加入时必须绑定预览对应的 Fast-cD
  await act(async () => findButton(root, '以「小雨」的身份加入')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'join', token: 'Fast-cD', alias: '小雨' });

  // 6) 预览成功后若修改输入码，立即清除预览且禁止用旧预览加入新码
  await act(async () => codeField.props.onChangeText('Changed-xY'));
  expect(findButton(root, '以「小雨」的身份加入')).toBeUndefined();
  expect(findButton(root, '查看邀请')).toBeDefined();
});
