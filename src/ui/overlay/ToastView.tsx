/**
 * 操作反馈与撤销条（docs/window-journal/interaction.md 1.1 / 3.2）：
 * - 在主标签页位于悬浮液态玻璃底栏上方 8pt；无底栏页面贴底部安全区；
 * - 液态玻璃轻胶囊（与底栏同属悬浮光学层），无动作时紧凑居中，含撤销动作时横向舒展。
 */
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet } from 'react-native';
import Animated, { FadeOut, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { overlay, type ToastSpec } from '@/stores/overlayQueue';
import { useTabNavigation } from '@/stores/tabNavigation';
import { AppText } from '@/ui/components/AppText';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_BOTTOM_GAP, FLOATING_TAB_BAR_HEIGHT, inset } from '@/ui/tokens';
import { GlassSurface } from '@/ui/windowJournal/GlassSurface';

export function ToastView({ toast }: { toast: ToastSpec }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const hasTabBar = useTabNavigation((s) => s.tabBarVisible);
  const reduced = useMotionReduced();
  const enter = useSharedValue(0);

  useEffect(() => {
    enter.value = 0;
    enter.value = reduced ? withTiming(1, timing.reduced) : withSpring(1, springs.gentle);
    const timer = setTimeout(() => overlay.hideToast(toast.id), toast.durationMs);
    return () => clearTimeout(timer);
  }, [enter, reduced, toast.durationMs, toast.id]);

  const style = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: reduced ? [] : [{ translateY: (1 - enter.value) * 10 }],
  }));

  const bottom = hasTabBar
    ? Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_BOTTOM_GAP + FLOATING_TAB_BAR_HEIGHT + 8
    : Math.max(insets.bottom, 12) + 8;

  const hasAction = Boolean(toast.actionLabel);

  return (
    <Animated.View exiting={FadeOut.duration(160)} pointerEvents="box-none" style={[styles.slot, { bottom }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        style={[hasAction ? styles.innerFull : styles.innerCompact, style]}
      >
        <GlassSurface
          variant="toast"
          borderRadius={22}
          isInteractive={hasAction}
          style={[styles.root, hasAction ? styles.rootWithAction : styles.rootCompact]}
        >
          <AppText
            variant="callout"
            color={colors.onToast}
            style={[styles.message, hasAction && styles.messageFlex]}
            numberOfLines={2}
          >
            {toast.message}
          </AppText>
          {toast.actionLabel ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              style={styles.actionBtn}
              onPress={() => {
                overlay.hideToast(toast.id);
                toast.onAction?.();
              }}
            >
              <AppText variant="callout" color={colors.toastAction} style={styles.action}>
                {toast.actionLabel}
              </AppText>
            </Pressable>
          ) : null}
        </GlassSurface>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  slot: {
    position: 'absolute',
    left: inset.page,
    right: inset.page,
    alignItems: 'center',
  },
  innerCompact: {
    maxWidth: '100%',
  },
  innerFull: {
    width: '100%',
  },
  root: {
    minHeight: Platform?.OS === 'android' ? 48 : 42,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rootCompact: {
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  rootWithAction: {
    width: '100%',
    paddingLeft: 18,
    paddingRight: 10,
    paddingVertical: 4,
  },
  message: { paddingVertical: 2, fontWeight: '500' },
  messageFlex: { flex: 1, paddingVertical: 6 },
  actionBtn: {
    minHeight: Platform?.OS === 'android' ? 48 : 44,
    minWidth: 44,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: { fontWeight: '600' },
});
