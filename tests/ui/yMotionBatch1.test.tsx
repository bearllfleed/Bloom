import { act, createElement } from 'react';
import { createRoot } from 'test-renderer';

import { Collapsible } from '@/ui/components/Collapsible';
import { CountUpText, countUpFrame, easeOutExpo } from '@/ui/components/CountUpText';
import { GrowthBar } from '@/ui/components/GrowthBar';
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
  StyleSheet: { create: (styles: unknown) => styles },
  View: 'View',
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  // 与真机一致：共享值跨渲染保持
  useSharedValue: (value: unknown) => jest.requireActual('react').useRef({ value }).current,
  withDelay: (delay: number, value: unknown) => mockWithDelay(delay, value),
  withSpring: (value: number, config?: unknown, cb?: (finished: boolean) => void) => mockWithSpring(value, config, cb),
  withTiming: (value: number, config?: unknown, cb?: (finished: boolean) => void) => mockWithTiming(value, config, cb),
}));

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => mockReducedMotion,
  curves: { standard: (t: number) => t },
  timing: { reduced: { duration: 160 }, expand: { duration: 300 }, collapse: { duration: 220 } },
}));

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  mockReducedMotion = false;
  resetPlayedForTests();
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

const probes = () => root.container.queryAll((n) => n.type === 'Probe');
const textOf = () => {
  const node = root.container.queryAll((n) => n.type === 'AppText')[0];
  return node ? String(node.props.children) : null;
};

describe('数字滚入 CountUpText', () => {
  test('缓出曲线与帧计算：起点、终点、单调递增且不超过目标', () => {
    expect(easeOutExpo(0)).toBeCloseTo(0, 5);
    expect(easeOutExpo(1)).toBe(1);
    expect(countUpFrame(0, 120, 0)).toBe(0);
    expect(countUpFrame(0, 120, 1)).toBe(120);
    expect(countUpFrame(40, 10, 1)).toBe(10);
    let last = -1;
    for (let t = 0; t <= 1; t += 0.1) {
      const v = countUpFrame(0, 120, t);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeLessThanOrEqual(120);
      last = v;
    }
    // 缓出：前 30% 时间已经走过大半
    expect(countUpFrame(0, 100, 0.3)).toBeGreaterThan(80);
  });

  test('减弱动态下直接显示终值，读屏标签永远是终值', async () => {
    mockReducedMotion = true;
    await act(async () => root.render(<CountUpText value={12} format={(n) => `记下了 ${n} 天`} playKey="k-reduced" />));
    expect(textOf()).toBe('记下了 12 天');
    const node = root.container.queryAll((n) => n.type === 'AppText')[0]!;
    expect(node.props.accessibilityLabel).toBe('记下了 12 天');
  });

  test('首次从 0 滚到终值并登记为已播放；已播放的 key 再次进入直接显示终值', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<CountUpText value={30} playKey="k-first" durationMs={600} />));
    expect(textOf()).toBe('0');
    await act(async () => {
      jest.advanceTimersByTime(800);
    });
    expect(textOf()).toBe('30');
    expect(hasPlayed('k-first')).toBe(true);

    await act(async () => root.unmount());
    root = createRoot();
    await act(async () => root.render(<CountUpText value={30} playKey="k-first" durationMs={600} />));
    expect(textOf()).toBe('30');
  });

  test('数值变化时从当前值过渡到新值', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<CountUpText value={10} playKey="k-change" durationMs={400} />));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(textOf()).toBe('10');
    await act(async () => root.render(<CountUpText value={20} playKey="k-change" durationMs={400} />));
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(textOf()).toBe('20');
  });
});

