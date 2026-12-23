/**
 * 窗边日记主导航布局（docs/window-journal/README.md 02 & interaction.md 1.2 / 2）：
 * - iOS 26+ 且原生液态玻璃可用时使用 expo-router/native-tabs（UITabBarController）：
 *   系统级液态玻璃折射、放大水滴滑块、零延迟相邻切换与原生触感，应用不再叠加 JS 触感或音效；
 * - Android 或较早 iOS 保留自绘悬浮液态玻璃 FloatingTabBar（支持拖动切页与快速点击防回弹）；
 * - 开发门控开启时四栏：今日、搭子、回顾、图鉴；个人版三栏：今日、回顾、图鉴。
 */
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Navigator, type Href } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { Tabs, TabList, TabSlot, TabTrigger, type TabSlotProps } from 'expo-router/ui';
import { startTransition, useCallback, useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { tabLabels } from '@/copy/common';
import { isDaziEnabled } from '@/features/dazi/gate';
import { feedback } from '@/platform/feedback';
import { scheduleTabWarmup } from '@/services/tabWarmup';
import { useNewBadges } from '@/stores/achievementSignals';
import { useDataVersion } from '@/stores/dataVersion';
import { usePrefs } from '@/stores/prefsStore';
import { useTabNavigation } from '@/stores/tabNavigation';
import { FloatingTabBar, type FloatingTabItem } from '@/ui/components/TabBar';
import { NativeTabBarContext } from '@/ui/components/tabBarMode';
import { focusGateLayout, useAppActive, useScreenActive } from '@/ui/motion/idle';
import { useTheme } from '@/ui/theme/ThemeProvider';

const TAB_ICON_ASSETS = {
  today: {
    default: require('../../../assets/icons/tab-today.png'),
    selected: require('../../../assets/icons/tab-today-active.png'),
  },
  nest: {
    default: require('../../../assets/icons/tab-nest.png'),
    selected: require('../../../assets/icons/tab-nest-active.png'),
  },
  stats: {
    default: require('../../../assets/icons/tab-review.png'),
    selected: require('../../../assets/icons/tab-review-active.png'),
  },
  achievements: {
    default: require('../../../assets/icons/tab-album.png'),
    selected: require('../../../assets/icons/tab-album-active.png'),
  },
} as const;

function shouldUseNativeTabs(): boolean {
  if (Platform?.OS !== 'ios') return false;
  try {
    return typeof isLiquidGlassAvailable === 'function' && isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

const renderTabScreen: NonNullable<TabSlotProps['renderFn']> = (descriptor, { isFocused, loaded }) => {
  const { lazy = true, unmountOnBlur } = descriptor.options;
  if (unmountOnBlur && !isFocused) return null;
  if (lazy && !loaded && !isFocused) return null;
  return (
    <View
      key={descriptor.route.key}
      collapsable={false}
      pointerEvents={isFocused ? 'auto' : 'none'}
      accessibilityElementsHidden={!isFocused}
      importantForAccessibility={isFocused ? 'auto' : 'no-hide-descendants'}
      aria-hidden={!isFocused}
      style={[styles.screen, isFocused ? styles.screenFocused : styles.screenUnfocused]}
    >
      {descriptor.render()}
    </View>
  );
};

function TabWarmup({ onFocusChange }: { onFocusChange?: (id: string, focused: boolean) => void }) {
  const instanceId = useId();
  const foreground = useAppActive();
  const focused = useScreenActive();
  const setTabBarVisible = useTabNavigation((s) => s.setTabBarVisible);
  const revision = useDataVersion((state) => `${state.projects}:${state.checkins}:${state.clock}`);
  const settings = usePrefs((state) => `${state.weekStart}:${state.dayEndHour}`);
  useEffect(() => {
    if (onFocusChange) {
      onFocusChange(instanceId, focused);
      return () => onFocusChange(instanceId, false);
    }
    setTabBarVisible(focused);
    return undefined;
  }, [focused, instanceId, onFocusChange, setTabBarVisible]);
  useEffect(() => {
    if (foreground && focused) return scheduleTabWarmup();
    return undefined;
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
      startTransition(() => {
        navigation.navigate(tab.routeName as never);
      });
    },
    [navigation],
  );

  return (
    <View style={styles.body}>
      <TabWarmup />
      <View nativeID="bloom-tabs-backdrop" collapsable={false} style={styles.slot}>
        <TabSlot detachInactiveScreens={false} style={styles.slot} renderFn={renderTabScreen} />
      </View>
      <FloatingTabBar
        tabs={tabs}
        activeIndex={activeIndex}
        onSwitchTab={handleSwitch}
        backdropSourceId="bloom-tabs-backdrop"
        backdropRefreshKey={activeRouteName}
      />
    </View>
  );
}

function NativeTabsLayout({ dazi }: { dazi: boolean }) {
  const { colors } = useTheme();
  const hasNewBadges = useNewBadges((s) => s.ids.length > 0);
  const setTabBarVisible = useTabNavigation((s) => s.setTabBarVisible);
  const focusedKeysRef = useRef<Set<string>>(new Set());

  const handleFocusChange = useCallback(
    (id: string, focused: boolean) => {
      const next = focusedKeysRef.current;
      if (focused) next.add(id);
      else next.delete(id);
      setTabBarVisible(next.size > 0);
    },
    [setTabBarVisible],
  );

  const nativeScreenLayout = useCallback(
    ({ children }: { children: ReactNode }) =>
      focusGateLayout({
        children: (
          <>
            <TabWarmup onFocusChange={handleFocusChange} />
            {children}
          </>
        ),
      }),
    [handleFocusChange],
  );

  const labelStyle = useMemo(
    () => ({
      default: { color: colors.textSecondary, fontWeight: '500' as const },
      selected: { color: colors.emphasis, fontWeight: '600' as const },
    }),
    [colors.emphasis, colors.textSecondary],
  );

  const iconColor = useMemo(
    () => ({
      default: colors.textSecondary,
      selected: colors.emphasis,
    }),
    [colors.emphasis, colors.textSecondary],
  );

  // expo-router 58 的 standard-navigation 运行时支持 screenLayout，但 NativeTabsProps 类型暂未声明。
  const nativeLayoutProps = useMemo(() => ({ screenLayout: nativeScreenLayout }) as object, [nativeScreenLayout]);

  return (
    <NativeTabBarContext value={true}>
      <NativeTabs
        tintColor={colors.emphasis}
        iconColor={iconColor}
        labelStyle={labelStyle}
        badgeBackgroundColor={colors.petal}
        minimizeBehavior="never"
        {...nativeLayoutProps}
      >
        <NativeTabs.Trigger name="index" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon src={TAB_ICON_ASSETS.today} renderingMode="template" />
          <NativeTabs.Trigger.Label>{tabLabels.today}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        {dazi ? (
          <NativeTabs.Trigger name="nest" disableAutomaticContentInsets>
            <NativeTabs.Trigger.Icon src={TAB_ICON_ASSETS.nest} renderingMode="template" />
            <NativeTabs.Trigger.Label>{tabLabels.nest}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ) : null}
        <NativeTabs.Trigger name="stats" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon src={TAB_ICON_ASSETS.stats} renderingMode="template" />
          <NativeTabs.Trigger.Label>{tabLabels.stats}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="achievements" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon src={TAB_ICON_ASSETS.achievements} renderingMode="template" />
          <NativeTabs.Trigger.Label>{tabLabels.achievements}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Badge hidden={!hasNewBadges} />
        </NativeTabs.Trigger>
      </NativeTabs>
    </NativeTabBarContext>
  );
}

export default function TabsLayout() {
  const dazi = isDaziEnabled();
  const useNativeTabs = shouldUseNativeTabs();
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

  if (useNativeTabs) {
    return <NativeTabsLayout dazi={dazi} />;
  }

  return (
    // 已访问页面保持布局常驻并通过叠加层显隐切换，避免 display:none 触发整树 Yoga 重排；
    // 搭子页待机动画由页面内前后台订阅精确暂停，避免 Activity 反复拆建整页副作用。
    <Tabs options={{ screenLayout: focusGateLayout }}>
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
  slot: { flex: 1, position: 'relative' },
  screen: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  screenFocused: { opacity: 1, zIndex: 1 },
  screenUnfocused: { opacity: 0, zIndex: 0 },
  hiddenTabList: { display: 'none' },
});
