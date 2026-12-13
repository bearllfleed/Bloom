/**
 * 搭子小窝宠物小头像（奶橘猫 / 垂耳犬），用于小窝标签、项目关联小头像与选择行。
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

import type { Pet } from '@/domain/dazi/nest';
import { useTheme } from '@/ui/theme/ThemeProvider';

export interface NestPetAvatarProps {
  pet: Pet;
  size?: number;
}

const INK = '#472E28';
const LINE = '#52362E';

export const NestPetAvatar = memo(function NestPetAvatar({ pet, size = 24 }: NestPetAvatarProps) {
  const { colors, scheme } = useTheme();
  const bg = pet === 'cat' ? (scheme === 'dark' ? '#3E2E1E' : '#FFF1D6') : scheme === 'dark' ? '#3A2A22' : '#F6E6D7';

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: bg,
          borderColor: colors.card,
        },
      ]}
    >
      <Svg width={Math.round(size * 0.84)} height={Math.round(size * 0.84)} viewBox="14 7 132 102">
        <G fill="#FFF8EB" stroke={LINE} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round">
          {pet === 'dog' ? (
            <>
              <Path d="M27 49Q29 15 80 16Q130 15 133 54L136 77C133 116 28 115 24 75Z" fill="#FFF5DD" />
              <Path d="M45 22C38 4 5 53 14 68Q26 86 38 52z" fill="#B96A3A" />
              <Path d="M115 22c7-18 40 31 31 46q-12 18-24-16z" fill="#B96A3A" />
              <Path d="M97 25q26 2 27 28t-24 22q-20-3-15-26z" fill="#DA9059" stroke="none" />
            </>
          ) : (
            <>
              <Path d="M26 53Q22 0 37 9L61 23Q80 18 99 23L123 9Q138 0 134 53C163 119 0 119 26 53Z" fill="#FFBE63" />
              <Path d="M33 41l1-22 17 10q-9 2-18 12" fill="#FB9482" stroke="none" />
              <Path d="M127 41l-1-22-17 10q9 2 18 12" fill="#FB9482" stroke="none" />
              <Path d="M24 66C46 75 55 63 69 48Q80 36 91 48C104 61 121 74 136 66C137 112 24 112 24 66" stroke="none" />
              <Path d="M67 24q4 18 6 0m5-2q3 23 6 0m5 2q3 17 6 0" fill="none" stroke="#DE872C" strokeWidth={3} />
            </>
          )}
          <Ellipse cx={56} cy={59} rx={5.5} ry={7} fill={INK} stroke="none" />
          <Ellipse cx={104} cy={59} rx={5.5} ry={7} fill={INK} stroke="none" />
          <Circle cx={54} cy={56} r={1.8} fill="#FFFFFF" stroke="none" />
          <Circle cx={102} cy={56} r={1.8} fill="#FFFFFF" stroke="none" />
          <Ellipse cx={45} cy={71} rx={9} ry={5} fill="#F7A496" stroke="none" />
          <Ellipse cx={115} cy={71} rx={9} ry={5} fill="#F7A496" stroke="none" />
          <Path d="M74 62q6-4 12 0l-6 6Z" strokeWidth={3} fill={pet === 'dog' ? LINE : '#EE8A7F'} />
          <Path d="M68 71q4 8 12-3 8 11 12 3" fill="none" />
        </G>
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    overflow: 'hidden',
  },
});
