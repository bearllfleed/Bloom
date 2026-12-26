import { act, useEffect, type ReactElement } from 'react';
import { createRoot } from 'test-renderer';

import type { Nest, NestChoice, NestClient, NestInvite, NestState } from '@/domain/dazi/nest';
import DaziCreateRoute from '@/app/dazi/create';
import DaziIndexRoute from '@/app/dazi/index';
import DaziJoinRoute from '@/app/dazi/join';
import DaziNestRoute from '@/app/dazi/[id]';
import DaziPrivacyRoute from '@/app/dazi/privacy';
import { NEST_REFRESH_INTERVAL_MS, NestHome, formatTrackStatus } from '@/features/dazi/nest/NestHome';
import { resetCustomPhrasesCache } from '@/features/dazi/nest/customPhrases';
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
const mockOpenAccountAuthSheet = jest.fn();
const mockShare = jest.fn().mockResolvedValue({ action: 'sharedAction' });
const mockKvStore = new Map<string, string>();
let mockNickname = '小满';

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
  readMessages: jest.fn(async () => {}),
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
  joinRow: jest.fn(async () => ({ projectId: 'proj-cloned' })),
  pendingJoinFor: jest.fn(() => undefined),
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

jest.mock('@/stores/prefsStore', () => ({
  usePrefs: Object.assign(
    (selector: (s: { nickname: string; weekStart: 1 }) => unknown) =>
      selector({ nickname: mockNickname, weekStart: 1 }),
    { getState: () => ({ nickname: mockNickname, weekStart: 1 }) },
  ),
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
    light: jest.fn(),
    soft: jest.fn(),
    warning: jest.fn(),
    success: jest.fn(),
    error: jest.fn(),
  },
}));
jest.mock('@/platform/sound', () => ({
  playSound: jest.fn(),
  stopSounds: jest.fn(),
  releaseSounds: jest.fn(),
  setSoundFocusRunning: jest.fn(),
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

jest.mock('@/features/dazi/account/AccountAuthSheet', () => ({
  openAccountAuthSheet: (...args: unknown[]) => mockOpenAccountAuthSheet(...args),
}));

jest.mock('@/features/dazi/project/NestProjects', () => ({
  openNestProjects: (...args: unknown[]) => mockOpenNestProjects(...args),
}));

const mockUseEffect = useEffect;

jest.mock('@/services/dazi/nestNotifications', () => ({ supportsNestPush: false, setNestPush: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: (url: string) => mockPush(url) },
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
  Image: 'Image',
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

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('react-native-reanimated', () => {
  const Animated = { View: 'AnimatedView', ScrollView: 'ScrollView' };
  return {
    __esModule: true,
    default: Animated,
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (_v: number, _i: number[], o: number[]) => o[0]!,
    interpolateColor: (_v: number, _i: number[], o: string[]) => o[0]!,
    useAnimatedScrollHandler: () => jest.fn(),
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
  Defs: 'Defs',
  Ellipse: 'Ellipse',
  G: 'G',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop',
}));

jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => false,
  springs: { gentle: {}, bouncy: {} },
  timing: { fast: {} },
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
      emphasis: '#AC471C',
      petal: '#D96127',
      tabPill: '#FBE8D6',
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
jest.mock('@/ui/components/CandySwitch', () => ({ CandySwitch: 'CandySwitch' }));
jest.mock('@/ui/components/Chip', () => ({ Chip: 'Chip' }));
jest.mock('@/ui/components/TextField', () => ({ TextField: 'TextField' }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardForm: 'KeyboardForm',
  KeyboardScrollView: 'KeyboardScrollView',
}));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/icons/ProjectIcon', () => ({ ProjectIcon: 'ProjectIcon' }));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));
jest.mock('@/ui/windowJournal/WindowScene', () => ({ WindowScene: 'WindowScene' }));
jest.mock('@/features/dazi/nest/InteractivePetStage', () => ({ InteractivePetStage: 'InteractivePetStage' }));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({
  GlassSurface: 'GlassSurface',
  GlassGroup: 'GlassGroup',
}));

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
  return root.container
    .queryAll((node) => node.type === 'CandyButton' || node.type === 'SketchButton')
    .find((node) => node.props.label === label);
}

function findPressable(root: ReturnType<typeof createRoot>, label: string) {
  return root.container
    .queryAll((node) => node.type === 'Pressable')
    .find((node) => node.props.accessibilityLabel === label);
}

function findListRow(root: ReturnType<typeof createRoot>, label: string) {
  return root.container.queryAll((node) => node.type === 'ListRow').find((node) => node.props.label === label);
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
        { id: 'm1', alias: '小鹿', nickname: '小鹿', owner: true },
        { id: 'm2', alias: '阿杰', nickname: '阿杰', owner: false },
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
              visibility: 'detail',
              name: '喝水',
              kind: 'amount',
              progress: { date: '2026-12-13', percent: 100, detail: { value: 2000, target: 2000, unit: '毫升' } },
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
          template: {
            name: '晨间瑜伽',
            iconId: 'sport/yoga',
            colorId: 'sage',
            unit: '分钟',
            rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'duration', precision: 0 } },
          },
          participants: [
            {
              memberId: 'm2',
              visibility: 'detail',
              name: '晨间瑜伽',
              kind: 'seconds',
              progress: { date: '2026-12-13', percent: 60, detail: { value: 15, target: 25, unit: '分钟' } },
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
      members: [{ id: 'm1', alias: '小鹿', nickname: '小鹿', owner: true }],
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
  mockNestClient.send.mockReset();
  mockNestClient.send.mockImplementation(async () => ({
    subject: 'sub-1',
    pro: nestState.pro,
    allowReminders: nestState.allowReminders,
    nests: nestState.nests,
    ownKeys: [],
  }));
  jest.useFakeTimers();
  mockDevToolsEnabled = true;
  mockNickname = '小满';
  mockSearchParams = {};
  mockKvStore.clear();
  mockAppState.currentState = 'active';
  appStateListener = null;
  resetLocalNestDraft();
  resetSeenMessages();
  resetCustomPhrasesCache();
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

test('首次进入与未登录保持极简首屏，不展示本机草拟与大段说明，点按钮按需触发统一登录', async () => {
  setNestState({ ...nestState, configured: true, accountMode: true, connected: false });
  await act(async () => root.render(<NestHome />));
  const text = allText(root);
  expect(text).toContain('一起坚持吧');
  expect(text).toContain('和朋友打卡，一起养只小宠物');
  expect(text).not.toContain('本机体验模式');
  expect(text).not.toContain('本机草拟');
  expect(root.container.queryAll((n) => n.type === 'TextField' || n.type === 'TextInput')).toHaveLength(0);

  await act(async () => findButton(root, '邀请朋友')?.props.onPress());
  expect(mockOpenAccountAuthSheet).toHaveBeenCalledWith(expect.objectContaining({ title: '登录后创建小窝' }));

  await act(async () => findButton(root, '已有小窝？登录')?.props.onPress());
  expect(mockOpenAccountAuthSheet).toHaveBeenCalledWith(expect.objectContaining({ title: '邮箱登录' }));
});

test('免费账号只显示介绍、邀请预览入口与账号隐私，不提供创建按钮', async () => {
  setNestState({ ...nestState, configured: true, accountMode: true, connected: true, pro: false, nests: [] });
  await act(async () => root.render(<NestHome />));
  expect(allText(root)).toContain('双方都开通 Pro');
  expect(findButton(root, '邀请朋友')).toBeUndefined();
  expect(findButton(root, '我有邀请码')).toBeDefined();
  expect(findButton(root, '账号与隐私')).toBeDefined();
});

test('M7 阅读收件箱时才批量标记已读，且已连接空小窝展示极简入口', async () => {
  setNestState({ ...nestState, configured: true, accountMode: true, connected: true, pro: true, nests: [] });
  await act(async () => root.render(<NestHome />));
  expect(allText(root)).toContain('一起坚持吧');
  expect(findButton(root, '邀请朋友')).toBeDefined();
  expect(findButton(root, '我有邀请码')).toBeDefined();

  const nests = sampleNests();
  await act(async () => setNestState({ ...nestState, connected: true, nests }));
  expect(mockNestClient.readMessages).not.toHaveBeenCalled();
  await act(async () => root.render(<NestHome action="inbox" actionKey={1} />));
  expect(mockNestClient.readMessages).toHaveBeenCalledWith(nests.flatMap((n) => n.messages.map((m) => m.id)));
});

test('互动窗台展开由舞台内部处理，外层下拉刷新与项目内容保持常驻', async () => {
  setNestState({
    ...nestState,
    configured: true,
    connected: true,
    nests: [sampleNests()[0]],
  });

  await act(async () => root.render(<NestHome />));

  const scroll = root.container.queryAll((node) => node.type === 'ScrollView')[0];
  expect(scroll?.props.refreshControl?.type).toBe('RefreshControl');
  const stage = root.container.queryAll((node) => node.type === 'InteractivePetStage')[0];
  expect(stage).toBeDefined();
  expect(stage?.props.onExpandedChange).toBeUndefined();
  expect(root.container.queryAll((node) => node.props.accessibilityLabel === '管理喝水')).toHaveLength(1);
});

test('已连接小窝：双人不显示筛选、多窝可切换、私密禁加入、一键加入调用 joinRow、成员互动不绑定项目', async () => {
  const nests = sampleNests();
  setNestState({
    ...nestState,
    configured: true,
    connected: true,
    nests,
    bindings: [
      { projectId: 'proj-water', nestId: 'nest-1', rowId: 'row-water', visibility: 'detail', audienceScope: 'nest' },
    ],
  });

  const renderPetVisual = jest.fn(() => null);
  const onGoToProject = jest.fn();

  await act(async () => root.render(<NestHome onGoToProject={onGoToProject} renderPetVisual={renderPetVisual} />));

  expect(renderPetVisual).toHaveBeenCalledWith(
    expect.objectContaining({ pet: 'cat', petName: '汤圆', footprints: 13, action: 'pawBump' }),
  );
  const text = allText(root);
  expect(text).toContain('1,500 毫升');
  expect(text).toContain('目标 2,000 毫升');
  expect(text).not.toContain('晨间瑜伽');
  await act(async () => findPressable(root, '搭子分享')?.props.onPress());
  expect(allText(root)).toContain('私人项目');
  expect(allText(root)).toContain('晨间瑜伽');

  // 仅 2 人时不显示成员筛选条
  expect(findPressable(root, '筛选 阿杰')).toBeUndefined();

  // 全 private 行不开放加入，非 private 未参加行提供一键「加入」
  expect(findPressable(root, '加入 私人项目')).toBeUndefined();
  expect(findPressable(root, '加入 晨间瑜伽')).toBeDefined();

  // 点我的行跳转个人项目
  await act(async () => findPressable(root, '查看我的项目 喝水')?.props.onPress());
  expect(onGoToProject).toHaveBeenCalledWith('proj-water');

  // 点＋分享项目、点···管理、点加入直接调用 joinRow
  await act(async () => findPressable(root, '分享项目')?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'add', nestId: 'nest-1' });

  await act(async () => findPressable(root, '管理喝水')?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({ mode: 'manage', nestId: 'nest-1', rowId: 'row-water' });

  await act(async () => findPressable(root, '加入 晨间瑜伽')?.props.onPress());
  expect(mockNestClient.joinRow).toHaveBeenCalledWith('nest-1', 'row-joinable');

  expect(text).toContain('点头像互动');
  for (const [label, reaction] of [
    ['送花', 'flower'],
    ['击掌', 'highFive'],
    ['鼓励', 'encourage'],
  ]) {
    await act(async () => findPressable(root, '和阿杰互动，成员头像')?.props.onPress());
    expect(allText(root)).not.toContain('点头像互动');
    await act(async () => findPressable(root, '给阿杰' + label)?.props.onPress());
    expect(mockNestClient.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'react', nestId: 'nest-1', rowId: 'member-inbox', memberId: 'm2', reaction }),
      expect.any(String),
    );
    expect(findPressable(root, '给阿杰送花')).toBeUndefined();
  }
  // 多个小窝时点击顶部标题打开切换弹层并切换到读书小组
  await act(async () => findPressable(root, '切换小窝，当前 早起小窝')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  await act(async () => findListRow(sheetRoot, '读书小组')?.props.onPress());
  expect(allText(root)).toContain('核桃');
  expect(allText(root)).toContain('还没有分享项目');
  // 单人创建者小窝突出显示「邀请朋友」
  expect(findPressable(root, '邀请朋友')).toBeDefined();
});

test('只有一个小窝时也能从左上角创建或加入小窝', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [sampleNests()[0]!] });
  await act(async () => root.render(<NestHome />));
  await act(async () => findPressable(root, '切换小窝，当前 早起小窝')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  expect(findListRow(sheetRoot, '早起小窝')).toBeDefined();
  expect(findListRow(sheetRoot, '加入小窝')).toBeDefined();
  await act(async () => findListRow(sheetRoot, '创建小窝')?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/dazi/create');
});

test('仅创建者可邀请朋友；普通成员菜单与卡片均不出现邀请入口', async () => {
  const memberNest: Nest = {
    ...sampleNests()[0],
    me: 'm2',
    members: [
      { id: 'm1', alias: '小鹿', nickname: '小鹿', owner: true },
      { id: 'm2', alias: '阿杰', nickname: '阿杰', owner: false },
    ],
  };
  setNestState({ ...nestState, configured: true, connected: true, nests: [memberNest] });

  await act(async () => root.render(<NestHome action="menu" actionKey={1} />));
  expect(findPressable(root, '邀请朋友')).toBeUndefined();

  await renderLatestSheet(sheetRoot);
  expect(findListRow(sheetRoot, '邀请朋友')).toBeUndefined();
  expect(findListRow(sheetRoot, '小窝设置')).toBeUndefined();
  expect(findButton(sheetRoot, '解散小窝')).toBeUndefined();
  expect(findButton(sheetRoot, '退出小窝')).toBeDefined();
});

test('自己分享但无人加入的项目单列，头像互动失败时保留选项和请求标识', async () => {
  const nest = sampleNests()[0]!;
  const row = nest.rows[0]!;
  nest.rows = [{ ...row, participants: row.participants.filter((p) => p.memberId === nest.me) }];
  setNestState({ ...nestState, configured: true, connected: true, nests: [nest] });
  await act(async () => root.render(<NestHome />));
  expect(allText(root)).toContain('等待搭子加入');
  expect(allText(root)).not.toContain('1 项');
  await act(async () => findPressable(root, '和阿杰互动，成员头像')?.props.onPress());
  mockNestClient.send.mockRejectedValueOnce(new Error('网络波动'));
  await act(async () => findPressable(root, '给阿杰送花')?.props.onPress());
  expect(findPressable(root, '给阿杰送花')).toBeDefined();
  await act(async () => findPressable(root, '给阿杰送花')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledTimes(2);
  expect(mockNestClient.send.mock.calls[0][1]).toBe(mockNestClient.send.mock.calls[1][1]);
});

test('互动弹层支持自由输入、改写预设、保存/编辑/删除本机常用语与失败保留草稿幂等重试', async () => {
  const nests = sampleNests();
  setNestState({ ...nestState, configured: true, connected: true, nests });

  await act(async () => root.render(<NestHome />));
  await act(async () => findPressable(root, '和阿杰互动')?.props.onPress());
  await renderLatestSheet(sheetRoot);

  // 阿杰已完成 100%，提醒按钮禁用
  expect(findPressable(sheetRoot, '轻轻提醒')?.props.disabled).toBe(true);
  expect(findPressable(sheetRoot, '小猫提醒')?.props.disabled).toBe(true);

  // 点预设词「慢慢来，不着急。」自动填入编辑框，允许改写并存为常用语
  await act(async () => findPressable(sheetRoot, '编辑并发送：慢慢来，不着急。')?.props.onPress());
  const input = sheetRoot.container.queryAll((n) => n.type === 'TextField' || n.type === 'TextInput')[0];
  expect(input.props.value).toBe('慢慢来，不着急。');
  await act(async () => input.props.onChangeText('今晚一起散步呀 🌙'));
  await act(async () => findButton(sheetRoot, '存为常用语')?.props.onPress());
  expect(allText(sheetRoot)).toContain('常用语（点击带入编辑）');
  expect(allText(sheetRoot)).toContain('今晚一起散步呀 🌙');

  // 第一次发送模拟失败：草稿保留，点击重试使用同一个 requestId
  mockNestClient.send.mockRejectedValueOnce(new Error('网络波动'));
  await act(async () => findButton(sheetRoot, '发送')?.props.onPress());
  expect(allText(sheetRoot)).toContain('网络波动');
  const firstCall = mockNestClient.send.mock.calls[0];
  expect(firstCall[0]).toEqual({
    type: 'react',
    nestId: 'nest-1',
    rowId: 'row-water',
    memberId: 'm2',
    reaction: 'encourage',
    text: '今晚一起散步呀 🌙',
  });
  const firstReqId = firstCall[1];
  expect(typeof firstReqId).toBe('string');

  await act(async () => findButton(sheetRoot, '发送')?.props.onPress());
  expect(mockNestClient.send.mock.calls[1][1]).toBe(firstReqId);

  // 共同回忆弹层与消息弹层
  await act(async () => findPressable(root, '共同脚印 13 枚，查看共同回忆')?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dazi/memories', params: { id: nests[0]!.id } });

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
  expect(allText(root)).toContain('当前离线');
  expect(mockNestClient.refresh).toHaveBeenCalledTimes(2);
});

test('创建者邀请弹层支持自然文案系统分享、撤回邀请，菜单支持移除成员与解散小窝确认', async () => {
  const soloNest = sampleNests()[1];
  setNestState({ ...nestState, configured: true, connected: true, nests: [soloNest] });
  mockNestClient.send.mockResolvedValueOnce({
    subject: 'sub-1',
    pro: false,
    allowReminders: true,
    nests: [soloNest],
    ownKeys: [],
    token: 'INV88999',
  });

  await act(async () => root.render(<NestHome />));
  await act(async () => findPressable(root, '邀请朋友')?.props.onPress());
  await renderLatestSheet(sheetRoot);

  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'invite', nestId: 'nest-2' });
  await act(async () => findButton(sheetRoot, '分享给朋友')?.props.onPress());
  expect(mockShare).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('来「日芽」和我一起养核桃吧'),
    }),
  );
  expect(mockShare.mock.calls.at(-1)?.[0]).not.toHaveProperty('url');

  await act(async () => findButton(sheetRoot, '撤回邀请')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'revokeInvite', nestId: 'nest-2' });

  // 成员移除与解散小窝
  await act(async () => setNestState({ ...nestState, configured: true, connected: true, nests: [sampleNests()[0]] }));
  await act(async () => root.render(<NestHome />));
  await act(async () => findPressable(root, '查看小窝成员，共 2 人')?.props.onPress());
  await renderLatestSheet(sheetRoot);
  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(true);
  await act(async () => findButton(sheetRoot, '移除')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
  expect(mockNestClient.send).toHaveBeenCalledWith({
    type: 'removeMember',
    nestId: 'nest-1',
    memberId: 'm2',
  });

  await act(async () => root.render(<NestHome action="menu" actionKey={2} />));
  await renderLatestSheet(sheetRoot);
  confirmSpy.mockResolvedValueOnce(true);
  await act(async () => findButton(sheetRoot, '解散小窝')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'disband', nestId: 'nest-1' });
});

