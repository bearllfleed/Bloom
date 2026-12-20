/**
 * 柱子 / 进度条生长（y-motion scroll-reveal 的进度条部分）：
 * 只动合成层的 scale，终态尺寸由 style 决定，所以布局不会抖。
 * - axis="y" 从底边向上长（柱状图），axis="x" 从左向右长（进度条）；
 * - 按 index 错开 40ms（最多 6 档），整组不会拖过 0.6 秒；
 * - 带 playKey 时同一次运行内每根只长第一次，减弱动态时直接显示终态。
 */
import { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { curves, useMotionReduced } from '@/ui/motion';
import { hasPlayed, markPlayed } from '@/ui/motion/playOnce';
import { duration, enter } from '@/ui/tokens';

export interface GrowthBarProps {
  axis?: 'x' | 'y';
  index?: number;
  delayMs?: number;
  playKey?: string;
  style?: StyleProp<ViewStyle>;
}

export function GrowthBar({ axis = 'y', index = 0, delayMs = 0, playKey, style }: GrowthBarProps) {
  const reduced = useMotionReduced();
  const key = playKey === undefined ? undefined : `${playKey}:${index}`;
  const skip = reduced || hasPlayed(key);
  const progress = useSharedValue(skip ? 1 : 0);

  useEffect(() => {
    if (skip) {
      markPlayed(key);
      return;
    }
    markPlayed(key);
    progress.value = withDelay(
      delayMs + Math.min(index, enter.maxItems) * enter.stagger,
      withTiming(1, { duration: duration.slow, easing: curves.standard }),
    );
    // 只在挂载时播放一次，后续尺寸变化直接落到终态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animated = useAnimatedStyle(() => ({
    transform: [axis === 'y' ? { scaleY: progress.value } : { scaleX: progress.value }],
    transformOrigin: axis === 'y' ? 'bottom' : 'left',
  }));

  return <Animated.View style={[style, animated]} />;
}
