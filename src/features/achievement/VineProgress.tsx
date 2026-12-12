/**
 * 收集进度条（已去花藤叶片）：干净的圆角进度轨道 + 里程碑节点。
 */
import { useEffect } from 'react';
import Animated, { useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Rect } from 'react-native-svg';

import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration } from '@/ui/tokens';

export interface VineProgressProps {
  ratio: number;
  width: number;
  height?: number;
}

const STEPS = [0.25, 0.5, 0.75, 1] as const;
const AnimatedRect = Animated.createAnimatedComponent(Rect);

export function VineProgress({ ratio, width, height = 20 }: VineProgressProps) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(1, ratio));
  const cy = height / 2;
  const pad = 6;
  const trackW = Math.max(20, width - pad * 2);
  const fillW = trackW * clamped;
  const reduced = useMotionReduced();
  const progress = useSharedValue(fillW);
  useEffect(() => {
    progress.value = reduced ? fillW : withTiming(fillW, { duration: duration.slow });
  }, [fillW, progress, reduced]);
  const fill = useAnimatedProps(() => ({ width: progress.value }));

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} accessibilityElementsHidden>
      <Rect x={pad} y={cy - 3} width={trackW} height={6} rx={3} fill={colors.weak} />
      <AnimatedRect x={pad} y={cy - 3} animatedProps={fill} height={6} rx={3} fill={colors.accent} />
      {STEPS.map((p) => {
        const cx = pad + trackW * p;
        const reached = clamped >= p - 0.001;
        return (
          <Circle
            key={p}
            cx={cx}
            cy={cy}
            r={p === 1 ? 4.5 : 3.5}
            fill={reached ? colors.accent : colors.card}
            stroke={reached ? colors.accent : colors.hairline}
            strokeWidth={1.8}
          />
        );
      })}
    </Svg>
  );
}
