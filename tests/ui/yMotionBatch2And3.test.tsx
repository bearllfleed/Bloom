import { act, createElement, Fragment, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import { openBadgeDetail } from '@/features/achievement/BadgeDetailSheet';
import { PhotoViewer } from '@/features/mood/PhotoViewer';
import { useOverlayStore } from '@/stores/overlayQueue';
import { PetalBurst, buildBurstParticles } from '@/ui/components/PetalBurst';
import { SplitText, splitCharacters } from '@/ui/components/SplitText';
import { StaggerItem } from '@/ui/components/StaggerItem';
import { computeFlipDelta, containedImageRect, isValidSourceRect } from '@/ui/motion/flip';
import { hasPlayed, resetPlayedForTests } from '@/ui/motion/playOnce';

let mockReducedMotion = false;
const mockWithDelay = jest.fn((delay: number, value: unknown) => {
  void delay;
  return value;
});
const mockWithSpring = jest.fn((value: number, config?: unknown, cb?: (finished: boolean) => void) => {
  void config;
  cb?.(true);
  return value;
});
const mockWithTiming = jest.fn((value: number, config?: unknown, cb?: (finished: boolean) => void) => {
  void config;
  cb?.(true);
  return value;
});

jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Image: 'Image',
  Keyboard: { dismiss: jest.fn() },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: {
    create: (styles: unknown) => styles,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  usePanGesture: () => ({}),
  usePinchGesture: () => ({}),
  useSimultaneousGestures: () => ({}),
  useTapGesture: () => ({}),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  interpolateColor: (progress: number, _range: number[], colors: string[]) => (progress >= 1 ? colors[1] : colors[0]),
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  useSharedValue: (value: unknown) => jest.requireActual('react').useRef({ value }).current,
  withDelay: (...args: [number, unknown]) => mockWithDelay(...args),
  withSpring: (...args: [number, unknown?, ((finished: boolean) => void)?]) => mockWithSpring(...args),
  withTiming: (...args: [number, unknown?, ((finished: boolean) => void)?]) => mockWithTiming(...args),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('@/platform/feedback', () => ({
  feedback: { select: jest.fn(), revealNewPrint: jest.fn() },
}));
jest.mock('@/platform/media', () => ({
  media: { uri: (f: string) => f, thumbUri: (f: string) => f },
}));
jest.mock('@/services/achievementService', () => ({
  achievementService: {
    gallerySnapshot: () => ({
      unlocks: [{ id: 'A02', unlockedAt: 1765500000000 }],
      owned: new Set(['A02']),
      progress: {},
    }),
  },
}));
jest.mock('@/stores/achievementSignals', () => ({
  useNewBadges: Object.assign(
    (selector: (s: { ids: string[]; dismiss: () => void }) => unknown) => selector({ ids: [], dismiss: jest.fn() }),
    { getState: () => ({ ids: [] }) },
  ),
}));
jest.mock('@/ui/badges', () => ({ Badge: 'Badge' }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => mockReducedMotion,
  curves: {
    standard: (t: number) => t,
    expand: (t: number) => t,
    collapse: (t: number) => t,
    exit: (t: number) => t,
    sheetRelease: (t: number) => t,
  },
  springs: { soft: {}, gentle: {}, bouncy: {} },
  timing: {
    fast: { duration: 140 },
    base: { duration: 240 },
    slow: { duration: 360 },
    expand: { duration: 300 },
    collapse: { duration: 220 },
    reduced: { duration: 160 },
  },
}));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'light',
    colors: { petal: '#D96127', primary: '#405B3F' },
  }),
}));
jest.mock('@/ui/windowJournal/assets', () => ({
  ALBUM_PRINTS: {
    A02: { source: 1, backdrop: '#5A4728', dominantLight: '#F9E79F' },
    A05: { source: 2, backdrop: '#6B483D', dominantLight: '#F3C1AC' },
  },
}));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({ GlassSurface: 'GlassSurface' }));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  mockReducedMotion = false;
  resetPlayedForTests();
  useOverlayStore.setState({ modal: null, menu: null, toast: null, sheets: [], dialog: null });
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

