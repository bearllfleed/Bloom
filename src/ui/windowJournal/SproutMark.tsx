import { memo } from 'react';
import Svg, { Path } from 'react-native-svg';

import { sproutPaths } from '@/ui/icons/generated/sproutPaths';

export interface SproutMarkProps {
  size?: number;
  color?: string;
}

/** 「日芽」猫芽剪影，去掉桌面图标的安全区，跟随旁边的字标取色。 */
export const SproutMark = memo(function SproutMark({ size = 26, color = '#40513B' }: SproutMarkProps) {
  return (
    <Svg width={size} height={size} viewBox="135 80 754 754">
      {sproutPaths.map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
    </Svg>
  );
});
