import { act, Fragment } from 'react';
import { createRoot } from 'test-renderer';

import type { LocalShare, Nest, NestBinding, NestChoice, NestClient, NestState, Visibility } from '@/domain/dazi/nest';
import type { ProjectEntity } from '@/domain/types';
import NewProjectScreen from '@/app/project/new';
import {
  clearPendingNestProjects,
  openNestProjects,
  resumePendingNestProjects,
} from '@/features/dazi/project/NestProjects';
import { ProjectNestCard } from '@/features/dazi/project/ProjectNestCard';
import {
  activeBindingsForProject,
  buildSharePreviewText,
  hasCrossNestConflict,
  rowPublicMeta,
  validateShareProjectLimits,
} from '@/features/dazi/project/nestProjectHelpers';
import { projectService } from '@/services/projectService';
import { getProject } from '@/services/queries';
import { useOverlayStore } from '@/stores/overlayQueue';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockNavigate = jest.fn();
let mockRouteParams: Record<string, string | undefined> = {};

let mockDevToolsEnabled = true;
let mockWaterProjectId: string | undefined;

let nestState: NestState;
let mockChoices: NestChoice[] = [];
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
  projects: jest.fn(() => mockChoices),
  send: jest.fn(async () => ({
    subject: 'sub-1',
    pro: nestState.pro,
    allowReminders: nestState.allowReminders,
    nests: nestState.nests,
    ownKeys: [],
  })),
  publish: jest.fn(async (_nestId: string, _items: LocalShare[]) => {}),
  setVisibility: jest.fn(async (_nestId: string, _rowId: string, _v: Visibility) => {}),
  unshare: jest.fn(async (_nestId: string, _rowId: string) => {}),
};

jest.mock('@/platform/appVariant', () => ({
  get isDevToolsEnabled() {
    return mockDevToolsEnabled;
  },
}));

jest.mock('@/platform/clock', () => ({
  clock: {
    now: () => Date.parse('2026-12-13T10:00:00+08:00'),
    today: () => '2026-12-13',
    subscribe: () => () => {},
  },
}));

jest.mock('@/platform/haptics', () => ({ haptics: { selection: jest.fn(), success: jest.fn(), warning: jest.fn() } }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn() }));

jest.mock(
  '@/services/dazi/nestClient',
  () => ({
    get nestClient() {
      return mockNestClient;
    },
  }),
  { virtual: true },
);

jest.mock('@/services/healthWaterService', () => ({
  waterBinding: () => (mockWaterProjectId ? { projectId: mockWaterProjectId } : null),
}));

const mockProjectsMap = new Map<string, ProjectEntity>();
jest.mock('@/services/queries', () => ({
  getProject: jest.fn((id: string) => mockProjectsMap.get(id) ?? null),
}));

jest.mock('@/services/projectService', () => ({
  projectService: {
    create: jest.fn(() => ({ ok: true, id: 'p-created' })),
  },
}));

jest.mock('@/stores/prefsStore', () => ({
  usePrefs: (selector: (s: { weekStart: 1 }) => unknown) => selector({ weekStart: 1 }),
}));

jest.mock('expo-router', () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    back: (...args: unknown[]) => mockBack(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
  useRouter: () => ({
    push: (...args: unknown[]) => mockPush(...args),
    back: (...args: unknown[]) => mockBack(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    navigate: (...args: unknown[]) => mockNavigate(...args),
  }),
  useLocalSearchParams: () => mockRouteParams,
}));

