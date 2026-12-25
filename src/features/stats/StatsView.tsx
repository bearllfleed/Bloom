/**
 * 回顾页（docs/window-journal/collection.jpg 左图 & interaction.md 6）：
 * - 顶栏：宋体「回顾」 + 右上「年度回顾 ›」；
 * - 三栏下划线切换：「本周」（支持切换本月/全年）、「心情」、「记录」；
 * - 本周概览：暖青灰汇总卡（本周 N 次达标 + 七根同尺度日柱，橙色标今天，未来显示 –，支持点按与横向拖选）+ 各项目达标天数列表。
 */
import { useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  addMonths,
  formatMonthDay,
  formatMonthDayWeekday,
  formatYearMonth,
  monthShortName,
  parseLocalDate,
  startOfMonth,
  weekdayChar,
  weekdayShortLabel,
} from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { statsCopy } from '@/copy/phase2';
import { historyCopy } from '@/copy/project';
import { useT } from '@/i18n';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { RecordDay, RecordFilters } from '@/features/history/RecordList';
import { MoodEntry } from '@/features/mood/MoodEntry';
import { readMoodPath, writeMoodPath } from '@/features/mood/links';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { moodService } from '@/services/moodService';
import { getHistoryMonth, getHistoryMonths, listProjects } from '@/services/queries';
import { getStatsCurrentWeek, getStatsMonth, getStatsYear, statsBounds, type HeatCell } from '@/services/statsQuery';
import { usePrefs } from '@/stores/prefsStore';
import { useTabNavigation } from '@/stores/tabNavigation';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CountUpText } from '@/ui/components/CountUpText';
import { GrowthBar } from '@/ui/components/GrowthBar';
import {
  COLLAPSIBLE_TABS_HEIGHT,
  COLLAPSIBLE_TITLE_EXPANDED,
  CollapsibleGlassHeader,
} from '@/ui/components/CollapsibleGlassHeader';
import { DotPaper } from '@/ui/components/DotPaper';
import { useUsingNativeTabBar } from '@/ui/components/tabBarMode';
import { FlowerMark } from '@/ui/components/FlowerMark';
import { HeatGrid } from '@/ui/components/HeatGrid';
import { StatTile } from '@/ui/components/StatTile';
import { StickerCard } from '@/ui/components/StickerCard';
import { closeActiveSwipeToDelete } from '@/ui/components/SwipeToDelete';
import { UnderlineTabs } from '@/ui/components/UnderlineTabs';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_CLEARANCE, inset, space } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { openDay } from './DayList';

type ReviewTab = 'week' | 'mood' | 'records';
type OverviewRange = 'week' | 'month' | 'year';

type StatsT = ReturnType<typeof useT>['t'];

function formatRangeLabel(start: LocalDate, end: LocalDate, t: StatsT): string {
  const s = parseLocalDate(start);
  const e = parseLocalDate(end);
  if (s.month === e.month) {
    return t('weekView.rangeSameMonth', {
      monthName: monthShortName(s.month),
      startDay: s.day,
      endDay: e.day,
    });
  }
  return t('weekView.rangeCrossMonth', {
    start: formatMonthDay(start),
    end: formatMonthDay(end),
  });
}

function percent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

