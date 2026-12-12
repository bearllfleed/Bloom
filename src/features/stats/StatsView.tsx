/**
 * 统计页：总览、月、年。没有记录时请人先去打卡。
 */
import { useRouter } from 'expo-router';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Rect } from 'react-native-svg';

import { addMonths, formatMonthDay, formatYearMonth, parseLocalDate, startOfMonth, weekdayChar } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { statsCopy } from '@/copy/phase2';
import { moodCopy } from '@/copy/phase3';
import { useCommitPerfTrace } from '@/features/common/useCommitPerfTrace';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { readMoodPath } from '@/features/mood/links';
import { TodayCard } from '@/features/today/TodayCard';
import { haptics } from '@/platform/haptics';
import { getDayView } from '@/services/queries';
import { moodService } from '@/services/moodService';
import {
  daysInYearSoFar,
  getStatsMonth,
  getStatsOverview,
  getStatsYear,
  statsBounds,
  type HeatCell,
  type WeekPoint,
} from '@/services/statsQuery';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { EmptyState } from '@/ui/components/EmptyState';
import { FlowerMark } from '@/ui/components/FlowerMark';
import { projectColorOf } from '@/ui/components/ProjectBadge';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StatTile } from '@/ui/components/StatTile';
import { StickerCard } from '@/ui/components/StickerCard';
import { ProjectIcon } from '@/ui/icons/ProjectIcon';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, heatColors, inset, radius, space, tabHeaderHeight } from '@/ui/tokens';

type Tab = 'overview' | 'month' | 'year';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function percent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

function openDay(date: LocalDate) {
  overlay.openSheet((close) => <DayList date={date} onClose={close} />);
}

function DayList({ date, onClose }: { date: LocalDate; onClose: () => void }) {
  const router = useRouter();
  const { colors } = useTheme();
  const view = useLiveQuery(() => getDayView(date), [date], ['projects', 'checkins', 'clock']);
  const mood = useLiveQuery(() => moodService.getForDate(date), [date], ['moods']);
  const projectSummary = mood?.projects.map((project) => project.projectNameSnapshot).join(' · ');
  return (
    <View style={styles.dayList}>
      <AppText variant="title3">{formatMonthDay(date)}</AppText>
      {mood ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={moodCopy.dayRead}
          onPress={() => {
            onClose();
            router.push(readMoodPath(mood.id));
          }}
          style={[styles.dayMoodRow, { backgroundColor: colors.background }]}
        >
          {mood.face ? (
            <MoodFaceIcon face={mood.face} size={20} />
          ) : (
            <Icon name="cloud" size={16} color={colors.textMuted} />
          )}
          <AppText variant="callout" numberOfLines={1} style={styles.dayMoodText}>
            {mood.text || projectSummary || (mood.face ? moodCopy.faces[mood.face] : moodCopy.dayRead)}
          </AppText>
          <Icon name="chevron-right" size={16} color={colors.textMuted} />
        </Pressable>
      ) : null}
      {view.items.map((item) => (
        <TodayCard key={item.project.id} item={item} date={date} today={view.today} />
      ))}
      {view.items.length === 0 ? (
        <AppText variant="callout" tone="muted">
          这天没有安排
        </AppText>
      ) : null}
    </View>
  );
}