describe('第二批：图鉴错落入场 StaggerItem', () => {
  test('仅前 8 格错开入场，第 9 格直接显示终态；首次入场同次运行只播一次，切换筛选波次重新错落入场', async () => {
    await act(async () =>
      root.render(
        <>
          <StaggerItem index={0} playKey="gallery">
            {createElement('Cell')}
          </StaggerItem>
          <StaggerItem index={3} playKey="gallery">
            {createElement('Cell')}
          </StaggerItem>
          <StaggerItem index={8} playKey="gallery">
            {createElement('Cell')}
          </StaggerItem>
        </>,
      ),
    );
    expect(mockWithDelay).toHaveBeenCalledTimes(2);
    expect(mockWithDelay).toHaveBeenNthCalledWith(1, 0, expect.anything());
    expect(mockWithDelay).toHaveBeenNthCalledWith(2, 3 * 40, expect.anything());
    expect(hasPlayed('gallery:0')).toBe(true);
    expect(hasPlayed('gallery:3')).toBe(true);

    // 切换筛选（递增 wave）：前 8 格再次错落入场，第 9 格仍不播放动画
    mockWithDelay.mockClear();
    await act(async () =>
      root.render(
        <>
          <StaggerItem index={0} wave={1} playKey="gallery">
            {createElement('Cell')}
          </StaggerItem>
          <StaggerItem index={3} wave={1} playKey="gallery">
            {createElement('Cell')}
          </StaggerItem>
          <StaggerItem index={8} wave={1} playKey="gallery">
            {createElement('Cell')}
          </StaggerItem>
        </>,
      ),
    );
    expect(mockWithDelay).toHaveBeenCalledTimes(2);

    // 卸载后切回同页（wave === 0 且 playKey 已播过）：不再重播
    await act(async () => root.unmount());
    root = createRoot();
    mockWithDelay.mockClear();
    await act(async () =>
      root.render(
        <StaggerItem index={0} wave={0} playKey="gallery">
          {createElement('Cell')}
        </StaggerItem>,
      ),
    );
    expect(mockWithDelay).not.toHaveBeenCalled();
  });

  test('减弱动态下直接呈现终态，不播放延迟入场', async () => {
    mockReducedMotion = true;
    await act(async () =>
      root.render(
        <StaggerItem index={1} playKey="gallery-reduced">
          {createElement('Cell')}
        </StaggerItem>,
      ),
    );
    expect(mockWithDelay).not.toHaveBeenCalled();
    const node = root.container.queryAll((n) => n.type === 'AnimatedView')[0]!;
    const flat = Object.assign({}, ...(node.props.style as object[]).filter(Boolean));
    expect(flat.opacity).toBe(1);
    expect(flat.transform).toEqual([{ translateY: 0 }, { scale: 1 }]);
  });
});

describe('第二批：送花粒子绽放 PetalBurst', () => {
  test('粒子数量限定在 6–8 片橙花瓣色系，未触发时不挂载粒子，触发后播放并自动收起', async () => {
    jest.useFakeTimers();
    const specs = buildBurstParticles(7, 32, ['#D96127', '#F6CF87']);
    expect(specs).toHaveLength(7);
    expect(buildBurstParticles(3, 32, ['#D96127'])).toHaveLength(6);
    expect(buildBurstParticles(15, 32, ['#D96127'])).toHaveLength(8);

    // trigger === 0 时不挂载任何粒子
    await act(async () => root.render(<PetalBurst trigger={0} />));
    expect(root.container.queryAll((n) => n.type === 'AnimatedView')).toHaveLength(0);

    // 服务端确认后 trigger 递增，立刻绽放 7 片花瓣，动画结束后自动卸载
    await act(async () => root.render(<PetalBurst trigger={1} count={7} durationMs={500} />));
    expect(root.container.queryAll((n) => n.type === 'AnimatedView')).toHaveLength(7);
    expect(mockWithTiming).toHaveBeenCalledWith(1, expect.objectContaining({ duration: 500 }));

    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(root.container.queryAll((n) => n.type === 'AnimatedView')).toHaveLength(0);
  });

  test('减弱动态下触发也不渲染粒子', async () => {
    mockReducedMotion = true;
    await act(async () => root.render(<PetalBurst trigger={1} count={7} />));
    expect(root.container.queryAll((n) => n.type === 'AnimatedView')).toHaveLength(0);
  });
});

