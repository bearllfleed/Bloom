import { act } from 'react';
import { createRoot } from 'test-renderer';

import TabsLayout from '@/app/(tabs)/_layout';
import { playSound } from '@/platform/sound';

let mockIndex = 0;
let mockDazi = true;
const mockNavigate = jest.fn();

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
jest.mock('expo-router/ui', () => ({ Tabs: 'Tabs', TabList: 'TabList', TabSlot: 'TabSlot', TabTrigger: 'TabTrigger' }));
jest.mock('react-native', () => ({ View: 'View', StyleSheet: { create: (styles: unknown) => styles } }));
jest.mock('@/features/dazi/gate', () => ({ isDaziEnabled: () => mockDazi }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn(), stopSounds: jest.fn() }));
jest.mock('@/platform/feedback', () => ({
  feedback: { cancelPending: jest.fn(), tabSwitch: jest.fn() },
}));
jest.mock('@/services/tabWarmup', () => ({ scheduleTabWarmup: jest.fn() }));
jest.mock('@/stores/dataVersion', () => ({ useDataVersion: () => '0' }));
jest.mock('@/stores/prefsStore', () => ({ usePrefs: () => '1:0' }));
jest.mock('@/stores/tabNavigation', () => ({ useTabNavigation: () => jest.fn() }));
jest.mock('@/ui/components/TabBar', () => ({ FloatingTabBar: 'FloatingTabBar' }));
jest.mock('@/ui/motion/ContentTransition', () => ({ ContentTransition: 'ContentTransition' }));
jest.mock('@/ui/motion/idle', () => ({
  focusGateLayout: jest.fn(),
  useAppActive: () => true,
  useScreenActive: () => true,
}));

it('窗边日记主导航按搭子开关排 4 栏或 3 栏，且切页全程不播放音效', async () => {
  const root = createRoot();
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