test('/dazi/create 零必填建窝：无代称字段，普通建窝直接生成邀请并拉起系统分享，携带 projectId 则打开分享面板', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });
  mockNestClient.send
    .mockResolvedValueOnce({
      subject: 'sub-1',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      nestId: 'nest-zero',
    })
    .mockResolvedValueOnce({
      subject: 'sub-1',
      pro: false,
      allowReminders: true,
      nests: [],
      ownKeys: [],
      token: 'ZERO1234',
    });

  await act(async () => root.render(<NestCreateScreen />));
  // 零输入直接点一次按钮即可创建（表单仅有宠物名与小窝名两个输入框，无代称与昵称提示）
  expect(root.container.queryAll((n) => n.type === 'TextField' || n.type === 'TextInput')).toHaveLength(2);
  expect(allText(root)).not.toContain('朋友将看到你的昵称');
  await act(async () => findButton(root, '创建并邀请')?.props.onPress());

  expect(mockNestClient.send).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ type: 'create', pet: 'cat', nickname: '小满' }),
  );
  expect(mockNestClient.send).toHaveBeenNthCalledWith(2, { type: 'invite', nestId: 'nest-zero' });
  expect(mockShare).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('ZERO1234') }));
  expect(mockShare.mock.calls.at(-1)?.[0]).not.toHaveProperty('url');
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/dazi/[id]', params: { id: 'nest-zero' } });

  // 携带 projectId 时创建后打开 openNestProjects(add)
  mockNestClient.send.mockResolvedValueOnce({
    subject: 'sub-1',
    pro: false,
    allowReminders: true,
    nests: [],
    ownKeys: [],
    nestId: 'nest-created',
  });
  await act(async () => root.render(<NestCreateScreen initialProjectId="proj-water" />));
  await act(async () => findButton(root, '创建并分享项目')?.props.onPress());
  expect(mockOpenNestProjects).toHaveBeenCalledWith({
    mode: 'add',
    nestId: 'nest-created',
    projectId: 'proj-water',
    onInvite: expect.any(Function),
  });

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

