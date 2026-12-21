import Svg, { Path } from 'react-native-svg';

export function PencilLine({ color }: { color: string }) {
  return (
    <Svg pointerEvents="none" width="100%" height={8} viewBox="0 0 140 8" preserveAspectRatio="none">
      <Path fill={color} d="M1 6 Q42 1.1 85 2 L83 1.6 Q119 1.6 139 4 Q102 2.8 64 4 L66 4.4 Q31 4.6 4 7 L6 6Z" />
      <Path
        fill="none"
        stroke={color}
        opacity={0.6}
        strokeWidth={0.65}
        strokeDasharray="7 1 3 2"
        d="M3 5 Q70 -1 136 3 M8 7 Q68 2 124 4"
      />
    </Svg>
  );
}
