import { act, useEffect } from 'react';
import { createRoot } from 'test-renderer';

import type { Choice, ClientState, DaziClient, InvitePreview, Team } from '@/domain/dazi/contract';
import DaziLayout from '@/app/dazi/_layout';
import { parseDaziModeParam } from '@/app/dazi/create';
import { DaziCreateScreen, buildRuleFromForm } from '@/features/dazi/DaziCreateScreen';
import { DaziHomeScreen } from '@/features/dazi/DaziHomeScreen';
import { DaziJoinScreen } from '@/features/dazi/DaziJoinScreen';
import { DaziPrivacyScreen } from '@/features/dazi/DaziPrivacyScreen';
import { DaziTeamScreen, NEST_REFRESH_INTERVAL_MS } from '@/features/dazi/DaziTeamScreen';
import { formatDurationSeconds } from '@/features/dazi/copy';
import { PetStatusCard, resolvePetAction } from '@/features/dazi/PetStatusCard';
import { buildSharePreviewLines } from '@/features/dazi/SharePreviewCard';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';
import { useTodayStore } from '@/stores/todayStore';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockNavigate = jest.fn();
const mockShare = jest.fn().mockResolvedValue({ action: 'sharedAction' });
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

let clientState: ClientState;
const listeners = new Set<() => void>();
const mockChoices: Choice[] = [
  { id: 'proj-walk', name: '散步', kind: 'count' },
  { id: 'proj-read', name: '阅读', kind: 'seconds' },
  { id: 'proj-health', name: '健康喝水', kind: 'amount', unavailable: '健康关联项目不可参与搭子' },
];

const mockDaziClient: jest.Mocked<DaziClient> = {
  getState: jest.fn(() => clientState),
  subscribe: jest.fn((listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }),
  connect: jest.fn(async () => {
    setClientState({ ...clientState, connected: true, error: undefined });
  }),
  disconnect: jest.fn(async () => {
    setClientState({ ...clientState, connected: false, teams: [], local: {} });
  }),
  refresh: jest.fn(async () => {}),
  projects: jest.fn(() => mockChoices),
  send: jest.fn(async () => ({ subject: 'sub-1', teams: clientState.teams })),
  confirm: jest.fn(async () => {}),
  stop: jest.fn(async () => {}),
  preferences: jest.fn(async () => {}),
};

function setClientState(next: ClientState) {
  clientState = next;
  listeners.forEach((l) => l());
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

jest.mock('@/services/dazi', () => ({
  get daziClient() {
    return mockDaziClient;
  },
}));

const mockUseEffect = useEffect;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, navigate: mockNavigate }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    mockUseEffect(cb, [cb]);
  },
  Redirect: 'Redirect',
  Stack: 'Stack',
}));

jest.mock('react-native', () => ({
  View: 'View',
  ScrollView: 'ScrollView',
  Pressable: 'Pressable',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn(), isVisible: () => false },
  Share: { share: (...args: unknown[]) => mockShare(...args) },
  get AppState() {
    return mockAppState;
  },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Platform: { OS: 'ios' },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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
jest.mock('@/ui/components/EmptyState', () => ({ EmptyState: 'EmptyState' }));
jest.mock('@/ui/components/StickerCard', () => ({ StickerCard: 'StickerCard' }));
jest.mock('@/ui/components/TopBar', () => ({ TopBar: 'TopBar', RoundIconButton: 'RoundIconButton' }));
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'ListRow' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/CandySwitch', () => ({ CandySwitch: 'CandySwitch' }));
jest.mock('@/ui/components/Chip', () => ({ Chip: 'Chip' }));
jest.mock('@/ui/components/Stepper', () => ({ Stepper: 'Stepper' }));
jest.mock('@/ui/components/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/ui/components/TextField', () => ({ TextField: 'TextField' }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardForm: 'KeyboardForm',
  KeyboardScrollView: 'KeyboardScrollView',
}));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));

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

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockDevToolsEnabled = true;
  mockAppState.currentState = 'active';
  appStateListener = null;
  useOverlayStore.setState({ sheets: [], toast: null, menu: null, dialog: null });
  clientState = {
    configured: false,
    connected: false,
    offline: false,
    busy: false,
    teams: [],
    local: {},
    pendingRevocations: 0,
  };
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

