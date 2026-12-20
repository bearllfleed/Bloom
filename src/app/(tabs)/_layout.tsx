/**
 * 窗边日记主导航布局（docs/window-journal/README.md 02 & interaction.md 2）：
 * - 开发门控开启时四栏：今日、搭子、回顾、图鉴；
 * - 个人版三栏：今日、回顾、图鉴，等宽均分不留占位；
 * - 顶部保留 TabList 作为 Tabs 直接子节点以登记所有路由，外观由悬浮液态玻璃 FloatingTabBar 渲染；
 * - 首次打开直接进入今日（不再强制跳转欢迎页）；切页零音效，由 FloatingTabBar 仅在切到不同项时给一次选中触感。
 */
import { Navigator, type Href } from 'expo-router';
import { Tabs, TabList, TabSlot, TabTrigger } from 'expo-router/ui';
import { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { isDaziEnabled } from '@/features/dazi/gate';
import { feedback } from '@/platform/feedback';
import { scheduleTabWarmup } from '@/services/tabWarmup';
import { useDataVersion } from '@/stores/dataVersion';
import { usePrefs } from '@/stores/prefsStore';
import { useTabNavigation } from '@/stores/tabNavigation';
import { FloatingTabBar, type FloatingTabItem } from '@/ui/components/TabBar';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { focusGateLayout, useAppActive, useScreenActive } from '@/ui/motion/idle';

function TabWarmup() {
  const foreground = useAppActive();
  const focused = useScreenActive();
  const setTabBarVisible = useTabNavigation((s) => s.setTabBarVisible);
  const revision = useDataVersion((state) => `${state.projects}:${state.checkins}:${state.clock}`);
  const settings = usePrefs((state) => `${state.weekStart}:${state.dayEndHour}`);
  useEffect(() => {
    setTabBarVisible(focused);
  }, [focused, setTabBarVisible]);
  useEffect(() => {
    if (foreground && focused) return scheduleTabWarmup();
  }, [foreground, focused, revision, settings]);
  return null;
}

function TabShell({ tabs }: { tabs: readonly FloatingTabItem[] }) {
  const { state, navigation } = Navigator.useContext();
  const activeRouteName = state.routes[state.index]?.name;
  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.routeName === activeRouteName),
  );

  const handleSwitch = useCallback(
    (tab: FloatingTabItem) => {
      feedback.cancelPending();
      navigation.navigate(tab.routeName as never);
    },
    [navigation],
  );

  return (
    <View style={styles.body}>
      <ContentTransition value={state.index} variant="tab" style={styles.body}>
        <TabWarmup />
        <TabSlot detachInactiveScreens={false} />
      </ContentTransition>
      <FloatingTabBar tabs={tabs} activeIndex={activeIndex} onSwitchTab={handleSwitch} />
    </View>
  );
}

export default function TabsLayout() {
  const dazi = isDaziEnabled();
  const tabs = useMemo<FloatingTabItem[]>(
    () =>
      dazi
        ? [
            { key: 'today', routeName: 'index', href: '/' },
            { key: 'nest', routeName: 'nest', href: '/nest' },
            { key: 'stats', routeName: 'stats', href: '/stats' },
            { key: 'achievements', routeName: 'achievements', href: '/achievements' },
          ]
        : [
            { key: 'today', routeName: 'index', href: '/' },
            { key: 'stats', routeName: 'stats', href: '/stats' },
            { key: 'achievements', routeName: 'achievements', href: '/achievements' },
          ],
    [dazi],
  );

  return (
    <Tabs activityEnabled options={{ screenLayout: focusGateLayout }}>
      <TabShell tabs={tabs} />
      <TabList style={styles.hiddenTabList}>
        <TabTrigger name="index" href="/" />
        {dazi ? <TabTrigger name="nest" href={'/nest' as Href} /> : null}
        <TabTrigger name="stats" href="/stats" />
        <TabTrigger name="achievements" href="/achievements" />
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  hiddenTabList: { display: 'none' },
});
