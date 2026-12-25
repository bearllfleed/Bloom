/**
 * 今日页（docs/window-journal/daily.jpg & interaction.md 3）：
 * 品牌行（日芽 + 新建 + 我的）→ 通栏窗景与日期叠加（可摸猫、全勤窗台开花）→ 七日条 →
 * 「今天的事 X / Y」与「全部项目 ›」→ 连续纸页习惯列表 → 底部暖色心情入口。
 * 搭子已升为一级页签，此处聚焦个人当下记录，保留关联搭子小头像与碰爪轻提示。
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions, type FlatList } from 'react-native';
import Animated, { ZoomIn, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { canShowDayMood } from '@/domain/achievement/presentation';
import { addDays, formatMonthDay, monthShortName, parseLocalDate, weekdayOf } from '@/domain/date';
import { formatFocus, type FocusSession } from '@/domain/focus';
import type { MoodEntity } from '@/domain/mood';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { moodCopy } from '@/copy/phase3';
import { isChineseLocale, useT } from '@/i18n';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { isDaziEnabled } from '@/features/dazi/gate';
import { markMessagesSeen, useSeenMessageCheck } from '@/features/dazi/nest/localDraft';
import { useNestState } from '@/features/dazi/nest/useNestClient';
import { NestPetAvatar } from '@/features/dazi/project/NestPetAvatar';
import { readMoodPath, writeMoodPath } from '@/features/mood/links';
import { Calendar } from '@/features/today/Calendar';
import { usePlanted } from '@/features/today/celebration';
import {
  NestActivityBanner,
  NestPawBanner,
  buildLinkedNestsMap,
  openLinkedNestsSheet,
  pickLatestTodayActivity,
  useNestPawBump,
} from '@/features/today/NestTodayFeed';
import { PerfectDayLayer, useDayFlight } from '@/features/today/PerfectDay';
import { TodayCard, closeActiveTodaySwipe, type LinkedNestBadge } from '@/features/today/TodayCard';
import { TodayEmpty } from '@/features/today/TodayEmpty';
import { TODAY_HEADER_HEIGHT, TodayHeader } from '@/features/today/TodayHeader';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { focusService, useFocusSession } from '@/services/focusService';
import { moodService } from '@/services/moodService';
import { getCalendarBounds, getDayView, type DayItem } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs, type CalendarMode } from '@/stores/prefsStore';
import { useTabNavigation } from '@/stores/tabNavigation';
import { useTodayStore } from '@/stores/todayStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { useUsingNativeTabBar } from '@/ui/components/tabBarMode';
import { useMotionReduced } from '@/ui/motion';
import { useScreenActive, useScreenActiveEffect } from '@/ui/motion/idle';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_CLEARANCE, duration, inset, space } from '@/ui/tokens';
import { GlassSurface } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { WindowScene } from '@/ui/windowJournal/WindowScene';

const plantEntry = ZoomIn.duration(duration.list);
const projectKey = (item: DayItem) => item.project.id;

function LiveFocusBannerText({ session }: { session: FocusSession }) {
  const { colors } = useTheme();
  const { t } = useT('today');
  const [now, setNow] = useState(clock.now);

  const active = useScreenActive();
  useEffect(() => {
    if (!active) return;
    setNow(clock.now());
    if (session.status !== 'running') return;
    const timer = setInterval(() => setNow(clock.now()), 500);
    return () => clearInterval(timer);
  }, [active, session]);

  const elapsed = focusService.elapsed(session, now);
  const label =
    session.status === 'review'
      ? t('focusBanner.review')
      : session.status === 'paused'
        ? t('focusBanner.paused')
        : t('focusBanner.running', {
            time: formatFocus(session.mode === 'timer' ? Math.max(0, session.target - elapsed) : elapsed),
          });

  return (
    <AppText variant="callout" color={colors.primary} style={[styles.allProjectsText, styles.countText]}>
      {label}
    </AppText>
  );
}

function SceneDateOverlay({ date, narrow }: { date: LocalDate; narrow: boolean }) {
  const { scheme, colors } = useTheme();
  const { t, tArray, locale } = useT('today');
  const { month, day } = parseLocalDate(date);
  const weekText = tArray('sceneDate.weekdays')[weekdayOf(date) - 1] ?? '';
  const inkColor = scheme === 'dark' ? colors.text : '#492F20';
  const chinese = isChineseLocale(locale);
  const body = (
    <>
      <View style={styles.dateNumRow}>
        {chinese ? (
          <>
            <AppText style={[styles.dateBigNum, narrow && styles.dateBigNumNarrow, { color: inkColor }]}>
              {month}
            </AppText>
            <AppText style={[styles.dateUnit, narrow && styles.dateUnitNarrow, { color: inkColor }]}>
              {t('sceneDate.monthUnit')}
            </AppText>
            <AppText style={[styles.dateBigNum, narrow && styles.dateBigNumNarrow, { color: inkColor }]}>{day}</AppText>
            <AppText style={[styles.dateUnit, narrow && styles.dateUnitNarrow, { color: inkColor }]}>
              {t('sceneDate.dayUnit')}
            </AppText>
          </>
        ) : (
          <>
            <AppText style={[styles.dateUnit, styles.dateUnitEn, narrow && styles.dateUnitNarrow, { color: inkColor }]}>
              {monthShortName(month, locale)}
            </AppText>
            <AppText style={[styles.dateBigNum, narrow && styles.dateBigNumNarrow, { color: inkColor }]}>{day}</AppText>
          </>
        )}
      </View>
      <AppText style={[styles.dateWeekday, !chinese && styles.dateWeekdayEn, { color: inkColor }]}>{weekText}</AppText>
    </>
  );
  if (scheme === 'dark') {
    return (
      <View pointerEvents="none" style={styles.dateOverlay}>
        <View style={[styles.dateOverlayDarkPill, { backgroundColor: colors.scrim }]}>{body}</View>
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={styles.dateOverlay}>
      {body}
    </View>
  );
}

function TodayMoodEntry({
  today,
  date,
  future,
  mood,
}: {
  today: LocalDate;
  date: LocalDate;
  future: boolean;
  mood: MoodEntity | null;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useT('today');
  if (!canShowDayMood({ future })) return null;

  const isToday = date === today;
  const summary = mood
    ? mood.text?.trim() ||
      (mood.face
        ? t(isToday ? 'moodEntry.withFaceToday' : 'moodEntry.withFaceOther', { face: moodCopy.faces[mood.face] })
        : t(isToday ? 'moodEntry.viewToday' : 'moodEntry.viewOther'))
    : t(isToday ? 'moodEntry.writeToday' : 'moodEntry.writeOther');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={mood ? moodCopy.dayRead : moodCopy.dayWrite}
      onPress={() => router.push(mood ? readMoodPath(mood.id) : writeMoodPath(date))}
      style={({ pressed }) => [styles.journalBar, { backgroundColor: colors.journalBg }, pressed && styles.pressed]}
    >
      <SpotIllustration spot="notebook" size={34} />
      <AppText variant="callout" color={colors.text} numberOfLines={1} style={styles.journalText}>
        {summary}
      </AppText>
      <JournalIcon name="right" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

export default function TodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height: screenHeight } = useWindowDimensions();
  const { colors } = useTheme();
  const { t } = useT('today');
  const usingNativeTabBar = useUsingNativeTabBar();
  const reduced = useMotionReduced();
  const sidePad = width < 360 ? inset.compactPage : inset.page;

  const selected = useTodayStore((s) => s.selectedDate);
  const jumpToken = useTodayStore((s) => s.jumpToken);
  const select = useTodayStore((s) => s.select);
  const backToToday = useTodayStore((s) => s.backToToday);
  const focusId = useTodayStore((s) => s.focusProjectId);
  const focusToken = useTodayStore((s) => s.focusToken);

  const calendarMode = usePrefs((s) => s.calendarMode);
  const calendarHome = usePrefs((s) => s.calendarHome);
  const weekStart = usePrefs((s) => s.weekStart);
  const updatePrefs = usePrefs((s) => s.update);
  const plantedId = usePlanted((s) => s.projectId);
  const clearPlanted = usePlanted((s) => s.clear);
  const scrollTopToken = useTabNavigation((s) => s.scrollTopToken.today);

  const session = useFocusSession((s) => s.session);
  const lastCompleted = useFocusSession((s) => s.lastCompleted);
  const scroll = useRef<FlatList<DayItem>>(null);
  const flight = useDayFlight();
  const [compactHeader, setCompactHeader] = useState(false);
  const scrollY = useSharedValue(0);
  const compactRef = useSharedValue(false);

  const view = useLiveQuery(() => getDayView(selected), [selected, weekStart], ['projects', 'checkins', 'clock']);
  const bounds = useLiveQuery(getCalendarBounds, [], ['projects', 'clock']);
  const dayMood = useLiveQuery(() => moodService.getForDate(selected), [selected], ['moods']);
  const startTodayTrace = useCommitPerfTrace('interaction.today', selected);

  // 搭子关联小头像与碰爪提示（仅开发门控开启时订阅）
  const daziEnabled = isDaziEnabled();
  const nestState = useNestState();
  const isMessageSeen = useSeenMessageCheck();
  const linkedNestsMap = useMemo(
    () => (daziEnabled ? buildLinkedNestsMap(nestState) : undefined),
    [daziEnabled, nestState],
  );
  const todayActivity = daziEnabled ? pickLatestTodayActivity(nestState, view.today, isMessageSeen) : null;
  const pawBanner = useNestPawBump(view.today, daziEnabled ? nestState : { ...nestState, connected: false, nests: [] });

  // 专注在收起状态自然到点时给一条轻提示（不强打断当前操作）
  const notifiedCompletedRef = useRef<string | null>(null);
  useScreenActiveEffect(
    (screenActive) => {
      if (!screenActive || !lastCompleted || lastCompleted.source !== 'auto') return;
      if (notifiedCompletedRef.current === lastCompleted.sessionId) return;
      notifiedCompletedRef.current = lastCompleted.sessionId;
      const mins = Math.max(1, Math.round(lastCompleted.totalSeconds / 60));
      const projName =
        view.items.find((i) => i.project.id === lastCompleted.projectId)?.project.name ?? t('focus.defaultTitle');
      overlay.toast(t('focus.loggedToast', { name: projName, count: mins }));
      focusService.clearCompleted();
    },
    [lastCompleted, t, view.items],
  );

  // 再次点「今日」页签回到顶部，保留日期和筛选
  const mountedScrollToken = useRef(scrollTopToken);
  useEffect(() => {
    if (mountedScrollToken.current === scrollTopToken) return;
    mountedScrollToken.current = scrollTopToken;
    scroll.current?.scrollToOffset({ offset: 0, animated: !reduced });
  }, [reduced, scrollTopToken]);

  const noProjects = view.empty === 'noProjects';
  const [sessionMode, setSessionMode] = useState<CalendarMode | null>(null);
  useEffect(() => setSessionMode(null), [calendarHome]);
  const mode = sessionMode ?? (noProjects ? 'week' : calendarHome === 'remember' ? calendarMode : calendarHome);
  const items = view.items;
  const targetIndex = items.findIndex((item) => item.project.id === (focusId ?? plantedId));
  const headerHeight = useRef(0);

  useScreenActiveEffect(
    (screenActive) => {
      if (!screenActive || (!focusId && !plantedId)) return;
      const frame = requestAnimationFrame(() => {
        if (targetIndex >= 0) {
          scroll.current?.scrollToIndex({ index: targetIndex, viewPosition: 0.45, animated: !reduced });
        }
      });
      const timer = setTimeout(() => {
        if (focusId) useTodayStore.getState().clearFocus();
        else clearPlanted();
      }, 1400);
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
      };
    },
    [clearPlanted, focusId, focusToken, plantedId, reduced, targetIndex],
  );

  const cancelFlight = flight.cancel;
  const changeMode = useCallback(
    (next: CalendarMode) => {
      cancelFlight();
      setSessionMode(next);
      if (calendarHome === 'remember') updatePrefs({ calendarMode: next });
    },
    [calendarHome, cancelFlight, updatePrefs],
  );

  useFocusEffect(
    useCallback(() => {
      closeActiveTodaySwipe(true);
      return () => {
        closeActiveTodaySwipe(true);
      };
    }, []),
  );

  const jumpToday = useCallback(() => {
    closeActiveTodaySwipe();
    cancelFlight();
    if (selected !== view.today) startTodayTrace();
    backToToday();
  }, [backToToday, cancelFlight, selected, startTodayTrace, view.today]);

  const selectDate = useCallback(
    (date: LocalDate) => {
      if (date === useTodayStore.getState().selectedDate) return;
      closeActiveTodaySwipe();
      cancelFlight();
      startTodayTrace();
      select(date);
    },
    [cancelFlight, select, startTodayTrace],
  );

  const openNestTab = useCallback(
    (nestId: string) => {
      router.navigate({ pathname: '/nest', params: { nestId } } as never);
    },
    [router],
  );

  const openActivityInbox = useCallback(() => {
    if (!todayActivity) return;
    if (!nestState.accountMode) markMessagesSeen([todayActivity.message.id]);
    router.navigate({ pathname: '/dazi', params: { inbox: '1', nestId: todayActivity.nest.id } });
  }, [nestState.accountMode, router, todayActivity]);

  const renderNestAvatar = useCallback((nest: LinkedNestBadge) => <NestPetAvatar pet={nest.pet} size={20} />, []);

  const onPressLinkedNests = useCallback(
    (project: ProjectEntity) => {
      const linked = linkedNestsMap?.get(project.id);
      if (!linked || linked.length === 0) return;
      openLinkedNestsSheet(project, linked, openNestTab);
    },
    [linkedNestsMap, openNestTab],
  );

  const handlePetCat = useCallback(() => {
    feedback.petAnimal();
    overlay.toast(t('petCatToast'), { durationMs: 2000 });
  }, [t]);

  // 小屏动态控制窗景高度，确保首屏可见至少两条完整项目操作（interaction.md 1.1）
  const sceneHeight = useMemo(() => {
    const usable = screenHeight - insets.top - insets.bottom;
    if (usable < 560) return Math.round(Math.min(width * 0.36, 132));
    return Math.round(Math.min(width / 2, usable * 0.24));
  }, [insets.bottom, insets.top, screenHeight, width]);

  const syncCompactHeader = useCallback((next: boolean) => {
    setCompactHeader((prev) => (prev === next ? prev : next));
  }, []);

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      const y = event.contentOffset.y;
      scrollY.value = y;
      const shouldCompact = y > sceneHeight - 16;
      if (shouldCompact !== compactRef.value) {
        compactRef.value = shouldCompact;
        scheduleOnRN(syncCompactHeader, shouldCompact);
      }
    },
  });

  const future = selected > view.today;
  const sectionHeading =
    selected === view.today
      ? t('section.today')
      : selected === addDays(view.today, -1)
        ? t('section.yesterday')
        : formatMonthDay(selected);

  const startFlight = flight.start;
  const renderItem = useCallback(
    ({ item, index }: { item: DayItem; index: number }) => (
      <Animated.View
        style={{ paddingHorizontal: sidePad }}
        entering={!reduced && item.project.id === plantedId ? plantEntry : undefined}
      >
        <TodayCard
          onPerfectToday={startFlight}
          item={item}
          date={selected}
          today={view.today}
          pulseToken={focusId === item.project.id ? focusToken : 0}
          linkedNests={linkedNestsMap?.get(item.project.id)}
          renderNestAvatar={renderNestAvatar}
          onPressLinkedNests={onPressLinkedNests}
          showDivider={index < items.length - 1 || !future}
        />
      </Animated.View>
    ),
    [
      focusId,
      focusToken,
      future,
      items.length,
      linkedNestsMap,
      onPressLinkedNests,
      plantedId,
      reduced,
      renderNestAvatar,
      selected,
      sidePad,
      startFlight,
      view.today,
    ],
  );

  const topBleed = insets.top + TODAY_HEADER_HEIGHT;

  return (
    <DotPaper>
      <View ref={flight.root} collapsable={false} style={styles.root}>
        <TodayHeader
          today={view.today}
          selectedDate={selected}
          compact={compactHeader}
          scrollY={scrollY}
          collapseAt={sceneHeight}
          topInset={insets.top}
          sceneKind="today"
        />

        <Animated.FlatList
          ref={scroll}
          data={items}
          renderItem={renderItem}
          keyExtractor={projectKey}
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={5}
          removeClippedSubviews={false}
          scrollEventThrottle={16}
          onScroll={handleScroll}
          onScrollBeginDrag={() => {
            closeActiveTodaySwipe();
            cancelFlight();
          }}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            scroll.current?.scrollToOffset({
              offset: headerHeight.current + averageItemLength * index,
              animated: false,
            });
          }}
          contentContainerStyle={{
            paddingBottom: usingNativeTabBar
              ? Math.max(insets.bottom + 24, 108)
              : Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_CLEARANCE + 16,
          }}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View
              onLayout={(event) => {
                headerHeight.current = event.nativeEvent.layout.height;
              }}
            >
              <WindowScene
                kind="today"
                height={sceneHeight}
                topBleed={topBleed}
                perfectBloom={selected === view.today && view.overview.isPerfect && view.items.length > 0}
                accessibilityLabel={t('petCatA11y', { date: formatMonthDay(selected) })}
                onPressPet={handlePetCat}
              >
                <SceneDateOverlay date={selected} narrow={width < 360} />
              </WindowScene>

              <Calendar
                todayMarkRef={flight.mark}
                onDragStart={cancelFlight}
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

              <ContentTransition value={selected} variant="date" style={{ paddingHorizontal: sidePad }}>
                {todayActivity ? (
                  <View style={styles.bannerWrap}>
                    <NestActivityBanner activity={todayActivity} onPress={openActivityInbox} />
                  </View>
                ) : null}

                {!noProjects ? (
                  <View style={styles.sectionHead}>
                    <View style={styles.sectionLeft}>
                      <AppText variant="title2" color={colors.text}>
                        {sectionHeading}
                      </AppText>
                      {view.overview.planned > 0 && !future ? (
                        <AppText variant="callout" tone="secondary" style={styles.countText}>
                          {`${view.overview.completed} / ${view.overview.planned}`}
                        </AppText>
                      ) : null}
                      {selected !== view.today ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={jumpToday}
                          hitSlop={6}
                          style={({ pressed }) => pressed && styles.pressed}
                        >
                          <GlassSurface variant="pill" borderRadius={14} isInteractive style={styles.todayPill}>
                            <AppText variant="micro" color={colors.primary} style={styles.todayPillText}>
                              {t('backToToday')}
                            </AppText>
                          </GlassSurface>
                        </Pressable>
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('allProjects')}
                      hitSlop={8}
                      onPress={() => router.push('/projects')}
                      style={({ pressed }) => [styles.allProjectsBtn, pressed && styles.pressed]}
                    >
                      <AppText variant="callout" color={colors.primary} style={styles.allProjectsText}>
                        {t('allProjects')}
                      </AppText>
                      <JournalIcon name="right" size={16} color={colors.primary} />
                    </Pressable>
                  </View>
                ) : null}

                {session && !items.some((i) => i.project.id === session.projectId) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push(`/focus/${session.projectId}`)}
                    style={({ pressed }) => [styles.focusBannerWrap, pressed && styles.pressed]}
                  >
                    <GlassSurface variant="pill" borderRadius={18} isInteractive style={styles.focusBanner}>
                      <View style={[styles.focusPulseDot, { backgroundColor: colors.petal }]} />
                      <View style={styles.focusBannerMain}>
                        <LiveFocusBannerText session={session} />
                      </View>
                      <JournalIcon name="right" size={16} color={colors.primary} />
                    </GlassSurface>
                  </Pressable>
                ) : null}

                {view.empty ? <TodayEmpty reason={view.empty} isToday={selected === view.today} /> : null}
              </ContentTransition>
            </View>
          }
          ListFooterComponent={
            !noProjects ? (
              <View style={{ paddingHorizontal: sidePad, paddingTop: space.md }}>
                <TodayMoodEntry today={view.today} date={selected} future={future} mood={dayMood} />
              </View>
            ) : undefined
          }
        />

        {selected === view.today && view.overview.isPerfect ? <PerfectDayLayer flight={flight.path} /> : null}
        <NestPawBanner banner={pawBanner} />
      </View>
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  dateOverlay: {
    position: 'absolute',
    left: '6%',
    top: '28%',
    maxWidth: '44%',
  },
  dateOverlayDarkPill: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dateNumRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  dateBigNum: {
    fontSize: 38,
    lineHeight: 42,
    fontWeight: '700',
    fontFamily: 'Georgia',
    letterSpacing: -1.5,
  },
  dateBigNumNarrow: {
    fontSize: 30,
    lineHeight: 34,
  },
  dateUnit: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    marginHorizontal: 3,
  },
  dateUnitEn: {
    marginLeft: 0,
    marginRight: 6,
  },
  dateUnitNarrow: {
    fontSize: 15,
  },
  dateWeekday: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: 2,
    marginTop: 4,
    marginLeft: 2,
  },
  dateWeekdayEn: {
    letterSpacing: 0.4,
  },
  bannerWrap: {
    marginTop: space.sm,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    minHeight: 42,
    gap: 8,
  },
  sectionLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flexShrink: 1,
  },
  countText: {
    fontVariant: ['tabular-nums'],
  },
  todayPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPillText: {
    fontWeight: '600',
  },
  allProjectsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
    paddingLeft: 8,
  },
  allProjectsText: {
    fontWeight: '600',
  },
  focusBannerWrap: {
    marginBottom: space.xs,
  },
  focusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    minHeight: 46,
  },
  focusBannerMain: {
    flex: 1,
  },
  focusPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  slotWrap: {
    marginVertical: space.xs,
  },
  emptySlot: {
    paddingVertical: space.md,
  },
  journalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    minHeight: 54,
  },
  journalText: {
    flex: 1,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
});