describe('柱子与进度条生长 GrowthBar', () => {
  test('按序号错开入场（最多 6 档），竖向柱从底边、进度条从左边生长', async () => {
    await act(async () =>
      root.render(
        <>
          <GrowthBar axis="y" index={2} playKey="g1" />
          <GrowthBar axis="x" index={9} delayMs={120} playKey="g2" />
        </>,
      ),
    );
    expect(mockWithDelay).toHaveBeenNthCalledWith(1, 2 * 40, expect.anything());
    expect(mockWithDelay).toHaveBeenNthCalledWith(2, 120 + 6 * 40, expect.anything());
    const nodes = root.container.queryAll((n) => n.type === 'AnimatedView');
    const flat = nodes.map((n) => (Array.isArray(n.props.style) ? Object.assign({}, ...n.props.style) : n.props.style));
    expect(flat[0].transformOrigin).toBe('bottom');
    expect(flat[0].transform).toEqual([{ scaleY: 0 }]);
    expect(flat[1].transformOrigin).toBe('left');
    expect(flat[1].transform).toEqual([{ scaleX: 0 }]);
  });

  test('同一次运行内只长一次；减弱动态直接显示终态', async () => {
    await act(async () => root.render(<GrowthBar index={0} playKey="g3" />));
    expect(mockWithDelay).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());

    root = createRoot();
    mockWithDelay.mockClear();
    await act(async () => root.render(<GrowthBar index={0} playKey="g3" />));
    expect(mockWithDelay).not.toHaveBeenCalled();
    await act(async () => root.unmount());

    root = createRoot();
    mockReducedMotion = true;
    await act(async () => root.render(<GrowthBar index={0} playKey="g4" />));
    expect(mockWithDelay).not.toHaveBeenCalled();
    const node = root.container.queryAll((n) => n.type === 'AnimatedView')[0]!;
    const style = Array.isArray(node.props.style) ? Object.assign({}, ...node.props.style) : node.props.style;
    expect(style.transform).toEqual([{ scaleY: 1 }]);
  });
});

describe('展开收起 Collapsible', () => {
  const layoutContent = async (height: number) => {
    const content = root.container.queryAll(
      (n) => n.type === 'AnimatedView' && typeof n.props.onLayout === 'function',
    )[0]!;
    await act(async () => content.props.onLayout({ nativeEvent: { layout: { height } } }));
  };

  test('收起时不挂载内容；展开先以 0 高度+绝对定位测量，量到有效高度后缓动展开并回到 auto，收起结束后卸载', async () => {
    const readStyle = (index: number) => {
      const node = root.container.queryAll((n) => n.type === 'AnimatedView')[index]!;
      return Object.assign({}, ...(node.props.style as object[]).filter(Boolean));
    };

    await act(async () => root.render(<Collapsible open={false}>{createElement('Probe')}</Collapsible>));
    expect(probes()).toHaveLength(0);

    await act(async () => root.render(<Collapsible open>{createElement('Probe')}</Collapsible>));
    expect(probes()).toHaveLength(1);
    // 首帧高度为 0、内层绝对定位脱离高度裁切，既不顶开下方也不把子项压扁
    expect(readStyle(0)).toMatchObject({ height: 0, overflow: 'hidden' });
    expect(readStyle(1)).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0 });
    expect(mockWithTiming).not.toHaveBeenCalled();

    // 0 高度测量不应触发动画
    await layoutContent(0);
    expect(mockWithTiming).not.toHaveBeenCalled();

    // 量到真实高度后触发展开，完成后外层显式回到 height: 'auto'、内层回到普通流
    await layoutContent(120);
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 300 }, expect.any(Function));
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(readStyle(0)).toMatchObject({ height: 'auto', overflow: 'visible' });
    expect(readStyle(1).position).toBeUndefined();

    // 收起结束后卸载；再次展开依然正常重测与播放
    await act(async () => root.render(<Collapsible open={false}>{createElement('Probe')}</Collapsible>));
    expect(mockWithTiming).toHaveBeenLastCalledWith(0, { duration: 220 }, expect.any(Function));
    expect(probes()).toHaveLength(0);

    mockWithTiming.mockClear();
    await act(async () => root.render(<Collapsible open>{createElement('Probe')}</Collapsible>));
    expect(readStyle(0)).toMatchObject({ height: 0, overflow: 'hidden' });
    await layoutContent(180);
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 300 }, expect.any(Function));
    expect(readStyle(0)).toMatchObject({ height: 'auto', overflow: 'visible' });
  });

  test('初始展开直接显示内容且不播放动画；减弱动态下只做淡入淡出', async () => {
    await act(async () => root.render(<Collapsible open>{createElement('Probe')}</Collapsible>));
    expect(probes()).toHaveLength(1);
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(mockWithTiming).not.toHaveBeenCalled();
    await act(async () => root.unmount());

    root = createRoot();
    mockReducedMotion = true;
    await act(async () => root.render(<Collapsible open={false}>{createElement('Probe')}</Collapsible>));
    await act(async () => root.render(<Collapsible open>{createElement('Probe')}</Collapsible>));
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 160 }, expect.any(Function));
    expect(probes()).toHaveLength(1);
  });
});