test('/dazi/join 无代称直接加入、展示成员数与昵称提示，/dazi/privacy 支持提醒偏好与删除账号', async () => {
  setNestState({ ...nestState, configured: true, connected: true, nests: [] });
  const invitePreview: NestInvite = {
    name: '跑步搭子窝',
    pet: 'dog',
    petName: '栗子',
    ownerAlias: '小鹿',
    memberCount: 2,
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
  const codeField = root.container.queryAll((n) => n.type === 'TextField' || n.type === 'TextInput')[0];
  await act(async () => codeField.props.onChangeText('join-7777'));
  await act(async () => findButton(root, '查看邀请')?.props.onPress());

  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'JOIN7777' });
  const previewText = allText(root);
  expect(previewText).toContain('跑步搭子窝');
  expect(previewText).toContain('已有 2 位成员');
  expect(previewText).not.toContain('宠物 栗子');
  expect(previewText).not.toContain('加入后显示为');
  expect(previewText).not.toContain('加入不会分享你的个人记录');

  await act(async () => findButton(root, '加入小窝')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'join', token: 'JOIN7777', nickname: '小满' });
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/dazi/[id]', params: { id: 'nest-joined', welcome: '1' } });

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
      memberCount: 1,
      expiresAt: Date.parse('2026-12-14T20:00:00+08:00'),
    },
  });

  await act(async () => root.render(<NestJoinScreen initialToken="auto-9900" />));
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'AUTO9900' });
  expect(allText(root)).toContain('早睡俱乐部');
});

