import { act } from 'react';
import { createRoot } from 'test-renderer';

import { useOverlayStore, type ToastSpec } from '@/stores/overlayQueue';
import { ToastView } from '@/ui/overlay/ToastView';

jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles },
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeOut: { duration: (ms: number) => ({ type: 'FadeOut', duration: ms }) },
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  useSharedValue: (value: number) => ({ value }),
  withSpring: (value: number) => value,
  withTiming: (value: number) => value,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }),
}));

jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => false,
  springs: { gentle: {} },
  timing: { reduced: {} },
}));

jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    colors: { toast: '#1A1D1C', onToast: '#FFFFFF', toastAction: '#FFD66B' },
  }),
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({ GlassSurface: 'GlassSurface' }));

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  useOverlayStore.setState({ toast: null });
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

test('ToastView 将退出布局动画与入场 opacity 分离在不同 AnimatedView 上，保留位置、触摸穿透与撤销', async () => {
  const onAction = jest.fn();
  const toast: ToastSpec = {
    id: 7,
    message: '喝水 · 已打卡',
    actionLabel: '撤销',
    onAction,
    durationMs: 3000,
  };
  useOverlayStore.setState({ toast });

  await act(async () => root.render(<ToastView toast={toast} />));

  const animatedViews = root.container.queryAll((n) => n.type === 'AnimatedView');
  expect(animatedViews).toHaveLength(2);
  const [outer, inner] = animatedViews;

  // 外层仅承担退出 FadeOut、定位与触摸穿透，不带 style.opacity
  expect(outer.props.exiting).toEqual({ type: 'FadeOut', duration: 160 });
  expect(outer.props.pointerEvents).toBe('box-none');
  const outerStyles = Array.isArray(outer.props.style) ? Object.assign({}, ...outer.props.style) : outer.props.style;
  expect(outerStyles).toMatchObject({ position: 'absolute', left: 20, right: 20, bottom: 100 });
  expect(outerStyles.opacity).toBeUndefined();

  // 内层仅承担入场 style.opacity 与 transform，不带 exiting
  expect(inner.props.exiting).toBeUndefined();
  const innerStyles = Array.isArray(inner.props.style) ? Object.assign({}, ...inner.props.style) : inner.props.style;
  expect(innerStyles.opacity).toBeDefined();

  // 点击撤销会关闭 Toast 并触发回调
  const undoBtn = root.container.queryAll((n) => n.type === 'Pressable')[0];
  await act(async () => undoBtn.props.onPress());
  expect(useOverlayStore.getState().toast).toBeNull();
  expect(onAction).toHaveBeenCalledTimes(1);
});
