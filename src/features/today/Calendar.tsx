/**
 * 今日页日历（第 1 期 1-2"日历"）：
 * - 月视图左右滑动切月（M06），范围为最早项目开始月到 12 个月后；
 * - 周视图只保留选中日期所在的一行，左右滑动切周；
 * - "回到今天"胶囊在选中日期不是今天、或显示的不是本月时出现。
 */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
} from 'react';
import { FlatList, PixelRatio, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  addDays,
  addMonths,
  diffDays,
  eachDay,
  endOfMonth,
  endOfWeek,
  formatMonthDayWeekday,
  formatYearMonth,
  isoWeekNumber,
  startOfMonth,
  startOfWeek,
  weekdayChar,
  weekdayOf,
} from '@/domain/date';
import type { LocalDate, WeekStart } from '@/domain/types';
import { todayCopy } from '@/copy/today';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { haptics } from '@/platform/haptics';
import { getDayMarks } from '@/services/queries';
import type { CalendarMode } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { DAY_CELL_HEIGHT, DAY_CELL_WIDTH, DayCell } from '@/ui/components/DayCell';
import { Icon } from '@/ui/icons/Icon';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { useCelebration } from './celebration';
import { foldProgress, foldTarget } from './fold';

const ROW_GAP = 4;
const ROW_HEIGHT = DAY_CELL_HEIGHT + ROW_GAP;
/** 月视图最多 6 行；折叠动画里的滑动层按这个高度铺满，由外层视口裁切 */
const MAX_ROWS = 6;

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

/** 花从花苞长到盛开的时长；growth 用线性推进，分段缓动已经在 bloom.ts 的曲线里 */
const BLOOM_MS = 650;