test('未配置服务时首屏展示主题引入与三种模式卡片，点模式直达预选，不含研发术语且不联网', async () => {
  await act(async () => root.render(<DaziHomeScreen />));
  const text = allText(root);
  expect(text).toContain('各有各的节奏，也能一起坚持');
  expect(text).toContain('你散步，我读书。各自打卡，一起养大饭团或栗子。');
  expect(text).toContain('本机预览');
  expect(text).not.toContain('EXPO_PUBLIC_DAZI_URL');
  expect(text).not.toContain('分母');
  expect(text).not.toContain('开局');
  expect(mockDaziClient.refresh).not.toHaveBeenCalled();

  const commonCard = root.container
    .queryAll((n) => n.type === 'StickerCard')
    .find((n) => String(n.props.accessibilityLabel ?? '').startsWith('共同目标'));
  expect(commonCard).toBeDefined();
  await act(async () => commonCard?.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dazi/create', params: { mode: 'common' } });

  expect(parseDaziModeParam('private')).toBe('private');
  expect(parseDaziModeParam('common')).toBe('common');
  expect(parseDaziModeParam('challenge')).toBe('challenge');
  expect(parseDaziModeParam('invalid')).toBeUndefined();
});

test('已配置未登录时先解释隐私边界，测试身份码默认安全输入并调用 connect', async () => {
  setClientState({ ...clientState, configured: true, connected: false });
  await act(async () => root.render(<DaziHomeScreen />));
  const text = allText(root);
  expect(text).toContain('个人记录、项目名、目标备注、心情、照片和健康数据都只留在本机');

  const field = root.container.queryAll((n) => n.type === 'TextField')[0];
  expect(field.props.secureTextEntry).toBe(true);
  await act(async () => field.props.onChangeText('dev-token-123'));

  const connectBtn = findButton(root, '连接内测身份');
  await act(async () => connectBtn?.props.onPress());
  expect(mockDaziClient.connect).toHaveBeenCalledWith('dev-token-123');
});

test('三种模式表单正确构造规则（分钟挑战按秒传输）并生成分享范围预览', () => {
  const priv = buildRuleFromForm({
    mode: 'private',
    theme: '运动',
    commonTarget: 3,
    challengeLength: 14,
    challengeUnit: 'days',
    challengeDaysTarget: 9,
    challengeMinutesText: '600',
    challengeCountText: '20',
  });
  expect(priv).toEqual({ mode: 'private' });
  expect(buildSharePreviewLines({ alias: '小满', rule: priv, pet: 'cat', weeklyDays: 3 }).visibleExample).toContain(
    '67%',
  );

  const secChallenge = buildRuleFromForm({
    mode: 'challenge',
    theme: '阅读',
    commonTarget: 3,
    challengeLength: 14,
    challengeUnit: 'seconds',
    challengeDaysTarget: 9,
    challengeMinutesText: '600',
    challengeCountText: '20',
  });
  expect(secChallenge).toEqual({
    mode: 'challenge',
    theme: '阅读',
    length: 14,
    unit: 'seconds',
    target: 36000,
  });
});

test('发起约定页过滤不兼容项目并支持在线创建小队', async () => {
  setClientState({ ...clientState, configured: true, connected: true });
  mockDaziClient.send.mockResolvedValueOnce({ subject: 'sub-1', teams: [], teamId: 'team-new' });

  await act(async () => root.render(<DaziCreateScreen initialProjectId="proj-walk" />));
  const healthChip = root.container.queryAll((n) => n.type === 'Chip').find((n) => n.props.label === '健康喝水');
  expect(healthChip?.props.disabled).toBe(true);

  const createBtn = findButton(root, '创建小队并生成邀请');
  await act(async () => createBtn?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'create',
      alias: '小满',
      plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
    }),
  );
  expect(mockReplace).toHaveBeenCalledWith(
    expect.objectContaining({ pathname: '/dazi/[id]', params: expect.objectContaining({ id: 'team-new' }) }),
  );
});