test('detail 数值与长单位自适应换行排版，3人小窝显示成员筛选且不截断数值单位', async () => {
  const detailNests: Nest[] = [
    {
      id: 'nest-detail',
      name: '饮水小窝',
      pet: 'cat',
      petName: '汤圆',
      me: 'm1',
      createdAt: Date.parse('2026-12-01T08:00:00+08:00'),
      members: [
        { id: 'm1', alias: '小满', nickname: '小满', owner: true },
        { id: 'm2', alias: '小雨', nickname: '小雨', owner: false },
        { id: 'm3', alias: '阿杰', nickname: '阿杰', owner: false },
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
      {
        projectId: 'proj-water',
        nestId: 'nest-detail',
        rowId: 'row-water',
        visibility: 'detail',
        audienceScope: 'nest',
      },
      {
        projectId: 'proj-core',
        nestId: 'nest-detail',
        rowId: 'row-long-unit',
        visibility: 'detail',
        audienceScope: 'nest',
      },
    ],
  });

  const onGoToProject = jest.fn();
  await act(async () => root.render(<NestHome onGoToProject={onGoToProject} />));

  // 3人小窝显示成员筛选
  expect(findPressable(root, '筛选 小雨')).toBeDefined();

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
    expect(node.props.numberOfLines).toBeUndefined();
    expect(node.props.style?.maxWidth).toBeUndefined();
  }

  const text = allText(root);
  expect(text).toContain('0 / 2,000 毫升');
  expect(text).toContain('250 / 2,000 毫升');
  expect(text).toContain('1,500 / 2,000 毫升');
  expect(text).toContain('12 / 20 组标准深蹲动作');

  const myWaterRow = findPressable(root, '查看我的项目 喝水');
  expect(myWaterRow?.props.accessibilityValue).toEqual({ text: '0 / 2,000 毫升' });
  await act(async () => myWaterRow?.props.onPress());
  expect(onGoToProject).toHaveBeenCalledWith('proj-water');

  const friendRow = findPressable(root, '和阿杰互动');
  expect(friendRow?.props.accessibilityValue).toEqual({ text: '1,500 / 2,000 毫升' });
  await act(async () => friendRow?.props.onPress());
  await renderLatestSheet(sheetRoot);
  expect(allText(sheetRoot)).toContain('给 阿杰');
  await act(async () => findPressable(root, '筛选 小雨')?.props.onPress());
  const avatar = findPressable(root, '和小雨互动，成员头像');
  expect(avatar).toBeDefined();
  await act(async () => avatar?.props.onLongPress());
  await renderLatestSheet(sheetRoot);
  await act(async () => findPressable(sheetRoot, '查看 阿杰')?.props.onPress());
  expect(findPressable(root, '和阿杰互动，成员头像')).toBeDefined();
});