jest.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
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
      onPrimary: '#FFFFFF',
      warning: '#D98A1A',
      danger: '#D64545',
    },
    surfaces: {},
  }),
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/StickerCard', () => ({ StickerCard: 'StickerCard' }));
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'ListRow' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/CandySwitch', () => ({ CandySwitch: 'CandySwitch' }));
jest.mock('@/ui/components/TopBar', () => ({ RoundIconButton: 'RoundIconButton' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/features/project/ProjectForm', () => ({
  ProjectForm: 'ProjectForm',
}));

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
            progress: { date: '2026-12-13', percent: 75 },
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
      {
        id: 'row-read',
        participants: [
          {
            memberId: 'm2',
            visibility: 'percent',
            name: '睡前阅读',
            kind: 'seconds',
            progress: { date: '2026-12-13', percent: 50 },
            revision: 1,
          },
        ],
      },
      {
        id: 'row-private',
        participants: [
          {
            memberId: 'm2',
            visibility: 'private',
            progress: { date: '2026-12-13', percent: 60 },
            revision: 1,
          },
        ],
      },
    ],
    footprints: 12,
    messages: [],
    ...overrides,
  };
}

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

function findPressable(root: ReturnType<typeof createRoot>, labelIncludes: string) {
  return root.container
    .queryAll((node) => node.type === 'Pressable')
    .find((node) => String(node.props.accessibilityLabel ?? '').includes(labelIncludes));
}

function renderLatestSheet(root: ReturnType<typeof createRoot>, close = jest.fn()) {
  const sheet = useOverlayStore.getState().sheets.at(-1);
  if (!sheet) throw new Error('No sheet open');
  return act(async () => {
    root.render(<Fragment key={sheet.id}>{sheet.render(close)}</Fragment>);
  });
}

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockDevToolsEnabled = true;
  mockWaterProjectId = undefined;
  mockRouteParams = {};
  clearPendingNestProjects();
  useOverlayStore.setState({ sheets: [], toast: null, menu: null, dialog: null });
  mockProjectsMap.clear();
  mockProjectsMap.set('p-water', { id: 'p-water', name: '喝水', unit: '毫升', status: 'active' } as ProjectEntity);
  mockProjectsMap.set('p-read', { id: 'p-read', name: '专注阅读', unit: '分钟', status: 'active' } as ProjectEntity);
  mockProjectsMap.set('p-run', { id: 'p-run', name: '跑步', unit: '公里', status: 'active' } as ProjectEntity);
  mockProjectsMap.set('p-health', {
    id: 'p-health',
    name: '健康喝水',
    unit: '毫升',
    status: 'active',
  } as ProjectEntity);
  mockProjectsMap.set('p-paused', { id: 'p-paused', name: '早睡', unit: '次', status: 'paused' } as ProjectEntity);

  mockChoices = [
    {
      id: 'p-water',
      name: '喝水',
      kind: 'amount',
      progress: { date: '2026-12-13', percent: 75, detail: { value: 1500, target: 2000, unit: '毫升' } },
    },
    {
      id: 'p-read',
      name: '专注阅读',
      kind: 'seconds',
      progress: { date: '2026-12-13', percent: 40, detail: { value: 10, target: 25, unit: '分钟' } },
    },
    {
      id: 'p-run',
      name: '跑步',
      kind: 'count',
      progress: { date: '2026-12-13', percent: 50, detail: { value: 1, target: 2, unit: '次' } },
    },
    {
      id: 'p-health',
      name: '健康喝水',
      kind: 'amount',
      unavailable: '已关联健康数据的项目暂不支持参与搭子',
    },
    {
      id: 'p-paused',
      name: '早睡',
      kind: 'count',
      unavailable: '项目已暂停，恢复后才可分享',
    },
  ];

  const nest1 = makeNest();
  const nest2 = makeNest({
    id: 'nest-2',
    name: '晨跑小队',
    pet: 'dog',
    petName: '栗子',
    rows: [],
  });
  const bindings: NestBinding[] = [
    { projectId: 'p-water', nestId: 'nest-1', rowId: 'row-water', visibility: 'percent' },
  ];

  nestState = {
    configured: true,
    connected: true,
    offline: false,
    busy: false,
    pro: false,
    allowReminders: true,
    nests: [nest1, nest2],
    bindings,
  };
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