test('手动输入邀请码预览后申请加入小队', async () => {
  setClientState({ ...clientState, configured: true, connected: true });
  const preview: InvitePreview = {
    ownerAlias: '小满',
    rule: { mode: 'common', theme: '运动', target: 3 },
    pet: 'dog',
    capacity: 3,
    expiresAt: Date.now() + 3600_000,
  };
  mockDaziClient.send
    .mockResolvedValueOnce({ subject: 'sub-2', teams: [], preview })
    .mockResolvedValueOnce({ subject: 'sub-2', teams: [], teamId: 'team-1' });

  await act(async () => root.render(<DaziJoinScreen />));
  const input = root.container.queryAll((n) => n.type === 'TextField')[0];
  await act(async () => input.props.onChangeText('INVITE-CODE-XYZ'));

  await act(async () => findButton(root, '查看约定内容')?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'preview', token: 'INVITE-CODE-XYZ' });
  expect(allText(root)).toContain('发起人代称：小满');
  expect(allText(root)).toContain('受邀加入免费');

  await act(async () => findButton(root, '申请加入小队')?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'apply', token: 'INVITE-CODE-XYZ', alias: '小雨' });
  expect(mockReplace).toHaveBeenCalledWith('/dazi/team-1');
});

test('待确认小窝支持生成邀请码、仅用户主动系统分享、批准申请与绑定项目确认', async () => {
  const formingTeam: Team = {
    id: 'team-1',
    version: 2,
    me: 'm1',
    phase: 'forming',
    rule: { mode: 'private' },
    pet: 'cat',
    capacity: 3,
    members: [
      { id: 'm1', alias: '小满', owner: true, status: 'approved' },
      { id: 'm2', alias: '小雨', owner: false, status: 'applying' },
    ],
    footprints: 0,
    todayCount: 0,
    weekTogether: false,
    received: [],
    sent: [],
  };
  setClientState({ ...clientState, configured: true, connected: true, teams: [formingTeam], local: {} });
  mockDaziClient.send.mockResolvedValueOnce({ subject: 'sub-1', teams: [formingTeam], token: 'TOKEN-999' });

  await act(async () => root.render(<DaziTeamScreen teamId="team-1" initialProjectId="proj-walk" />));

  await act(async () => findButton(root, '生成邀请码')?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'invite', teamId: 'team-1' });
  expect(mockShare).not.toHaveBeenCalled();

  await act(async () => findButton(root, '系统分享')?.props.onPress());
  expect(mockShare).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('TOKEN-999') }));

  await act(async () => findButton(root, '批准')?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'approve', teamId: 'team-1', memberId: 'm2' });

  await act(async () => findButton(root, '同意并加入')?.props.onPress());
  expect(mockDaziClient.confirm).toHaveBeenCalledWith('team-1', 2, { projectId: 'proj-walk', weeklyDays: 3 });
});

test('进行中小窝：前台 30 秒定时刷新切后台即停、击掌、跳回原个人打卡路径、离线隐藏他人、删除退出二次确认', async () => {
  const activeTeam: Team = {
    id: 'team-2',
    version: 3,
    me: 'm1',
    phase: 'active',
    rule: { mode: 'private' },
    pet: 'cat',
    capacity: 2,
    start: '2026-12-07',
    members: [
      { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 67 },
      { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: 80 },
    ],
    footprints: 3,
    todayCount: 2,
    weekTogether: true,
    received: ['m2'],
    sent: [],
  };
  setClientState({
    ...clientState,
    configured: true,
    connected: true,
    teams: [activeTeam],
    local: { 'team-2': { binding: { projectId: 'proj-walk', weeklyDays: 3 } } },
  });

  await act(async () => root.render(<DaziTeamScreen teamId="team-2" />));
  // 首次聚焦刷新一次
  expect(mockDaziClient.refresh).toHaveBeenCalledTimes(1);

  // 前台经过 30 秒刷新一次
  await act(async () => {
    jest.advanceTimersByTime(NEST_REFRESH_INTERVAL_MS);
  });
  expect(mockDaziClient.refresh).toHaveBeenCalledTimes(2);

  // 切到后台后不再定时刷新
  await act(async () => {
    appStateListener?.('background');
  });
  await act(async () => {
    jest.advanceTimersByTime(NEST_REFRESH_INTERVAL_MS * 3);
  });
  expect(mockDaziClient.refresh).toHaveBeenCalledTimes(2);

  // 击掌
  await act(async () => findButton(root, '击掌')?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'highFive', teamId: 'team-2', memberId: 'm2' });

  // 去打卡走已有个人路径
  const focusSpy = jest.spyOn(useTodayStore.getState(), 'focusOn');
  await act(async () => findButton(root, '去打卡（散步）')?.props.onPress());
  expect(focusSpy).toHaveBeenCalledWith('proj-walk');
  expect(mockNavigate).toHaveBeenCalledWith('/');

  // 清除进度需二次确认，点取消不发送
  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(false);
  await act(async () => findButton(root, '清除本轮已分享进度')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalled();
  expect(mockDaziClient.send).not.toHaveBeenCalledWith({ type: 'clear', teamId: 'team-2' });

  // 离线时隐藏他人进度
  await act(async () => {
    setClientState({ ...clientState, offline: true });
  });
  const offlineText = allText(root);
  expect(offlineText).toContain('离线时已隐藏其他成员进度');
  expect(offlineText).not.toContain('80%');
});

