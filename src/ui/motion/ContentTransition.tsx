import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { timing, useMotionReduced } from './index';

interface ContentTransitionProps {
  value: string | number | null;
  variant?: 'tab' | 'date' | 'segment';
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function ContentTransition({ value, variant = 'segment', children, style }: ContentTransitionProps) {
  const reduced = useMotionReduced();
  const previous = useRef(value);
  const progress = useSharedValue(1);

  useLayoutEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    progress.value = reduced ? 1 : 0.82;
    if (!reduced) progress.value = withTiming(1, timing[variant]);
  }, [progress, reduced, value, variant]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
