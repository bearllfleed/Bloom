import { act } from 'react';
import { createRoot } from 'test-renderer';

import TabsLayout from '@/app/(tabs)/_layout';
import { playSound } from '@/platform/sound';

let mockIndex = 0;
jest.mock('expo-router', () => ({ Navigator: { useContext: () => ({ state: { index: mockIndex } }) } }));
jest.mock('expo-router/ui', () => ({ Tabs: 'Tabs', TabList: 'TabList', TabSlot: 'TabSlot', TabTrigger: 'TabTrigger' }));
jest.mock('react-native', () => ({ StyleSheet: { create: (styles: unknown) => styles } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn() }));
jest.mock('@/services/tabWarmup', () => ({ scheduleTabWarmup: jest.fn() }));
jest.mock('@/stores/dataVersion', () => ({ useDataVersion: () => '0' }));
jest.mock('@/stores/prefsStore', () => ({ usePrefs: () => true }));
jest.mock('@/ui/components/TabBar', () => ({ TAB_BAR_HEIGHT: 64, TabButton: 'TabButton' }));
jest.mock('@/ui/motion/ContentTransition', () => ({ ContentTransition: 'ContentTransition' }));
jest.mock('@/ui/motion/idle', () => ({ useAppActive: () => true, useScreenActive: () => true }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {}, surfaces: {} }) }));

it('仅在标签实际切换时响一次，首次进入和当前页重渲染不响', async () => {
  const root = createRoot();
  async function show(index: number) {
    mockIndex = index;
    await act(async () => root.render(<TabsLayout />));
  }
  await show(3);
  await show(3);
  expect(playSound).not.toHaveBeenCalled();
  await show(2);
  await show(2);
  expect(playSound).toHaveBeenCalledTimes(1);
  expect(playSound).toHaveBeenCalledWith('tabStats');
  await show(3);
  await show(0);
  await show(1);
  await show(4);
  expect(jest.mocked(playSound).mock.calls.flat()).toEqual([
    'tabStats',
    'tabAchievements',
    'tabToday',
    'tabProjects',
    'tabMe',
  ]);
  await act(async () => root.unmount());
});
