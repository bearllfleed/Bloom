/**
 * 「日芽」品牌暖日双叶嫩芽小标：
 * - 柔和暖柿橙晨光圆日（「日」）+ 苔绿水粉双叶嫩芽（「芽」），左叶轻展、右叶上扬微呈「✓」之势；
 * - 专用于顶栏品牌标志，与桌面 B2 暖猫顶芽图标同源；打卡达标与完美日继续由 PoppyMark 承载「种下日芽 → 达标开花」。
 */
import { memo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

export interface SproutMarkProps {
  size?: number;
  sunColor?: string;
  leafColor?: string;
  leafHighlight?: string;
}

export const SproutMark = memo(function SproutMark({
  size = 26,
  sunColor = '#F3B473',
  leafColor = '#56734E',
  leafHighlight = '#7FA16C',
}: SproutMarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      {/* 柔和暖日圆晕 */}
      <Circle cx={14} cy={14.5} r={10.5} fill={sunColor} fillOpacity={0.52} />
      {/* 嫩芽茎干 */}
      <Path
        d="M14 23.2 C13.8 18.8, 14 15.2, 14.2 12.6"
        stroke={leafColor}
        strokeWidth={2.2}
        strokeLinecap="round"
        fill="none"
      />
      {/* 左侧小叶 */}
      <Path
        d="M13.9 13.6 C9.6 13.4, 6.2 10.6, 5.4 7.2 C9.2 6.8, 12.8 9.0, 14.1 12.6 Z"
        fill={leafHighlight}
        stroke={leafColor}
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
      {/* 右侧主叶（略高舒展，微成对勾势） */}
      <Path
        d="M14.1 12.8 C15.2 8.2, 19.2 5.4, 23.4 5.2 C22.6 9.8, 19.0 13.0, 14.4 13.4 Z"
        fill={leafColor}
        stroke={leafColor}
        strokeWidth={1.1}
        strokeLinejoin="round"
      />
    </Svg>
  );
});