test('NestJoinForm 邀请码统一大写并清理分隔符，绑定预览对应码并忽略过时预览回复', async () => {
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

  const codeField = root.container.queryAll((n) => n.type === 'TextField' || n.type === 'TextInput')[0];
  expect(codeField.props.autoCapitalize).toBe('characters');
  expect(codeField.props.autoCorrect).toBe(false);
  expect(codeField.props.spellCheck).toBe(false);

  await act(async () => codeField.props.onChangeText('Slow-aB12'));
  await act(async () => findButton(root, '查看邀请')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'SLOWAB12' });

  await act(async () => codeField.props.onChangeText('Fast-cD34!'));
  await act(async () => findButton(root, '查看邀请')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'FASTCD34' });

  await act(async () => {
    pendingPreviews.FASTCD34.resolve({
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
        memberCount: 1,
        expiresAt: Date.parse('2026-12-14T18:00:00+08:00'),
      },
    });
  });
  expect(allText(root)).toContain('快速小窝');

  await act(async () => {
    pendingPreviews.SLOWAB12.resolve({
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
        memberCount: 1,
        expiresAt: Date.parse('2026-12-14T18:00:00+08:00'),
      },
    });
  });
  expect(allText(root)).toContain('快速小窝');
  expect(allText(root)).not.toContain('旧小窝误覆盖');

  await act(async () => findButton(root, '加入小窝')?.props.onPress());
  expect(mockNestClient.send).toHaveBeenCalledWith({ type: 'join', token: 'FASTCD34', nickname: '小满' });

  // 点「暂不加入」返回上一页
  await act(async () => findButton(root, '暂不加入')?.props.onPress());
  expect(mockBack).toHaveBeenCalled();
});

