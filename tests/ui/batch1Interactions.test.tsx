import { act, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import { mixHexColor } from '@/features/achievement/BadgeDetailSheet';
import { computeHorizontalFadeEdges, FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { FloatingTabBar, type FloatingTabItem } from '@/ui/components/TabBar';
import { indicatorMoveDirection, resolveIndicatorSpan, UnderlineTabs } from '@/ui/components/UnderlineTabs';
import { spring } from '@/ui/tokens/motion';

let mockReducedMotion = false;
const mockWithSpring = jest.fn((value: number, config?: unknown) => {
  void config;
  return value;
});
const mockWithTiming = jest.fn((value: number, config?: unknown) => {
  void config;
  return value;
});
const mockWithSequence = jest.fn((...values: unknown[]) => values[values.length - 1]);
const mockCancelAnimation = jest.fn();
const mockHapticSelection = jest.fn();
const mockTabSwitchFeedback = jest.fn();

jest.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceTransparencyEnabled: () => Promise.resolve(false),
    addEventListener: () => ({ remove: () => {} }),
  },
  Platform: {
    OS: 'android',
    select: (map: Record<string, unknown>) => map.android ?? map.default,
  },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: {
    create: (styles: unknown) => styles,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  View: 'View',
}));

jest.mock('expo-blur', () => ({ BlurView: 'BlurView' }));
jest.mock('expo-glass-effect', () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: 'GlassView',
  GlassContainer: 'GlassContainer',
}));
jest.mock('@/ui/components/AndroidBackdropSurface', () => ({
  isAndroidBackdropReady: () => false,
  isAndroidLensReady: () => false,
  AndroidBackdropSurface: () => null,
}));
jest.mock('@/ui/components/NativeSegmentedControl', () => ({
  NativeSegmentedControl: () => null,
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  usePanGesture: () => ({}),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: {
    cubic: (t: number) => t,
    quad: (t: number) => t,
    out: (fn: (t: number) => number) => fn,
  },
  cancelAnimation: (...args: unknown[]) => mockCancelAnimation(...args),
  interpolateColor: (progress: number, _range: number[], colors: string[]) => (progress >= 1 ? colors[1] : colors[0]),
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  useSharedValue: (value: unknown) => ({ value }),
  withSequence: (...args: unknown[]) => mockWithSequence(...args),
  withSpring: (value: number, config?: unknown) => mockWithSpring(value, config),
  withTiming: (value: number, config?: unknown) => mockWithTiming(value, config),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Rect: 'Rect',
  Stop: 'Stop',
}));

jest.mock('@/platform/feedback', () => ({
  feedback: {
    tabSwitch: () => mockTabSwitchFeedback(),
    select: jest.fn(),
    revealNewPrint: jest.fn(),
  },
}));

jest.mock('@/platform/haptics', () => ({
  haptics: {
    selection: () => mockHapticSelection(),
  },
}));

jest.mock('@/stores/achievementSignals', () => ({
  useNewBadges: Object.assign(
    (selector: (s: { ids: string[]; dismiss: () => void }) => unknown) => selector({ ids: [], dismiss: jest.fn() }),
    { getState: () => ({ ids: [] }) },
  ),
}));

jest.mock('@/stores/tabNavigation', () => ({
  useTabNavigation: (selector: (s: { triggerScrollTop: () => void }) => unknown) =>
    selector({ triggerScrollTop: jest.fn() }),
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/motion/pressTrace', () => ({ samplePress: jest.fn() }));
jest.mock('@/ui/motion/useCommitPerfTrace', () => ({ useCommitPerfTrace: () => jest.fn() }));
jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => mockReducedMotion,
  springs: {
    bouncy: { damping: 18, stiffness: 300, mass: 0.9 },
    tabHop: { damping: 14, stiffness: 360, mass: 0.75 },
    elasticLead: { damping: 27, stiffness: 460, mass: 0.65 },
    elasticTrail: { damping: 24, stiffness: 190, mass: 1 },
  },
  timing: {
    fast: { duration: 140 },
    slow: { duration: 360 },
    segment: { duration: 200 },
    reduced: { duration: 160 },
  },
}));

jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'light',
    colors: {
      background: '#FFFAF0',
      card: '#FFFDF7',
      hairline: '#E9E0CD',
      weak: '#E7EDDC',
      primary: '#405B3F',
      emphasis: '#AC471C',
      petal: '#D96127',
      tabPill: '#FBE8D6',
      textSecondary: '#756857',
      accentSoft: '#E7EDDC',
    },
    surfaces: { pressed: undefined },
  }),
}));

jest.mock('@/ui/windowJournal/GlassSurface', () => ({
  GlassSurface: 'GlassSurface',
  useReduceTransparency: () => false,
  isNativeLiquidGlassReady: () => false,
}));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/assets', () => ({ ALBUM_PRINTS: {} }));
jest.mock('@/ui/badges', () => ({ Badge: 'Badge' }));
jest.mock('@/services/achievementService', () => ({
  achievementService: { gallerySnapshot: () => ({ unlocks: [], owned: new Set(), progress: {} }) },
}));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { openModal: jest.fn(), toast: jest.fn() } }));

const TABS: readonly FloatingTabItem[] = [
  { key: 'today', routeName: 'index', href: '/' },
  { key: 'nest', routeName: 'nest', href: '/nest' },
  { key: 'stats', routeName: 'stats', href: '/stats' },
  { key: 'achievements', routeName: 'achievements', href: '/achievements' },
];

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  mockReducedMotion = false;
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('底栏图标克制上跳反馈', () => {
  test('路由提交前连续切换再点回今日，最后一次点击仍会导航', async () => {
    const onSwitchTab = jest.fn();
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={0} onSwitchTab={onSwitchTab} />));
    const bar = root.container.queryAll((n) => n.props.accessibilityRole === 'tablist')[0]!;
    await act(async () => bar.props.onLayout({ nativeEvent: { layout: { width: 320 } } }));
    const tabs = root.container.queryAll((n) => n.props.accessibilityRole === 'tab');
    await act(async () => {
      for (const i of [1, 2, 3, 0]) tabs[i]!.props.onPress();
    });
    expect(onSwitchTab.mock.calls.map(([tab]) => tab.key)).toEqual(['nest', 'stats', 'achievements', 'today']);
    expect(mockTabSwitchFeedback).toHaveBeenCalledTimes(4);
    expect(mockWithTiming.mock.invocationCallOrder[0]).toBeLessThan(onSwitchTab.mock.invocationCallOrder[0]!);
  });

  test('快速连续切页时视觉高亮立即跟随，并忽略过期的中间路由提交', async () => {
    const onSwitchTab = jest.fn();
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={0} onSwitchTab={onSwitchTab} />));
    const tabs = () => root.container.queryAll((n) => n.props.accessibilityRole === 'tab');

    await act(async () => {
      tabs()[1]!.props.onPress();
      tabs()[2]!.props.onPress();
    });
    expect(tabs()[2]!.props.accessibilityState.selected).toBe(true);
    expect(tabs()[1]!.props.accessibilityState.selected).toBe(false);

    // 较早的第 1 项路由迟到提交时，高亮仍稳定留在第 2 项
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={1} onSwitchTab={onSwitchTab} />));
    expect(tabs()[2]!.props.accessibilityState.selected).toBe(true);

    // 目标第 2 项最终提交后同步完成，后续外部路由变更仍能正常跟随
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={2} onSwitchTab={onSwitchTab} />));
    expect(tabs()[2]!.props.accessibilityState.selected).toBe(true);
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={3} onSwitchTab={onSwitchTab} />));
    expect(tabs()[3]!.props.accessibilityState.selected).toBe(true);
  });

  test('相邻页签快速来回切换（0 → 1 → 0）时，迟到的第 1 项路由提交不会把高亮拉回', async () => {
    const onSwitchTab = jest.fn();
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={0} onSwitchTab={onSwitchTab} />));
    const tabs = () => root.container.queryAll((n) => n.props.accessibilityRole === 'tab');

    await act(async () => {
      tabs()[1]!.props.onPress();
      tabs()[0]!.props.onPress();
    });
    expect(tabs()[0]!.props.accessibilityState.selected).toBe(true);
    expect(tabs()[1]!.props.accessibilityState.selected).toBe(false);

    // 较早发出的第 1 项导航迟到提交时，仍停留在用户最后选择的第 0 项
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={1} onSwitchTab={onSwitchTab} />));
    expect(tabs()[0]!.props.accessibilityState.selected).toBe(true);
    expect(tabs()[1]!.props.accessibilityState.selected).toBe(false);

    // 后续外部路由切换到第 3 项仍能正常跟随
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={3} onSwitchTab={onSwitchTab} />));
    expect(tabs()[3]!.props.accessibilityState.selected).toBe(true);
  });

  test('首屏挂载不触发上跳，切入新页签触发克制上跳与弹簧回弹，减弱动态下跳过', async () => {
    const onSwitchTab = jest.fn();
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={0} onSwitchTab={onSwitchTab} />));
    expect(mockWithSequence).not.toHaveBeenCalled();

    // 切入第 2 个页签：触发上跳 (-3.5pt) 与微缩放 (1.09) 两组序列弹簧
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={1} onSwitchTab={onSwitchTab} />));
    expect(mockWithSequence).toHaveBeenCalledTimes(2);
    expect(mockWithTiming).toHaveBeenCalledWith(-3.5, expect.objectContaining({ duration: 105 }));
    expect(mockWithTiming).toHaveBeenCalledWith(1.09, expect.objectContaining({ duration: 105 }));
    expect(mockWithSpring).toHaveBeenCalledWith(0, spring.tabHop);
    expect(mockWithSpring).toHaveBeenCalledWith(1, spring.tabHop);

    // 停留在同一页签重渲染不会重复跳
    mockWithSequence.mockClear();
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={1} onSwitchTab={onSwitchTab} />));
    expect(mockWithSequence).not.toHaveBeenCalled();

    // 减弱动态下切换页签不再触发上跳
    mockReducedMotion = true;
    await act(async () => root.render(<FloatingTabBar tabs={TABS} activeIndex={2} onSwitchTab={onSwitchTab} />));
    expect(mockWithSequence).not.toHaveBeenCalled();
  });
});

