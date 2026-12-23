import { act, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import { FormTabs } from '@/features/project/FormGlass';
import { LiquidGlassTabs } from '@/ui/components/LiquidGlassTabs';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { SketchTabs } from '@/ui/windowJournal/SketchPrimitives';

const mockSelection = jest.fn();
let mockPlatformOS: 'ios' | 'android' = 'ios';
let mockLiquidGlassAvailable = true;
let mockAndroidBackdropReady = false;
let mockReduceTransparency = false;
let mockPanConfig: Record<string, ((event: Record<string, unknown>) => void) | boolean | number[]> | null = null;

jest.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceTransparencyEnabled: () => Promise.resolve(false),
    addEventListener: () => ({ remove: () => {} }),
  },
  Platform: {
    get OS() {
      return mockPlatformOS;
    },
  },
  Pressable: 'Pressable',
  StyleSheet: {
    create: (styles: unknown) => styles,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  Text: 'Text',
  View: 'View',
}));

jest.mock('@/ui/components/AppText', () => ({
  AppText: 'AppText',
}));

jest.mock('@/platform/haptics', () => ({
  haptics: { selection: (...args: unknown[]) => mockSelection(...args) },
}));

jest.mock('@/ui/motion', () => {
  const { spring } = require('@/ui/tokens/motion');
  return {
    springs: spring,
    timing: { reduced: { duration: 160 } },
    useMotionReduced: () => false,
  };
});

jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'dark',
    colors: {
      primary: '#A5BC98',
      emphasis: '#E6A477',
      textSecondary: '#A8A8AD',
      focusGold: '#F6CF87',
      focusSecondary: '#B8C4BC',
      sunken: '#353538',
      card: '#28282B',
    },
    surfaces: { pressed: '0px 1px 2px #00000022' },
  }),
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  usePanGesture: (config: Record<string, ((event: Record<string, unknown>) => void) | boolean | number[]>) => {
    mockPanConfig = config;
    return config;
  },
}));

jest.mock('expo-blur', () => {
  const { createElement } = require('react');
  return {
    BlurView: (props: Record<string, unknown>) => createElement('BlurView', props),
  };
});

jest.mock('expo-glass-effect', () => ({
  isLiquidGlassAvailable: () => mockLiquidGlassAvailable,
  GlassView: 'GlassView',
  GlassContainer: 'GlassContainer',
}));

jest.mock('@/ui/components/AndroidBackdropSurface', () => ({
  isAndroidBackdropReady: () => mockAndroidBackdropReady,
  isAndroidLensReady: () => mockAndroidBackdropReady,
  AndroidBackdropSurface: () => null,
}));

jest.mock('@/ui/components/NativeSegmentedControl', () => {
  const { createElement } = require('react');
  return {
    NativeSegmentedControl: (props: Record<string, unknown>) => createElement('NativeSegmentedControl', props),
  };
});

jest.mock('@/ui/windowJournal/GlassSurface', () => {
  const actual = jest.requireActual('@/ui/windowJournal/GlassSurface');
  return {
    ...actual,
    useReduceTransparency: () => mockReduceTransparency,
  };
});

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  useSharedValue: (value: unknown) => ({ value }),
  withSpring: (toValue: number) => toValue,
  withTiming: (toValue: number) => toValue,
  withSequence: (...values: unknown[]) => values[values.length - 1],
  cancelAnimation: jest.fn(),
}));

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop',
}));

const THREE_OPTIONS = [
  { value: 'count', label: '次数' },
  { value: 'amount', label: '按量' },
  { value: 'duration', label: '时长' },
] as const;

