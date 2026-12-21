import { act } from 'react';
import { Keyboard } from 'react-native';
import { createRoot } from 'test-renderer';

import { overlay, useOverlayStore } from '@/stores/overlayQueue';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { TextField } from '@/ui/components/TextField';
import { SheetView } from '@/ui/overlay/SheetView';

jest.mock('expo-blur', () => ({ BlurView: 'BlurView' }));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({ useReduceTransparency: () => false }));
jest.mock('react-native', () => ({
  Keyboard: { dismiss: jest.fn(), isVisible: jest.fn(), metrics: jest.fn(), addListener: jest.fn() },
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Platform: { OS: 'ios' },
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ height: 800 }),
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path', Rect: 'Rect' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('react-native-gesture-handler', () => ({ GestureDetector: 'GestureDetector', usePanGesture: jest.fn() }));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (callback: () => void) => callback() }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
  withSpring: jest.fn(),
  withTiming: jest.fn(),
}));
jest.mock('@/ui/motion', () => ({ springs: {}, timing: {}, useMotionReduced: () => true }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {}, surfaces: {} }) }));
jest.mock('@/platform/haptics', () => ({ haptics: {} }));

describe('键盘与表单交互', () => {
  let root: ReturnType<typeof createRoot>;
  const listeners = new Map<string, (event: { endCoordinates: { height: number } }) => void>();
  const setKeyboard = async (height: number) => {
    jest.mocked(Keyboard.isVisible).mockReturnValue(height > 0);
    await act(async () =>
      listeners.get(height ? 'keyboardWillShow' : 'keyboardWillHide')?.({ endCoordinates: { height } }),
    );
  };

  beforeEach(() => {
    root = createRoot();
    jest.clearAllMocks();
    jest.mocked(Keyboard.isVisible).mockReturnValue(false);
    jest.mocked(Keyboard.addListener).mockImplementation((name, callback) => {
      listeners.set(name, callback);
      return { remove: () => listeners.delete(name) };
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useOverlayStore.setState({ sheets: [] });
    expect(listeners.size).toBe(0);
  });

  it('单行和搜索回车结束输入，多行保留换行，拖动收起且不拦截子控件点击', async () => {
    await act(async () => {
      root.render(
        <KeyboardScrollView>
          <TextField maxLength={10} />
          <TextField maxLength={10} returnKeyType="search" />
          <TextField maxLength={200} multiline />
        </KeyboardScrollView>,
      );
    });
    const fields = root.container.queryAll((node) => node.type === 'TextInput');
    expect(fields.map(({ props }) => [props.returnKeyType, props.submitBehavior])).toEqual([
      ['done', 'blurAndSubmit'],
      ['search', 'blurAndSubmit'],
      ['default', 'newline'],
    ]);
    expect(root.container.queryAll((node) => node.type === 'ScrollView')[0].props).toMatchObject({
      keyboardDismissMode: 'interactive',
      keyboardShouldPersistTaps: 'handled',
    });
  });

  it('收起按钮只随软键盘出现，按钮与空白点击不触发表单提交', async () => {
    const submit = jest.fn();
    await act(async () => {
      root.render(
        <KeyboardForm>
          <TextField maxLength={10} value="输入中" onSubmitEditing={submit} />
        </KeyboardForm>,
      );
    });
    const buttons = () => root.container.queryAll((node) => node.props.accessibilityLabel === '收起键盘');
    expect(buttons()).toHaveLength(0);
    await setKeyboard(300);
    buttons()[0].props.onPress();
    const area = root.container.queryAll((node) => node.type === 'KeyboardAvoidingView')[0];
    expect(area.props.onStartShouldSetResponder()).toBe(true);
    area.props.onResponderRelease();
    expect(Keyboard.dismiss).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
    await setKeyboard(0);
    expect(buttons()).toHaveLength(0);
    expect(area.props.onStartShouldSetResponder()).toBe(false);
    expect(root.container.queryAll((node) => node.type === 'TextInput')[0].props.value).toBe('输入中');
  });

  it('弹层覆盖表单时，底层页面不重复显示收起按钮或上移', async () => {
    overlay.openSheet(() => null);
    await act(async () => root.render(<KeyboardForm>表单</KeyboardForm>));
    await setKeyboard(320);
    expect(root.container.queryAll((node) => node.props.accessibilityLabel === '收起键盘')).toHaveLength(0);
    expect(root.container.queryAll((node) => node.type === 'KeyboardAvoidingView')[0].props.enabled).toBe(false);
  });

  it('弹层第一次点遮罩只收键盘，再次点击才检查面板关闭条件', async () => {
    const canDismiss = jest.fn(() => false);
    overlay.openSheet(() => null, { canDismiss });
    const sheet = useOverlayStore.getState().sheets[0];
    await act(async () => root.render(<SheetView sheet={sheet} />));
    await setKeyboard(320);
    jest.mocked(Keyboard.dismiss).mockClear();
    const scrim = () => root.container.queryAll((node) => node.props.accessibilityLabel === '关闭')[0];
    scrim().props.onPress();
    expect(Keyboard.dismiss).toHaveBeenCalledTimes(1);
    expect(canDismiss).not.toHaveBeenCalled();
    await setKeyboard(0);
    scrim().props.onPress();
    expect(canDismiss).toHaveBeenCalledTimes(1);
  });
});
