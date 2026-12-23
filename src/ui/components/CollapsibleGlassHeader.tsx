/**
 * 可收缩毛玻璃吸顶顶栏（方案 3 大标题滚动收缩 + 方案 4 毛玻璃吸顶）：
 * - 适用于无顶栏液态玻璃圆钮的一级列表页（回顾、成就图鉴），避免玻璃叠玻璃；
 * - 向上滚动时大标题沿左锚点平滑缩小并收紧行高，腾出内容视野；下拉越界时大标题轻幅弹性放大；
 * - 内容滑入顶栏下方后，iOS 自动浮现暖纸/深青毛玻璃与极细底边，Android / 减弱透明度平滑降级为实底。
 */
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/ui/components/AppText';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { screenLayer } from '@/ui/tokens';
import { useReduceTransparency } from '@/ui/windowJournal/GlassSurface';

export const COLLAPSIBLE_TITLE_EXPANDED = 56;
export const COLLAPSIBLE_TITLE_COMPACT = 42;
export const COLLAPSIBLE_SCROLL_DISTANCE = 44;
export const COLLAPSIBLE_TABS_HEIGHT = 43;

export interface CollapsibleHeaderMetrics {
  rowHeight: number;
  titleScale: number;
  backdropOpacity: number;
  borderOpacity: number;
}

export function computeCollapsibleHeaderMetrics(scrollY: number, reduced = false): CollapsibleHeaderMetrics {
  const clamped = Math.min(1, Math.max(0, scrollY / COLLAPSIBLE_SCROLL_DISTANCE));
  const rowHeight = COLLAPSIBLE_TITLE_EXPANDED - (COLLAPSIBLE_TITLE_EXPANDED - COLLAPSIBLE_TITLE_COMPACT) * clamped;
  const pullRatio = scrollY < 0 ? Math.min(1, Math.max(0, -scrollY / 72)) : 0;
  const titleScale = reduced ? 1 : scrollY < 0 ? 1 + pullRatio * 0.06 : 1 - clamped * 0.18;
  const backdropOpacity = Math.min(1, Math.max(0, scrollY / 18));
  const borderOpacity = Math.min(1, Math.max(0, (scrollY - 6) / 22));
  return { rowHeight, titleScale, backdropOpacity, borderOpacity };
}

export interface CollapsibleGlassHeaderProps {
  title: string;
  scrollY: SharedValue<number>;
  sidePadding: number;
  right?: ReactNode;
  bottom?: ReactNode;
}

export function CollapsibleGlassHeader({ title, scrollY, sidePadding, right, bottom }: CollapsibleGlassHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const reduced = useMotionReduced();
  const reduceTransparency = useReduceTransparency();
  const titleWidth = useSharedValue(0);

  const rowStyle = useAnimatedStyle(() => {
    const height = interpolate(
      scrollY.value,
      [0, COLLAPSIBLE_SCROLL_DISTANCE],
      [COLLAPSIBLE_TITLE_EXPANDED, COLLAPSIBLE_TITLE_COMPACT],
      Extrapolation.CLAMP,
    );
    return { height };
  });

  const titleStyle = useAnimatedStyle(() => {
    if (reduced) {
      return { transform: [{ translateX: 0 }, { scale: 1 }] };
    }
    const scale = interpolate(
      scrollY.value,
      [-72, 0, COLLAPSIBLE_SCROLL_DISTANCE],
      [1.06, 1, 0.82],
      Extrapolation.CLAMP,
    );
    const translateX = -((1 - scale) * titleWidth.value) / 2;
    return {
      transform: [{ translateX }, { scale }],
    };
  });

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 18], [0, 1], Extrapolation.CLAMP),
  }));

  const borderStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [6, 28], [0, 1], Extrapolation.CLAMP),
  }));

  const useFrost = Platform?.OS === 'ios' && !reduceTransparency;
  const tintOverlay = scheme === 'dark' ? 'rgba(28, 28, 30, 0.72)' : 'rgba(255, 250, 240, 0.78)';

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, backdropStyle]}>
        {useFrost ? (
          <>
            <BlurView
              intensity={scheme === 'dark' ? 50 : 66}
              tint={scheme === 'dark' ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tintOverlay }]} pointerEvents="none" />
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} pointerEvents="none" />
        )}
      </Animated.View>

      <Animated.View style={[styles.titleRow, { paddingHorizontal: sidePadding }, rowStyle]}>
        <Animated.View
          style={[styles.titleWrap, titleStyle]}
          onLayout={(event) => {
            titleWidth.value = event.nativeEvent.layout.width;
          }}
        >
          <AppText variant="title1" accessibilityRole="header" numberOfLines={1}>
            {title}
          </AppText>
        </Animated.View>
        {right ? <View style={styles.rightWrap}>{right}</View> : null}
      </Animated.View>

      {bottom}

      <Animated.View
        pointerEvents="none"
        style={[styles.hairline, { backgroundColor: colors.hairline }, borderStyle]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: screenLayer.header,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleWrap: {
    flexShrink: 1,
    justifyContent: 'center',
  },
  rightWrap: {
    flexShrink: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  hairline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
});