describe('双弹簧弹性下划线标签', () => {
  test.each([true, false])('分段按钮快速切回时以最后一次选择为准，underline=%s', async (underline) => {
    const onChange = jest.fn();
    const options = [
      { value: 'a', label: '甲' },
      { value: 'b', label: '乙' },
    ];
    await act(async () =>
      root.render(<SegmentedControl underline={underline} options={options} value="a" onChange={onChange} />),
    );
    const tabs = root.container.queryAll((n) => n.props.accessibilityRole === 'tab');
    await act(async () => {
      tabs[1]!.props.onPress();
      tabs[1]!.props.onPress();
      tabs[0]!.props.onPress();
    });
    expect(onChange.mock.calls).toEqual([['b'], ['a']]);
  });

  test('记录方式等待面板确认，取消时保留原选项，锁定后不可操作', async () => {
    const onChange = jest.fn();
    const options = [
      { value: 'count', label: '次数' },
      { value: 'amount', label: '按量' },
    ] as const;
    const tabs = () => root.container.queryAll((node) => node.props.accessibilityRole === 'tab');
    const render = (value: 'count' | 'amount', disabled = false) =>
      act(async () =>
        root.render(
          <UnderlineTabs options={options} value={value} onChange={onChange} optimistic={false} disabled={disabled} />,
        ),
      );
    await render('count');
    await act(async () => tabs()[1]!.props.onPress());
    expect(onChange).toHaveBeenCalledWith('amount');
    expect(tabs()[0]!.props.accessibilityState.selected).toBe(true);
    expect(tabs()[1]!.props.accessibilityState.selected).toBe(false);
    await render('amount', true);
    expect(tabs()[1]!.props.accessibilityState).toEqual({ selected: true, disabled: true });
    expect(tabs().every((tab) => tab.props.disabled)).toBe(true);
  });

  test('纯几何与方向计算准确', () => {
    expect(resolveIndicatorSpan({ x: 20, width: 52 }, 'compact')).toEqual({ start: 20, end: 72 });
    const equalSpan = resolveIndicatorSpan({ x: 0, width: 120 }, 'equal');
    expect(equalSpan.start).toBeGreaterThan(0);
    expect(equalSpan.end).toBeLessThan(120);

    expect(indicatorMoveDirection({ start: 0, end: 50 }, { start: 80, end: 130 })).toBe('right');
    expect(indicatorMoveDirection({ start: 80, end: 130 }, { start: 0, end: 50 })).toBe('left');
    expect(indicatorMoveDirection({ start: 20, end: 70 }, { start: 20, end: 70 })).toBe('none');
  });

  test('向右/向左切换分别驱动前沿快弹簧与后沿慢弹簧，减弱动态退化为普通位移', async () => {
    const onChange = jest.fn();
    const options = [
      { value: 'week' as const, label: '概览' },
      { value: 'mood' as const, label: '心情' },
      { value: 'records' as const, label: '记录' },
    ];

    await act(async () => root.render(<UnderlineTabs options={options} value="week" onChange={onChange} />));
    const tabs = root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityRole === 'tab');
    expect(tabs).toHaveLength(3);

    // 测量三项布局，首次测量直接贴齐不播放弹簧
    await act(async () => {
      tabs[0]!.props.onLayout({ nativeEvent: { layout: { x: 0, width: 48 } } });
      tabs[1]!.props.onLayout({ nativeEvent: { layout: { x: 72, width: 48 } } });
      tabs[2]!.props.onLayout({ nativeEvent: { layout: { x: 144, width: 48 } } });
    });
    expect(mockWithSpring).not.toHaveBeenCalled();

    // 向右切到第 3 项：右边界 192 用 elasticLead，左边界 144 用 elasticTrail
    await act(async () => tabs[2]!.props.onPress());
    expect(onChange).toHaveBeenCalledWith('records');
    expect(mockWithSpring).toHaveBeenCalledWith(192, spring.elasticLead);
    expect(mockWithSpring).toHaveBeenCalledWith(144, spring.elasticTrail);

    // 同步受控 value 并向左切回第 1 项：左边界 0 用 elasticLead，右边界 48 用 elasticTrail
    mockWithSpring.mockClear();
    await act(async () => root.render(<UnderlineTabs options={options} value="records" onChange={onChange} />));
    await act(async () => tabs[0]!.props.onPress());
    expect(mockWithSpring).toHaveBeenCalledWith(0, spring.elasticLead);
    expect(mockWithSpring).toHaveBeenCalledWith(48, spring.elasticTrail);

    // 减弱动态下改用 withTiming，不调用 withSpring
    mockWithSpring.mockClear();
    mockWithTiming.mockClear();
    mockReducedMotion = true;
    await act(async () => root.render(<UnderlineTabs options={options} value="week" onChange={onChange} />));
    const reducedTabs = root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityRole === 'tab');
    await act(async () => reducedTabs[1]!.props.onPress());
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(mockWithTiming).toHaveBeenCalledWith(72, { duration: 160 });
    expect(mockWithTiming).toHaveBeenCalledWith(120, { duration: 160 });
  });

  test('SegmentedControl underline 复用双弹簧下划线并触发选中触感', async () => {
    const onChange = jest.fn();
    const options = [
      { value: 'active' as const, label: '进行中 2' },
      { value: 'paused' as const, label: '已暂停 0' },
      { value: 'graduated' as const, label: '已毕业 1' },
    ];
    await act(async () =>
      root.render(<SegmentedControl underline options={options} value="active" onChange={onChange} />),
    );
    const tabs = root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityRole === 'tab');
    await act(async () => {
      tabs[0]!.props.onLayout({ nativeEvent: { layout: { x: 0, width: 110 } } });
      tabs[1]!.props.onLayout({ nativeEvent: { layout: { x: 110, width: 110 } } });
      tabs[2]!.props.onLayout({ nativeEvent: { layout: { x: 220, width: 110 } } });
    });
    await act(async () => tabs[2]!.props.onPress());
    expect(mockHapticSelection).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('graduated');
    expect(mockWithSpring).toHaveBeenCalledWith(expect.any(Number), spring.elasticLead);
    expect(mockWithSpring).toHaveBeenCalledWith(expect.any(Number), spring.elasticTrail);
  });

  test('SegmentedControl 默认暖米凹槽胶囊切换时使用双弹簧弹性滑块，减弱动态降级为平滑位移', async () => {
    const onChange = jest.fn();
    const options = [
      { value: 'week' as const, label: '本周' },
      { value: 'month' as const, label: '本月' },
    ];
    await act(async () => root.render(<SegmentedControl options={options} value="week" onChange={onChange} />));
    const tablist = root.container.queryAll((n) => n.type === 'View' && n.props.accessibilityRole === 'tablist')[0]!;
    await act(async () => tablist.props.onLayout({ nativeEvent: { layout: { width: 326 } } }));

    const tabs = root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityRole === 'tab');
    await act(async () => tabs[1]!.props.onPress());
    expect(onChange).toHaveBeenCalledWith('month');
    expect(mockWithSpring).toHaveBeenCalledWith(320, spring.elasticLead);
    expect(mockWithSpring).toHaveBeenCalledWith(160, spring.elasticTrail);

    mockWithSpring.mockClear();
    mockWithTiming.mockClear();
    mockReducedMotion = true;
    await act(async () => root.render(<SegmentedControl options={options} value="month" onChange={onChange} />));
    const reducedTabs = root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityRole === 'tab');
    await act(async () => reducedTabs[0]!.props.onPress());
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(mockWithTiming).toHaveBeenCalledWith(0, { duration: 160 });
    expect(mockWithTiming).toHaveBeenCalledWith(160, { duration: 160 });
  });
});