test('双人手账：按项目计数，点对方进度进入项目互动', async () => {
  const nest: Nest = {
    id: 'nest-plan-a',
    name: '两个小懒蛋',
    pet: 'cat',
    petName: '滚滚',
    me: 'm1',
    createdAt: Date.parse('2026-12-13T08:00:00+08:00'),
    members: [
      { id: 'm1', alias: '我', nickname: '小满', owner: true },
      { id: 'm2', alias: '二狗子', nickname: '二狗子', owner: false },
    ],
    rows: [
      {
        id: 'row-sport',
        participants: [
          {
            memberId: 'm1',
            visibility: 'detail',
            name: '运动',
            kind: 'count',
            progress: { date: '2026-12-13', percent: 0 },
            revision: 1,
          },
          {
            memberId: 'm2',
            visibility: 'detail',
            name: '运动',
            kind: 'count',
            progress: { date: '2026-12-13', percent: 0 },
            revision: 1,
          },
        ],
      },
      {
        id: 'row-read',
        participants: [
          {
            memberId: 'm1',
            visibility: 'percent',
            name: '读书',
            kind: 'seconds',
            progress: { date: '2026-12-13', percent: 100 },
            revision: 1,
          },
          {
            memberId: 'm2',
            visibility: 'percent',
            name: '读书',
            kind: 'seconds',
            progress: { date: '2026-12-13', percent: 40 },
            revision: 1,
          },
        ],
      },
    ],
    footprints: 2,
    messages: [],
  };

  expect(formatTrackStatus(nest.rows[0]!.participants[0]!, nest.rows[0]!)).toEqual({
    text: '未打卡',
    pct: 0,
    paused: false,
  });
  expect(formatTrackStatus(nest.rows[1]!.participants[0]!, nest.rows[1]!)).toEqual({
    text: '已达标',
    pct: 100,
    paused: false,
  });

  setNestState({ ...nestState, configured: true, connected: true, nests: [nest] });
  await act(async () => root.render(<NestHome />));

  // 窗景上不再叠加 scenePill 玻璃胶囊遮挡小猫
  expect(root.container.queryAll((n) => n.type === 'GlassSurface' && n.props.variant === 'scenePill')).toHaveLength(0);

  const text = allText(root);
  // 相伴天数数字滚入：读屏与终值一致
  expect(root.container.queryAll((n) => n.props.accessibilityLabel === '滚滚 · 相伴 1 天').length).toBeGreaterThan(0);
  expect(text).toContain('2 项');
  expect(text).not.toContain('今日 1 / 4');
  expect(text).toContain('未打卡');
  expect(text).toContain('已达标');
  expect(text.split('\n')).not.toContain('0%');

  const nudge = findPressable(root, '和二狗子互动');
  expect(nudge).toBeDefined();
  await act(async () => nudge?.props.onPress());
  await renderLatestSheet(sheetRoot);
  expect(allText(sheetRoot)).toContain('给 二狗子');
});