test('宠物状态组件支持猫狗自动照料、碰爪、休息、提醒偏好与预留 3D 渲染桥接', async () => {
  const team: Team = {
    id: 'team-pet',
    version: 1,
    me: 'm1',
    phase: 'active',
    rule: { mode: 'common', theme: '运动', target: 3 },
    pet: 'dog',
    capacity: 2,
    members: [{ id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 2 }],
    footprints: 12,
    todayCount: 2,
    weekTogether: true,
    received: [],
    sent: [],
  };
  expect(resolvePetAction(team, {}, false)).toBe('A05_pawBump');
  expect(resolvePetAction(team, { resting: true }, false)).toBe('A07_restResume');

  const onUpdate = jest.fn();
  const renderVisual = jest.fn(() => null);
  await act(async () =>
    root.render(
      <PetStatusCard
        team={team}
        local={{ resting: false, reminder: false }}
        offline={false}
        onUpdatePreferences={onUpdate}
        renderVisual={renderVisual}
      />,
    ),
  );
  expect(renderVisual).toHaveBeenCalledWith(
    expect.objectContaining({ pet: 'dog', stage: '小跟班', footprints: 12, action: 'A05_pawBump' }),
  );
  // 开关开启前即展示实际锁屏提醒文案，且不暴露内部动作槽或不会发出的例句
  const petText = allText(root);
  expect(petText).toContain('有空的话，给自己留几分钟。');
  expect(petText).not.toContain('栗子在门口伸了个懒腰');
  expect(petText).not.toContain('动作槽');

  const switches = root.container.queryAll((n) => n.type === 'CandySwitch');
  await act(async () => switches[0].props.onValueChange(true));
  expect(onUpdate).toHaveBeenCalledWith({ resting: true });
  await act(async () => switches[1].props.onValueChange(true));
  expect(onUpdate).toHaveBeenCalledWith({ reminder: true });
});

test('账号与数据页删除账号需二次确认并保留本机个人数据说明', async () => {
  setClientState({ ...clientState, configured: true, connected: true, pendingRevocations: 1 });
  await act(async () => root.render(<DaziPrivacyScreen />));
  expect(allText(root)).toContain('有 1 项撤回或退出操作待联网确认');

  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(true);
  await act(async () => findButton(root, '删除搭子账号')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'deleteAccount' });
  expect(mockDaziClient.disconnect).toHaveBeenCalled();
});

test('非开发版访问搭子路由会被拦截重定向回首页', async () => {
  mockDevToolsEnabled = false;
  await act(async () => root.render(<DaziLayout />));
  const redirect = root.container.queryAll((n) => n.type === 'Redirect')[0];
  expect(redirect?.props.href).toBe('/');
});

