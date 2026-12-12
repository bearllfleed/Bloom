import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { enter } from '@/ui/tokens';

import { timing, useMotionReduced } from './index';

interface ContentTransitionProps {
  value: string | number | null;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function ContentTransition({ value, children, style }: ContentTransitionProps) {
  const reduced = useMotionReduced();
  const previous = useRef(value);
  const progress = useSharedValue(1);

  useLayoutEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    progress.value = 0;
    progress.value = withTiming(1, reduced ? timing.reduced : timing.base);
  }, [progress, reduced, value]);

  const animated = useAnimatedStyle(() => ({
    opacity: 0.65 + 0.35 * progress.value,
    transform: [{ translateY: reduced ? 0 : (1 - progress.value) * enter.distance }],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