/** 完美日时这一格的标记弹一下；仅在 popDate 命中时由 WeekRows 按需挂载，避免 42 格各挂 2 个 SharedValue */
function PoppingCell({
  date,
  children,
}: {
  date: LocalDate;
  children: (growth: SharedValue<number> | null) => React.ReactNode;
}) {
  const popToken = useCelebration((s) => s.popToken);
  const popDate = useCelebration((s) => s.popDate);
  const scale = useSharedValue(1);
  const growth = useSharedValue(1);
  const [blooming, setBlooming] = useState(false);
  const reduced = useMotionReduced();
  const seen = useRef(-1);
  useEffect(() => {
    if (popToken === 0 || popToken === seen.current) return;
    seen.current = popToken;
    if (popDate !== date || reduced) return;
    growth.value = 0;
    setBlooming(true);
    growth.value = withTiming(1, { duration: BLOOM_MS, easing: Easing.linear }, (finished) => {
      if (finished) scheduleOnRN(setBlooming, false);
    });
    scale.value = withSequence(withTiming(1.25, { duration: 180 }), withSpring(1, springs.bouncy));
  }, [date, growth, popDate, popToken, reduced, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={style}>{children(blooming ? growth : null)}</Animated.View>;
}

interface RowsProps {
  width: number;
  todayMarkRef?: Ref<ComponentRef<typeof View>>;
  month: LocalDate | null;
  weekStartDate?: LocalDate;
  weekStart: WeekStart;
  selected: LocalDate;
  today: LocalDate;
  onSelect: (date: LocalDate) => void;
}

const WeekRows = memo(function WeekRows({
  width,
  month,
  weekStartDate,
  weekStart,
  selected,
  today,
  onSelect,
  todayMarkRef,
}: RowsProps) {
  const rows = useMemo(
    () => (month !== null ? weeksOfMonth(month, weekStart) : [eachDay(weekStartDate!, addDays(weekStartDate!, 6))]),
    [month, weekStart, weekStartDate],
  );
  const from = rows[0][0];
  const to = rows[rows.length - 1][6];
  const marks = useLiveQuery(() => getDayMarks(from, to), [from, to], ['projects', 'checkins', 'clock']);
  const cells = useMemo(
    () =>
      rows.map((week) =>
        week.map((date) => ({
          date,
          label: formatMonthDayWeekday(date),
          press: () => onSelect(date),
        })),
      ),
    [rows, onSelect],
  );
  const popDate = useCelebration((s) => s.popDate);
  const monthEnd = month !== null ? endOfMonth(month) : null;
  const selectedIndex = selected >= from && selected <= to ? diffDays(from, selected) : -1;

  return (
    <View style={styles.rows}>
      {selectedIndex >= 0 ? <Selection index={selectedIndex} width={width} /> : null}
      {cells.map((week) => (
        <View key={week[0].date} style={styles.week}>
          {week.map(({ date, label, press }) => {
            const outside = month !== null && (date < month || date > monthEnd!);
            const renderCell = (bloomGrowth: SharedValue<number> | null) => (
              <DayCell
                markRef={date === today && !outside ? todayMarkRef : undefined}
                day={Number(date.slice(8))}
                mark={marks.get(date) ?? 'none'}
                isToday={date === today}
                isSelected={date === selected}
                externalSelection
                isOutsideMonth={outside}
                isFuture={date > today}
                bloomGrowth={bloomGrowth}
                onPress={press}
                accessibilityLabel={label}
              />
            );
            return popDate === date && marks.get(date) === 'bloom' ? (
              <PoppingCell key={date} date={date}>
                {renderCell}
              </PoppingCell>
            ) : (
              <View key={date}>{renderCell(null)}</View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

function Selection({ index, width }: { index: number; width: number }) {
  const reduced = useMotionReduced();
  const { colors, surfaces } = useTheme();
  const left = (index % 7) * Math.max(DAY_CELL_WIDTH, (width - DAY_CELL_WIDTH) / 6);
  const top = Math.floor(index / 7) * ROW_HEIGHT;
  const horizontal = useSharedValue(left);
  const vertical = useSharedValue(top);
  useLayoutEffect(() => {
    horizontal.value = reduced ? left : withTiming(left, timing.date);
    vertical.value = reduced ? top : withTiming(top, timing.date);
  }, [horizontal, left, reduced, top, vertical]);
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: horizontal.value }, { translateY: vertical.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.selection,
        { backgroundColor: colors.accent, backgroundImage: surfaces.highlight, boxShadow: surfaces.action },
        slide,
      ]}
    />
  );
}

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
  const { width: screenWidth } = useWindowDimensions();
  // 翻页宽度对齐到物理像素，否则安卓分页吸附会差一页
  const width = PixelRatio.roundToNearestPixel(screenWidth - inset.page * 2);
  const reduced = useMotionReduced();

  const months = useMemo(() => monthsBetween(bounds.min, bounds.max), [bounds.min, bounds.max]);
  const weeks = useMemo(() => weeksBetween(bounds.min, bounds.max, weekStart), [bounds.min, bounds.max, weekStart]);
  const [shownMonth, setShownMonth] = useState(startOfMonth(selected));
  /** 实际挂载的列表：折叠动画期间月列表要留着，动画结束后才换成周列表 */
  const [listMode, setListMode] = useState<CalendarMode>(mode);
  /** 0 = 月视图，1 = 周视图；高度收缩和选中行上移都由它驱动 */
  const progress = useSharedValue(mode === 'week' ? 1 : 0);
  const monthList = useRef<FlatList<LocalDate>>(null);
  const weekList = useRef<FlatList<LocalDate>>(null);

  const monthIndex = Math.max(0, months.indexOf(startOfMonth(selected)));
  const weekIndex = Math.max(0, weeks.indexOf(startOfWeek(selected, weekStart)));
  const previousWeek = useRef(weekIndex);
  /** 只有手指拖动结束才算"切周"；程序滚动（首次定位、回到今天）也会触发滚动结束事件 */
  const userDragging = useRef(false);
  const monthDragging = useRef(false);
  const mountedJump = useRef(jumpToken);
  const mountedRange = useRef(`${months.length}|${weeks.length}`);

  // 回到今天、跨天时滚动到选中日期；首次渲染由 initialScrollIndex 定位
  useEffect(() => {
    if (mountedJump.current === jumpToken) return;
    mountedJump.current = jumpToken;
    setShownMonth(startOfMonth(selected));
    monthDragging.current = false;
    userDragging.current = false;
    monthList.current?.scrollToIndex({
      index: monthIndex,
      animated: !reduced && Math.abs(months.indexOf(shownMonth) - monthIndex) <= 1,
    });
    weekList.current?.scrollToIndex({
      index: weekIndex,
      animated: !reduced && Math.abs(previousWeek.current - weekIndex) <= 1,
    });
    // 只响应跳转信号
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToken]);

  useEffect(() => {
    previousWeek.current = weekIndex;
  }, [weekIndex]);

  // 新增了更早开始的项目时可滑动范围向前扩展，重新对准选中日期所在的月/周
  useEffect(() => {
    const range = `${months.length}|${weeks.length}`;
    if (mountedRange.current === range) return;
    mountedRange.current = range;
    monthList.current?.scrollToIndex({ index: monthIndex, animated: false });
    weekList.current?.scrollToIndex({ index: weekIndex, animated: false });
    // 只在范围变化时对齐
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months.length, weeks.length]);

  // 换成另一种列表后列表重新挂载，按精确偏移再对齐一次
  useEffect(() => {
    const timer = setTimeout(() => {
      if (listMode === 'month') monthList.current?.scrollToOffset({ offset: monthIndex * width, animated: false });
      else weekList.current?.scrollToOffset({ offset: weekIndex * width, animated: false });
    }, 0);
    return () => clearTimeout(timer);
    // 只在列表切换和宽度变化时对齐
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listMode, width]);

  // 周视图里选中日期变化时，月份标题跟着走
  useEffect(() => {
    if (mode === 'week') setShownMonth(startOfMonth(selected));
  }, [mode, selected]);

  const rows = useMemo(() => weeksOfMonth(shownMonth, weekStart), [shownMonth, weekStart]);
  const rowCount = rows.length;
  const selectedRowIndex = Math.max(
    0,
    rows.findIndex((row) => row.includes(selected)),
  );

  // 月视图完整高度（随月份行数变化）和选中行所在行号；折叠时选中行要滑到视口顶部
  const fullHeight = useSharedValue(rowCount * ROW_HEIGHT);
  const selectedRow = useSharedValue(selectedRowIndex);
  useEffect(() => {
    fullHeight.value = reduced ? rowCount * ROW_HEIGHT : withTiming(rowCount * ROW_HEIGHT, timing.segment);
  }, [fullHeight, reduced, rowCount]);
  useLayoutEffect(() => {
    selectedRow.value = selectedRowIndex;
  }, [selectedRow, selectedRowIndex]);

  // 收起动画结束的回调是异步派发到 JS 线程的：用户在动画刚结束时又点了展开，迟到的回调会把月列表换回周列表。
  // 所以回调到达时按最新的 mode 判断，已经不是周视图就忽略
  const modeRef = useRef(mode);
  const dragging = useRef(false);
  const finishFold = useRef(() => {
    if (!dragging.current && modeRef.current === 'week') setListMode('week');
  }).current;

  // 月 <-> 周：一次连续的折叠。收起时先播完动画再换成周列表；展开时先挂月列表再播动画
  const snap = useCallback(
    (next: CalendarMode) => {
      modeRef.current = next;
      if (reduced) {
        setListMode(next);
        progress.value = next === 'week' ? 1 : 0;
        return;
      }
      if (next === 'month') {
        setListMode('month');
        progress.value = withTiming(0, timing.segment);
        return;
      }
      progress.value = withTiming(1, timing.segment, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(finishFold);
      });
    },
    [progress, reduced, finishFold],
  );

  useLayoutEffect(() => {
    if (!dragging.current) snap(mode);
  }, [mode, snap]);

  const heightStyle = useAnimatedStyle(() => ({
    height: fullHeight.value + (ROW_HEIGHT - fullHeight.value) * progress.value,
  }));
  const slideStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -selectedRow.value * ROW_HEIGHT * progress.value }],
  }));

  const onMonthViewable = useRef(({ viewableItems }: { viewableItems: { item: LocalDate }[] }) => {
    const first = viewableItems[0]?.item;
    if (first) setShownMonth(first);
  }).current;

  const onWeekSettled = (index: number) => {
    if (!userDragging.current) {
      // 程序滚动停在了别的周：拉回选中日期所在的周
      if (index !== weekIndex) weekList.current?.scrollToIndex({ index: weekIndex, animated: false });
      return;
    }
    userDragging.current = false;
    const weekStartDate = weeks[index];
    if (!weekStartDate) return;
    const weekday = weekdayOf(selected);
    const offset = (weekday - weekdayOf(weekStartDate) + 7) % 7;
    const next = addDays(weekStartDate, offset);
    if (next !== selected) {
      haptics.selection();
      onSelect(next < bounds.min ? bounds.min : next > bounds.max ? bounds.max : next);
    }
  };

  const toggle = () => {
    haptics.selection();
    onModeChange(mode === 'month' ? 'week' : 'month');
  };

  const startProgress = useSharedValue(0);
  const beginDrag = () => {
    dragging.current = true;
    onDragStart?.();
    if (!reduced) setListMode('month');
  };
  const endDrag = (next: CalendarMode) => {
    dragging.current = false;
    if (next === mode) snap(next);
    else {
      haptics.selection();
      onModeChange(next);
    }
  };
  const handlePan = usePanGesture({
    activeOffsetY: [-5, 5],
    failOffsetX: [-18, 18],
    onActivate: () => {
      'worklet';
      cancelAnimation(progress);
      startProgress.value = progress.value;
      scheduleOnRN(beginDrag);
    },
    onUpdate: (event) => {
      'worklet';
      if (!reduced)
        progress.value = foldProgress(startProgress.value, event.translationY, fullHeight.value - ROW_HEIGHT);
    },
    onDeactivate: (event) => {
      'worklet';
      const distance = fullHeight.value - ROW_HEIGHT;
      const position = foldProgress(startProgress.value, event.translationY, distance);
      const target = foldTarget(position, event.velocityY, distance);
      scheduleOnRN(endDrag, event.canceled ? mode : target ? 'week' : 'month');
    },
  });

  const showBackToToday = selected !== today || shownMonth !== startOfMonth(today);
  const title =
    mode === 'week' ? `${formatYearMonth(selected)} 第${isoWeekNumber(selected)}周` : formatYearMonth(shownMonth);
  const headerDays = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6];

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <AppText variant="title3">{title}</AppText>
        <View style={styles.headActions}>
          {showBackToToday ? (
            <Animated.View entering={FadeIn.duration(160)}>
              <Pressable
                accessibilityRole="button"
                onPress={onBackToToday}
                style={[styles.pill, { backgroundColor: colors.accentSoft }]}
                hitSlop={6}
              >
                <AppText variant="caption" tone="link">
                  {todayCopy.backToToday}
                </AppText>
              </Pressable>
            </Animated.View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={mode === 'month' ? todayCopy.monthView : todayCopy.weekView}
            onPress={toggle}
            hitSlop={8}
            style={[styles.toggle, { backgroundColor: colors.card }]}
          >
            <Icon name="view-toggle" size={20} />
          </Pressable>
        </View>
      </View>
      <View style={styles.week}>
        {headerDays.map((d) => (
          <AppText key={d} variant="micro" tone="muted" style={styles.headCell}>
            {weekdayChar(d)}
          </AppText>
        ))}
      </View>

      <Animated.View style={[styles.viewport, heightStyle]}>
        {listMode === 'month' ? (
          <Animated.View style={[styles.slide, slideStyle]}>
            <FlatList
              key="month"
              ref={monthList}
              data={months}
              horizontal
              pagingEnabled
              bounces
              style={{ width }}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(m) => m}
              initialScrollIndex={monthIndex}
              getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
              onScrollBeginDrag={() => {
                onDragStart?.();
                monthDragging.current = true;
              }}
              onMomentumScrollEnd={(e) => {
                const index = Math.round(e.nativeEvent.contentOffset.x / width);
                if (!monthDragging.current && index !== monthIndex) {
                  monthList.current?.scrollToIndex({ index: monthIndex, animated: false });
                }
                monthDragging.current = false;
              }}
              onViewableItemsChanged={onMonthViewable}
              viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
              windowSize={3}
              maxToRenderPerBatch={2}
              initialNumToRender={1}
              renderItem={({ item }) => (
                <View style={{ width }}>
                  <WeekRows
                    width={width}
                    todayMarkRef={todayMarkRef}
                    month={item}
                    weekStart={weekStart}
                    selected={selected}
                    today={today}
                    onSelect={onSelect}
                  />
                </View>
              )}
            />
          </Animated.View>
        ) : (
          <View style={styles.slide}>
            <FlatList
              key="week"
              ref={weekList}
              data={weeks}
              horizontal
              pagingEnabled
              style={{ width }}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(w) => w}
              initialScrollIndex={weekIndex}
              getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
              onScrollBeginDrag={() => {
                onDragStart?.();
                userDragging.current = true;
              }}
              onMomentumScrollEnd={(e) => onWeekSettled(Math.round(e.nativeEvent.contentOffset.x / width))}
              windowSize={3}
              maxToRenderPerBatch={2}
              initialNumToRender={1}
              renderItem={({ item }) => (
                <View style={{ width }}>
                  <WeekRows
                    width={width}
                    todayMarkRef={todayMarkRef}
                    month={null}
                    weekStartDate={item}
                    weekStart={weekStart}
                    selected={selected}
                    today={today}
                    onSelect={onSelect}
                  />
                </View>
              )}
            />
          </View>
        )}
      </Animated.View>

      <GestureDetector gesture={handlePan}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={mode === 'month' ? todayCopy.monthView : todayCopy.weekView}
          onPress={toggle}
          style={styles.handleArea}
        >
          <View style={[styles.handle, { backgroundColor: colors.hairline }]} />
        </Pressable>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  selection: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: DAY_CELL_WIDTH,
    height: DAY_CELL_HEIGHT,
    borderRadius: radius.small,
  },
  root: { paddingHorizontal: inset.page, gap: space.xs },
  head: { height: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pill: { height: 28, paddingHorizontal: 12, borderRadius: 14, justifyContent: 'center' },
  toggle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  headCell: { width: 44, textAlign: 'center' },
  viewport: { overflow: 'hidden' },
  slide: { height: ROW_HEIGHT * MAX_ROWS },
  rows: { gap: ROW_GAP },
  handleArea: { height: 30, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 36, height: 5, borderRadius: 2.5 },
});