test('辅助函数正确计算预览文案、private 加入权限与跨组冲突', () => {
  const choice = mockChoices[0];
  expect(buildSharePreviewText(choice, 'percent')).toBe('喝水 · 75%');
  expect(buildSharePreviewText(choice, 'detail')).toBe('喝水 · 1500 / 2000 毫升');
  expect(buildSharePreviewText(choice, 'private')).toBe('私人项目 · 75%');

  const nest = makeNest();
  expect(rowPublicMeta(nest.rows[2], 'm1')).toEqual({ canJoin: false, title: '私人项目', joined: false });
  expect(rowPublicMeta(nest.rows[1], 'm1')).toEqual({
    canJoin: true,
    title: '睡前阅读',
    kind: 'seconds',
    joined: false,
  });
  expect(rowPublicMeta(nest.rows[0], 'm1')).toEqual({
    canJoin: false,
    title: '喝水',
    kind: 'amount',
    joined: true,
  });

  expect(hasCrossNestConflict(nestState, 'p-water', 'nest-2')).toBe(true);
  expect(hasCrossNestConflict(nestState, 'p-water', 'nest-1')).toBe(false);
  expect(activeBindingsForProject(nestState, 'p-water')).toHaveLength(1);
  expect(validateShareProjectLimits('', '次')).not.toBeNull();
  expect(validateShareProjectLimits('a'.repeat(61), '次')).not.toBeNull();
  expect(validateShareProjectLimits('阅读', 'u'.repeat(21))).not.toBeNull();
  expect(validateShareProjectLimits('阅读', '分钟')).toBeNull();
});

test('开发门控关闭时不弹搭子面板', () => {
  mockDevToolsEnabled = false;
  openNestProjects({ mode: 'share', projectId: 'p-read' });
  expect(useOverlayStore.getState().sheets).toHaveLength(0);
  expect(mockPush).not.toHaveBeenCalled();
});

test('未连接时 share 跳转 /dazi?projectId=...，健康关联项目被拦截保护', async () => {
  setNestState({ ...nestState, connected: false });
  openNestProjects({ mode: 'share', projectId: 'p-read' });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dazi', params: { projectId: 'p-read' } });

  mockWaterProjectId = 'p-health';
  setNestState({ ...nestState, connected: true });
  openNestProjects({ mode: 'share', projectId: 'p-health' });
  expect(useOverlayStore.getState().sheets).toHaveLength(1);
  await renderLatestSheet(root);
  expect(allText(root)).toContain('暂不支持分享');
  expect(mockPush).toHaveBeenCalledTimes(1);
});

test('add 模式支持批量勾选、不可用项目隔离、公开预览、Pro 提示及新建返回保留上下文', async () => {
  openNestProjects({ mode: 'add', nestId: 'nest-1', projectId: 'p-read' });
  await renderLatestSheet(root);

  const text = allText(root);
  expect(text).toContain('添加到「两个小懒蛋」');
  expect(text).toContain('专注阅读');
  expect(text).toContain('40%');
  expect(text).toContain('已关联健康数据的项目暂不支持参与搭子');

  // 健康关联项目不是 checkbox，不能被勾选
  expect(
    root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === '健康喝水'),
  ).toHaveLength(0);

  // 再勾选 跑步，切换为 detail 预览，逐项列出所有已选项目并注明当前及后续成员可见
  await act(async () => findPressable(root, '跑步')?.props.onPress());
  await act(async () => findPressable(root, '名称与具体数值')?.props.onPress());
  const detailPreviewText = allText(root);
  expect(detailPreviewText).toContain('专注阅读');
  expect(detailPreviewText).toContain('10 / 25 分钟（40%）');
  expect(detailPreviewText).toContain('跑步');
  expect(detailPreviewText).toContain('1 / 2 次（50%）');
  expect(detailPreviewText).toContain('当前及后续加入的小窝成员都可见');

  // 点新建项目：保存上下文跳 /project/new?daziReturn=1
  const closeFn = jest.fn();
  await renderLatestSheet(root, closeFn);
  await act(async () => findButton(root, '＋ 新建项目')?.props.onPress());
  expect(closeFn).toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/project/new', params: { daziReturn: '1' } });

  // 取消新建返回（未传 createdId）时恢复先前的勾选和可见范围
  useOverlayStore.setState({ sheets: [] });
  expect(resumePendingNestProjects()).toBe(true);
  await renderLatestSheet(root);
  expect(allText(root)).toContain('10 / 25 分钟（40%）');
  expect(allText(root)).toContain('1 / 2 次（50%）');

  // 普通 add 提交批量发布后仍走原 Toast，不打开邀请
  await act(async () => findButton(root, '添加 2 个项目')?.props.onPress());
  expect(mockNestClient.publish).toHaveBeenCalledWith('nest-1', [
    { projectId: 'p-read', visibility: 'detail' },
    { projectId: 'p-run', visibility: 'detail' },
  ]);
  expect(useOverlayStore.getState().toast?.message).toBe('已添加 2 个项目');
});

