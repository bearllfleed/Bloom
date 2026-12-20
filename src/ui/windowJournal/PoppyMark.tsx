/**
 * 窗边日记标志性六瓣橙花图形（#D96127 花瓣 + #FFDE82 花心）：
 * 用于顶部「日芽」字标、今日项目达标开花动效、窗台全勤小花与搭子送花。
 */
import { memo } from 'react';
import Svg, { Circle, Ellipse, G } from 'react-native-svg';

export interface PoppyMarkProps {
  size?: number;
  color?: string;
  centerColor?: string;
  rotation?: number;
}

const ANGLES = [0, 60, 120, 180, 240, 300] as const;

export const PoppyMark = memo(function PoppyMark({
  size = 24,
  color = '#D96127',
  centerColor = '#FFDE82',
  rotation = 0,
}: PoppyMarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G transform={`rotate(${rotation} 12 12)`}>
        {ANGLES.map((deg) => (
          <Ellipse key={deg} cx={12} cy={6.6} rx={3.65} ry={5.7} fill={color} transform={`rotate(${deg} 12 12)`} />
        ))}
        <Circle cx={12} cy={12} r={3.1} fill={centerColor} />
      </G>
    </Svg>
  );
});
