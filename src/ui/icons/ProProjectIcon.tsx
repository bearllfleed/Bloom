import Svg, { Path, Circle, G } from 'react-native-svg';
import type { SpecialIcon } from '@/domain/membership/appearance';

export function ProProjectIcon({
  id,
  size,
  mono,
  outline,
}: {
  id: SpecialIcon;
  size: number;
  mono: boolean;
  outline?: string;
}) {
  const ink = outline && outline !== '#FFFFFF' ? '#463846' : '#503A38';
  const fill = (color: string) => (mono ? '#BAB8B3' : color);
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Circle
        cx={32}
        cy={32}
        r={29}
        stroke={outline ?? '#EBDAC0'}
        strokeWidth={3}
        fill={fill(id === 'pro/orbit' ? '#373659' : '#FFF2D6')}
      />
      <G stroke={ink} strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round">
        {id === 'pro/sprout' ? (
          <>
            <Path d="M31 39 Q35 27 22 21 M32 31 Q34 23 44 17" fill="none" />
            <Path d="M30 28 Q13 31 12 15 Q29 12 30 28Z" fill={fill('#95CA92')} />
            <Path d="M33 26 Q32 10 51 11 Q50 27 33 26Z" fill={fill('#4B9970')} />
            <Path d="M18 36 L46 36 L41 52 Q33 56 23 52Z" fill={fill('#E78259')} />
            <Path d="M16 34 Q32 32 48 34 L47 40 L17 40Z" fill={fill('#FFBA84')} />
            <Path d="M29 46 Q32 50 35 46" fill="none" />
          </>
        ) : id === 'pro/sunrise' ? (
          <>
            <Path d="M32 10 V15 M15 17 L19 21 M49 17 L45 21 M11 29 H16 M53 29 H48" fill="none" />
            <Circle cx={32} cy={32} r={12} fill={fill('#FFB449')} />
            <Path d="M9 34 Q20 28 31 34 T55 34 Q49 54 32 55 Q14 54 9 34Z" fill={fill('#7EC9C7')} />
            <Path d="M16 40 Q21 37 29 41 T48 41 M25 47 Q31 50 37 47" stroke="#FFF8DF" fill="none" />
          </>
        ) : id === 'pro/orbit' ? (
          <>
            <Circle cx={32} cy={32} r={15} fill={fill('#F5AE94')} />
            <Path d="M18 33 Q27 35 42 22 M23 43 Q36 41 46 31" stroke={fill('#CB736F')} fill="none" />
            <Path d="M17 32 C-9 58 65 27 53 22 Q50 21 45 23" stroke={fill('#FFE098')} strokeWidth={4} fill="none" />
            <Path d="M17 12 V20 M13 16 H21 M47 41 V49 M43 45 H51" stroke="#FFEEBC" />
          </>
        ) : (
          <>
            <Path d="M43 29 C59 23 57 45 42 44Z" fill={fill('#E58C69')} />
            <Path d="M13 25 Q11 53 29 53 Q46 54 46 25Z" fill={fill('#F19A70')} />
            <Path d="M13 25 C13 17 46 17 46 25 C46 32 13 32 13 25Z" fill={fill('#98654C')} />
            <Path d="M29 46 Q16 37 24 34 Q27 33 29 36 Q34 30 37 36 Q39 40 29 46Z" fill="#FFF6DC" stroke="none" />
            <Path d="M24 17 Q21 15 24 11 M33 17 Q36 14 33 10" fill="none" />
          </>
        )}
      </G>
    </Svg>
  );
}