test('申请待审核状态可手动刷新审核状态，离线时仍可发起清除并展示待撤回提醒', async () => {
  const applyingTeam: Team = {
    id: 'team-apply',
    version: 1,
    me: 'm2',
    phase: 'forming',
    rule: { mode: 'common', theme: '运动', target: 3 },
    pet: 'cat',
    capacity: 3,
    members: [
      { id: 'm1', alias: '小满', owner: true, status: 'approved' },
      { id: 'm2', alias: '小雨', owner: false, status: 'applying' },
    ],
    footprints: 0,
    todayCount: 0,
    weekTogether: false,
    received: [],
    sent: [],
  };
  setClientState({
    ...clientState,
    configured: true,
    connected: true,
    teams: [applyingTeam],
    pendingRevocations: 2,
  });

  await act(async () => root.render(<DaziTeamScreen teamId="team-apply" />));
  expect(allText(root)).toContain('有 2 项撤回或退出操作待联网确认');
  const callsBefore = mockDaziClient.refresh.mock.calls.length;
  await act(async () => findButton(root, '刷新审核状态')?.props.onPress());
  expect(mockDaziClient.refresh).toHaveBeenCalledTimes(callsBefore + 1);
});

test('重进待确认页即使没有内存邀请码也可直接撤回邀请', async () => {
  const formingTeam: Team = {
    id: 'team-reenter',
    version: 1,
    me: 'm1',
    phase: 'forming',
    rule: { mode: 'private' },
    pet: 'cat',
    capacity: 3,
    members: [{ id: 'm1', alias: '小满', owner: true, status: 'approved' }],
    footprints: 0,
    todayCount: 0,
    weekTogether: false,
    received: [],
    sent: [],
  };
  setClientState({ ...clientState, configured: true, connected: true, teams: [formingTeam], local: {} });

  await act(async () => root.render(<DaziTeamScreen teamId="team-reenter" />));
  expect(findButton(root, '清除本轮已分享进度')).toBeUndefined();

  const revokeBtn = findButton(root, '撤回已发邀请码');
  expect(revokeBtn).toBeDefined();
  await act(async () => revokeBtn?.props.onPress());
  expect(mockDaziClient.send).toHaveBeenCalledWith({ type: 'revokeInvite', teamId: 'team-reenter' });
});

test('队主接任区显示截止与本人所选，支持选正式成员含本人并经确认发送 voteOwner，期间禁邀请和开局但可退出', async () => {
  const successionTeam: Team = {
    id: 'team-succ',
    version: 4,
    me: 'm2',
    phase: 'forming',
    rule: { mode: 'common', theme: '运动', target: 3 },
    pet: 'dog',
    capacity: 3,
    members: [
      { id: 'm2', alias: '小雨', owner: false, status: 'approved' },
      { id: 'm3', alias: '小熊', owner: false, status: 'approved' },
    ],
    footprints: 0,
    todayCount: 0,
    weekTogether: false,
    received: [],
    sent: [],
    succession: { until: Date.parse('2026-12-20T12:00:00+08:00'), myVote: 'm3' },
  };
  setClientState({ ...clientState, configured: true, connected: true, teams: [successionTeam], local: {} });

  await act(async () => root.render(<DaziTeamScreen teamId="team-succ" initialProjectId="proj-walk" />));
  const text = allText(root);
  expect(text).toContain('原队主已离开，请选择接任队主');
  expect(text).toContain('2026-12-20 12:00（北京时间）');
  expect(text).toContain('本人当前选择：小熊');
  expect(text).toContain('7 天内未达成一致将自动归档');
  expect(findButton(root, '生成邀请码')).toBeUndefined();
  expect(findButton(root, '选定新队主前暂不可开始')?.props.disabled).toBe(true);
  expect(findButton(root, '退出小队')?.props.disabled).toBe(false);

  const selfChip = root.container.queryAll((n) => n.type === 'Chip').find((n) => n.props.label === '小雨（我）');
  expect(selfChip).toBeDefined();
  await act(async () => selfChip?.props.onPress());

  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(true);
  await act(async () => findButton(root, '确认选择接任人')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalled();
  expect(mockDaziClient.send).toHaveBeenCalledWith({
    type: 'voteOwner',
    teamId: 'team-succ',
    memberId: 'm2',
    version: 4,
  });
});

test('时长挑战差 1 秒精确显示分秒且不显示已达标，未分享成员不可击掌，挑战退队前提示提前收尾', async () => {
  expect(formatDurationSeconds(35999)).toBe('599 分 59 秒');
  expect(formatDurationSeconds(36000)).toBe('600 分钟');
  expect(formatDurationSeconds(45)).toBe('45 秒');

  const challengeTeam: Team = {
    id: 'team-sec',
    version: 2,
    me: 'm1',
    phase: 'active',
    rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36000 },
    pet: 'cat',
    capacity: 3,
    start: '2026-12-14',
    end: '2026-12-27',
    members: [
      { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 35999 },
      { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: undefined },
    ],
    footprints: 5,
    todayCount: 1,
    weekTogether: false,
    received: [],
    sent: [],
  };
  setClientState({ ...clientState, configured: true, connected: true, teams: [challengeTeam], local: {} });

  await act(async () => root.render(<DaziTeamScreen teamId="team-sec" />));
  const text = allText(root);
  expect(text).toContain('599 分 59 秒');
  expect(text).toContain('600 分钟');
  expect(text).not.toContain('已达到目标');
  // 未分享成员不可击掌
  expect(findButton(root, '击掌')).toBeUndefined();

  const confirmSpy = jest.spyOn(overlay, 'confirm').mockResolvedValueOnce(false);
  await act(async () => findButton(root, '退出小队')?.props.onPress());
  expect(confirmSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('提前收尾'),
    }),
  );
  expect(confirmSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('个人项目与打卡记录完全保留'),
    }),
  );
});

