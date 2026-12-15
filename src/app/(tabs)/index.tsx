/**
 * 今日页（第 1 期 1-2）：顶栏 + 月/周日历 + 当天心情入口 + 选中日期的项目列表。
 * 开发门控开启时支持「我的 / 搭子」分段切换与左右滑动，保留原个人打卡与通知定位。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { matchesSlot, projectSlots, type ProjectSlot } from '@/domain/project/options';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { useFocusSession } from '@/services/focusService';
import { CandyButton } from '@/ui/components/CandyButton';
import { focusLink } from '@/features/detail/focusLink';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canShowDayMood } from '@/domain/achievement/presentation';
import type { MoodEntity } from '@/domain/mood';
import type { ProjectEntity } from '@/domain/types';
import { addDays, formatMonthDayWeekday } from '@/domain/date';
import type { CalendarMode } from '@/stores/prefsStore';
import { listTitle } from '@/copy/today';
import { moodCopy } from '@/copy/phase3';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { AccountEntryBanner } from '@/features/dazi/account/AccountEntryBanner';
import { isDaziEnabled } from '@/features/dazi/gate';
import { NestHome } from '@/features/dazi/nest/NestHome';
import { markMessagesSeen, useSeenMessageCheck } from '@/features/dazi/nest/localDraft';
import { useNestState } from '@/features/dazi/nest/useNestClient';
import { NestPetAvatar } from '@/features/dazi/project/NestPetAvatar';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { readMoodPath, writeMoodPath } from '@/features/mood/links';
import { Calendar } from '@/features/today/Calendar';
import { usePlanted } from '@/features/today/celebration';
import {
  NestActivityBanner,
  NestPawBanner,
  buildLinkedNestsMap,
  hasUnseenNestMessages,
  openLinkedNestsSheet,
  pickLatestTodayActivity,
  useNestPawBump,
} from '@/features/today/NestTodayFeed';
import { PerfectDayLayer, useDayFlight } from '@/features/today/PerfectDay';
import { TodayCard, type LinkedNestBadge } from '@/features/today/TodayCard';
import { TodayEmpty } from '@/features/today/TodayEmpty';
import { TodayHeader, type TodayViewMode } from '@/features/today/TodayHeader';
import { getCalendarBounds, getDayView, type DayItem } from '@/services/queries';
import { moodService } from '@/services/moodService';
import { usePrefs } from '@/stores/prefsStore';
import { useTodayStore } from '@/stores/todayStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, inset, radius, space } from '@/ui/tokens';

const plantEntry = ZoomIn.duration(duration.list);
const projectKey = (item: DayItem) => item.project.id;
const TODAY_VIEW_OPTIONS = [
  { value: 'personal' as const, label: '我的' },
  { value: 'nest' as const, label: '搭子' },
];

function DayMoodAction({ date, future, moodId }: { date: string; future: boolean; moodId?: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (!canShowDayMood({ future })) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={moodId ? moodCopy.editDay : moodCopy.dayWrite}
      hitSlop={8}
      onPress={() => router.push(writeMoodPath(date, moodId))}
      style={[styles.writeMoodPill, { backgroundColor: colors.card, borderColor: colors.hairline }]}
    >
      <Icon name={moodId ? 'edit' : 'cloud'} size={14} color={colors.textMuted} />
      <AppText variant="caption" tone="secondary">
        {moodId ? moodCopy.editDay : moodCopy.writeShort}
      </AppText>
    </Pressable>
  );
}

/** 当天已写心情的轻卡片展示 */
function DayMoodCard({ mood }: { mood: MoodEntity }) {
  const router = useRouter();
  const { colors } = useTheme();
  const projectSummary = mood.projects.map((project) => project.projectNameSnapshot).join(' · ');
  const headline = mood.text || projectSummary || (mood.face ? moodCopy.faces[mood.face] : moodCopy.dayRead);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={moodCopy.dayRead}
      onPress={() => router.push(readMoodPath(mood.id))}
      style={[styles.moodCard, { backgroundColor: colors.card, borderColor: colors.cardEdge }]}
    >
      {mood.face ? (
        <MoodFaceIcon face={mood.face} size={22} />
      ) : (
        <Icon name="cloud" size={18} color={colors.textMuted} />
      )}
      <View style={styles.moodTextCol}>
        <AppText variant="callout" numberOfLines={1}>
          {headline}
        </AppText>
        {mood.text && projectSummary ? (
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {projectSummary}
          </AppText>
        ) : null}
      </View>
      {mood.photos.length > 0 ? (
        <View style={styles.photoCount}>
          <Icon name="photo" size={13} color={colors.textMuted} />
          <AppText variant="caption" tone="muted">
            {mood.photos.length}
          </AppText>
        </View>
      ) : null}
      <Icon name="chevron-right" size={16} color={colors.textMuted} />
    </Pressable>
  );
}

