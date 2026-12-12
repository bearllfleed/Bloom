/**
 * 日历日期格（设计规范第 8 节）：上方日期数字，下方花朵标记。
 * 状态：普通 / 今天（描边）/ 选中（莓果底）/ 非本月（淡色）/ 未来（不显示标记）。
 */
import { memo, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { SharedValue } from 'react-native-reanimated';

import type { FlowerMark as FlowerMarkKind } from '@/domain/stats';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius } from '@/ui/tokens';

import { AppText } from './AppText';
import { BloomingFlower } from './BloomingFlower';
import { FlowerMark } from './FlowerMark';

export interface DayCellProps {
  markRef?: Ref<ComponentRef<typeof View>>;
  day: number;
  mark: FlowerMarkKind;
  isToday?: boolean;
  isSelected?: boolean;
  externalSelection?: boolean;
  isOutsideMonth?: boolean;
  isFuture?: boolean;
  /** 盛开花瓣颜色（项目详情传项目色） */
  flowerColor?: string;
  /** 传入时这一格画会生长的花（完美日庆祝），growth 0 到 1；不传画静态花 */
  bloomGrowth?: SharedValue<number> | null;
  onPress?: () => void;
  accessibilityLabel: string;
}

export const DAY_CELL_WIDTH = 44;
export const DAY_CELL_HEIGHT = 52;

export const DayCell = memo(function DayCell({
  markRef,
  day,
  mark,
  isToday = false,
  isSelected = false,
  externalSelection = false,
  isOutsideMonth = false,
  isFuture = false,
  flowerColor,
  bloomGrowth = null,
  onPress,
  accessibilityLabel,
}: DayCellProps) {
  const { colors } = useTheme();
  const numberColor = isSelected
    ? colors.onPrimary
    : isOutsideMonth
      ? colors.hairline
      : isToday
        ? colors.link
        : isFuture
          ? colors.textMuted
          : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={[
        styles.cell,
        isSelected && !externalSelection && { backgroundColor: colors.accent },
        isToday && !isSelected && { borderWidth: 1.5, borderColor: colors.accent },
      ]}
    >
      <AppText variant="numberM" color={numberColor} style={styles.number}>
        {day}
      </AppText>
      <View ref={markRef} collapsable={!markRef} style={styles.mark}>
        {bloomGrowth && !isFuture ? (
          <BloomingFlower
            size={14}
            petal={isSelected ? colors.onPrimary : (flowerColor ?? colors.accent)}
            growth={bloomGrowth}
          />
        ) : (
          <FlowerMark mark={isFuture ? 'none' : mark} size={14} color={isSelected ? colors.onPrimary : flowerColor} />
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  cell: {
    width: DAY_CELL_WIDTH,
    height: DAY_CELL_HEIGHT,
    borderRadius: radius.small,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  number: { fontSize: 17, lineHeight: 22 },
  mark: { height: 14 },
});