export function StatsView() {
  const { t } = useT('stats');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { colors } = useTheme();
  const usingNativeTabBar = useUsingNativeTabBar();
  const reduced = useMotionReduced();
  const sidePad = width < 360 ? inset.compactPage : inset.page;

  const [tab, setTab] = useState<ReviewTab>('week');
  const [range, setRange] = useState<OverviewRange>('week');
  const weekStart = usePrefs((s) => s.weekStart);
  const bounds = useLiveQuery(statsBounds, [weekStart], ['projects', 'checkins', 'clock']);
  const startStatsTrace = useCommitPerfTrace('interaction.stats', tab);
  const scrollRef = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  const scrollTopToken = useTabNavigation((s) => s.scrollTopToken.stats);
  const scrollY = useSharedValue(0);
  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const mountedScrollTop = useRef(scrollTopToken);
  useEffect(() => {
    if (mountedScrollTop.current === scrollTopToken) return;
    mountedScrollTop.current = scrollTopToken;
    scrollRef.current?.scrollTo({ y: 0, animated: !reduced });
  }, [reduced, scrollTopToken]);

  const selectTab = useCallback(
    (next: ReviewTab) => {
      feedback.select();
      startStatsTrace();
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      scrollY.value = 0;
      setTab(next);
    },
    [scrollY, startStatsTrace],
  );

  const tabs: { value: ReviewTab; label: string }[] = [
    { value: 'week', label: t('tabs.overview') },
    { value: 'mood', label: t('tabs.mood') },
    { value: 'records', label: t('tabs.records') },
  ];

  const bottomPad = usingNativeTabBar
    ? Math.max(insets.bottom + 24, 108)
    : Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_CLEARANCE + 16;
  const headerExpandedHeight = insets.top + COLLAPSIBLE_TITLE_EXPANDED + COLLAPSIBLE_TABS_HEIGHT;

  return (
    <DotPaper>
      <CollapsibleGlassHeader
        title={t('tabs.stats', { ns: 'common' })}
        scrollY={scrollY}
        sidePadding={sidePad}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('annualPoster.title')}
            hitSlop={8}
            onPress={() => router.push('/annual-review')}
            style={({ pressed }) => [styles.yearBtn, pressed && styles.pressed]}
          >
            <AppText variant="caption" tone="secondary">
              {t('annualPoster.title')}
            </AppText>
            <JournalIcon name="right" size={16} color={colors.textSecondary} />
          </Pressable>
        }
        bottom={
          <UnderlineTabs
            deferChange
            options={tabs}
            value={tab}
            onChange={selectTab}
            style={{ marginHorizontal: sidePad }}
          />
        }
      />

      <Animated.ScrollView
        ref={scrollRef}
        onScroll={handleScroll}
        onScrollBeginDrag={closeActiveSwipeToDelete}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: sidePad,
          paddingBottom: bottomPad,
          paddingTop: headerExpandedHeight + space.md,
        }}
      >
        {tab === 'week' ? (
          <OverviewSection
            range={range}
            onChangeRange={(next) => {
              if (next !== range) {
                feedback.select();
                setRange(next);
              }
            }}
            bounds={bounds}
          />
        ) : tab === 'mood' ? (
          <MoodTabSection />
        ) : (
          <RecordsTabSection />
        )}
      </Animated.ScrollView>
    </DotPaper>
  );
}

