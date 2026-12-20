/**
 * 边缘渐隐横向滚动容器：
 * - 内容超出容器宽度时，在仍有隐藏内容的一侧自动显示柔和边缘渐隐，提示可继续滑动；
 * - 滚到首/尾边缘（或无溢出）时自动取消对应侧渐隐，给出清晰边界反馈；
 * - 渐隐层不拦截触控，状态更新纯走 SharedValue，滚动全程零 React 重渲染。
 */
import { useCallback, useId, useRef, type ComponentRef, type Ref } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

export const HORIZONTAL_FADE_THRESHOLD = 2;
const DEFAULT_FADE_WIDTH = 28;

export interface HorizontalFadeMetrics {
  scrollX: number;
  contentWidth: number;
  viewportWidth: number;
  threshold?: number;
}

export interface HorizontalFadeEdges {
  left: boolean;
  right: boolean;
}

export function computeHorizontalFadeEdges({
  scrollX,
  contentWidth,
  viewportWidth,
  threshold = HORIZONTAL_FADE_THRESHOLD,
}: HorizontalFadeMetrics): HorizontalFadeEdges {
  if (viewportWidth <= 0 || contentWidth <= viewportWidth + threshold) {
    return { left: false, right: false };
  }
  return {
    left: scrollX > threshold,
    right: scrollX < contentWidth - viewportWidth - threshold,
  };
}

export interface FadingHorizontalScrollProps extends Omit<ScrollViewProps, 'horizontal'> {
  ref?: Ref<ComponentRef<typeof ScrollView>>;
  /** 渐隐目标底色，默认使用当前主题页面底色 colors.background */
  fadeColor?: string;
  /** 单侧渐隐宽度（pt），默认 28 */
  fadeWidth?: number;
  /** 外层定位容器样式 */
  containerStyle?: StyleProp<ViewStyle>;
}

export function FadingHorizontalScroll({
  ref,
  fadeColor,
  fadeWidth = DEFAULT_FADE_WIDTH,
  containerStyle,
  onScroll,
  onLayout,
  onContentSizeChange,
  showsHorizontalScrollIndicator = false,
  scrollEventThrottle = 16,
  children,
  ...rest
}: FadingHorizontalScrollProps) {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const leftGradId = `fhs-l-${rawId}`;
  const rightGradId = `fhs-r-${rawId}`;
  const resolvedFadeColor = fadeColor ?? colors.background;

  const metricsRef = useRef({ scrollX: 0, contentWidth: 0, viewportWidth: 0 });
  const edgesRef = useRef<HorizontalFadeEdges>({ left: false, right: false });

  const leftOpacity = useSharedValue(0);
  const rightOpacity = useSharedValue(0);

  const syncEdges = useCallback(() => {
    const next = computeHorizontalFadeEdges(metricsRef.current);
    if (next.left !== edgesRef.current.left) {
      edgesRef.current.left = next.left;
      const target = next.left ? 1 : 0;
      leftOpacity.value = reduced ? target : withTiming(target, timing.fast);
    }
    if (next.right !== edgesRef.current.right) {
      edgesRef.current.right = next.right;
      const target = next.right ? 1 : 0;
      rightOpacity.value = reduced ? target : withTiming(target, timing.fast);
    }
  }, [leftOpacity, reduced, rightOpacity]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      metricsRef.current.viewportWidth = event.nativeEvent.layout.width;
      syncEdges();
      onLayout?.(event);
    },
    [onLayout, syncEdges],
  );

  const handleContentSizeChange = useCallback(
    (width: number, height: number) => {
      metricsRef.current.contentWidth = width;
      syncEdges();
      onContentSizeChange?.(width, height);
    },
    [onContentSizeChange, syncEdges],
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      metricsRef.current.scrollX = event.nativeEvent.contentOffset.x;
      if (event.nativeEvent.layoutMeasurement?.width) {
        metricsRef.current.viewportWidth = event.nativeEvent.layoutMeasurement.width;
      }
      if (event.nativeEvent.contentSize?.width) {
        metricsRef.current.contentWidth = event.nativeEvent.contentSize.width;
      }
      syncEdges();
      onScroll?.(event);
    },
    [onScroll, syncEdges],
  );

  const leftStyle = useAnimatedStyle(() => ({ opacity: leftOpacity.value }));
  const rightStyle = useAnimatedStyle(() => ({ opacity: rightOpacity.value }));

  return (
    <View style={[styles.container, containerStyle]}>
      <ScrollView
        {...rest}
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={showsHorizontalScrollIndicator}
        scrollEventThrottle={scrollEventThrottle}
        onLayout={handleLayout}
        onContentSizeChange={handleContentSizeChange}
        onScroll={handleScroll}
      >
        {children}
      </ScrollView>

      <Animated.View pointerEvents="none" style={[styles.fade, styles.leftFade, { width: fadeWidth }, leftStyle]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
          <Defs>
            <LinearGradient id={leftGradId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor={resolvedFadeColor} stopOpacity="1" />
              <Stop offset="45%" stopColor={resolvedFadeColor} stopOpacity="0.68" />
              <Stop offset="100%" stopColor={resolvedFadeColor} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${leftGradId})`} />
        </Svg>
      </Animated.View>

      <Animated.View pointerEvents="none" style={[styles.fade, styles.rightFade, { width: fadeWidth }, rightStyle]}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
          <Defs>
            <LinearGradient id={rightGradId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor={resolvedFadeColor} stopOpacity="0" />
              <Stop offset="55%" stopColor={resolvedFadeColor} stopOpacity="0.68" />
              <Stop offset="100%" stopColor={resolvedFadeColor} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${rightGradId})`} />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
  },
  fade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  leftFade: {
    left: 0,
  },
  rightFade: {
    right: 0,
  },
});