describe('第三批：FLIP 几何换算与图鉴/照片展开收回', () => {
  test('FLIP 几何工具正确计算来源位移与等比缩放，以及 contain 图片矩形', () => {
    expect(isValidSourceRect(null)).toBe(false);
    expect(isValidSourceRect({ x: 0, y: 0, width: 0, height: 100 })).toBe(false);
    expect(isValidSourceRect({ x: 20, y: 120, width: 160, height: 160 })).toBe(true);

    const delta = computeFlipDelta(
      { x: 20, y: 120, width: 160, height: 160 },
      { x: 35, y: 200, width: 320, height: 320 },
    );
    expect(delta.scale).toBeCloseTo(0.5, 4);
    expect(delta.translateX).toBeCloseTo(100 - 195, 4);
    expect(delta.translateY).toBeCloseTo(200 - 360, 4);

    // 横图在竖屏中按宽度撑满、上下居中
    const landscape = containedImageRect(390, 844, 1600, 800);
    expect(landscape.width).toBeCloseTo(390, 4);
    expect(landscape.height).toBeCloseTo(195, 4);
    expect(landscape.y).toBeCloseTo((844 - 195) / 2, 4);
  });

  test('图鉴单幅浏览带来源矩形时启用 selfAnimated FLIP 展开，关闭时回飞并回调 onClose', async () => {
    const sourceRect = { x: 20, y: 180, width: 168, height: 168 };
    const resolveSourceRect = jest.fn((_id: string, cb: (r: typeof sourceRect | null) => void) => cb(sourceRect));

    openBadgeDetail('A02', ['A02', 'A05'], { sourceRect, resolveSourceRect });
    const modal = useOverlayStore.getState().modal!;
    expect(modal.selfAnimated).toBe(true);

    await act(async () =>
      root.render(<Fragment>{modal.render(() => useOverlayStore.setState({ modal: null }))}</Fragment>),
    );

    const artLayoutHolder = root.container.queryAll(
      (n) => n.type === 'View' && typeof n.props.onLayout === 'function',
    )[0]!;
    await act(async () =>
      artLayoutHolder.props.onLayout({ nativeEvent: { layout: { y: 40, width: 320, height: 320 } } }),
    );
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 300 });

    const closeBtn = root.container.queryAll(
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '关闭纪念画',
    )[0]!;
    await act(async () => closeBtn.props.onPress());
    expect(resolveSourceRect).toHaveBeenCalledWith('A02', expect.any(Function));
    expect(mockWithTiming).toHaveBeenCalledWith(0, { duration: 220 }, expect.any(Function));
    expect(useOverlayStore.getState().modal).toBeNull();
  });

  test('心情照片全屏看图带来源矩形时 FLIP 展开，点关闭回飞到当前照片格并回调 onClose', async () => {
    const onClose = jest.fn();
    const sourceRect = { x: 20, y: 420, width: 110, height: 110 };
    const resolveSourceRect = jest.fn((_idx: number, cb: (r: typeof sourceRect | null) => void) => cb(sourceRect));

    await act(async () =>
      root.render(
        <PhotoViewer
          photos={[{ fileName: 'p1.jpg', width: 1200, height: 900 }]}
          initialIndex={0}
          sourceRect={sourceRect}
          resolveSourceRect={resolveSourceRect}
          onClose={onClose}
        />,
      ),
    );
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 300 });

    const closeBtn = root.container.queryAll(
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '关闭',
    )[0]!;
    await act(async () => closeBtn.props.onPress());
    expect(resolveSourceRect).toHaveBeenCalledWith(0, expect.any(Function));
    expect(mockWithTiming).toHaveBeenCalledWith(0, { duration: 220 }, expect.any(Function));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('第三批：欢迎页逐字标题 SplitText', () => {
  test('按字拆分错开入场，外层保持整句读屏标签；减弱动态直接渲染单句 AppText', async () => {
    expect(splitCharacters('今天想做点什么？')).toEqual(['今', '天', '想', '做', '点', '什', '么', '？']);

    await act(async () => root.render(<SplitText text="今天想做点什么？" delayMs={140} charStaggerMs={42} />));
    const header = root.container.queryAll(
      (n) => n.type === 'View' && n.props.accessibilityLabel === '今天想做点什么？',
    )[0];
    expect(header).toBeDefined();
    expect(header?.props.accessibilityRole).toBe('header');
    expect(mockWithDelay).toHaveBeenCalledTimes(8);
    expect(mockWithDelay).toHaveBeenNthCalledWith(1, 140, expect.anything());
    expect(mockWithDelay).toHaveBeenNthCalledWith(8, 140 + 7 * 42, expect.anything());

    await act(async () => root.unmount());
    root = createRoot();
    mockWithDelay.mockClear();
    mockReducedMotion = true;
    await act(async () => root.render(<SplitText text="今天想做点什么？" />));
    expect(mockWithDelay).not.toHaveBeenCalled();
    const texts = root.container.queryAll((n) => n.type === 'AppText');
    expect(texts).toHaveLength(1);
    expect(texts[0]!.props.children).toBe('今天想做点什么？');
  });
});
