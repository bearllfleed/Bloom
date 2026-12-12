/**
 * 动画完成标记（日历格全天完成庆祝用）：growth 从 0 到 1，驱动圆环光晕与对勾圆徽弹入。
 * 保持 BloomingFlower 导出名以兼容 DayCell。
 */
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { centerProgress, clamp01 } from '@/ui/motion/bloom';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

function isLightHex(hex: string): boolean {
  const h = hex.replace('#', '');
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 190;
}

export interface BloomingFlowerProps {
  size: number;
  petal: string;
  growth: SharedValue<number>;
}

export function BloomingFlower({ size, petal, growth }: BloomingFlowerProps) {
  const checkColor = isLightHex(petal) ? '#2F6F5E' : '#FFFFFF';
  const badgeProps = useAnimatedProps(() => {
    const p = clamp01(growth.value * 1.45);
    return { r: 9.5 * p };
  });
  const checkProps = useAnimatedProps(() => {
    const p = centerProgress(growth.value);
    return { opacity: p };
  });
  const haloProps = useAnimatedProps(() => {
    const g = clamp01(growth.value);
    return {
      r: 8 + g * 3.5,
      opacity: g > 0 && g < 1 ? (1 - g) * 0.45 : 0,
    };
  });

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <AnimatedCircle animatedProps={haloProps} cx={12} cy={12} fill="none" stroke={petal} strokeWidth={1.6} />
      <AnimatedCircle animatedProps={badgeProps} cx={12} cy={12} fill={petal} />
      <AnimatedPath
        animatedProps={checkProps}
        d="M8.2 12.2l2.6 2.6 5-5.2"
        fill="none"
        stroke={checkColor}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
