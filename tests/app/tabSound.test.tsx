import { act } from 'react';
import { createRoot } from 'test-renderer';

import TabsLayout from '@/app/(tabs)/_layout';
import { playSound } from '@/platform/sound';

let mockIndex = 0;
let mockDazi = true;
let mockPlatformOS: 'ios' | 'android' = 'ios';
let mockLiquidGlassAvailable = false;
let mockHasNewBadges = false;
const mockNavigate = jest.fn();
const mockTabSwitch = jest.fn();

jest.mock('expo-glass-effect', () => ({
  isLiquidGlassAvailable: () => mockLiquidGlassAvailable,
}));
jest.mock('expo-router', () => ({
  Navigator: {
    useContext: () => ({
      state: {
        index: mockIndex,
        routes: mockDazi
          ? [{ name: 'index' }, { name: 'nest' }, { name: 'stats' }, { name: 'achievements' }]
          : [{ name: 'index' }, { name: 'stats' }, { name: 'achievements' }],
      },
      navigation: { navigate: mockNavigate },
    }),
  },
}));
jest.mock('expo-router/native-tabs', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const make = (name: string) => {
    const Comp = (props: Record<string, unknown>) => createElement(name, props);
    Comp.displayName = name;
    return Comp;
  };
  const Trigger = Object.assign(make('NativeTabTrigger'), {
    Icon: make('NativeTabIcon'),
    Label: make('NativeTabLabel'),
    Badge: make('NativeTabBadge'),
  });
  return {
    NativeTabs: Object.assign(make('NativeTabs'), { Trigger }),
  };
});
jest.mock('expo-router/ui', () => ({ Tabs: 'Tabs', TabList: 'TabList', TabSlot: 'TabSlot', TabTrigger: 'TabTrigger' }));
jest.mock('react-native', () => ({
  get Platform() {
    return { OS: mockPlatformOS };
  },
  View: 'View',
  StyleSheet: { create: (styles: unknown) => styles },
}));
jest.mock('@/features/dazi/gate', () => ({ isDaziEnabled: () => mockDazi }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn(), stopSounds: jest.fn() }));
jest.mock('@/platform/feedback', () => ({
  feedback: { cancelPending: jest.fn(), tabSwitch: () => mockTabSwitch() },
}));
jest.mock('@/services/tabWarmup', () => ({ scheduleTabWarmup: jest.fn() }));
jest.mock('@/stores/achievementSignals', () => ({
  useNewBadges: (selector: (s: { ids: string[] }) => unknown) => selector({ ids: mockHasNewBadges ? ['A01'] : [] }),
}));
jest.mock('@/stores/dataVersion', () => ({ useDataVersion: () => '0' }));
jest.mock('@/stores/prefsStore', () => ({ usePrefs: () => '1:0' }));
jest.mock('@/stores/tabNavigation', () => ({ useTabNavigation: () => jest.fn() }));
jest.mock('@/ui/components/TabBar', () => ({ FloatingTabBar: 'FloatingTabBar' }));
jest.mock('@/ui/components/tabBarMode', () => ({ NativeTabBarContext: 'NativeTabBarContext' }));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    colors: {
      emphasis: '#AC471C',
      textSecondary: '#756857',
      petal: '#D96127',
    },
  }),
}));
jest.mock('@/ui/motion/ContentTransition', () => ({ ContentTransition: 'ContentTransition' }));
jest.mock('@/ui/motion/idle', () => ({
  focusGateLayout: jest.fn(),
  useAppActive: () => true,
  useScreenActive: () => true,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockIndex = 0;
  mockDazi = true;
  mockPlatformOS = 'ios';
  mockLiquidGlassAvailable = false;
  mockHasNewBadges = false;
});

it('iOS 26+ 原生液态玻璃可用时使用 NativeTabs，按开关排 4/3 栏且不叠加 JS 音效或触感', async () => {
  const root = createRoot();
  mockPlatformOS = 'ios';
  mockLiquidGlassAvailable = true;
  mockDazi = true;
  mockHasNewBadges = true;

  await act(async () => root.render(<TabsLayout />));
  const nativeTabs = root.container.queryAll((n) => n.type === 'NativeTabs')[0];
  expect(nativeTabs.props.minimizeBehavior).toBe('never');
  expect(nativeTabs.props.tintColor).toBe('#AC471C');
  const triggers4 = root.container.queryAll((n) => n.type === 'NativeTabTrigger');
  expect(triggers4.map((t) => t.props.name)).toEqual(['index', 'nest', 'stats', 'achievements']);
  expect(triggers4.every((t) => t.props.disableAutomaticContentInsets === true)).toBe(true);
  const badge = root.container.queryAll((n) => n.type === 'NativeTabBadge')[0];
  expect(badge.props.hidden).toBe(false);

  mockDazi = false;
  mockHasNewBadges = false;
  await act(async () => root.render(<TabsLayout />));
  const triggers3 = root.container.queryAll((n) => n.type === 'NativeTabTrigger');
  expect(triggers3.map((t) => t.props.name)).toEqual(['index', 'stats', 'achievements']);
  expect(root.container.queryAll((n) => n.type === 'NativeTabBadge')[0].props.hidden).toBe(true);
  expect(playSound).not.toHaveBeenCalled();
  expect(mockTabSwitch).not.toHaveBeenCalled();

  await act(async () => root.unmount());
});

it('降级模式主导航按搭子开关排 4 栏或 3 栏，且切页全程不播放音效', async () => {
  const root = createRoot();
  mockPlatformOS = 'android';
  mockLiquidGlassAvailable = true;
  mockDazi = true;
  mockIndex = 0;
  await act(async () => root.render(<TabsLayout />));
  const bar4 = root.container.queryAll((n) => n.type === 'FloatingTabBar')[0];
  expect(bar4.props.tabs.map((t: { key: string }) => t.key)).toEqual(['today', 'nest', 'stats', 'achievements']);

  mockIndex = 2;
  await act(async () => root.render(<TabsLayout />));
  mockIndex = 3;
  await act(async () => root.render(<TabsLayout />));
  expect(playSound).not.toHaveBeenCalled();

  mockDazi = false;
  mockIndex = 0;
  await act(async () => root.render(<TabsLayout />));
  const bar3 = root.container.queryAll((n) => n.type === 'FloatingTabBar')[0];
  expect(bar3.props.tabs.map((t: { key: string }) => t.key)).toEqual(['today', 'stats', 'achievements']);
  await act(async () => root.unmount());
});

it('降级页签容器使用叠加层显隐切换，不依赖 display:none 或 Activity 拆建搭子页', async () => {
  const root = createRoot();
  mockLiquidGlassAvailable = false;
  mockDazi = true;
  mockIndex = 0;
  await act(async () => root.render(<TabsLayout />));

  const triggers = root.container.queryAll((n) => n.type === 'TabTrigger');
  expect(triggers.every((t) => !t.props.activityEnabled)).toBe(true);

  const slot = root.container.queryAll((n) => n.type === 'TabSlot')[0];
  expect(slot.props.detachInactiveScreens).toBe(false);
  expect(typeof slot.props.renderFn).toBe('function');

  const descriptor = {
    route: { key: 'stats-1' },
    options: { lazy: true },
    render: () => 'STATS',
  };
  const hidden = slot.props.renderFn(descriptor, {
    index: 2,
    isFocused: false,
    loaded: true,
    detachInactiveScreens: false,
  });
  const visible = slot.props.renderFn(descriptor, {
    index: 2,
    isFocused: true,
    loaded: true,
    detachInactiveScreens: false,
  });
  expect(hidden.props.pointerEvents).toBe('none');
  expect(hidden.props.accessibilityElementsHidden).toBe(true);
  expect(hidden.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ opacity: 0 })]));
  expect(hidden.props.style).not.toEqual(expect.arrayContaining([expect.objectContaining({ display: 'none' })]));
  expect(visible.props.pointerEvents).toBe('auto');
  expect(visible.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ opacity: 1 })]));

  await act(async () => root.unmount());
});
