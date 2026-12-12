/**
 * 收集进度条（已去花藤叶片）：干净的圆角进度轨道 + 里程碑节点。
 */
import Svg, { Circle, Rect } from 'react-native-svg';

import { useTheme } from '@/ui/theme/ThemeProvider';

export interface VineProgressProps {
  ratio: number;
  width: number;
  height?: number;
}

const STEPS = [0.25, 0.5, 0.75, 1] as const;

export function VineProgress({ ratio, width, height = 20 }: VineProgressProps) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(1, ratio));
  const cy = height / 2;
  const pad = 6;
  const trackW = Math.max(20, 240 - pad * 2);
  const fillW = trackW * clamped;

  return (
    <Svg width={width} height={height} viewBox={`0 0 240 ${height}`} accessibilityElementsHidden>
      <Rect x={pad} y={cy - 3} width={trackW} height={6} rx={3} fill={colors.weak} />
      {fillW > 0 ? <Rect x={pad} y={cy - 3} width={Math.max(6, fillW)} height={6} rx={3} fill={colors.accent} /> : null}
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
