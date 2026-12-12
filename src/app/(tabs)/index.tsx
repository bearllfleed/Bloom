/**
 * 今日页（第 1 期 1-2）：顶栏 + 月/周日历 + 当天心情入口 + 选中日期的项目列表。
 * 选中过去的日期打卡就是补卡，不弹任何提示；未来日期只能看不能打。
 * 心情以当天为单位（可关联多个项目）：未写时在标题行右侧提示"记心情"，已有心情时在下方轻卡片展示并支持右上角 + 再记一条。
 */
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canShowDayMood } from '@/domain/achievement/presentation';
import type { MoodEntity } from '@/domain/mood';
import { addDays, formatMonthDayWeekday } from '@/domain/date';
import type { CalendarMode } from '@/stores/prefsStore';
import { listTitle } from '@/copy/today';
import { moodCopy } from '@/copy/phase3';
import { useCommitPerfTrace } from '@/features/common/useCommitPerfTrace';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { readMoodPath, writeMoodPath } from '@/features/mood/links';
import { Calendar } from '@/features/today/Calendar';
import { usePlanted } from '@/features/today/celebration';
import { PerfectDayLayer } from '@/features/today/PerfectDay';
import { TodayCard } from '@/features/today/TodayCard';
import { TodayEmpty } from '@/features/today/TodayEmpty';
import { TodayHeader } from '@/features/today/TodayHeader';
import { getCalendarBounds, getDayOverview, getDayView } from '@/services/queries';
import { moodService } from '@/services/moodService';
import { usePrefs } from '@/stores/prefsStore';
import { useTodayStore } from '@/stores/todayStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { Icon } from '@/ui/icons/Icon';
import type { DuoduoMood } from '@/ui/illustrations/Duoduo';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space, spring } from '@/ui/tokens';

/** 标题行右侧的心情操作：当天 0 篇时显示"记心情"胶囊，已有心情时显示轻量的 + 按钮 */
function DayMoodAction({ date, future, hasMood }: { date: string; future: boolean; hasMood: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (!canShowDayMood({ future })) return null;
  if (hasMood) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={moodCopy.addMore}
        hitSlop={10}
        onPress={() => router.push(writeMoodPath(date))}
        style={[styles.addMoodBtn, { backgroundColor: colors.card, borderColor: colors.hairline }]}
      >
        <Icon name="plus" size={14} color={colors.textSecondary} />
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={moodCopy.dayWrite}
      hitSlop={8}
      onPress={() => router.push(writeMoodPath(date))}
      style={[styles.writeMoodPill, { backgroundColor: colors.card, borderColor: colors.hairline }]}
    >
      <Icon name="cloud" size={14} color={colors.textMuted} />
      <AppText variant="caption" tone="secondary">
        {moodCopy.writeShort}
      </AppText>
    </Pressable>
  );
}

