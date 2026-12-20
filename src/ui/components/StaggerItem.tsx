/**
 * 网格/列表错落入场（y-motion stagger-grid，apple 物理手感）：
 * - 仅前 maxAnimated（默认 8）项淡入上移并微缩放到位，其余项直接呈现终态，避免长列表滚动卡顿；
 * - 首次进入通过 playKey 登记只播一次（切 tab 回访不重播）；
 * - 外部切换筛选时递增 wave，仅重新为前 maxAnimated 项播放一次错落入场；
 * - 减弱动态时直接呈现终态，不播放入场动画。
 */
import { useEffect, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { curves, useMotionReduced } from '@/ui/motion';
import { hasPlayed, markPlayed } from '@/ui/motion/playOnce';
import { duration, enter } from '@/ui/tokens';

export const DEFAULT_STAGGER_LIMIT = 8;

export interface StaggerItemProps {
  index: number;
  /** 仅前 N 项播放错落入场，其余直接终态 */
  maxAnimated?: number;
  /** 相邻项之间的延迟间隔（ms） */
  staggerMs?: number;
  /** 上移距离（pt） */
  distance?: number;
  /** 筛选切换波次：每次递增触发前 maxAnimated 项重新错落入场 */
  wave?: number;
  /** 首次入场「只播一次」键（仅对 wave === 0 生效） */
  playKey?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export function StaggerItem({
  index,
  maxAnimated = DEFAULT_STAGGER_LIMIT,
  staggerMs = enter.stagger,
  distance = 12,
  wave = 0,
  playKey,
  style,
  children,
}: StaggerItemProps) {
  const reduced = useMotionReduced();
  const itemKey = playKey === undefined ? undefined : `${playKey}:${index}`;
  const eligible = index >= 0 && index < maxAnimated;
  const skipInitial = reduced || !eligible || (wave === 0 && hasPlayed(itemKey));
  const progress = useSharedValue(skipInitial ? 1 : 0);
  const lastWaveRef = useRef<number | null>(null);

  useEffect(() => {
    const isInitial = lastWaveRef.current === null;
    const waveChanged = !isInitial && lastWaveRef.current !== wave;
    lastWaveRef.current = wave;

    if (reduced || !eligible) {
      if (isInitial) markPlayed(itemKey);
      progress.value = 1;
      return;
    }

    if (isInitial) {
      if (skipInitial) {
        markPlayed(itemKey);
        progress.value = 1;
        return;
      }
      markPlayed(itemKey);
    } else if (!waveChanged) {
      return;
    }

    const timingConfig = curves?.expand
      ? { duration: duration.expand, easing: curves.expand }
      : { duration: duration.expand };
    progress.value = 0;
    progress.value = withDelay(index * staggerMs, withTiming(1, timingConfig));
  }, [eligible, index, itemKey, progress, reduced, skipInitial, staggerMs, wave]);

  const animated = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      opacity: p,
      transform: [{ translateY: (1 - p) * distance }, { scale: 0.97 + p * 0.03 }],
    };
  });

  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