test('邀请新朋友新建小窝后预选原项目，按钮为添加并邀请朋友，成功打开邀请面板、失败或取消不发邀请', async () => {
  const onInvite = jest.fn();

  // 1. 打开带 onInvite 的 add 面板，预选原项目，按钮显示「添加并邀请朋友」
  openNestProjects({ mode: 'add', nestId: 'nest-2', projectId: 'p-read', onInvite });
  await renderLatestSheet(root);
  expect(findButton(root, '添加并邀请朋友')).toBeDefined();

  // 2. 跨页新建项目再返回，不丢 onInvite 与按钮文案
  const closeFn = jest.fn();
  await renderLatestSheet(root, closeFn);
  await act(async () => findButton(root, '＋ 新建项目')?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/project/new', params: { daziReturn: '1' } });
  useOverlayStore.setState({ sheets: [] });
  expect(resumePendingNestProjects()).toBe(true);
  await renderLatestSheet(root);
  expect(findButton(root, '添加并邀请朋友')).toBeDefined();

  // 3. 取消关闭不发邀请
  await act(async () => {
    const close = root.container.queryAll((n) => n.type === 'RoundIconButton' && n.props.icon === 'close')[0];
    close.props.onPress();
  });
  expect(onInvite).not.toHaveBeenCalled();

  // 4. 发布失败保留弹层且不打开邀请
  useOverlayStore.setState({ sheets: [] });
  mockNestClient.publish.mockRejectedValueOnce(new Error('网络开小差了'));
  openNestProjects({ mode: 'add', nestId: 'nest-2', projectId: 'p-read', onInvite });
  await renderLatestSheet(root);
  await act(async () => findButton(root, '添加并邀请朋友')?.props.onPress());
  expect(allText(root)).toContain('网络开小差了');
  expect(onInvite).not.toHaveBeenCalled();

  // 5. 发布成功后直接关闭并触发 onInvite，传入最新小窝与离线状态，且不额外弹普通添加 Toast
  useOverlayStore.setState({ sheets: [], toast: null });
  const updatedNest2 = makeNest({ id: 'nest-2', name: '晨跑小队', pet: 'dog', petName: '栗子' });
  mockNestClient.publish.mockImplementationOnce(async () => {
    setNestState({
      ...nestState,
      nests: [nestState.nests[0], updatedNest2],
    });
  });
  const submitClose = jest.fn();
  openNestProjects({ mode: 'add', nestId: 'nest-2', projectId: 'p-read', onInvite });
  await renderLatestSheet(root, submitClose);
  await act(async () => findButton(root, '添加并邀请朋友')?.props.onPress());

  expect(submitClose).toHaveBeenCalledTimes(1);
  expect(onInvite).toHaveBeenCalledTimes(1);
  expect(onInvite).toHaveBeenCalledWith(updatedNest2, false);
  expect(useOverlayStore.getState().toast).toBeNull();
});

test('跨组复用同一项目在非 Pro 时弹真实权益提示并支持返回修改，Pro 时正常提交', async () => {
  openNestProjects({ mode: 'add', nestId: 'nest-2', projectId: 'p-water' });
  await renderLatestSheet(root);
  expect(allText(root)).toContain('已分享给其他小窝 · 需 Pro');

  await act(async () => findButton(root, '添加 1 个项目')?.props.onPress());
  expect(mockNestClient.publish).not.toHaveBeenCalled();
  const proText = allText(root);
  expect(proText).toContain('一份记录，分享给多组搭子');
  expect(proText).toContain('无真实支付或扣费');

  await act(async () => findButton(root, '返回修改')?.props.onPress());
  expect(allText(root)).toContain('添加到「晨跑小队」');

  // 切换为模拟 Pro 测试账号后允许发布
  await act(async () => setNestState({ ...nestState, pro: true }));
  await act(async () => findButton(root, '添加 1 个项目')?.props.onPress());
  expect(mockNestClient.publish).toHaveBeenCalledWith('nest-2', [{ projectId: 'p-water', visibility: 'percent' }]);
});

test('join 模式拦截全 private 行、按 kind 过滤兼容项目、支持原地新建并回选确认', async () => {
  // 1. 全 private 行不开放加入
  openNestProjects({ mode: 'join', nestId: 'nest-1', rowId: 'row-private' });
  await renderLatestSheet(root);
  expect(allText(root)).toContain('私人项目');
  expect(allText(root)).toContain('不开放从这里加入');
  useOverlayStore.setState({ sheets: [] });

  // 2. 公开行（seconds）只显示兼容项目（专注阅读），不显示 count/amount 项目
  openNestProjects({ mode: 'join', nestId: 'nest-1', rowId: 'row-read' });
  await renderLatestSheet(root);
  const pickText = allText(root);
  expect(pickText).toContain('一起坚持 · 睡前阅读');
  expect(pickText).toContain('专注阅读');
  expect(pickText).not.toContain('跑步');

  // 点「新建」跳 /project/new，带上 daziKind & daziName
  await act(async () => findButton(root, '＋ 新建「睡前阅读」项目')?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/project/new',
    params: { daziReturn: '1', daziKind: 'seconds', daziName: '睡前阅读' },
  });

  // 模拟新建了一个兼容的 seconds 项目并返回
  mockChoices = [
    ...mockChoices,
    {
      id: 'p-new-read',
      name: '午间读书',
      kind: 'seconds',
      progress: { date: '2026-12-13', percent: 0, detail: { value: 0, target: 20, unit: '分钟' } },
    },
  ];
  useOverlayStore.setState({ sheets: [] });
  expect(resumePendingNestProjects('p-new-read')).toBe(true);
  await renderLatestSheet(root);
  expect(allText(root)).toContain('确认参加');
  expect(allText(root)).toContain('午间读书');

  await act(async () => findButton(root, '确认参加')?.props.onPress());
  expect(mockNestClient.publish).toHaveBeenCalledWith('nest-1', [
    { projectId: 'p-new-read', rowId: 'row-read', visibility: 'percent' },
  ]);
});