describe('滚动标签边缘渐隐', () => {
  test('边界判定准确覆盖无溢出、首部、中间、尾部与越界回弹', () => {
    expect(computeHorizontalFadeEdges({ scrollX: 0, contentWidth: 260, viewportWidth: 320 })).toEqual({
      left: false,
      right: false,
    });
    expect(computeHorizontalFadeEdges({ scrollX: 0, contentWidth: 520, viewportWidth: 320 })).toEqual({
      left: false,
      right: true,
    });
    expect(computeHorizontalFadeEdges({ scrollX: -12, contentWidth: 520, viewportWidth: 320 })).toEqual({
      left: false,
      right: true,
    });
    expect(computeHorizontalFadeEdges({ scrollX: 80, contentWidth: 520, viewportWidth: 320 })).toEqual({
      left: true,
      right: true,
    });
    expect(computeHorizontalFadeEdges({ scrollX: 199, contentWidth: 520, viewportWidth: 320 })).toEqual({
      left: true,
      right: false,
    });
    expect(computeHorizontalFadeEdges({ scrollX: 220, contentWidth: 520, viewportWidth: 320 })).toEqual({
      left: true,
      right: false,
    });
  });

  test('滚动过程中按边缘状态平滑显隐左右渐隐，并透传外部回调与底色', async () => {
    const onLayout = jest.fn();
    const onScroll = jest.fn();
    await act(async () =>
      root.render(
        <FadingHorizontalScroll fadeColor="#1D3539" onLayout={onLayout} onScroll={onScroll}>
          <></>
        </FadingHorizontalScroll>,
      ),
    );

    const stops = root.container.queryAll((n) => n.type === 'Stop');
    expect(stops.length).toBeGreaterThanOrEqual(4);
    expect(stops.every((s) => s.props.stopColor === '#1D3539')).toBe(true);

    const scrollView = root.container.queryAll((n) => n.type === 'ScrollView')[0]!;
    await act(async () => {
      scrollView.props.onLayout({ nativeEvent: { layout: { width: 320 } } });
      scrollView.props.onContentSizeChange(540, 40);
    });
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 140 });

    // 滚到中间：左边缘显现
    mockWithTiming.mockClear();
    await act(async () => {
      scrollView.props.onScroll({
        nativeEvent: {
          contentOffset: { x: 90 },
          contentSize: { width: 540 },
          layoutMeasurement: { width: 320 },
        },
      });
    });
    expect(onScroll).toHaveBeenCalledTimes(1);
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 140 });

    // 滚到最右端：右边缘取消渐隐
    mockWithTiming.mockClear();
    await act(async () => {
      scrollView.props.onScroll({
        nativeEvent: {
          contentOffset: { x: 220 },
          contentSize: { width: 540 },
          layoutMeasurement: { width: 320 },
        },
      });
    });
    expect(mockWithTiming).toHaveBeenCalledWith(0, { duration: 140 });
  });
});

describe('单幅纪念画背景平滑取色', () => {
  test('mixHexColor 按比例插值并在异常色值下安全回退', () => {
    expect(mixHexColor('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mixHexColor('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mixHexColor('#204060', '#4080C0', 0.5)).toBe('#306090');
    expect(mixHexColor('invalid', '#123456', 0.8)).toBe('#123456');
  });
});
