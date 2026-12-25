/**
 * 悬浮液态玻璃底部导航栏（docs/window-journal/interaction.md 1.1 / 1.2 / 2）：
 * - 四栏（今日 / 搭子 / 回顾 / 图鉴）或个人版三栏（今日 / 回顾 / 图鉴），等宽均分；
 * - 距左右 16、距底部安全区 8，高 64，圆角 32，内缩 5；
 * - 支持横向拖动切页：经过中间项仅放大图标、不加载页面、不震动；松手落入新项后切页并给一次选中触感；
 * - 移出栏外、拖回原项或中断时复位且零触感；重复点击当前页签回顶且零触感。
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { tabLabels } from '@/copy/common';
import { translate } from '@/i18n/core';
import { feedback } from '@/platform/feedback';
import { useNewBadges } from '@/stores/achievementSignals';
import { useTabNavigation, type PrimaryTabKey } from '@/stores/tabNavigation';
import {
  AndroidBackdropSurface,
  isAndroidBackdropReady,
  isAndroidLensReady,
} from '@/ui/components/AndroidBackdropSurface';
import { AppText } from '@/ui/components/AppText';
import { springs, useMotionReduced } from '@/ui/motion';
import { samplePress } from '@/ui/motion/pressTrace';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_BOTTOM_GAP, FLOATING_TAB_BAR_HEIGHT } from '@/ui/tokens';
import { GlassSurface, useReduceTransparency } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon, type JournalIconName } from '@/ui/windowJournal/NavIcons';

export const TAB_BAR_HEIGHT = FLOATING_TAB_BAR_HEIGHT;
export type TabKey = PrimaryTabKey;

const DOCK_PADDING = 5;
const DOCK_RADIUS = 32;
const PILL_RADIUS = 27;
const DOCK_CONTENT_NATIVE_ID = 'bloom-tabs-dock-content';
const TAB_HOP_PEAK_Y = -3.5;
const TAB_HOP_PEAK_SCALE = 1.09;
const TAB_HOP_RISE_MS = 105;

const TAB_ICONS: Record<TabKey, JournalIconName> = {
  today: 'today',
  nest: 'nest',
  stats: 'review',
  achievements: 'album',
};

export interface FloatingTabItem {
  key: TabKey;
  routeName: string;
  href: '/' | '/nest' | '/stats' | '/achievements';
}

function AchievementsDot({ color, border }: { color: string; border: string }) {
  const hasNew = useNewBadges((s) => s.ids.length > 0);
  if (!hasNew) return null;
  return (
    <View
      accessibilityLabel={translate('a11y.newBadges', { ns: 'common' })}
      style={[styles.badgeDot, { backgroundColor: color, borderColor: border }]}
    />
  );
}

const DockTabButton = memo(function DockTabButton({
  item,
  index,
  total,
  isFocused,
  routeFocused,
  hoveredIndex,
  onSelect,
}: {
  item: FloatingTabItem;
  index: number;
  total: number;
  isFocused: boolean;
  routeFocused: boolean;
  hoveredIndex: SharedValue<number>;
  onSelect: (index: number) => void;
}) {
  const { colors, scheme } = useTheme();
  const reduced = useMotionReduced();
  const visited = useRef(false);
  useEffect(() => {
    if (routeFocused) visited.current = true;
  }, [routeFocused]);

  const startTrace = useCommitPerfTrace(visited.current ? 'interaction.tab' : 'interaction.tab.first', routeFocused);
  const prevFocusedRef = useRef(isFocused);
  const pressScale = useSharedValue(1);
  const hopY = useSharedValue(0);
  const hopScale = useSharedValue(1);

  useEffect(() => {
    const wasFocused = prevFocusedRef.current;
    prevFocusedRef.current = isFocused;
    if (!isFocused) {
      cancelAnimation(hopY);
      cancelAnimation(hopScale);
      hopY.value = 0;
      hopScale.value = 1;
      return;
    }
    if (!wasFocused && !reduced) {
      cancelAnimation(hopY);
      cancelAnimation(hopScale);
      hopY.value = withSequence(
        withTiming(TAB_HOP_PEAK_Y, { duration: TAB_HOP_RISE_MS, easing: Easing.out(Easing.cubic) }),
        withSpring(0, springs.tabHop),
      );
      hopScale.value = withSequence(
        withTiming(TAB_HOP_PEAK_SCALE, { duration: TAB_HOP_RISE_MS, easing: Easing.out(Easing.cubic) }),
        withSpring(1, springs.tabHop),
      );
    }
  }, [hopScale, hopY, isFocused, reduced]);

  const iconAnimated = useAnimatedStyle(() => {
    if (reduced) {
      return { transform: [{ translateY: 0 }, { scale: 1 }] };
    }
    const hovered = hoveredIndex.value === index;
    return {
      transform: [
        { translateY: hovered ? 0 : hopY.value },
        { scale: hovered ? 1.09 : pressScale.value * hopScale.value },
      ],
    };
  });

  const activeColor = colors.emphasis;
  const inactiveColor = colors.textSecondary;
  const activeFill = scheme === 'dark' ? colors.tabPill : '#FBE0BD';

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={translate('a11y.tabItem', {
        ns: 'common',
        label: tabLabels[item.key],
        index: index + 1,
        total,
      })}
      onPressIn={() => {
        samplePress();
        if (!reduced) pressScale.value = withTiming(0.92, { duration: 48 });
      }}
      onPressOut={() => {
        if (!reduced) pressScale.value = withTiming(1, { duration: 120 });
      }}
      onPress={() => {
        if (!routeFocused) startTrace();
        onSelect(index);
      }}
      style={styles.item}
    >
      <Animated.View style={[styles.iconBox, iconAnimated]}>
        <JournalIcon
          name={TAB_ICONS[item.key]}
          size={24}
          color={isFocused ? activeColor : inactiveColor}
          active={isFocused}
          activeFill={activeFill}
        />
        {item.key === 'achievements' ? <AchievementsDot color={colors.petal} border={colors.background} /> : null}
      </Animated.View>
      <AppText
        variant="micro"
        color={isFocused ? activeColor : inactiveColor}
        style={isFocused ? styles.focusedLabel : undefined}
        numberOfLines={1}
      >
        {tabLabels[item.key]}
      </AppText>
    </Pressable>
  );
});

export interface FloatingTabBarProps {
  tabs: readonly FloatingTabItem[];
  activeIndex: number;
  onSwitchTab: (tab: FloatingTabItem) => void;
  backdropSourceId?: string;
  backdropRefreshKey?: string;
}

export function FloatingTabBar({
  tabs,
  activeIndex,
  onSwitchTab,
  backdropSourceId,
  backdropRefreshKey,
}: FloatingTabBarProps) {
  const { colors, scheme = 'light' } = useTheme();
  const isDark = scheme === 'dark';
  const reduceTransparency = useReduceTransparency();
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  const triggerScrollTop = useTabNavigation((s) => s.triggerScrollTop);
  const [innerWidth, setInnerWidth] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const useAndroidGlassDroplet = !reduceTransparency && Boolean(backdropSourceId) && isAndroidLensReady();
  const useAndroidTranslucentPill =
    !useAndroidGlassDroplet && !reduceTransparency && Boolean(backdropSourceId) && isAndroidBackdropReady();

  const count = Math.max(1, tabs.length);
  const slotWidth = innerWidth > 0 ? innerWidth / count : 0;

  const pillX = useSharedValue(0);
  const dragging = useSharedValue(0);
  const dragScale = useSharedValue(0);
  const hoveredIndex = useSharedValue(-1);
  const widthRef = useSharedValue(0);
  const countRef = useSharedValue(count);
  const activeRef = useSharedValue(activeIndex);

  // 路由提交可能晚于下一次点击。用最后一次选择驱动视觉高亮并记录被覆盖的在途目标，
  // 避免 0 → 1 → 0 快速切回时迟到的第 1 项提交把胶囊和高亮拉回原处。
  const [visualIndex, setVisualIndex] = useState(activeIndex);
  const selectedIndex = useRef(activeIndex);
  const pendingTargetRef = useRef<number | null>(null);
  const supersededTargetsRef = useRef<Set<number>>(new Set());
  const staleClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedActive = useRef(activeIndex);
  const clearStaleTimer = useCallback(() => {
    if (staleClearTimerRef.current !== null) {
      clearTimeout(staleClearTimerRef.current);
      staleClearTimerRef.current = null;
    }
  }, []);
  useEffect(() => clearStaleTimer, [clearStaleTimer]);
  const movePill = useCallback(
    (index: number) => {
      if (slotWidth <= 0) return;
      const target = index * slotWidth;
      pillX.value = reduced ? target : withTiming(target, { duration: 125, easing: Easing.out(Easing.cubic) });
    },
    [pillX, reduced, slotWidth],
  );

  useLayoutEffect(() => {
    widthRef.value = innerWidth;
    countRef.value = count;
    pillX.value = selectedIndex.current * slotWidth;
  }, [count, countRef, innerWidth, pillX, slotWidth, widthRef]);

  useLayoutEffect(() => {
    if (lastCommittedActive.current === activeIndex) return;
    lastCommittedActive.current = activeIndex;
    if (pendingTargetRef.current !== null) {
      if (pendingTargetRef.current === activeIndex) {
        pendingTargetRef.current = null;
        supersededTargetsRef.current.clear();
        clearStaleTimer();
      } else {
        supersededTargetsRef.current.delete(activeIndex);
        return;
      }
    } else if (supersededTargetsRef.current.has(activeIndex)) {
      supersededTargetsRef.current.delete(activeIndex);
      if (supersededTargetsRef.current.size === 0) clearStaleTimer();
      return;
    }
    activeRef.value = activeIndex;
    if (selectedIndex.current !== activeIndex) {
      selectedIndex.current = activeIndex;
      movePill(activeIndex);
    }
    setVisualIndex(activeIndex);
  }, [activeIndex, activeRef, clearStaleTimer, movePill]);

  const commitIndex = useCallback(
    (nextIndex: number, fromDrag = false) => {
      const target = tabs[nextIndex];
      if (!target) return;
      if (nextIndex === selectedIndex.current) {
        if (!fromDrag) triggerScrollTop(target.key);
        return;
      }
      if (pendingTargetRef.current !== null && pendingTargetRef.current !== nextIndex) {
        supersededTargetsRef.current.add(pendingTargetRef.current);
      }
      selectedIndex.current = nextIndex;
      if (nextIndex === lastCommittedActive.current) {
        pendingTargetRef.current = null;
        supersededTargetsRef.current.delete(nextIndex);
        if (supersededTargetsRef.current.size > 0) {
          clearStaleTimer();
          staleClearTimerRef.current = setTimeout(() => {
            supersededTargetsRef.current.clear();
            staleClearTimerRef.current = null;
          }, 500);
        }
      } else {
        supersededTargetsRef.current.delete(nextIndex);
        pendingTargetRef.current = nextIndex;
        clearStaleTimer();
      }
      activeRef.value = nextIndex;
      // 拖动已在 UI 线程落位，点击则在进入目标页的渲染之前立即更新高亮与胶囊。
      if (!fromDrag) movePill(nextIndex);
      setVisualIndex(nextIndex);
      feedback.tabSwitch();
      onSwitchTab(target);
    },
    [activeRef, clearStaleTimer, movePill, onSwitchTab, tabs, triggerScrollTop],
  );

  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: (event) => {
      'worklet';
      const w = widthRef.value;
      const c = countRef.value;
      if (w <= 0 || c <= 1) return;
      dragging.value = 1;
      if (!reduced) {
        dragScale.value = withSpring(1, springs.tabHop);
      }
      scheduleOnRN(setIsDragging, true);
      const slot = w / c;
      const localX = event.x - DOCK_PADDING;
      const idx = Math.max(0, Math.min(c - 1, Math.floor(localX / slot)));
      hoveredIndex.value = idx;
      if (!reduced) {
        pillX.value = withTiming(idx * slot, { duration: 110, easing: Easing.out(Easing.quad) });
      } else {
        pillX.value = idx * slot;
      }
    },
    onUpdate: (event) => {
      'worklet';
      const w = widthRef.value;
      const c = countRef.value;
      if (w <= 0 || c <= 1) return;
      const inside =
        event.y >= -22 && event.y <= TAB_BAR_HEIGHT + 22 && event.x >= -14 && event.x <= w + DOCK_PADDING * 2 + 14;
      const slot = w / c;
      if (!inside) {
        hoveredIndex.value = -1;
        pillX.value = reduced ? activeRef.value * slot : withTiming(activeRef.value * slot, { duration: 150 });
        return;
      }
      const localX = Math.max(0, Math.min(w - 1, event.x - DOCK_PADDING));
      const idx = Math.max(0, Math.min(c - 1, Math.floor(localX / slot)));
      hoveredIndex.value = idx;
      if (reduced) {
        pillX.value = idx * slot;
      } else {
        const clampedCenter = Math.max(0, Math.min(w - slot, localX - slot / 2));
        pillX.value = clampedCenter;
      }
    },
    onDeactivate: (event) => {
      'worklet';
      const w = widthRef.value;
      const c = countRef.value;
      const finalHover = hoveredIndex.value;
      dragging.value = 0;
      dragScale.value = reduced ? 0 : withSpring(0, springs.tabHop);
      scheduleOnRN(setIsDragging, false);
      hoveredIndex.value = -1;
      if (w <= 0 || c <= 1) return;
      const slot = w / c;
      const validCommit = !event.canceled && finalHover >= 0 && finalHover < c && finalHover !== activeRef.value;
      if (validCommit) {
        pillX.value = reduced
          ? finalHover * slot
          : withTiming(finalHover * slot, { duration: 190, easing: Easing.out(Easing.cubic) });
        scheduleOnRN(commitIndex, finalHover, true);
      } else {
        pillX.value = reduced
          ? activeRef.value * slot
          : withTiming(activeRef.value * slot, { duration: 190, easing: Easing.out(Easing.cubic) });
      }
    },
  });

  const pillStyle = useAnimatedStyle(() => {
    const swell = dragScale.value;
    if (swell === 0) {
      return { transform: [{ translateX: pillX.value }] };
    }
    return {
      transform: [{ translateX: pillX.value }, { scaleX: 1 + 0.06 * swell }, { scaleY: 1 + 0.1 * swell }],
    };
  });

  const bottomOffset = Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_BOTTOM_GAP;
  const dropletRefreshKey = `${backdropRefreshKey ?? ''}:${visualIndex}:${isDragging ? 1 : 0}`;
  const dropletTint = isDragging
    ? isDark
      ? 'rgba(255, 255, 255, 0.08)'
      : 'rgba(255, 252, 245, 0.14)'
    : isDark
      ? 'rgba(255, 255, 255, 0.12)'
      : 'rgba(255, 252, 245, 0.24)';
  const fallbackPillBg = useAndroidTranslucentPill
    ? isDark
      ? 'rgba(255, 255, 255, 0.14)'
      : 'rgba(255, 252, 245, 0.72)'
    : colors.tabPill;

  return (
    <View pointerEvents="box-none" style={[styles.anchor, { bottom: bottomOffset }]}>
      <GestureDetector gesture={pan}>
        <View>
          <GlassSurface
            variant="dock"
            borderRadius={DOCK_RADIUS}
            isInteractive
            backdropSourceId={backdropSourceId}
            backdropRefreshKey={backdropRefreshKey}
            style={styles.dock}
          >
            <View
              style={styles.inner}
              onLayout={(e) => setInnerWidth(e.nativeEvent.layout.width)}
              accessibilityRole="tablist"
            >
              {slotWidth > 0 && !useAndroidGlassDroplet ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.pill,
                    {
                      width: slotWidth,
                      backgroundColor: fallbackPillBg,
                    },
                    pillStyle,
                  ]}
                />
              ) : null}
              <View nativeID={DOCK_CONTENT_NATIVE_ID} collapsable={false} style={styles.itemsLayer}>
                {tabs.map((item, idx) => (
                  <DockTabButton
                    key={item.key}
                    item={item}
                    index={idx}
                    total={tabs.length}
                    isFocused={idx === visualIndex}
                    routeFocused={idx === activeIndex}
                    hoveredIndex={hoveredIndex}
                    onSelect={commitIndex}
                  />
                ))}
              </View>
              {slotWidth > 0 && useAndroidGlassDroplet && backdropSourceId ? (
                <Animated.View
                  pointerEvents="none"
                  style={[styles.pill, styles.glassDroplet, { width: slotWidth }, pillStyle]}
                >
                  <AndroidBackdropSurface
                    sourceNativeId={backdropSourceId}
                    overlayNativeId={DOCK_CONTENT_NATIVE_ID}
                    refreshKey={dropletRefreshKey}
                    borderRadius={PILL_RADIUS}
                    tintColor={dropletTint}
                    fallbackColor={isDark ? colors.card : colors.background}
                    isDark={isDark}
                    blurRadiusDp={isDragging ? 1.2 : 0}
                    refractionHeightDp={isDragging ? 14 : 4}
                    refractionAmountDp={isDragging ? 26 : 7}
                    depthEffect
                    chromaticAberration={isDragging}
                    trackPosition
                    highlightAlpha={isDark ? 0.72 : 0.94}
                    shadowAlpha={isDark ? 0.36 : 0.14}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
              ) : null}
            </View>
          </GlassSurface>
        </View>
      </GestureDetector>
    </View>
  );
}

/** 兼容旧导出名，避免外部组件引用断裂 */
export function TabBarShell({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.legacyBar,
        {
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingBottom: insets.bottom,
          backgroundColor: colors.card,
          borderTopColor: colors.hairline,
        },
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 10,
  },
  dock: {
    height: TAB_BAR_HEIGHT,
    padding: DOCK_PADDING,
  },
  inner: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
  },
  itemsLayer: {
    flex: 1,
    flexDirection: 'row',
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: PILL_RADIUS,
  },
  glassDroplet: {
    zIndex: 4,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 48,
  },
  iconBox: {
    width: 28,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusedLabel: {
    fontWeight: '700',
  },
  badgeDot: {
    position: 'absolute',
    right: -1,
    top: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  legacyBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
});