test('manage 模式可改可见范围且自动刷新不重置刚选选项，并支持确认移除', async () => {
  openNestProjects({ mode: 'manage', nestId: 'nest-1', rowId: 'row-water' });
  await renderLatestSheet(root);
  expect(allText(root)).toContain('「喝水」分享至「两个小懒蛋」');

  await act(async () => findPressable(root, '仅完成比例')?.props.onPress());
  expect(allText(root)).toContain('私人项目');
  expect(allText(root)).toContain('75%');

  // 模拟后台自动刷新（bindings 与 nests 更新），刚选的 private 不应被重置回 percent
  await act(async () => {
    setNestState({
      ...nestState,
      nests: nestState.nests.map((n) => ({ ...n })),
      bindings: nestState.bindings.map((b) => ({ ...b })),
    });
  });
  expect(allText(root)).toContain('私人项目');
  expect(allText(root)).not.toContain('喝水\n次数');

  await act(async () => findButton(root, '保存可见范围')?.props.onPress());
  expect(mockNestClient.setVisibility).toHaveBeenCalledWith('nest-1', 'row-water', 'private');

  // 重新打开测试移除确认
  useOverlayStore.setState({ sheets: [] });
  openNestProjects({ mode: 'manage', nestId: 'nest-1', rowId: 'row-water' });
  await renderLatestSheet(root);
  await act(async () => findButton(root, '从当前小窝移除我的项目')?.props.onPress());
  expect(allText(root)).toContain('停止分享这项记录？');
  await act(async () => findButton(root, '确认移除')?.props.onPress());
  expect(mockNestClient.unshare).toHaveBeenCalledWith('nest-1', 'row-water');
});

