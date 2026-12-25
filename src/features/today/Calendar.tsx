/**
 * 今日页七日条与可扩展月历（docs/window-journal/daily.jpg & interaction.md 1.1 / 3.2）：
 * - 默认呈现极简七日条：七列等宽，选中日深绿实心圆，有记录的过去日下方点一颗暖橙点，未来淡色；
 * - 支持左右滑动切周，也保留月视图偏好与切换入口；
 * - 选日时触发一次选中触感，无音效。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type Ref } from 'react';
import { FlatList, PixelRatio, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import {
  addDays,
  addMonths,
  eachDay,
  endOfMonth,
  endOfWeek,
  formatMonthDayWeekday,
  formatYearMonth,
  startOfMonth,
  startOfWeek,
  weekdayChar,
  weekdayOf,
} from '@/domain/date';
import type { LocalDate, WeekStart } from '@/domain/types';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { getDayMarks } from '@/services/queries';
import type { CalendarMode } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

function weeksOfMonth(month: LocalDate, weekStart: WeekStart): LocalDate[][] {
  const days = eachDay(startOfWeek(month, weekStart), endOfWeek(endOfMonth(month), weekStart));
  const rows: LocalDate[][] = [];
  for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
  return rows;
}

function monthsBetween(min: LocalDate, max: LocalDate): LocalDate[] {
  const result: LocalDate[] = [];
  for (let m = startOfMonth(min); m <= max; m = addMonths(m, 1)) result.push(m);
  return result;
}

function weeksBetween(min: LocalDate, max: LocalDate, weekStart: WeekStart): LocalDate[] {
  const result: LocalDate[] = [];
  for (let w = startOfWeek(min, weekStart); w <= max; w = addDays(w, 7)) result.push(w);
  return result;
}

const WeekStripPage = memo(function WeekStripPage({
  weekStartDate,
  selected,
  today,
  onSelect,
  todayMarkRef,
}: {
  weekStartDate: LocalDate;
  selected: LocalDate;
  today: LocalDate;
  onSelect: (date: LocalDate) => void;
  todayMarkRef?: Ref<ComponentRef<typeof View>>;
}) {
  const { colors } = useTheme();
  const days = useMemo(() => eachDay(weekStartDate, addDays(weekStartDate, 6)), [weekStartDate]);
  const marks = useLiveQuery(() => getDayMarks(days[0]!, days[6]!), [days], ['projects', 'checkins', 'clock']);

  return (
    <View style={styles.weekRow}>
      {days.map((date) => {
        const isSelected = date === selected;
        const isToday = date === today;
        const isFuture = date > today;
        const mark = marks.get(date) ?? 'none';
        const hasDot = !isFuture && (mark === 'bloom' || mark === 'bud');
        return (
          <Pressable
            key={date}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={formatMonthDayWeekday(date)}
            onPress={() => {
              if (date !== selected) feedback.select();
              onSelect(date);
            }}
            style={[styles.dayCol, isFuture && !isSelected && styles.futureCol]}
          >
            <AppText
              variant="micro"
              color={isSelected ? colors.primary : colors.textSecondary}
              style={isSelected ? styles.selectedWeekday : undefined}
            >
              {weekdayChar(weekdayOf(date))}
            </AppText>
            <View
              ref={isToday ? todayMarkRef : undefined}
              collapsable={!isToday}
              style={[
                styles.numCircle,
                isSelected && { backgroundColor: colors.primary },
                isToday && !isSelected && { borderWidth: 1.5, borderColor: colors.primary },
              ]}
            >
              <AppText
                variant="numberS"
                color={isSelected ? colors.onPrimary : isToday ? colors.primary : colors.text}
                style={styles.dayNum}
              >
                {Number(date.slice(8))}
              </AppText>
            </View>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor: mark === 'bloom' ? colors.recordDot : colors.primary,
                  opacity: hasDot ? 1 : 0,
                },
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
});

const MonthGridPage = memo(function MonthGridPage({
  month,
  weekStart,
  selected,
  today,
  onSelect,
}: {
  month: LocalDate;
  weekStart: WeekStart;
  selected: LocalDate;
  today: LocalDate;
  onSelect: (date: LocalDate) => void;
}) {
  const { colors } = useTheme();
  const rows = useMemo(() => weeksOfMonth(month, weekStart), [month, weekStart]);
  const from = rows[0]![0]!;
  const to = rows[rows.length - 1]![6]!;
  const monthEnd = endOfMonth(month);
  const marks = useLiveQuery(() => getDayMarks(from, to), [from, to], ['projects', 'checkins', 'clock']);

  return (
    <View style={styles.monthGrid}>
      {rows.map((week) => (
        <View key={week[0]} style={styles.weekRow}>
          {week.map((date) => {
            const outside = date < month || date > monthEnd;
            const isSelected = date === selected;
            const isToday = date === today;
            const isFuture = date > today;
            const mark = marks.get(date) ?? 'none';
            const hasDot = !outside && !isFuture && (mark === 'bloom' || mark === 'bud');
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={formatMonthDayWeekday(date)}
                onPress={() => {
                  if (date !== selected) feedback.select();
                  onSelect(date);
                }}
                style={[styles.monthCell, (outside || (isFuture && !isSelected)) && styles.futureCol]}
              >
                <View
                  style={[
                    styles.numCircle,
                    isSelected && { backgroundColor: colors.primary },
                    isToday && !isSelected && { borderWidth: 1.5, borderColor: colors.primary },
                  ]}
                >
                  <AppText
                    variant="numberS"
                    color={
                      isSelected
                        ? colors.onPrimary
                        : outside
                          ? colors.textMuted
                          : isToday
                            ? colors.primary
                            : colors.text
                    }
                    style={styles.dayNum}
                  >
                    {Number(date.slice(8))}
                  </AppText>
                </View>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: mark === 'bloom' ? colors.recordDot : colors.primary,
                      opacity: hasDot ? 1 : 0,
                    },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

export interface CalendarProps {
  todayMarkRef?: Ref<ComponentRef<typeof View>>;
  onDragStart?: () => void;
  selected: LocalDate;
  today: LocalDate;
  bounds: { min: LocalDate; max: LocalDate };
  mode: CalendarMode;
  weekStart: WeekStart;
  jumpToken: number;
  onSelect: (date: LocalDate) => void;
  onModeChange: (mode: CalendarMode) => void;
  onBackToToday: () => void;
}

const MONTH_VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 60 };
const dateKeyExtractor = (date: LocalDate) => date;

export const Calendar = memo(function Calendar({
  todayMarkRef,
  onDragStart,
  selected,
  today,
  bounds,
  mode,
  weekStart,
  jumpToken,
  onSelect,
  onModeChange,
  onBackToToday,
}: CalendarProps) {
  const { colors } = useTheme();
  const { t } = useT('today');
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const sidePad = screenWidth < 360 ? inset.compactPage : inset.page;
  const pageWidth = PixelRatio.roundToNearestPixel(screenWidth - sidePad * 2);
  const reduced = useMotionReduced();

  const months = useMemo(() => monthsBetween(bounds.min, bounds.max), [bounds.min, bounds.max]);
  const weeks = useMemo(() => weeksBetween(bounds.min, bounds.max, weekStart), [bounds.min, bounds.max, weekStart]);
  const [shownMonth, setShownMonth] = useState(startOfMonth(selected));

  const monthIndex = Math.max(0, months.indexOf(startOfMonth(selected)));
  const weekIndex = Math.max(0, weeks.indexOf(startOfWeek(selected, weekStart)));
  const weekList = useRef<FlatList<LocalDate>>(null);
  const monthList = useRef<FlatList<LocalDate>>(null);
  const userDragging = useRef(false);
  const mountedJump = useRef(jumpToken);

  useEffect(() => {
    if (mountedJump.current === jumpToken) return;
    mountedJump.current = jumpToken;
    setShownMonth(startOfMonth(selected));
    userDragging.current = false;
    weekList.current?.scrollToIndex({ index: weekIndex, animated: !reduced });
    monthList.current?.scrollToIndex({ index: monthIndex, animated: !reduced });
  }, [jumpToken, monthIndex, reduced, selected, weekIndex]);

  useEffect(() => {
    if (mode === 'week') setShownMonth(startOfMonth(selected));
  }, [mode, selected]);

  const onWeekSettled = useCallback(
    (index: number) => {
      if (!userDragging.current) return;
      userDragging.current = false;
      const weekStartDate = weeks[index];
      if (!weekStartDate) return;
      const weekday = weekdayOf(selected);
      const offset = (weekday - weekdayOf(weekStartDate) + 7) % 7;
      const next = addDays(weekStartDate, offset);
      const clamped = next < bounds.min ? bounds.min : next > bounds.max ? bounds.max : next;
      if (clamped !== selected) {
        feedback.select();
        onSelect(clamped);
      }
    },
    [bounds.max, bounds.min, onSelect, selected, weeks],
  );

  const getPageLayout = useCallback(
    (_: ArrayLike<LocalDate> | null | undefined, index: number) => ({
      length: pageWidth,
      offset: pageWidth * index,
      index,
    }),
    [pageWidth],
  );

  const handleMonthViewable = useCallback(({ viewableItems }: { viewableItems: { item: LocalDate }[] }) => {
    const first = viewableItems[0]?.item;
    if (first) setShownMonth(first);
  }, []);

  const renderMonthItem = useCallback(
    ({ item }: { item: LocalDate }) => (
      <View style={{ width: pageWidth }}>
        <MonthGridPage month={item} weekStart={weekStart} selected={selected} today={today} onSelect={onSelect} />
      </View>
    ),
    [onSelect, pageWidth, selected, today, weekStart],
  );

  const renderWeekItem = useCallback(
    ({ item }: { item: LocalDate }) => (
      <View style={{ width: pageWidth }}>
        <WeekStripPage
          weekStartDate={item}
          selected={selected}
          today={today}
          onSelect={onSelect}
          todayMarkRef={todayMarkRef}
        />
      </View>
    ),
    [onSelect, pageWidth, selected, today, todayMarkRef],
  );

  // 极大字体窄屏降级：日期加前后一天按键（interaction.md 1.1）
  const ultraCompact = screenWidth < 340 && fontScale > 1.35;
  if (ultraCompact) {
    return (
      <View style={[styles.compactStrip, { paddingHorizontal: sidePad, borderBottomColor: colors.hairline }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('calendar.prevDay')}
          onPress={() => {
            const prev = addDays(selected, -1);
            if (prev >= bounds.min) {
              feedback.select();
              onSelect(prev);
            }
          }}
          style={styles.navBtn}
        >
          <AppText variant="title3">‹</AppText>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onBackToToday}>
          <AppText variant="callout" color={colors.primary}>
            {formatMonthDayWeekday(selected)}
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('calendar.nextDay')}
          onPress={() => {
            const next = addDays(selected, 1);
            if (next <= bounds.max) {
              feedback.select();
              onSelect(next);
            }
          }}
          style={styles.navBtn}
        >
          <AppText variant="title3">›</AppText>
        </Pressable>
      </View>
    );
  }

  const headerDays = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6];

  return (
    <View style={[styles.root, { paddingHorizontal: sidePad, borderBottomColor: colors.hairline }]}>
      {mode === 'month' ? (
        <>
          <View style={styles.monthBar}>
            <AppText variant="callout" color={colors.text} style={styles.monthTitle}>
              {formatYearMonth(shownMonth)}
            </AppText>
            <View style={styles.monthActions}>
              {selected !== today ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    feedback.select();
                    onBackToToday();
                  }}
                  style={[styles.todayChip, { backgroundColor: colors.accentSoft }]}
                >
                  <AppText variant="micro" color={colors.primary}>
                    {t('backToToday')}
                  </AppText>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('calendar.collapseA11y')}
                onPress={() => {
                  feedback.select();
                  onModeChange('week');
                }}
                hitSlop={8}
                style={styles.collapseBtn}
              >
                <AppText variant="micro" tone="secondary">
                  {t('calendar.collapse')}
                </AppText>
              </Pressable>
            </View>
          </View>
          <View style={styles.weekdayHeader}>
            {headerDays.map((d) => (
              <AppText key={d} variant="micro" tone="secondary" style={styles.weekdayCell}>
                {weekdayChar(d)}
              </AppText>
            ))}
          </View>
          <FlatList
            key="month"
            ref={monthList}
            data={months}
            horizontal
            pagingEnabled
            style={{ width: pageWidth }}
            showsHorizontalScrollIndicator={false}
            keyExtractor={dateKeyExtractor}
            initialScrollIndex={monthIndex}
            getItemLayout={getPageLayout}
            windowSize={3}
            maxToRenderPerBatch={2}
            initialNumToRender={1}
            onScrollBeginDrag={onDragStart}
            onViewableItemsChanged={handleMonthViewable}
            viewabilityConfig={MONTH_VIEWABILITY_CONFIG}
            renderItem={renderMonthItem}
          />
        </>
      ) : (
        <FlatList
          key="week"
          ref={weekList}
          data={weeks}
          horizontal
          pagingEnabled
          style={{ width: pageWidth }}
          showsHorizontalScrollIndicator={false}
          keyExtractor={dateKeyExtractor}
          initialScrollIndex={weekIndex}
          getItemLayout={getPageLayout}
          onScrollBeginDrag={() => {
            onDragStart?.();
            userDragging.current = true;
          }}
          onMomentumScrollEnd={(e) => onWeekSettled(Math.round(e.nativeEvent.contentOffset.x / pageWidth))}
          windowSize={3}
          maxToRenderPerBatch={2}
          initialNumToRender={1}
          renderItem={renderWeekItem}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 62,
  },
  futureCol: {
    opacity: 0.62,
  },
  selectedWeekday: {
    fontWeight: '700',
  },
  numCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNum: {
    fontSize: 16,
    fontWeight: '600',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.xs,
  },
  monthTitle: {
    fontWeight: '600',
  },
  monthActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  todayChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  collapseBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  weekdayHeader: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekdayCell: {
    flex: 1,
    textAlign: 'center',
  },
  monthGrid: {
    gap: 4,
  },
  monthCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 3,
  },
  compactStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  navBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