/** 当天已写心情的轻卡片展示 */
function DayMoodList({ moods }: { moods: readonly MoodEntity[] }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (moods.length === 0) return null;
  return (
    <View style={[styles.moodCard, { backgroundColor: colors.card, borderColor: colors.cardEdge }]}>
      {moods.map((item, index) => {
        const projectSummary = item.projects.map((p) => p.projectNameSnapshot).join(' · ');
        const headline = item.text || projectSummary || (item.face ? moodCopy.faces[item.face] : moodCopy.dayRead);
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={moodCopy.dayRead}
            onPress={() => router.push(readMoodPath(item.id))}
            style={[
              styles.moodRow,
              index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
            ]}
          >
            {item.face ? (
              <MoodFaceIcon face={item.face} size={22} />
            ) : (
              <Icon name="cloud" size={18} color={colors.textMuted} />
            )}
            <View style={styles.moodTextCol}>
              <AppText variant="callout" numberOfLines={1}>
                {headline}
              </AppText>
              {item.text && projectSummary ? (
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                  {projectSummary}
                </AppText>
              ) : null}
            </View>
            {item.photos.length > 0 ? (
              <View style={styles.photoCount}>
                <Icon name="photo" size={13} color={colors.textMuted} />
                <AppText variant="caption" tone="muted">
                  {item.photos.length}
                </AppText>
              </View>
            ) : null}
            <Icon name="chevron-right" size={16} color={colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TodayScreen() {
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  const selected = useTodayStore((s) => s.selectedDate);
  const jumpToken = useTodayStore((s) => s.jumpToken);
  const select = useTodayStore((s) => s.select);
  const backToToday = useTodayStore((s) => s.backToToday);
  const calendarMode = usePrefs((s) => s.calendarMode);
  const calendarHome = usePrefs((s) => s.calendarHome);
  const weekStart = usePrefs((s) => s.weekStart);
  const focusId = useTodayStore((s) => s.focusProjectId);
  const focusToken = useTodayStore((s) => s.focusToken);
  const update = usePrefs((s) => s.update);
  const plantedId = usePlanted((s) => s.projectId);
  const clearPlanted = usePlanted((s) => s.clear);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const view = useLiveQuery(() => getDayView(selected), [selected, weekStart], ['projects', 'checkins', 'clock']);
  const todayOverview = useLiveQuery(
    () => (selected === view.today ? view.overview : getDayOverview(view.today)),
    [selected, view.today, weekStart],
    ['projects', 'checkins', 'clock'],
  );
  const bounds = useLiveQuery(getCalendarBounds, [], ['projects', 'clock']);
  const dayMoods = useLiveQuery(() => moodService.listForDate(selected), [selected], ['moods']);
  const startTodayTrace = useCommitPerfTrace('interaction.today', selected);

  const noProjects = view.empty === 'noProjects';
  const [sessionMode, setSessionMode] = useState<CalendarMode | null>(null);
  const mode = noProjects ? 'week' : (sessionMode ?? (calendarHome === 'remember' ? calendarMode : calendarHome));
  const plantedVisible = plantedId !== null && view.items.some((i) => i.project.id === plantedId);

  const offsets = useRef<Record<string, number>>({});
  useEffect(() => {
    const visible = new Set(view.items.map((item) => item.project.id));
    for (const projectId of Object.keys(offsets.current)) {
      if (!visible.has(projectId)) delete offsets.current[projectId];
    }
  }, [view.items]);

  useEffect(() => {
    if (!focusId) return;
    const y = offsets.current[focusId];
    if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - 40), animated: true });
    const timer = setTimeout(() => useTodayStore.getState().clearFocus(), 1400);
    return () => clearTimeout(timer);
  }, [focusId, focusToken, view.items]);

  useEffect(() => {
    if (!plantedVisible) return;
    const timer = setTimeout(() => {
      scroll.current?.scrollToEnd({ animated: true });
      clearPlanted();
    }, 400);
    return () => clearTimeout(timer);
  }, [clearPlanted, plantedVisible]);

  const mood: DuoduoMood =
    todayOverview.planned === 0
      ? 'sleepy'
      : todayOverview.isPerfect
        ? 'happy'
        : todayOverview.completed > 0
          ? 'cheer'
          : 'expectant';

  const future = selected > view.today;
  const title =
    view.items.length > 0
      ? listTitle({
          date: selected,
          today: view.today,
          yesterday: addDays(view.today, -1),
          dateLabel: formatMonthDayWeekday(selected),
          completed: view.overview.completed,
          planned: view.overview.planned,
          visibleCount: view.items.length,
          perfect: view.overview.isPerfect,
        })
      : formatMonthDayWeekday(selected);
  const showTitleRow = view.items.length > 0 || !future;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <DotPaper style={StyleSheet.absoluteFill} />
      <TodayHeader today={view.today} mood={mood} />
      <ScrollView ref={scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Calendar
          selected={selected}
          today={view.today}
          bounds={bounds}
          mode={mode}
          weekStart={weekStart}
          jumpToken={jumpToken}
          onSelect={(date) => {
            if (date !== selected) startTodayTrace();
            select(date);
          }}
          onModeChange={(m) => {
            setSessionMode(m);
            if (calendarHome === 'remember') update({ calendarMode: m });
          }}
          onBackToToday={() => {
            if (selected !== view.today) startTodayTrace();
            backToToday();
          }}
        />
        <View style={styles.list}>
          {showTitleRow ? (
            <View style={styles.titleRow}>
              <AppText
                variant="callout"
                tone={view.overview.isPerfect && view.items.length > 0 ? 'link' : 'secondary'}
                style={styles.title}
                numberOfLines={1}
              >
                {title}
              </AppText>
              <DayMoodAction date={selected} future={future} hasMood={dayMoods.length > 0} />
            </View>
          ) : null}
          {!future ? <DayMoodList moods={dayMoods} /> : null}
          {view.items.map((item) => (
            <Animated.View
              key={item.project.id}
              onLayout={(event) => {
                offsets.current[item.project.id] = event.nativeEvent.layout.y;
              }}
              entering={
                !reduced && item.project.id === plantedId
                  ? ZoomIn.springify()
                      .damping(spring.gentle.damping)
                      .stiffness(spring.gentle.stiffness)
                      .mass(spring.gentle.mass)
                  : undefined
              }
            >
              <TodayCard
                item={item}
                date={selected}
                today={view.today}
                pulseToken={focusId === item.project.id ? focusToken : 0}
              />
            </Animated.View>
          ))}
          {view.empty ? <TodayEmpty reason={view.empty} isToday={selected === view.today} /> : null}
        </View>
      </ScrollView>
      <PerfectDayLayer />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: space.giant * 2 },
  list: { paddingHorizontal: inset.page, gap: inset.cardGap, marginTop: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  title: { marginLeft: 4, flexShrink: 1 },
  writeMoodPill: {
    height: 28,
    borderRadius: radius.pill(28),
    borderWidth: 1,
    paddingHorizontal: space.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  addMoodBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  moodRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: inset.card,
    paddingVertical: space.sm,
  },
  moodTextCol: { flex: 1, gap: 2 },
  photoCount: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
