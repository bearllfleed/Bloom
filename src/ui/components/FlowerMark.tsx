/**
 * 三态进度标记（小圆点 → 进行中圆环 → 已完成实心圆勾）。
 * 保持 FlowerMark / FlowerGlyph / BudGlyph 导出名以兼容现有日历、统计与设置页调用。
 */
import Svg, { Circle, G, Path } from 'react-native-svg';

import type { FlowerMark as FlowerMarkKind } from '@/domain/stats';
import { useTheme } from '@/ui/theme/ThemeProvider';

export const INK = '#1A1D1C';
export const LEMON = '#DBB556';
export const PETAL_CENTERS = [
  [12, 6.4],
  [17.33, 10.27],
  [15.29, 16.53],
  [8.71, 16.53],
  [6.67, 10.27],
] as const;

interface GlyphProps {
  size: number;
  petal: string;
  center?: string;
  outlined?: boolean;
}

function isLightHex(hex: string): boolean {
  const h = hex.replace('#', '');
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 190;
}

/** 已完成徽标：实心圆 + 清晰对勾 */
export function FlowerGlyph({ size, petal, center, outlined = false }: GlyphProps) {
  const checkColor = center ?? (isLightHex(petal) ? '#2F6F5E' : '#FFFFFF');
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G>
        <Circle
          cx={12}
          cy={12}
          r={9.5}
          fill={petal}
          stroke={outlined ? 'rgba(26,29,28,0.12)' : 'none'}
          strokeWidth={1.2}
        />
        <Path
          d="M8.2 12.2l2.6 2.6 5-5.2"
          fill="none"
          stroke={checkColor}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>
    </Svg>
  );
}

/** 进行中标记：空心圆环 + 中心圆点 */
export function BudGlyph({ size, petal = '#2F6F5E' }: { size: number; petal?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={7.5} fill="none" stroke={petal} strokeWidth={2.2} />
      <Circle cx={12} cy={12} r={2.8} fill={petal} />
    </Svg>
  );
}

export interface FlowerMarkProps {
  mark: FlowerMarkKind;
  size?: number;
  /** 完成态颜色；默认主题强调色，项目详情里传项目颜色 */
  color?: string;
}

export function FlowerMark({ mark, size = 14, color }: FlowerMarkProps) {
  const { colors } = useTheme();
  if (mark === 'none') return <Svg width={size} height={size} />;
  if (mark === 'dot') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Circle cx={12} cy={12} r={3.6} fill={colors.missedDot} />
      </Svg>
    );
  }
  if (mark === 'bud') return <BudGlyph size={size} petal={color ?? colors.accent} />;
  return <FlowerGlyph size={size} petal={color ?? colors.accent} />;
}