function OverviewSection({
  range,
  onChangeRange,
  bounds,
}: {
  range: OverviewRange;
  onChangeRange: (r: OverviewRange) => void;
  bounds: ReturnType<typeof statsBounds>;
}) {
  const { t } = useT('stats');
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const weekStart = usePrefs((s) => s.weekStart);
  const week = useLiveQuery(getStatsCurrentWeek, [weekStart], ['projects', 'checkins', 'clock']);
  const [selectedDate, setSelectedDate] = useState<LocalDate | null>(null);
  const barsWidth = useRef(0);
  const startScrub = useRef<LocalDate | null>(null);
  const lastScrub = useRef<LocalDate | null>(null);

  const activeDay = week.days.find((d) => d.date === selectedDate) ?? week.days.find((d) => d.isToday) ?? week.days[0]!;
  const maxBar = Math.max(1, ...week.days.map((d) => (d.isFuture ? 0 : d.completed)));

  const selectBar = (date: LocalDate, isFuture: boolean) => {
    if (isFuture) return;
    if (selectedDate !== date) {
      feedback.select();
      setSelectedDate(date);
    }
  };

  const scrub = (x: number) => {
    if (barsWidth.current <= 0) return;
    const idx = Math.max(0, Math.min(6, Math.floor((x / barsWidth.current) * 7)));
    const day = week.days[idx];
    if (!day || day.isFuture || lastScrub.current === day.date) return;
    lastScrub.current = day.date;
    setSelectedDate(day.date);
  };

  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-8, 8],
    failOffsetY: [-10, 10],
    onActivate: (e) => {
      startScrub.current = activeDay.date;
      scrub(e.x);
    },
    onUpdate: (e) => scrub(e.x),
    onDeactivate: () => {
      if (lastScrub.current) {
        if (lastScrub.current !== startScrub.current) feedback.select();
        lastScrub.current = null;
      }
    },
  });

  if (!bounds.hasRecords) {
    return (
      <View style={styles.emptyBox}>
        <View style={styles.cardTopRow}>
          <AppText variant="title3">{formatRangeLabel(week.start, week.end, t)}</AppText>
          <AppText tone="link">{t('range.thisWeek')}</AppText>
        </View>
        <View style={{ flexDirection: 'row', marginTop: 18 }}>
          {week.days.map((day) => (
            <View key={day.date} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
              <AppText tone="secondary">{day.isFuture ? '–' : '○'}</AppText>
              <AppText color={day.isToday ? colors.emphasis : colors.text} variant={day.isToday ? 'title3' : 'body'}>
                {Number(day.date.slice(-2))}
              </AppText>
            </View>
          ))}
        </View>
        <View style={{ alignItems: 'center', marginTop: 24 }}>
          <SpotIllustration spot="diary" size={215} />
          <AppText variant="title2">{t('weekView.emptyTitle')}</AppText>
          <CandyButton label={t('weekView.emptyAction')} variant="text" onPress={() => router.navigate('/')} />
        </View>
      </View>
    );
  }

  if (range === 'month') {
    return (
      <View style={styles.stack}>
        <RangeBar range={range} onChangeRange={onChangeRange} />
        <MonthPanel min={bounds.min} max={bounds.max} today={bounds.today} />
      </View>
    );
  }

  if (range === 'year') {
    return (
      <View style={styles.stack}>
        <RangeBar range={range} onChangeRange={onChangeRange} />
        <YearPanel today={bounds.today} min={bounds.min} />
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      <RangeBar range={range} onChangeRange={onChangeRange} />
      <View style={[styles.summaryCard, { backgroundColor: scheme === 'dark' ? '#20383D' : '#E9EDDA' }]}>
        <View style={styles.cardTopRow}>
          <AppText variant="callout" color={colors.text} style={styles.boldText}>
            {formatRangeLabel(week.start, week.end, t)}
          </AppText>
        </View>

        <View style={styles.heroMetricRow}>
          {week.totalCompleted > 0 ? (
            <>
              <CountUpText
                value={week.totalCompleted}
                playKey="stats-week-hero"
                style={[styles.heroNumber, { color: colors.primary }]}
              />
              <AppText variant="callout" color={colors.text} style={styles.heroUnit}>
                {t('weekView.completedUnit', { count: week.totalCompleted })}
              </AppText>
            </>
          ) : (
            <AppText variant="title2" color={colors.primary}>
              {week.recordedDays > 0
                ? t('weekView.recordedDays', { count: week.recordedDays })
                : t('weekView.noCompleted')}
            </AppText>
          )}
        </View>

        <GestureDetector gesture={pan}>
          <View
            style={styles.barsRow}
            onLayout={(e) => {
              barsWidth.current = e.nativeEvent.layout.width;
            }}
          >
            {week.days.map((day, dayIndex) => {
              const isSelected = activeDay?.date === day.date && !day.isFuture;
              const barHeight = day.isFuture
                ? 3
                : day.completed > 0
                  ? Math.max(12, Math.round((day.completed / maxBar) * 92))
                  : 4;
              const barColor = day.isFuture
                ? colors.hairline
                : day.isToday
                  ? colors.emphasis
                  : isSelected
                    ? colors.primary
                    : colors.chartBar;
              return (
                <Pressable
                  key={day.date}
                  accessibilityRole="button"
                  accessibilityLabel={
                    day.isFuture
                      ? t('weekView.barFutureA11y', { date: formatMonthDay(day.date) })
                      : t('weekView.barCompletedA11y', { date: formatMonthDay(day.date), count: day.completed })
                  }
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => selectBar(day.date, day.isFuture)}
                  style={styles.barCol}
                >
                  <AppText
                    variant="micro"
                    color={day.isToday ? colors.emphasis : isSelected ? colors.primary : colors.textSecondary}
                    style={styles.barValue}
                  >
                    {day.isFuture ? '–' : String(day.completed)}
                  </AppText>
                  <View style={styles.barTrack}>
                    <GrowthBar
                      axis="y"
                      index={dayIndex}
                      playKey="stats-week-bars"
                      style={[
                        styles.barFill,
                        {
                          height: barHeight,
                          backgroundColor: barColor,
                          opacity: day.isFuture ? 0.45 : isSelected || day.isToday ? 1 : 0.85,
                        },
                      ]}
                    />
                  </View>
                  <AppText
                    variant="micro"
                    color={day.isToday ? colors.emphasis : isSelected ? colors.primary : colors.textSecondary}
                    style={isSelected || day.isToday ? styles.boldText : undefined}
                  >
                    {weekdayShortLabel(day.weekday)}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </GestureDetector>

        {activeDay && !activeDay.isFuture ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('weekView.dayDrillA11y', { date: formatMonthDay(activeDay.date) })}
            onPress={() => openDay(activeDay.date)}
            style={[styles.dayDrillRow, { borderTopColor: colors.hairline }]}
          >
            <AppText variant="caption" color={colors.textSecondary}>
              {activeDay.planned === 0
                ? t('weekView.dayNoPlan', { date: formatMonthDayWeekday(activeDay.date) })
                : t('weekView.dayProgress', {
                    date: formatMonthDayWeekday(activeDay.date),
                    done: activeDay.completed,
                    planned: activeDay.planned,
                  })}
            </AppText>
            <View style={styles.drillLink}>
              <AppText variant="caption" color={colors.primary} style={styles.boldText}>
                {t('weekView.viewRecords')}
              </AppText>
              <JournalIcon name="right" size={14} color={colors.primary} />
            </View>
          </Pressable>
        ) : null}
      </View>

      {/* 各项目达标天数 */}
      <View style={styles.sectionHead}>
        <AppText variant="title2">{t('weekView.projectDaysTitle')}</AppText>
        <AppText variant="caption" tone="secondary">
          {t('weekView.asOfToday')}
        </AppText>
      </View>

      {week.projects.length === 0 ? (
        <AppText variant="callout" tone="secondary">
          {t('weekView.noProjects')}
        </AppText>
      ) : (
        <View>
          {week.projects.map((item, itemIndex) => {
            const pct = Math.min(100, Math.round((item.doneDays / Math.max(1, item.plannedDays)) * 100));
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={t('weekView.projectRowA11y', { name: item.name, count: item.doneDays })}
                onPress={() => router.push(`/project/${item.id}`)}
                style={({ pressed }) => [
                  styles.projectRow,
                  { borderBottomColor: colors.hairline },
                  pressed && styles.pressed,
                ]}
              >
                <SpotIllustration iconId={item.iconId} name={item.name} size={42} />
                <View style={styles.projectMid}>
                  <AppText variant="title3" numberOfLines={1} style={styles.boldText}>
                    {item.name}
                  </AppText>
                  <View style={[styles.projectTrack, { backgroundColor: colors.hairline }]}>
                    <GrowthBar
                      axis="x"
                      index={itemIndex}
                      delayMs={120}
                      playKey="stats-week-projects"
                      style={[styles.projectFill, { width: `${pct}%`, backgroundColor: colors.primary }]}
                    />
                  </View>
                </View>
                <AppText variant="callout" color={colors.text} style={styles.daysText}>
                  {t('annual.dayCount', { count: item.doneDays })}
                </AppText>
                <JournalIcon name="right" size={16} color={colors.textSecondary} />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function RangeBar({ range, onChangeRange }: { range: OverviewRange; onChangeRange: (r: OverviewRange) => void }) {
  const { t } = useT('stats');
  const { colors } = useTheme();
  return (
    <View style={styles.rangeRow}>
      {(
        [
          { value: 'week', label: t('range.week') },
          { value: 'month', label: t('range.month') },
          { value: 'year', label: t('range.year') },
        ] as const
      ).map((item) => {
        const selected = item.value === range;
        return (
          <Pressable
            key={item.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChangeRange(item.value)}
            style={[
              styles.rangeChip,
              {
                backgroundColor: selected ? colors.primary : colors.accentSoft,
              },
            ]}
          >
            <AppText variant="caption" color={selected ? colors.onPrimary : colors.primary} style={styles.boldText}>
              {item.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function MoodTabSection() {
  const { t } = useT('stats');
  const router = useRouter();
  const { colors } = useTheme();
  const today = useLiveQuery(() => clock.today(), [], ['clock']);
  const { todayMood, recent } = useLiveQuery(() => moodService.recent(today), [today], ['moods', 'projects']);

  return (
    <View>
      <MoodEntry
        today
        mood={todayMood}
        onPress={() => router.push(todayMood ? readMoodPath(todayMood.id) : writeMoodPath(today))}
      />
      <View style={styles.moodHeader}>
        <AppText variant="title2">{t('moodTab.recentTitle')}</AppText>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/mood', params: { tab: 'review' } })}
          style={styles.yearBtn}
        >
          <AppText variant="callout" tone="link">
            {t('moodTab.analysis')}
          </AppText>
          <JournalIcon name="right" size={15} color={colors.primary} />
        </Pressable>
      </View>
      {recent.map((mood) => (
        <MoodEntry key={mood.id} mood={mood} onPress={() => router.push(readMoodPath(mood.id))} />
      ))}
      {recent.length === 0 ? (
        <View style={styles.emptySubBox}>
          <SpotIllustration spot="diary" size={134} />
          <AppText variant="callout" tone="secondary">
            {t('moodTab.emptyRecent')}
          </AppText>
        </View>
      ) : null}
      <CandyButton
        variant="text"
        size="md"
        label={t('moodTab.allMoods')}
        onPress={() => router.push('/mood')}
        style={{ marginTop: 12 }}
      />
    </View>
  );
}

function RecordsTabSection() {
  const { t } = useT('stats');
  const router = useRouter();
  const [filter, setFilter] = useState<string | null>(null);
  const projects = useLiveQuery(listProjects, [], ['projects']);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const months = useLiveQuery(() => getHistoryMonths(filter), [filter], ['projects', 'checkins']);
  const recentDays = useMemo(() => {
    const out = [];
    for (const m of months.slice(0, 2)) {
      out.push(...getHistoryMonth(m.month, filter));
      if (out.length >= 30) break;
    }
    return out.slice(0, 30);
  }, [filter, months]);

  return (
    <View style={styles.stack}>
      <RecordFilters projects={projects} filter={filter} onChange={setFilter} />
      {recentDays.length === 0 ? (
        <View style={styles.emptySubBox}>
          <SpotIllustration spot="diary" size={152} />
          <AppText variant="callout" tone="secondary" align="center">
            {filter === null ? historyCopy.empty : historyCopy.emptyFiltered}
          </AppText>
          {filter !== null ? (
            <CandyButton
              label={t('recordsTab.clearFilter')}
              variant="secondary"
              size="sm"
              onPress={() => setFilter(null)}
            />
          ) : null}
        </View>
      ) : (
        recentDays.map((day) => <RecordDay key={day.date} day={day} projects={projectMap} />)
      )}
      {recentDays.length ? (
        <CandyButton
          label={t('recordsTab.allRecords')}
          variant="text"
          size="md"
          onPress={() => router.push(filter ? { pathname: '/history', params: { projectId: filter } } : '/history')}
        />
      ) : null}
    </View>
  );
}

const HEAT_GAP_X = 1;
const HEAT_GAP_Y = 2;

const YearHeat = memo(function YearHeat({ rows }: { rows: (HeatCell | null)[][] }) {
  const { t } = useT('stats');
  const { heat: palette, colors: themeColors } = useTheme();
  const [gridWidth, setGridWidth] = useState(0);
  const [selection, setSelection] = useState<{ month: number; day: number } | null>(null);
  const selected = selection && rows[selection.month]?.[selection.day];
  const cell = Math.max(1, (gridWidth - 30 * HEAT_GAP_X) / 31);
  const stepX = cell + HEAT_GAP_X;
  const stepY = Math.max(14, cell + HEAT_GAP_Y);
  const pick = (positionX: number, positionY: number) => {
    const month = Math.floor(positionY / stepY);
    const day = Math.floor(positionX / stepX);
    const item = rows[month]?.[day];
    if (item?.planned && selected !== item) {
      feedback.select();
      setSelection({ month, day });
    }
  };

  return (
    <>
      <View style={styles.heatWrap}>
        <View style={styles.monthLabels}>
          {rows.map((_, month) => (
            <View key={month} style={[styles.monthLabelBox, { height: stepY }]}>
              <AppText variant="micro" tone="muted" style={styles.monthLabel}>
                {monthShortName(month + 1)}
              </AppText>
            </View>
          ))}
        </View>
        <Pressable
          style={styles.heatGrid}
          onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}
          onPress={({ nativeEvent }) => pick(nativeEvent.locationX, nativeEvent.locationY)}
        >
          {gridWidth > 0 ? (
            <HeatGrid
              rows={rows}
              palette={palette}
              centerColor={themeColors.onPrimary}
              cell={cell}
              gapX={HEAT_GAP_X}
              gapY={stepY - cell}
            />
          ) : null}
        </Pressable>
      </View>
      <View style={styles.heatFooter}>
        <AppText variant="caption" tone={selected ? 'link' : 'secondary'}>
          {selected
            ? statsCopy.heatCaption(formatMonthDay(selected.date), selected.completed, selected.planned)
            : t('yearPanel.heatHint')}
        </AppText>
      </View>
    </>
  );
});

const MonthPanel = memo(function MonthPanel({ min, max, today }: { min: LocalDate; max: LocalDate; today: LocalDate }) {
  useT('stats');
  const [month, setMonth] = useState(startOfMonth(today));
  const weekStart = usePrefs((s) => s.weekStart);
  const { stats, cells } = useLiveQuery(
    () => getStatsMonth(month),
    [month, weekStart],
    ['projects', 'checkins', 'clock'],
  );
  const canPrev = month > min;
  const canNext = month < max;
  const header = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6];

  return (
    <View style={styles.stack}>
      <View style={styles.switcher}>
        <Pressable
          disabled={!canPrev}
          onPress={() => {
            feedback.select();
            setMonth(addMonths(month, -1));
          }}
          style={{ opacity: canPrev ? 1 : 0.3 }}
        >
          <Icon name="chevron-left" size={22} />
        </Pressable>
        <AppText variant="title3">{formatYearMonth(month)}</AppText>
        <Pressable
          disabled={!canNext}
          onPress={() => {
            feedback.select();
            setMonth(addMonths(month, 1));
          }}
          style={{ opacity: canNext ? 1 : 0.3 }}
        >
          <Icon name="chevron-right" size={22} />
        </Pressable>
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
          <StatTile
            label={statsCopy.monthCheckins}
            value={stats.checkinDays}
            unit={statsCopy.unitDay}
            size="M"
            countUpKey="stats-month-checkin"
          />
          <StatTile
            label={statsCopy.perfect}
            value={stats.perfectDays}
            unit={statsCopy.unitDay}
            size="M"
            countUpKey="stats-month-perfect"
          />
          <View style={styles.rateTile}>
            <AppText variant="caption" tone="secondary">
              {statsCopy.rate}
            </AppText>
            <AppText variant="numberM">{percent(stats.rate)}</AppText>
          </View>
        </View>
      </StickerCard>
    </View>
  );
});

const YearPanel = memo(function YearPanel({ today, min }: { today: LocalDate; min: LocalDate }) {
  const { t } = useT('stats');
  const router = useRouter();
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
        <Pressable
          disabled={year <= minYear}
          onPress={() => {
            feedback.select();
            setYear(year - 1);
          }}
          style={{ opacity: year > minYear ? 1 : 0.3 }}
        >
          <Icon name="chevron-left" size={22} />
        </Pressable>
        <AppText variant="title3">{year}</AppText>
        <Pressable
          disabled={year >= maxYear}
          onPress={() => {
            feedback.select();
            setYear(year + 1);
          }}
          style={{ opacity: year < maxYear ? 1 : 0.3 }}
        >
          <Icon name="chevron-right" size={22} />
        </Pressable>
      </View>
      <CandyButton
        variant="secondary"
        size="md"
        label={t('yearPanel.viewAnnualReview', { year })}
        onPress={() => router.push({ pathname: '/annual-review', params: { year: String(year) } })}
      />
      <StickerCard>
        <View style={styles.yearBars}>
          {stats.months.map((item) => (
            <View key={item.month} style={styles.barCol}>
              <View
                style={[
                  styles.yearBar,
                  { height: 8 + (item.days / maxDays) * 76 },
                  item.month === parseLocalDate(today).month && year === maxYear
                    ? { backgroundColor: colors.emphasis }
                    : { backgroundColor: item.days ? colors.chartBar : colors.hairline },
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
          <StatTile
            label={statsCopy.recordDays}
            value={stats.recordDays}
            unit={statsCopy.unitDay}
            size="M"
            countUpKey="stats-year-record"
          />
          <StatTile
            label={statsCopy.total}
            value={stats.total}
            unit={statsCopy.unitTimes}
            size="M"
            countUpKey="stats-year-total"
          />
          <StatTile
            label={statsCopy.perfect}
            value={stats.perfect}
            unit={statsCopy.unitDay}
            size="M"
            countUpKey="stats-year-perfect"
          />
        </View>
      </StickerCard>
      <StickerCard>
        <AppText variant="title3">{t('yearPanel.heatTitle', { year })}</AppText>
        <YearHeat key={year} rows={heat} />
      </StickerCard>
    </View>
  );
});

const styles = StyleSheet.create({
  yearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
    paddingLeft: 8,
  },
  stack: {
    gap: space.md,
  },
  summaryCard: {
    borderRadius: 18,
    padding: 18,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rangeSwitchIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingLeft: 8,
  },
  heroMetricRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 2,
  },
  heroNumber: {
    fontSize: 52,
    lineHeight: 56,
    fontFamily: 'Georgia',
    letterSpacing: -2,
  },
  heroUnit: {
    fontSize: 15,
    fontWeight: '500',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 10,
    minHeight: 136,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  barValue: {
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 96,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  barFill: {
    width: 14,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  dayDrillRow: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  drillLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  projectRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  projectMid: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  projectTrack: {
    height: 5,
    borderRadius: 4,
    overflow: 'hidden',
    maxWidth: 160,
  },
  projectFill: {
    height: '100%',
    borderRadius: 4,
  },
  daysText: {
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  rangeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rangeChip: {
    paddingHorizontal: 14,
    minHeight: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20 },
  emptyBox: {
    gap: space.lg,
  },
  emptySubBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: space.md,
  },
  boldText: { fontWeight: '600' },
  pressed: { opacity: 0.68 },
  switcher: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekHead: { flexDirection: 'row', flexWrap: 'wrap' },
  weekCell: { width: `${100 / 7}%`, textAlign: 'center' },
  monthCell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4, gap: 2 },
  markSpace: { height: 12 },
  tiles: { flexDirection: 'row', gap: space.sm },
  rateTile: { flex: 1, gap: 2 },
  yearBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 100, marginTop: space.sm },
  yearBar: { width: 10, borderRadius: 4 },
  heatWrap: { flexDirection: 'row', alignItems: 'flex-start', marginTop: space.sm },
  heatGrid: { flex: 1 },
  heatFooter: { marginTop: space.sm },
  monthLabels: { width: 28 },
  monthLabelBox: { justifyContent: 'center' },
  monthLabel: { width: 28, fontSize: 10, lineHeight: 12 },
});
