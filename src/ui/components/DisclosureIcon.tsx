/**
 * 展开指示图标：随开合状态平滑旋转（箭头翻 180°、加号转 45° 成叉），代替文字箭头 / 图标硬切换。
 * 减弱动态时直接切到终态。
 */
import { useEffect } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { timing, useMotionReduced } from '@/ui/motion';

export interface DisclosureIconProps {
  open: boolean;
  name?: UiIconName;
  /** 展开时旋转的角度 */
  degrees?: number;
  size?: number;
  color?: string;
}

export function DisclosureIcon({ open, name = 'chevron-down', degrees = 180, size = 16, color }: DisclosureIconProps) {
  const reduced = useMotionReduced();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = reduced ? (open ? 1 : 0) : withTiming(open ? 1 : 0, open ? timing.expand : timing.collapse);
  }, [open, reduced, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * degrees}deg` }] }));
  return (
    <Animated.View style={style}>
      <Icon name={name} size={size} color={color} />
    </Animated.View>
  );
}