test('share 模式展示已有小窝与邀请新朋友，绝不出现加入团队入口', async () => {
  openNestProjects({ mode: 'share', projectId: 'p-water' });
  await renderLatestSheet(root);
  const text = allText(root);
  expect(text).toContain('两个小懒蛋');
  expect(text).toContain('已关联');
  expect(text).toContain('晨跑小队');
  expect(text).not.toContain('输入邀请码');
  expect(text).not.toContain('加入小窝');
  expect(findButton(root, '邀请新朋友')).toBeDefined();

  // 点「邀请新朋友」跳 /dazi/create?projectId=...
  await act(async () => findButton(root, '邀请新朋友')?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dazi/create', params: { projectId: 'p-water' } });
});

test('项目详情卡片展示已关联小窝与和搭子一起入口，新建项目先保存本机再分享', async () => {
  await act(async () => root.render(<ProjectNestCard projectId="p-water" active />));
  const rows = root.container.queryAll((n) => n.type === 'ListRow');
  expect(rows[0].props.label).toBe('两个小懒蛋');
  expect(rows[0].props.value).toBe('已关联');
  expect(findButton(root, '分享给更多小窝')).toBeDefined();

  // 新建项目开关「和搭子一起」保存本机后打开 share
  await act(async () => root.render(<NewProjectScreen />));
  const form = root.container.queryAll((n) => n.type === 'ProjectForm')[0];
  expect(form.props.extraSettings).toBeDefined();
  const listRow = form.props.extraSettings.props.children;
  await act(async () => listRow.props.right.props.onValueChange(true));

  const updatedForm = root.container.queryAll((n) => n.type === 'ProjectForm')[0];
  const savedProject = { id: 'p-created', name: '冥想', unit: '分钟', status: 'active' } as ProjectEntity;
  mockProjectsMap.set('p-created', savedProject);
  expect(getProject('p-created')).toBe(savedProject);

  await act(async () => {
    updatedForm.props.onSubmit({
      name: '冥想',
      iconId: 'collect/star',
      colorId: 'mint',
      motto: '慢慢来',
      unit: '分钟',
      noteEnabled: false,
      rule: { kind: 'daily', timesPerDay: 1 },
      startDate: '2026-12-13',
      endDate: null,
      durationPreset: 'forever',
      reminders: [],
      remindSkipDone: true,
      remindSkipPeriodMet: true,
    });
    updatedForm.props.onClose();
  });
  expect(projectService.create).toHaveBeenCalledTimes(1);
  expect(mockBack).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(100));
  expect(useOverlayStore.getState().sheets).toHaveLength(1);
});

test('开发门控关闭时新建项目不渲染搭子开关；受邀新建锁定记录方式', async () => {
  mockDevToolsEnabled = false;
  await act(async () => root.render(<NewProjectScreen />));
  const formOff = root.container.queryAll((n) => n.type === 'ProjectForm')[0];
  expect(formOff.props.extraSettings).toBeUndefined();

  mockDevToolsEnabled = true;
  mockRouteParams = { daziReturn: '1', daziKind: 'seconds', daziName: '睡前阅读' };
  await act(async () => root.render(<NewProjectScreen />));
  const formJoin = root.container.queryAll((n) => n.type === 'ProjectForm')[0];
  expect(formJoin.props.lockedRecordMode).toBe('duration');
  expect(formJoin.props.extraSettings).toBeUndefined();
});