export function StatsView() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('overview');
  const [mounted, setMounted] = useState<Record<Tab, boolean>>({ overview: true, month: false, year: false });
  const weekStart = usePrefs((s) => s.weekStart);
  const bounds = useLiveQuery(statsBounds, [weekStart], ['projects', 'checkins', 'clock']);
  const startStatsTrace = useCommitPerfTrace('interaction.stats', tab);

  const handleTabChange = useCallback(
    (next: Tab) => {
      startStatsTrace();
      setMounted((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
      setTab(next);
    },
    [startStatsTrace],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <AppText variant="title1" accessibilityRole="header">
          {statsCopy.title}
        </AppText>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/history')}>
          <AppText variant="callout" tone="link">
            {statsCopy.records}
          </AppText>
        </Pressable>
      </View>
      {!bounds.hasRecords ? (
        <EmptyState
          message={statsCopy.empty}
          mood="expectant"
          pose="seed"
          actionLabel={statsCopy.emptyAction}
          onAction={() => router.push('/')}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <SegmentedControl
            options={[
              { value: 'overview', label: statsCopy.overview },
              { value: 'month', label: statsCopy.month },
              { value: 'year', label: statsCopy.year },
            ]}
            value={tab}
            onChange={handleTabChange}
          />
          {mounted.overview ? (
            <View style={tab === 'overview' ? undefined : styles.hidden}>
              <Overview />
            </View>
          ) : null}
          {mounted.month ? (
            <View style={tab === 'month' ? undefined : styles.hidden}>
              <MonthPanel min={bounds.min} max={bounds.max} today={bounds.today} />
            </View>
          ) : null}
          {mounted.year ? (
            <View style={tab === 'year' ? undefined : styles.hidden}>
              <YearPanel today={bounds.today} min={bounds.min} />
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function WeekChart({ weeks }: { weeks: WeekPoint[] }) {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const width = useRef(0);
  const [picked, setPicked] = useState<string | null>(null);
  const lastScrub = useRef<string | null>(null);
  const current = weeks.find((point) => point.start === picked) ?? weeks[weeks.length - 1];
  const maxWeek = Math.max(1, ...weeks.map((point) => point.count));
  const select = (point: WeekPoint) => {
    if (point.start === current.start) return;
    setPicked(point.start);
    haptics.selection();
  };
  const scrub = (position: number) => {
    if (width.current <= 0) return;
    const index = Math.floor((position / width.current) * weeks.length);
    const point = weeks[Math.max(0, Math.min(index, weeks.length - 1))];
    if (lastScrub.current === point.start) return;
    lastScrub.current = point.start;
    select(point);
  };
  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-8, 8],
    failOffsetY: [-10, 10],
    onActivate: (event) => scrub(event.x),
    onUpdate: (event) => scrub(event.x),
    onDeactivate: () => {
      lastScrub.current = null;
    },
  });
  return (
    <StickerCard>
      <View style={styles.switcher}>
        <AppText variant="title3">{statsCopy.weeks}</AppText>
        <Animated.View key={current.start} entering={reduced ? undefined : FadeIn.duration(duration.fast)}>
          <AppText variant="callout" tone="link">
            {statsCopy.weekPoint(current.week, current.count)}
          </AppText>
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <View
          style={styles.weekBars}
          onLayout={(event) => {
            width.current = event.nativeEvent.layout.width;
          }}
        >
          {weeks.map((point) => {
            const selected = point.start === current.start;
            return (
              <Pressable
                key={point.start}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={statsCopy.weekPoint(point.week, point.count)}
                style={styles.barCol}
                onPress={() => select(point)}
              >
                <Animated.View
                  style={[
                    styles.bar,
                    {
                      height: point.count ? 8 + (point.count / maxWeek) * 72 : 5,
                      width: point.count ? (selected ? 13 : 9) : 5,
                      backgroundColor: selected ? colors.accent : point.count ? colors.chartBar : colors.cardEdge,
                      transitionProperty: ['width', 'backgroundColor'],
                      transitionDuration: reduced ? 0 : duration.fast,
                    },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
      <View style={styles.switcher}>
        <AppText variant="caption" tone="muted">
          {formatMonthDay(weeks[0].start)}
        </AppText>
        <AppText variant="caption" tone="muted">
          本周
        </AppText>
      </View>
    </StickerCard>
  );
}

const Overview = memo(function Overview() {
  const { colors } = useTheme();
  const weekStart = usePrefs((s) => s.weekStart);
  const data = useLiveQuery(getStatsOverview, [weekStart], ['projects', 'checkins', 'clock']);
  const { year } = parseLocalDate(data.today);
  const place = daysInYearSoFar(data.today);
  const showHeat = data.heat.filter((row) => row.some((cell) => cell?.planned)).length >= 3;

  return (
    <View style={styles.stack}>
      <StickerCard>
        <View style={styles.tiles}>
          <StatTile label={statsCopy.active} value={data.active} unit={statsCopy.unitCount} size="M" />
          <StatTile label={statsCopy.recordDays} value={data.recordDays} unit={statsCopy.unitDay} size="M" />
          <StatTile label={statsCopy.total} value={data.total} unit={statsCopy.unitTimes} size="M" />
          <StatTile label={statsCopy.best} value={data.best} unit={statsCopy.unitDay} size="M" />
        </View>
      </StickerCard>
      <AppText variant="caption" tone="secondary">
        {year} · 第 {place.week} 周 · 第 {place.day} 天 · 还剩 {place.left} 天
      </AppText>
      <WeekChart weeks={data.weeks} />
      {showHeat ? (
        <StickerCard>
          <AppText variant="title3">{statsCopy.garden}</AppText>
          <YearHeat rows={data.heat} />
        </StickerCard>
      ) : null}
      <StickerCard>
        <AppText variant="title3">{statsCopy.habit}</AppText>
        {data.habit ? (
          <>
            <AppText variant="callout">{statsCopy.busiestDay(WEEKDAYS[data.habit.peakWeekday - 1])}</AppText>
            <View style={styles.bars}>
              {data.habit.weekdayCounts.map((count, index) => {
                const max = Math.max(1, ...data.habit!.weekdayCounts);
                const peak = index + 1 === data.habit!.peakWeekday;
                return (
                  <View key={WEEKDAYS[index]} style={styles.barCol}>
                    <View
                      style={[
                        styles.habitBar,
                        {
                          height: 8 + (count / max) * 56,
                          backgroundColor: peak ? colors.accent : count ? colors.chartBar : colors.cardEdge,
                        },
                      ]}
                    />
                    <AppText variant="micro" tone="muted">
                      {WEEKDAYS[index]}
                    </AppText>
                  </View>
                );
              })}
            </View>
            <AppText variant="callout" tone="secondary">
              最常在{data.habit.peakHourLabel}打卡
            </AppText>
          </>
        ) : (
          <AppText variant="callout" tone="muted">
            {statsCopy.habitEmpty}
          </AppText>
        )}
      </StickerCard>
    </View>
  );
});

const HEAT_GAP_X = 1;
const HEAT_GAP_Y = 2;

/** 单张 SVG 绘制全年 12×31 热力图，并用点击坐标反算对应日期（将 365+ 原生节点降为 1 个 SVG） */
const YearHeat = memo(function YearHeat({ rows }: { rows: (HeatCell | null)[][] }) {
  const { scheme, colors: themeColors } = useTheme();
  const [gridWidth, setGridWidth] = useState(0);
  const [selection, setSelection] = useState<{ month: number; day: number } | null>(null);
  const selected = selection && rows[selection.month]?.[selection.day];
  const cell = Math.max(1, (gridWidth - 30 * HEAT_GAP_X) / 31);
  const stepX = cell + HEAT_GAP_X;
  const stepY = Math.max(14, cell + HEAT_GAP_Y);
  const gridHeight = 12 * stepY;
  const palette = heatColors[scheme];
  const grid = useMemo(
    () =>
      rows.map((row, month) => {
        const y = month * stepY + (stepY - cell) / 2;
        return (
          <G key={month}>
            {row.map((item, day) => {
              if (!item || item.level === null) return null;
              const x = day * stepX;
              return (
                <G key={item.date}>
                  <Rect x={x} y={y} width={cell} height={cell} rx={2} fill={palette[item.level]} />
                  {item.perfect ? (
                    <Circle
                      cx={x + cell / 2}
                      cy={y + cell / 2}
                      r={Math.max(1.6, cell * 0.22)}
                      fill={themeColors.onPrimary}
                    />
                  ) : null}
                </G>
              );
            })}
          </G>
        );
      }),
    [rows, cell, stepY, stepX, palette, themeColors.onPrimary],
  );
  const pick = (positionX: number, positionY: number) => {
    const month = Math.floor(positionY / stepY);
    const day = Math.floor(positionX / stepX);
    const item = rows[month]?.[day];
    if (item?.planned && selected !== item) setSelection({ month, day });
  };
  const pan = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: 280,
    onActivate: (event) => pick(event.x, event.y),
    onUpdate: (event) => pick(event.x, event.y),
  });

  return (
    <>
      <View style={styles.heatWrap}>
        <View style={styles.monthLabels}>
          {rows.map((_, month) => (
            <View key={month} style={[styles.monthLabelBox, { height: stepY }]}>
              <AppText variant="micro" tone="muted" style={styles.monthLabel}>
                {month + 1}月
              </AppText>
            </View>
          ))}
        </View>
        <GestureDetector gesture={pan}>
          <Pressable
            style={styles.heatGrid}
            onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}
            onPress={({ nativeEvent }) => pick(nativeEvent.locationX, nativeEvent.locationY)}
          >
            {gridWidth > 0 && (
              <Svg pointerEvents="none" width={gridWidth} height={gridHeight}>
                {grid}
              </Svg>
            )}
            {selection && selected?.planned ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: selection.day * stepX - 1,
                  top: selection.month * stepY + (stepY - cell) / 2 - 1,
                  width: cell + 2,
                  height: cell + 2,
                  borderWidth: 1.5,
                  borderColor: themeColors.text,
                  borderRadius: 3,
                }}
              />
            ) : null}
          </Pressable>
        </GestureDetector>
      </View>
      <View style={styles.heatFooter}>
        <AppText variant="caption" tone={selected ? 'link' : 'secondary'}>
          {selected
            ? statsCopy.heatCaption(formatMonthDay(selected.date), selected.completed, selected.planned)
            : '长按滑动查看日期'}
        </AppText>
        <View style={styles.legend}>
          <AppText variant="micro" tone="muted">
            少
          </AppText>
          {[0, 1, 2, 3, 4].map((level) => (
            <LegendDot key={level} level={level} />
          ))}
          <AppText variant="micro" tone="muted">
            多
          </AppText>
        </View>
      </View>
    </>
  );
});

function LegendDot({ level }: { level: number }) {
  const { scheme } = useTheme();
  return <View style={[styles.legendDot, { backgroundColor: heatColors[scheme][level] }]} />;
}

const MonthPanel = memo(function MonthPanel({ min, max, today }: { min: LocalDate; max: LocalDate; today: LocalDate }) {
  const [month, setMonth] = useState(startOfMonth(today));
  const weekStart = usePrefs((s) => s.weekStart);
  const { stats, cells } = useLiveQuery(
    () => getStatsMonth(month),
    [month, weekStart],
    ['projects', 'checkins', 'clock'],
  );
  const canPrev = month > min;
  const canNext = month < max;
  const delta =
    stats.rate !== null && stats.previousRate !== null
      ? Math.round(stats.rate * 100) - Math.round(stats.previousRate * 100)
      : null;
  const header = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6];

  return (
    <View style={styles.stack}>
      <View style={styles.switcher}>
        <Arrow enabled={canPrev} name="chevron-left" label="上个月" onPress={() => setMonth(addMonths(month, -1))} />
        <AppText variant="title3">{formatYearMonth(month)}</AppText>
        <Arrow enabled={canNext} name="chevron-right" label="下个月" onPress={() => setMonth(addMonths(month, 1))} />
      </View>
      <StickerCard>
        <View style={styles.weekHead}>
          {header.map((day) => (
            <AppText key={day} variant="micro" tone="muted" style={styles.weekCell}>
              {weekdayChar(day)}
            </AppText>
          ))}
        </View>
        <View style={styles.weekHead}>
          {cells.map((cell) => (
            <Pressable
              key={cell.date}
              disabled={!cell.inMonth}
              onPress={() => openDay(cell.date)}
              style={styles.monthCell}
            >
              <AppText variant="micro" tone={cell.inMonth ? (cell.isToday ? 'link' : 'primary') : 'muted'}>
                {cell.inMonth ? Number(cell.date.slice(8)) : ''}
              </AppText>
              {cell.inMonth && cell.overview && cell.overview.planned > 0 && !cell.isFuture ? (
                cell.overview.isPerfect ? (
                  <FlowerMark mark="bloom" size={12} />
                ) : (
                  <AppText variant="micro" tone="muted">
                    {cell.overview.completed}/{cell.overview.planned}
                  </AppText>
                )
              ) : (
                <View style={styles.markSpace} />
              )}
            </Pressable>
          ))}
        </View>
      </StickerCard>
      <StickerCard>
        <View style={styles.tiles}>
          <StatTile label={statsCopy.monthCheckins} value={stats.checkinDays} unit={statsCopy.unitDay} size="M" />
          <StatTile label={statsCopy.perfect} value={stats.perfectDays} unit={statsCopy.unitDay} size="M" />
          <View style={styles.rateTile}>
            <AppText variant="caption" tone="secondary">
              {statsCopy.rate}
            </AppText>
            <AppText variant="numberM">{percent(stats.rate)}</AppText>
            {delta !== null && delta !== 0 ? (
              <AppText variant="micro" tone={delta > 0 ? 'success' : 'warning'}>
                {statsCopy.vsLast(delta)}
              </AppText>
            ) : null}
          </View>
        </View>
      </StickerCard>
      <Ranking items={stats.ranking} />
      {stats.streak || stats.busiest ? (
        <StickerCard>
          <AppText variant="title3">{statsCopy.highlight}</AppText>
          {stats.streak ? (
            <AppText variant="callout">
              最长连续 {stats.streak.length} 天 · {stats.streak.name}（{formatMonthDay(stats.streak.from)}–
              {formatMonthDay(stats.streak.to)}）
            </AppText>
          ) : null}
          {stats.busiest ? (
            <AppText variant="callout" tone="secondary">
              最勤快的一天 · {formatMonthDay(stats.busiest.date)}，完成 {stats.busiest.count} 次
            </AppText>
          ) : null}
        </StickerCard>
      ) : null}
    </View>
  );
});

const YearPanel = memo(function YearPanel({ today, min }: { today: LocalDate; min: LocalDate }) {
  const [year, setYear] = useState(parseLocalDate(today).year);
  const weekStart = usePrefs((s) => s.weekStart);
  const { stats, heat } = useLiveQuery(
    () => getStatsYear(year),
    [year, weekStart],
    ['projects', 'checkins', 'achievements', 'clock'],
  );
  const minYear = parseLocalDate(min).year;
  const maxYear = parseLocalDate(today).year;
  const maxDays = Math.max(1, ...stats.months.map((item) => item.days));
  const { colors } = useTheme();

  return (
    <View style={styles.stack}>
      <View style={styles.switcher}>
        <Arrow enabled={year > minYear} name="chevron-left" label="上一年" onPress={() => setYear(year - 1)} />
        <AppText variant="title3">{year}</AppText>
        <Arrow enabled={year < maxYear} name="chevron-right" label="下一年" onPress={() => setYear(year + 1)} />
      </View>
      <StickerCard>
        <View style={styles.bars}>
          {stats.months.map((item) => (
            <View key={item.month} style={styles.barCol}>
              <View
                style={[
                  styles.yearBar,
                  { height: 8 + (item.days / maxDays) * 80 },
                  item.month === parseLocalDate(today).month && year === maxYear
                    ? { backgroundColor: colors.primary }
                    : { backgroundColor: item.days ? colors.chartBar : colors.cardEdge },
                ]}
              />
              <AppText variant="micro" tone="muted">
                {item.month}
              </AppText>
            </View>
          ))}
        </View>
      </StickerCard>
      <StickerCard>
        <View style={styles.tiles}>
          <StatTile label={statsCopy.recordDays} value={stats.recordDays} unit={statsCopy.unitDay} size="M" />
          <StatTile label={statsCopy.total} value={stats.total} unit={statsCopy.unitTimes} size="M" />
          <StatTile label={statsCopy.perfect} value={stats.perfect} unit={statsCopy.unitDay} size="M" />
          <StatTile label={statsCopy.graduated} value={stats.graduated} unit={statsCopy.unitCount} size="M" />
        </View>
      </StickerCard>
      <StickerCard>
        <StatTile label="获得徽章" value={stats.achievements} unit="枚" size="M" />
      </StickerCard>
      <Ranking items={stats.ranking} />
      <StickerCard>
        <AppText variant="title3">{year} 年度热力</AppText>
        <YearHeat key={year} rows={heat} />
      </StickerCard>
    </View>
  );
});

function Ranking({ items }: { items: { id: string; name: string; iconId: string; colorId: string; rate: number }[] }) {
  const { colors } = useTheme();
  if (items.length === 0) return null;
  return (
    <StickerCard>
      <AppText variant="title3">{statsCopy.ranking}</AppText>
      {items.map((item) => {
        const color = projectColorOf(item.colorId);
        return (
          <View key={item.id} style={styles.rank}>
            <ProjectIcon id={item.iconId} size={28} sticker />
            <View style={styles.rankBody}>
              <AppText variant="callout" numberOfLines={1}>
                {item.name}
              </AppText>
              <View style={[styles.track, { backgroundColor: colors.weak }]}>
                <View
                  style={[styles.fill, { width: `${Math.round(item.rate * 100)}%`, backgroundColor: color.deep }]}
                />
              </View>
            </View>
            <AppText variant="callout">{percent(item.rate)}</AppText>
          </View>
        );
      })}
    </StickerCard>
  );
}

function Arrow({
  enabled,
  name,
  label,
  onPress,
}: {
  enabled: boolean;
  name: 'chevron-left' | 'chevron-right';
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!enabled}
      onPress={onPress}
      style={{ opacity: enabled ? 1 : 0.3 }}
    >
      <Icon name={name} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    paddingHorizontal: inset.page,
    minHeight: tabHeaderHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  content: { paddingHorizontal: inset.page, gap: space.lg, paddingBottom: space.giant },
  stack: { gap: space.lg },
  tiles: { flexDirection: 'row', gap: space.sm },
  hidden: { display: 'none' },
  heatWrap: { flexDirection: 'row', alignItems: 'flex-start', marginTop: space.sm },
  heatGrid: { flex: 1 },
  heatFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.sm,
    justifyContent: 'space-between',
  },
  monthLabels: { width: 28 },
  monthLabelBox: { justifyContent: 'center' },
  monthLabel: { width: 28, fontSize: 10, lineHeight: 12 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  legendDot: { width: 8, height: 8, borderRadius: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 100, marginTop: space.sm },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  weekBars: { flexDirection: 'row', height: 100, paddingBottom: space.sm },
  bar: { borderRadius: 7 },
  habitBar: { width: 8, borderRadius: 4 },
  yearBar: { width: 10, borderRadius: 4 },
  switcher: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekHead: { flexDirection: 'row', flexWrap: 'wrap' },
  weekCell: { width: `${100 / 7}%`, textAlign: 'center' },
  monthCell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4, gap: 2 },
  markSpace: { height: 12 },
  rateTile: { flex: 1, gap: 2 },
  rank: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm },
  rankBody: { flex: 1, gap: 4 },
  track: { height: 6, borderRadius: radius.small, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.small },
  dayList: { gap: space.sm, paddingBottom: space.md },
  dayMoodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.small,
  },
  dayMoodText: { flex: 1 },
});