describe('LiquidGlassTabs', () => {
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPlatformOS = 'ios';
    mockLiquidGlassAvailable = true;
    mockAndroidBackdropReady = false;
    mockReduceTransparency = false;
    mockPanConfig = null;
    root = createRoot();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  test('iOS 26+ 直接使用原生 SwiftUI Segmented Picker，不再叠加 GlassView', async () => {
    const onChange = jest.fn();
    await act(async () => {
      root.render(<LiquidGlassTabs options={THREE_OPTIONS} value="count" onChange={onChange} optimistic={false} />);
    });

    const nativePickers = root.container.queryAll((n) => n.type === 'NativeSegmentedControl');
    expect(nativePickers).toHaveLength(1);
    expect(nativePickers[0].props.options).toEqual(THREE_OPTIONS);
    expect(nativePickers[0].props.value).toBe('count');
    expect(nativePickers[0].props.optimistic).toBe(false);
    expect(root.container.queryAll((n) => n.type === 'GlassView')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(0);
  });

  test('iOS < 26 降级为 BlurView，Android 或减弱透明度降级为实底胶囊', async () => {
    mockLiquidGlassAvailable = false;
    await act(async () => {
      root.render(<LiquidGlassTabs options={THREE_OPTIONS} value="count" onChange={jest.fn()} />);
    });
    expect(root.container.queryAll((n) => n.type === 'NativeSegmentedControl')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(1);

    mockReduceTransparency = true;
    await act(async () => {
      root.render(<LiquidGlassTabs options={THREE_OPTIONS} value="count" onChange={jest.fn()} />);
    });
    expect(root.container.queryAll((n) => n.type === 'NativeSegmentedControl')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(0);

    mockReduceTransparency = false;
    mockPlatformOS = 'android';
    await act(async () => {
      root.render(<LiquidGlassTabs options={THREE_OPTIONS} value="count" onChange={jest.fn()} />);
    });
    expect(root.container.queryAll((n) => n.type === 'NativeSegmentedControl')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(0);

    mockAndroidBackdropReady = true;
    await act(async () => {
      root.render(<LiquidGlassTabs options={THREE_OPTIONS} value="count" onChange={jest.fn()} tone="emphasis" />);
    });
    const androidNative = root.container.queryAll((n) => n.type === 'NativeSegmentedControl');
    expect(androidNative).toHaveLength(1);
    expect(androidNative[0].props.tone).toBe('emphasis');
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(0);
  });

  test('降级胶囊：FormTabs 非乐观模式等待外部确认，禁用后无法点击或拖动', async () => {
    mockLiquidGlassAvailable = false;
    const onChange = jest.fn();
    await act(async () => {
      root.render(<FormTabs options={THREE_OPTIONS} value="count" onChange={onChange} optimistic={false} />);
    });
    const tabs = () => root.container.queryAll((n) => n.props.accessibilityRole === 'tab');
    await act(async () => tabs()[1].props.onPress());
    expect(onChange).toHaveBeenCalledWith('amount');
    expect(mockSelection).toHaveBeenCalledTimes(1);
    expect(tabs()[0].props.accessibilityState.selected).toBe(true);
    expect(tabs()[1].props.accessibilityState.selected).toBe(false);

    await act(async () => {
      root.render(<FormTabs options={THREE_OPTIONS} value="amount" onChange={onChange} disabled />);
    });
    expect(mockPanConfig?.enabled).toBe(false);
    expect(tabs().every((t) => t.props.disabled)).toBe(true);
  });

  test('降级胶囊：SketchTabs 支持 radio 角色、禁用项跳过及横向拖动松手提交', async () => {
    mockLiquidGlassAvailable = false;
    const onChange = jest.fn();
    const options = [
      { value: 'system', label: '跟随系统' },
      { value: 'light', label: '浅色', disabled: true },
      { value: 'dark', label: '深色' },
    ] as const;
    await act(async () => {
      root.render(<SketchTabs options={options} value="system" onChange={onChange} />);
    });
    const tablist = root.container.queryAll((n) => n.props.accessibilityRole === 'tablist')[0];
    await act(async () => tablist.props.onLayout({ nativeEvent: { layout: { width: 308, height: 44 } } }));

    const radios = root.container.queryAll((n) => n.props.accessibilityRole === 'radio');
    expect(radios).toHaveLength(3);
    expect(radios[1].props.disabled).toBe(true);

    await act(async () => {
      (mockPanConfig?.onActivate as (e: Record<string, unknown>) => void)?.({ x: 20 });
      (mockPanConfig?.onUpdate as (e: Record<string, unknown>) => void)?.({ x: 260 });
      (mockPanConfig?.onDeactivate as (e: Record<string, unknown>) => void)?.({ canceled: false });
    });
    expect(onChange).toHaveBeenCalledWith('dark');
    expect(mockSelection).toHaveBeenCalledTimes(1);

    onChange.mockClear();
    mockSelection.mockClear();
    await act(async () => {
      (mockPanConfig?.onActivate as (e: Record<string, unknown>) => void)?.({ x: 260 });
      (mockPanConfig?.onUpdate as (e: Record<string, unknown>) => void)?.({ x: 150 });
      (mockPanConfig?.onDeactivate as (e: Record<string, unknown>) => void)?.({ canceled: false });
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(mockSelection).not.toHaveBeenCalled();
  });

  test('SegmentedControl 默认胶囊统一接入 LiquidGlassTabs，支持 focus 夜间面板', async () => {
    const onChange = jest.fn();
    const options = [
      { value: 'timer', label: '倒计时' },
      { value: 'stopwatch', label: '正计时' },
    ] as const;
    await act(async () => {
      root.render(<SegmentedControl surface="focus" options={options} value="timer" onChange={onChange} />);
    });
    const nativePickers = root.container.queryAll((n) => n.type === 'NativeSegmentedControl');
    expect(nativePickers).toHaveLength(1);
    expect(nativePickers[0].props.surface).toBe('focus');
    expect(nativePickers[0].props.controlHeight).toBe(40);
    expect(nativePickers[0].props.deferChange).toBe(true);

    mockPlatformOS = 'android';
    mockLiquidGlassAvailable = false;
    mockAndroidBackdropReady = true;
    await act(async () => {
      root.render(<SegmentedControl options={options} value="timer" onChange={onChange} />);
    });
    const androidNative = root.container.queryAll((n) => n.type === 'NativeSegmentedControl');
    expect(androidNative).toHaveLength(1);
    expect(androidNative[0].props.surface).toBe('default');
  });
});