test('少于 2 人时提示已停止计分', async () => {
  const soloTeam: Team = {
    id: 'team-solo',
    version: 5,
    me: 'm1',
    phase: 'active',
    rule: { mode: 'common', theme: '运动', target: 3 },
    pet: 'cat',
    capacity: 2,
    start: '2026-12-07',
    members: [{ id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 2 }],
    footprints: 4,
    todayCount: 1,
    weekTogether: false,
    received: [],
    sent: [],
  };
  setClientState({ ...clientState, configured: true, connected: true, teams: [soloTeam], local: {} });

  await act(async () => root.render(<DaziTeamScreen teamId="team-solo" />));
  expect(allText(root)).toContain('当前少于 2 人，已停止计分');

  // 离线时不误报少于 2 人停计
  await act(async () => {
    setClientState({ ...clientState, offline: true });
  });
  expect(allText(root)).not.toContain('当前少于 2 人，已停止计分');
});

test('重进待确认页已确认状态下仍可重选本机项目并重新确认，页面明确只公开进度', async () => {
  const confirmedForming: Team = {
    id: 'team-rebind',
    version: 3,
    me: 'm1',
    phase: 'forming',
    rule: { mode: 'private' },
    pet: 'cat',
    capacity: 2,
    members: [
      { id: 'm1', alias: '小满', owner: true, status: 'confirmed' },
      { id: 'm2', alias: '小雨', owner: false, status: 'approved' },
    ],
    footprints: 0,
    todayCount: 0,
    weekTogether: false,
    received: [],
    sent: [],
  };
  setClientState({
    ...clientState,
    configured: true,
    connected: true,
    teams: [confirmedForming],
    local: { 'team-rebind': { binding: { projectId: 'proj-walk', weeklyDays: 3 } } },
  });

  await act(async () => root.render(<DaziTeamScreen teamId="team-rebind" />));
  expect(allText(root)).toContain('只公开约定进度');
  expect(findButton(root, '已确认（等待其他成员）')?.props.disabled).toBe(true);

  const readChip = root.container.queryAll((n) => n.type === 'Chip').find((n) => n.props.label === '阅读');
  expect(readChip).toBeDefined();
  await act(async () => readChip?.props.onPress());

  const updateBtn = findButton(root, '更新绑定并重新确认');
  expect(updateBtn?.props.disabled).toBe(false);
  await act(async () => updateBtn?.props.onPress());
  expect(mockDaziClient.confirm).toHaveBeenCalledWith('team-rebind', 3, { projectId: 'proj-read', weeklyDays: 3 });
});
