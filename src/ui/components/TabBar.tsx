/**
 * 自绘底部标签栏：高 64 + 安全区，无胶囊背景，选中态通过更大更饱满的实心主色图标凸显。
 */
import { memo, useLayoutEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { TabTriggerSlotProps } from 'expo-router/ui';

import { tabLabels } from '@/copy/common';
import { haptics } from '@/platform/haptics';
import { useNewBadges } from '@/stores/achievementSignals';
import { AppText } from '@/ui/components/AppText';
import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { timing, useMotionReduced } from '@/ui/motion';
import { samplePress } from '@/ui/motion/pressTrace';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useTheme } from '@/ui/theme/ThemeProvider';

export const TAB_BAR_HEIGHT = 64;

export type TabKey = keyof typeof tabLabels;

const TAB_ICONS: Record<TabKey, UiIconName> = {
  today: 'tab-today',
  projects: 'tab-projects',
  stats: 'tab-stats',
  achievements: 'tab-achievements',
  me: 'tab-me',
};

export type TabButtonProps = { tab: TabKey } & TabTriggerSlotProps;

/** 仅在成就页签挂载时订阅未读徽章状态，避免其余 4 个页签产生多余订阅 */
function AchievementsDot({ accent, card }: { accent: string; card: string }) {
  const hasNew = useNewBadges((s) => s.ids.length > 0);
  if (!hasNew) return null;
  return (
    <View accessibilityLabel="有新徽章" style={[styles.badgeDot, { backgroundColor: accent, borderColor: card }]} />
  );
}

export const TabButton = memo(function TabButton({
  tab,
  isFocused,
  onPress,
  onPressIn,
  onPressOut,
  ...props
}: TabButtonProps) {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const scale = useSharedValue(1);
  const visited = useRef(false);
  useLayoutEffect(() => {
    if (isFocused) visited.current = true;
  }, [isFocused]);
  const startTrace = useCommitPerfTrace(visited.current ? 'interaction.tab' : 'interaction.tab.first', isFocused);
  const bounce = useAnimatedStyle(() => ({ transform: [{ scale: reduced ? 1 : scale.value }], opacity: scale.value }));

  return (
    <Pressable
      {...(props as object)}
      onPressIn={(e) => {
        onPressIn?.(e);
        scale.value = withTiming(0.88, timing.press);
        samplePress();
        if (!isFocused) {
          haptics.selection();
        }
      }}
      onPressOut={(event) => {
        scale.value = withTiming(1, timing.release);
        onPressOut?.(event);
      }}
      onPress={(event) => {
        if (!isFocused) startTrace();
        onPress?.(event);
      }}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      accessibilityLabel={tabLabels[tab]}
      style={styles.item}
    >
      <Animated.View style={[styles.iconBox, bounce]}>
        <Icon
          name={TAB_ICONS[tab]}
          size={28}
          active={!!isFocused}
          accent={colors.onPrimary}
          color={isFocused ? colors.accent : colors.textSecondary}
        />
        {tab === 'achievements' ? <AchievementsDot accent={colors.accent} card={colors.card} /> : null}
      </Animated.View>
      <AppText
        variant="micro"
        color={isFocused ? colors.link : colors.textSecondary}
        style={isFocused && styles.focusedLabel}
      >
        {tabLabels[tab]}
      </AppText>
    </Pressable>
  );
});

export function TabBarShell({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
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
  bar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  iconBox: {
    width: 34,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusedLabel: { fontWeight: '700' },
  badgeDot: { position: 'absolute', right: 1, top: 0, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
});
