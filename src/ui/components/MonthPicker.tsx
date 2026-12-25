/**
 * 小月历选择器：开始日期、截止日期等面板里选一天。
 * 超出可选范围的日期置灰，点击时回调 onDisabledPress 由调用方提示原因。
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  addMonths,
  eachDay,
  endOfMonth,
  endOfWeek,
  formatYearMonth,
  startOfMonth,
  startOfWeek,
  weekdayChar,
} from '@/domain/date';
import type { LocalDate, WeekStart } from '@/domain/types';
import { useT } from '@/i18n';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily } from '@/ui/tokens';

import { AppText } from './AppText';
import { useFormFontStyle } from './formFont';

export interface MonthPickerProps {
  value: LocalDate | null;
  today: LocalDate;
  min?: LocalDate;
  max?: LocalDate;
  weekStart: WeekStart;
  onChange: (date: LocalDate) => void;
  onDisabledPress?: (date: LocalDate) => void;
}

export function MonthPicker({ value, today, min, max, weekStart, onChange, onDisabledPress }: MonthPickerProps) {
  const { colors } = useTheme();
  const { t, locale } = useT('common');
  const formFont = useFormFontStyle();
  const [month, setMonth] = useState(startOfMonth(value ?? (min && min > today ? min : today)));
  const weeks = useMemo(() => {
    const days = eachDay(startOfWeek(month, weekStart), endOfWeek(endOfMonth(month), weekStart));
    const rows: LocalDate[][] = [];
    for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
    return rows;
  }, [month, weekStart]);
  const header = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6];
  const canPrev = !min || startOfMonth(min) < month;
  const canNext = !max || startOfMonth(max) > month;

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Pressable
          accessibilityLabel={t('calendar.prevMonth')}
          disabled={!canPrev}
          onPress={() => setMonth(addMonths(month, -1))}
          hitSlop={10}
          style={{ opacity: canPrev ? 1 : 0.3 }}
        >
          <Icon name="chevron-left" size={20} />
        </Pressable>
        <AppText style={[styles.month, formFont]}>{formatYearMonth(month, locale)}</AppText>
        <Pressable
          accessibilityLabel={t('calendar.nextMonth')}
          disabled={!canNext}
          onPress={() => setMonth(addMonths(month, 1))}
          hitSlop={10}
          style={{ opacity: canNext ? 1 : 0.3 }}
        >
          <Icon name="chevron-right" size={20} />
        </Pressable>
      </View>
      <View style={styles.week}>
        {header.map((d) => (
          <AppText key={d} variant="micro" tone="muted" style={styles.cellText}>
            {weekdayChar(d, locale)}
          </AppText>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]} style={styles.week}>
          {week.map((date) => {
            const inMonth = date >= month && date <= endOfMonth(month);
            const disabled = (min !== undefined && date < min) || (max !== undefined && date > max);
            const selected = date === value;
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled }}
                accessibilityLabel={date}
                onPress={() => (disabled ? onDisabledPress?.(date) : onChange(date))}
                style={styles.cell}
              >
                {selected ? (
                  <View style={[styles.circle, { borderColor: colors.primary, backgroundColor: colors.accentSoft }]} />
                ) : null}
                {date === today && !selected ? (
                  <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                ) : null}
                <AppText
                  style={[styles.number, formFont]}
                  color={selected ? colors.primary : disabled || !inMonth ? colors.textMuted : colors.text}
                >
                  {Number(date.slice(8))}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  cellText: { flex: 1, textAlign: 'center' },
  number: { fontFamily: fontFamily.form, fontSize: 15 },
  month: { fontFamily: fontFamily.form, fontSize: 18, lineHeight: 24 },
  circle: {
    position: 'absolute',
    width: 34,
    height: 31,
    borderWidth: 1.3,
    borderRadius: 17,
    transform: [{ rotate: '-10deg' }],
  },
  dot: { position: 'absolute', bottom: 1, width: 4, height: 4, borderRadius: 2 },
  cell: { flex: 1, height: 36, alignItems: 'center', justifyContent: 'center' },
});