interface PersonalTodayContentProps {
  linkedNestsMap?: Map<string, LinkedNestBadge[]>;
  renderNestAvatar?: (nest: LinkedNestBadge) => React.ReactNode;
  onPressLinkedNests?: (project: ProjectEntity) => void;
  topBanner?: React.ReactNode;
  onCalendarTouchStart?: () => void;
  headerOverride?: React.ReactNode;
  extraOverlay?: React.ReactNode;
}

function PersonalTodayScreen({
  linkedNestsMap,
  renderNestAvatar,
  onPressLinkedNests,
  topBanner,
  onCalendarTouchStart,
  headerOverride,
  extraOverlay,
}: PersonalTodayContentProps) {
  const focusRouter = useRouter();
  const session = useFocusSession((state) => state.session);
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
  const scroll = useRef<FlatList<DayItem>>(null);
  const flight = useDayFlight();

  const view = useLiveQuery(() => getDayView(selected), [selected, weekStart], ['projects', 'checkins', 'clock']);
  const bounds = useLiveQuery(getCalendarBounds, [], ['projects', 'clock']);
  const dayMood = useLiveQuery(() => moodService.getForDate(selected), [selected], ['moods']);
  const startTodayTrace = useCommitPerfTrace('interaction.today', selected);

  const noProjects = view.empty === 'noProjects';
  const [sessionMode, setSessionMode] = useState<CalendarMode | null>(null);
  useEffect(() => setSessionMode(null), [calendarHome]);
  const mode = sessionMode ?? (noProjects ? 'week' : calendarHome === 'remember' ? calendarMode : calendarHome);
  const [slot, setSlot] = useState<ProjectSlot>('any');
  const slotsVisible = view.items.some((item) => item.project.options?.slot && item.project.options.slot !== 'any');
  const items =
    focusId || slot === 'any' ? view.items : view.items.filter((item) => matchesSlot(item.project.options?.slot, slot));
  const targetIndex = items.findIndex((item) => item.project.id === (focusId ?? plantedId));
  const headerHeight = useRef(0);
  const retries = useRef(0);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelRetry = useCallback(() => {
    if (retry.current !== null) clearTimeout(retry.current);
    retry.current = null;
  }, []);

  useEffect(() => {
    if (!focusId && !plantedId) return;
    retries.current = 0;
    const frame = requestAnimationFrame(() => {
      if (targetIndex >= 0)
        scroll.current?.scrollToIndex({ index: targetIndex, viewPosition: 0.45, animated: !reduced });
    });
    const timer = setTimeout(() => {
      if (focusId) useTodayStore.getState().clearFocus();
      else clearPlanted();
    }, 1400);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      cancelRetry();
    };
  }, [cancelRetry, clearPlanted, focusId, focusToken, plantedId, reduced, targetIndex]);

  const cancelFlight = flight.cancel;
  const changeMode = useCallback(
    (next: CalendarMode) => {
      cancelFlight();
      setSessionMode(next);
      if (calendarHome === 'remember') update({ calendarMode: next });
    },
    [calendarHome, cancelFlight, update],
  );
  const handleCalendarDragStart = useCallback(() => {
    cancelFlight();
    onCalendarTouchStart?.();
  }, [cancelFlight, onCalendarTouchStart]);
  const jumpToday = useCallback(() => {
    cancelFlight();
    if (selected !== view.today) startTodayTrace();
    backToToday();
  }, [backToToday, cancelFlight, selected, startTodayTrace, view.today]);
  const selectDate = useCallback(
    (date: string) => {
      if (date === useTodayStore.getState().selectedDate) return;
      cancelFlight();
      startTodayTrace();
      select(date);
    },
    [cancelFlight, select, startTodayTrace],
  );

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
  const startFlight = flight.start;
  const renderItem = useCallback(
    ({ item }: { item: DayItem }) => (
      <Animated.View style={styles.row} entering={!reduced && item.project.id === plantedId ? plantEntry : undefined}>
        <TodayCard
          onPerfectToday={startFlight}
          item={item}
          date={selected}
          today={view.today}
          pulseToken={focusId === item.project.id ? focusToken : 0}
          linkedNests={linkedNestsMap?.get(item.project.id)}
          renderNestAvatar={renderNestAvatar}
          onPressLinkedNests={onPressLinkedNests}
        />
      </Animated.View>
    ),
    [
      focusId,
      focusToken,
      linkedNestsMap,
      onPressLinkedNests,
      plantedId,
      reduced,
      renderNestAvatar,
      selected,
      startFlight,
      view.today,
    ],
  );

  return (
    <View
      ref={flight.root}
      collapsable={false}
      style={[styles.root, headerOverride ? undefined : { paddingTop: insets.top }]}
    >
      {headerOverride ? null : <DotPaper style={StyleSheet.absoluteFill} />}
      {headerOverride ?? <TodayHeader today={view.today} />}
      <FlatList
        ref={scroll}
        data={items}
        renderItem={renderItem}
        keyExtractor={projectKey}
        initialNumToRender={6}
        maxToRenderPerBatch={4}
        windowSize={5}
        removeClippedSubviews={false}
        onScrollBeginDrag={() => {
          cancelFlight();
          cancelRetry();
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          if (index !== targetIndex || retries.current++ >= 4) return;
          scroll.current?.scrollToOffset({ offset: headerHeight.current + averageItemLength * index, animated: false });
          cancelRetry();
          retry.current = setTimeout(
            () => scroll.current?.scrollToIndex({ index, viewPosition: 0.45, animated: !reduced }),
            90,
          );
        }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View
            onLayout={(event) => {
              headerHeight.current = event.nativeEvent.layout.height;
            }}
          >
            <View onTouchStart={onCalendarTouchStart}>
              <Calendar
                todayMarkRef={flight.mark}
                onDragStart={handleCalendarDragStart}
                selected={selected}
                today={view.today}
                bounds={bounds}
                mode={mode}
                weekStart={weekStart}
                jumpToken={jumpToken}
                onSelect={selectDate}
                onModeChange={changeMode}
                onBackToToday={jumpToday}
              />
            </View>
            <ContentTransition value={selected} variant="date" style={styles.list}>
              {topBanner}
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
                  <DayMoodAction date={selected} future={future} moodId={dayMood?.id} />
                </View>
              ) : null}
              {!future && dayMood ? <DayMoodCard mood={dayMood} /> : null}
              {session ? (
                <CandyButton
                  label={session.status === 'review' ? '保存待处理专注' : '回到正在进行的专注'}
                  size="sm"
                  variant="secondary"
                  onPress={() => focusRouter.push(focusLink(session.projectId))}
                />
              ) : null}
              {slotsVisible ? <SegmentedControl options={projectSlots} value={slot} onChange={setSlot} /> : null}
              {!items.length && view.items.length ? (
                <AppText variant="caption" tone="secondary">
                  这个时段没有项目
                </AppText>
              ) : null}
              {view.empty ? <TodayEmpty reason={view.empty} isToday={selected === view.today} /> : null}
            </ContentTransition>
          </View>
        }
      />
      {selected === view.today && view.overview.isPerfect ? <PerfectDayLayer flight={flight.path} /> : null}
      {extraOverlay}
    </View>
  );
}

function DualTodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ view?: string; nestId?: string }>();
  const weekStart = usePrefs((s) => s.weekStart);
  const selected = useTodayStore((s) => s.selectedDate);
  const focusToken = useTodayStore((s) => s.focusToken);
  const view = useLiveQuery(() => getDayView(selected), [selected, weekStart], ['projects', 'checkins', 'clock']);
  const nestState = useNestState();

  const [viewMode, setViewMode] = useState<TodayViewMode>(params.view === 'nest' ? 'nest' : 'personal');
  const [activeNestId, setActiveNestId] = useState<string | undefined>(
    typeof params.nestId === 'string' ? params.nestId : undefined,
  );
  const [nestAction, setNestAction] = useState<'menu' | 'inbox' | undefined>(undefined);
  const [nestActionKey, setNestActionKey] = useState(0);
  const isMessageSeen = useSeenMessageCheck();

  const lastFocusTokenRef = useRef(focusToken);
  useEffect(() => {
    if (focusToken !== lastFocusTokenRef.current) {
      lastFocusTokenRef.current = focusToken;
      setViewMode('personal');
      setNestAction(undefined);
    }
  }, [focusToken]);

  useEffect(() => {
    if (params.view === 'nest') setViewMode('nest');
    if (typeof params.nestId === 'string' && params.nestId) setActiveNestId(params.nestId);
  }, [params.nestId, params.view]);

  const switchViewMode = useCallback((next: TodayViewMode) => {
    setViewMode(next);
    if (next === 'personal') setNestAction(undefined);
  }, []);

  const markCurrentMessagesSeen = useCallback(() => {
    const ids = nestState.nests.flatMap((n) => n.messages.map((m) => m.id));
    if (ids.length > 0) markMessagesSeen(ids);
  }, [nestState.nests]);

  const triggerInbox = useCallback(() => {
    markCurrentMessagesSeen();
    setNestAction('inbox');
    setNestActionKey((k) => k + 1);
  }, [markCurrentMessagesSeen]);

  const triggerMenu = useCallback(() => {
    setNestAction('menu');
    setNestActionKey((k) => k + 1);
  }, []);

  const linkedNestsMap = useMemo(() => buildLinkedNestsMap(nestState), [nestState]);
  const todayActivity = pickLatestTodayActivity(nestState, view.today, isMessageSeen);
  const hasUnread = hasUnseenNestMessages(nestState, view.today, isMessageSeen);
  const pawBanner = useNestPawBump(view.today, nestState);

  const openNest = useCallback((nestId: string) => {
    setActiveNestId(nestId);
    setViewMode('nest');
  }, []);

  const openActivityInbox = useCallback(() => {
    if (!todayActivity) return;
    markCurrentMessagesSeen();
    setActiveNestId(todayActivity.nest.id);
    setViewMode('nest');
    requestAnimationFrame(() => {
      setNestAction('inbox');
      setNestActionKey((k) => k + 1);
    });
  }, [markCurrentMessagesSeen, todayActivity]);

  const renderNestAvatar = useCallback((nest: LinkedNestBadge) => <NestPetAvatar pet={nest.pet} size={24} />, []);

  const onPressLinkedNests = useCallback(
    (project: ProjectEntity) => {
      const linked = linkedNestsMap.get(project.id);
      if (!linked || linked.length === 0) return;
      openLinkedNestsSheet(project, linked, openNest);
    },
    [linkedNestsMap, openNest],
  );

  const handleGoToProject = useCallback((projectId: string) => {
    setViewMode('personal');
    setNestAction(undefined);
    useTodayStore.getState().focusOn(projectId);
  }, []);

  const swipeBlockedRef = useRef(false);
  const swipeGesture = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-32, 32],
    failOffsetY: [-14, 14],
    onDeactivate: (event) => {
      const blocked = swipeBlockedRef.current;
      swipeBlockedRef.current = false;
      if (blocked || event.canceled) return;
      if (viewMode === 'nest' && typeof event.y === 'number' && event.y < 56) return;
      const dx = event.translationX;
      const dy = event.translationY;
      if (Math.abs(dx) <= 64 || Math.abs(dx) <= Math.abs(dy) * 1.8) return;
      if (dx < 0 && viewMode === 'personal') switchViewMode('nest');
      else if (dx > 0 && viewMode === 'nest') switchViewMode('personal');
    },
  });

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <DotPaper style={StyleSheet.absoluteFill} />
      <TodayHeader
        today={view.today}
        mode={viewMode}
        hasUnreadMessages={hasUnread}
        onPressInbox={triggerInbox}
        onPressMenu={triggerMenu}
      />
      <View style={styles.segmentWrap}>
        <SegmentedControl options={TODAY_VIEW_OPTIONS} value={viewMode} onChange={switchViewMode} />
      </View>
      <GestureDetector gesture={swipeGesture}>
        <View
          style={styles.bodyWrap}
          onTouchStartCapture={() => {
            swipeBlockedRef.current = false;
          }}
        >
          {viewMode === 'personal' ? (
            <PersonalTodayScreen
              headerOverride={<View />}
              linkedNestsMap={linkedNestsMap}
              renderNestAvatar={renderNestAvatar}
              onPressLinkedNests={onPressLinkedNests}
              onCalendarTouchStart={() => {
                swipeBlockedRef.current = true;
              }}
              topBanner={
                todayActivity ? <NestActivityBanner activity={todayActivity} onPress={openActivityInbox} /> : null
              }
            />
          ) : (
            <View style={styles.bodyWrap}>
              <View style={styles.accountEntryWrap}>
                <AccountEntryBanner compact onPress={() => router.push('/dazi/account')} />
              </View>
              <NestHome
                initialNestId={activeNestId}
                action={nestAction}
                actionKey={nestActionKey}
                onGoToProject={handleGoToProject}
              />
            </View>
          )}
        </View>
      </GestureDetector>
      <NestPawBanner banner={pawBanner} />
    </View>
  );
}

export default function TodayScreen() {
  if (!isDaziEnabled()) return <PersonalTodayScreen />;
  return <DualTodayScreen />;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bodyWrap: { flex: 1 },
  accountEntryWrap: { paddingHorizontal: inset.page, paddingBottom: space.xs },
  segmentWrap: { paddingHorizontal: inset.page, paddingBottom: space.sm },
  content: { paddingBottom: space.giant * 2 },
  list: { paddingHorizontal: inset.page, gap: inset.cardGap, marginTop: space.sm },
  row: { paddingHorizontal: inset.page, paddingTop: inset.cardGap },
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
  moodCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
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
