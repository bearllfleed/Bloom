/**
 * 项目详情（窗边日记手账版，对齐 secondary-projects.png 右图）：
 * 1. 顶栏与首屏 Hero：滚动收敛为完全不透字的实底暖纸，左侧宋体大标题 + 超大等宽主数字 + 达标橙花，
 *    右侧 94pt 手绘水粉物件，下方圆润进度条 + 单一核心按钮 + 素纸四宫格指标带；
 * 2. 中部统一「记录足迹」：用一组双弹簧 UnderlineTabs（趋势 / 月历 / 年度）合并原本打架的两套时间视图，
 *    手绘圆角柱图 + 橙花月历 + 全年 365 天暖纸网格年历；
 * 3. 底部「最近记录与心得」：移除首屏空「成绩记录」占位，有心得直接内嵌在记录下，素纸细线清爽收尾。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatMonthDay, monthShortName } from '@/domain/date';
import { formatUnit } from '@/domain/project';
import { formatValue } from '@/domain/quantity';
import { graduationCopy } from '@/copy/phase2';
import { detailCopy, projectsCopy } from '@/copy/project';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { isDaziEnabled } from '@/features/dazi/gate';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { ProjectNestCard } from '@/features/dazi/project/ProjectNestCard';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { focusLink } from '@/features/detail/focusLink';
import { ProjectCalendar } from '@/features/detail/ProjectCalendar';
import { QuantityTrend } from '@/features/detail/QuantityTrend';
import { WaterSourceCard } from '@/features/detail/WaterSourceCard';
import { recordTimeLabel } from '@/features/history/recordActions';
import { deleteProject, graduateEarly, pauseProject, resumeProject } from '@/features/projects/projectActions';
import { openAmount } from '@/features/today/AmountSheet';
import { checkInWithFeedback } from '@/features/today/checkInFlow';
import { translate, useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { useFocusSession } from '@/services/focusService';
import { healthWaterService } from '@/services/healthWaterService';
import { getDayRecords, getProjectSummary, getRecentRecords } from '@/services/queries';
import { projectYearCells } from '@/services/statsQuery';
import { overlay, type MenuItem } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { HeatGrid } from '@/ui/components/HeatGrid';
import { projectColorOf } from '@/ui/components/ProjectBadge';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StatTile } from '@/ui/components/StatTile';
import { RoundIconButton, TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, screenLayer, space } from '@/ui/tokens';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

type FootprintTab = 'trend' | 'month' | 'year';

function unitOf(unit: string, projectUnit: string, count: number): string {
  if (unit === 'week') return translate('detail.unitWeek', { ns: 'project', count });
  if (unit === 'month') return translate('detail.unitMonth', { ns: 'project', count });
  if (unit === 'times') return formatUnit(projectUnit, count);
  return translate('detail.unitDay', { ns: 'project', count });
}

function formatWithCommas(raw: string): string {
  const [intPart, decPart] = raw.split('.');
  const formatted = (intPart ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== undefined ? `${formatted}.${decPart}` : formatted;
}

function ProjectYear({
  year,
  cells,
  doneColor,
}: {
  year: number;
  cells: ReturnType<typeof projectYearCells>;
  doneColor: string;
}) {
  const { colors } = useTheme();
  const { t, locale } = useT('project');
  const { width } = useWindowDimensions();
  const available = Math.max(200, width - inset.page * 2);
  const cellSize = 9;
  const gap = 3;
  const columns = Math.max(12, Math.floor((available + gap) / (cellSize + gap)));
  const doneCount = useMemo(() => cells.filter((cell) => cell.state === 'done').length, [cells]);
  const rows = useMemo(() => {
    // 全部 365 天均铺暖纸浅底槽（level 0），未达标计划日（level 1），已达标点亮（level 2）
    const levels = cells.map(({ state }) => ({
      level: state === 'done' ? 2 : state === 'missed' ? 1 : 0,
    }));
    return Array.from({ length: Math.ceil(levels.length / columns) }, (_, index) =>
      levels.slice(index * columns, (index + 1) * columns),
    );
  }, [cells, columns]);

  return (
    <View style={styles.yearBlock}>
      <View style={styles.yearHead}>
        <AppText variant="callout" color={colors.text} style={styles.bold}>
          {t('detail.yearSummary', { year, count: doneCount })}
        </AppText>
        <View style={styles.yearLegend}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: colors.sunken }]} />
            <AppText variant="micro" tone="muted">
              {t('detail.yearLegendMissed')}
            </AppText>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: doneColor }]} />
            <AppText variant="micro" tone="muted">
              {t('detail.yearLegendDone')}
            </AppText>
          </View>
        </View>
      </View>
      <View style={styles.yearHeat}>
        <HeatGrid
          rows={rows}
          palette={[colors.sunken, colors.missedDot, doneColor]}
          cell={cellSize}
          gapX={gap}
          gapY={gap}
        />
      </View>
      <View style={styles.yearAxis}>
        {[1, 4, 7, 10, 12].map((m) => (
          <AppText key={m} variant="micro" tone="muted">
            {monthShortName(m, locale)}
          </AppText>
        ))}
      </View>
    </View>
  );
}

export default function ProjectDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('project');
  const { id } = useLocalSearchParams<{ id: string }>();
  const weekStart = usePrefs((s) => s.weekStart);
  const summary = useLiveQuery(() => getProjectSummary(id), [id, weekStart], ['projects', 'checkins', 'clock']);
  const today = clock.today();
  const live = useFocusSession((s) => s.session?.projectId === id);
  const day = useLiveQuery(() => getDayRecords(id, today), [id, weekStart, today], ['projects', 'checkins', 'clock']);
  const recent = useLiveQuery(() => getRecentRecords(id, 5), [id], ['checkins']);

  const latestMeasure = summary?.project.ruleVersions.at(-1)?.rule.measure ?? null;
  const [view, setView] = useState<FootprintTab>(() => (latestMeasure ? 'trend' : 'month'));
  const activeTab: FootprintTab = !latestMeasure && view === 'trend' ? 'month' : view;

  const reduced = useMotionReduced();
  const scrollY = useSharedValue(0);
  const titleTrigger = useSharedValue(64);
  const heroTitleWidth = useSharedValue(0);
  const year = Number(clock.today().slice(0, 4));
  const yearCells = useLiveQuery(
    () => (activeTab === 'year' ? projectYearCells(id, year) : []),
    [id, activeTab, year],
    ['projects', 'checkins', 'clock'],
  );
  const moreAnchor = useRef<ComponentRef<typeof View>>(null);

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  // 滚过顶栏即收敛为 100% 实底暖纸，彻底杜绝顶栏透字重影
  const barBackdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [4, 24], [0, 1], Extrapolation.CLAMP),
  }));

  const barHairlineStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [12, 32], [0, 1], Extrapolation.CLAMP),
  }));

  const defaultTitleStyle = useAnimatedStyle(() => {
    const start = Math.max(12, titleTrigger.value - 36);
    const end = Math.max(start + 24, titleTrigger.value);
    return {
      opacity: interpolate(scrollY.value, [start, end], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: reduced ? 0 : interpolate(scrollY.value, [start, end], [0, -7], Extrapolation.CLAMP) }],
    };
  });

  const projectTitleStyle = useAnimatedStyle(() => {
    const start = Math.max(20, titleTrigger.value - 24);
    const end = Math.max(start + 24, titleTrigger.value + 12);
    return {
      opacity: interpolate(scrollY.value, [start, end], [0, 1], Extrapolation.CLAMP),
      transform: [{ translateY: reduced ? 0 : interpolate(scrollY.value, [start, end], [7, 0], Extrapolation.CLAMP) }],
    };
  });

  const heroTitleStyle = useAnimatedStyle(() => {
    if (reduced) {
      return { transform: [{ translateX: 0 }, { scale: 1 }] };
    }
    const scale = interpolate(scrollY.value, [-72, 0], [1.05, 1], Extrapolation.CLAMP);
    const translateX = -((1 - scale) * heroTitleWidth.value) / 2;
    return {
      transform: [{ translateX }, { scale }],
    };
  });

  if (!summary) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <TopBar onBack={() => router.back()} />
        <EmptyState message={t('detail.notFound')} mood="puzzled" />
      </View>
    );
  }
  const { project, status } = summary;
  const color = projectColorOf(project.colorId);

  const state = day?.state;
  const measure = state?.rule?.measure;
  const duration = measure?.mode === 'duration';
  const value = state?.period?.achieved ?? state?.count ?? 0;
  const target = state?.period?.target ?? state?.target ?? 0;
  const unit =
    state?.period?.unit === 'days'
      ? t('detail.unitDay', { count: target || value })
      : formatUnit(project.unit, target || value);
  const format = (n: number) => formatWithCommas(measure ? formatValue(n, measure) : String(n));
  const period = state?.period
    ? state.period.period.type === 'week'
      ? t('detail.periodWeek')
      : t('detail.periodMonth')
    : t('detail.periodToday');
  const record = () => openDayRecords(id, today);
  const inspect = Boolean(state?.dayCompleted || state?.bloomed || state?.tapAction === 'menu');
  const custom =
    measure &&
    (!measure.quick || (measure.mode === 'amount' && healthWaterService.day(project, today)?.source === 'health'));

  const footprintOptions: readonly { value: FootprintTab; label: string }[] = latestMeasure
    ? [
        { value: 'trend', label: t('detail.tabTrend') },
        { value: 'month', label: t('detail.tabMonth') },
        { value: 'year', label: t('detail.tabYear') },
      ]
    : [
        { value: 'month', label: t('detail.tabMonth') },
        { value: 'year', label: t('detail.tabYear') },
      ];

  const openMore = () => {
    const items: MenuItem[] = [];
    if (isDaziEnabled() && status === 'active') {
      items.push({
        label: t('detail.shareWithDazi'),
        icon: 'share',
        onPress: () => openNestProjects({ mode: 'share', projectId: project.id }),
      });
    }
    if (status === 'active')
      items.push({ label: projectsCopy.pause, icon: 'moon', onPress: () => pauseProject(project) });
    if (status === 'paused')
      items.push({ label: projectsCopy.resume, icon: 'sun', onPress: () => resumeProject(project) });
    if (status === 'active' || status === 'paused') {
      items.push({
        label: graduationCopy.early,
        icon: 'graduation',
        onPress: () => {
          void graduateEarly(project);
        },
      });
    }
    if (status === 'graduated') {
      items.push({
        label: graduationCopy.review,
        icon: 'graduation',
        onPress: () => router.push(`/project/${project.id}/review`),
      });
      items.push({
        label: graduationCopy.again,
        icon: 'plus',
        onPress: () => router.push({ pathname: '/project/new', params: { from: project.id } }),
      });
    }
    items.push({
      label: projectsCopy.delete,
      icon: 'trash',
      destructive: true,
      onPress: () => {
        void deleteProject(project).then((deleted) => deleted && router.back());
      },
    });
    moreAnchor.current?.measureInWindow((_x: number, y: number, _w: number, h: number) =>
      overlay.openMenu(items, y + h),
    );
  };

  const topBarHeight = insets.top + 56;
  const progressPct = target > 0 ? Math.min(100, (100 * value) / target) : 0;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <DotPaper>
        <View style={[styles.floatingTopBar, { paddingTop: insets.top }]}>
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }, barBackdropStyle]}
          />
          <View style={styles.floatingBarInner}>
            <View style={styles.floatingSide}>
              <RoundIconButton icon="back" onPress={() => router.back()} label={t('actions.back', { ns: 'common' })} />
            </View>
            <View style={styles.floatingTitleBox} pointerEvents="none">
              <Animated.View style={[styles.floatingTitleLayer, defaultTitleStyle]}>
                <AppText variant="title2" numberOfLines={1} style={styles.floatingTitleText}>
                  {detailCopy.title}
                </AppText>
              </Animated.View>
              <Animated.View style={[styles.floatingTitleLayer, projectTitleStyle]}>
                <AppText variant="title2" numberOfLines={1} style={styles.floatingTitleText} accessibilityRole="header">
                  {project.name}
                </AppText>
              </Animated.View>
            </View>
            <View style={[styles.floatingSide, styles.floatingRight]}>
              <RoundIconButton
                icon="edit"
                label={projectsCopy.edit}
                onPress={() => router.push(`/project/${project.id}/edit`)}
              />
              <View ref={moreAnchor} collapsable={false}>
                <RoundIconButton icon="more" label={detailCopy.more} onPress={openMore} />
              </View>
            </View>
          </View>
          <Animated.View
            pointerEvents="none"
            style={[styles.floatingHairline, { backgroundColor: colors.hairline }, barHairlineStyle]}
          />
        </View>

        <Animated.ScrollView
          contentContainerStyle={[styles.content, { paddingTop: topBarHeight + space.md }]}
          scrollEventThrottle={16}
          onScroll={handleScroll}
          showsVerticalScrollIndicator={false}
        >
          {/* 第一层：手绘 Hero + 今日进度 + 核心动作 + 素纸四指标 */}
          <View style={styles.heroBlock}>
            <View style={styles.heroRow}>
              <View style={styles.heroLeft}>
                <Animated.View
                  style={heroTitleStyle}
                  onLayout={({ nativeEvent: { layout } }) => {
                    heroTitleWidth.value = layout.width;
                    titleTrigger.value = Math.max(48, layout.y + layout.height + space.md);
                  }}
                >
                  <AppText variant="title1" numberOfLines={2}>
                    {project.name}
                  </AppText>
                </Animated.View>
                <AppText variant="caption" tone="secondary">
                  {summary.ruleText}
                </AppText>
                {day?.inRange && status === 'active' ? (
                  <View style={styles.todayMetric}>
                    <View style={styles.periodTagRow}>
                      <AppText variant="caption" tone="link" style={styles.bold}>
                        {period}
                      </AppText>
                      {inspect ? (
                        <View style={styles.doneBadge}>
                          <PoppyMark size={15} color={colors.petal} />
                          <AppText variant="caption" color={colors.emphasis} style={styles.bold}>
                            {t('detail.goalMet')}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.bigNumRow}>
                      <AppText variant="numberXL">{format(value)}</AppText>
                      <AppText variant="callout" tone="secondary" style={styles.bigNumUnit}>
                        {target ? `/ ${format(target)} ${unit}` : unit}
                      </AppText>
                    </View>
                  </View>
                ) : null}
              </View>
              <SpotIllustration iconId={project.iconId} name={project.name} size={94} />
            </View>

            {status === 'active' && day?.inRange && target > 0 ? (
              <View style={[styles.progressTrack, { backgroundColor: colors.sunken }]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${progressPct}%`,
                      backgroundColor: inspect ? colors.petal : colors.chartBar,
                    },
                  ]}
                />
              </View>
            ) : null}

            {duration ? (
              <CandyButton
                label={
                  live
                    ? t('detail.resumeFocus')
                    : status === 'active'
                      ? t('detail.startFocus')
                      : t('detail.focusAndLog')
                }
                onPress={() => router.push(focusLink(id))}
              />
            ) : status === 'active' && state && state.tapAction !== 'blocked' ? (
              <CandyButton
                variant={inspect ? 'secondary' : 'primary'}
                label={
                  inspect
                    ? t('detail.viewTodayRecords')
                    : custom
                      ? t('detail.enterAmount')
                      : measure?.quick
                        ? `+ ${format(measure.quick)} ${project.unit}`
                        : t('detail.logOnce')
                }
                onPress={() => {
                  if (inspect) return record();
                  if (custom && measure) return openAmount({ project, date: today, measure, total: state.count });
                  checkInWithFeedback(project, today);
                }}
              />
            ) : null}
            {status === 'paused' ? (
              <CandyButton label={t('detail.resumeProject')} onPress={() => resumeProject(project)} />
            ) : null}
            {project.motto ? (
              <AppText variant="caption" tone="secondary" style={styles.motto}>
                {t('detail.mottoQuote', { motto: project.motto })}
              </AppText>
            ) : null}
          </View>

          {/* 素纸四指标带（细线分隔，不套白卡） */}
          <View style={[styles.statsBand, { borderColor: colors.hairline }]}>
            <StatTile
              label={projectsCopy.streak}
              value={summary.streak.current}
              unit={unitOf(summary.streak.unit, project.unit, summary.streak.current)}
              size="M"
              countUpKey={`detail-streak:${project.id}`}
            />
            <StatTile
              label={projectsCopy.bestStreak}
              value={summary.streak.best}
              unit={unitOf(summary.streak.unit, project.unit, summary.streak.best)}
              size="M"
              countUpKey={`detail-best:${project.id}`}
            />
            <StatTile
              label={projectsCopy.rate}
              value={summary.rate.rate === null ? 0 : Math.round(summary.rate.rate * 100)}
              unit={summary.rate.rate === null ? '—' : '%'}
              size="M"
              countUpKey={`detail-rate:${project.id}`}
            />
            <StatTile
              label={projectsCopy.total}
              value={summary.total.value}
              unit={unitOf(summary.total.unit, project.unit, summary.total.value)}
              size="M"
              countUpKey={`detail-total:${project.id}`}
            />
          </View>

          {summary.journey ? (
            <View style={[styles.journeyBox, { backgroundColor: colors.sunken }]}>
              <View style={styles.vine}>
                {Array.from({ length: Math.min(summary.journey.total, 24) }, (_, index) => {
                  const grown =
                    index <
                    Math.round((summary.journey!.day / summary.journey!.total) * Math.min(summary.journey!.total, 24));
                  return (
                    <View
                      key={index}
                      style={[styles.leaf, { backgroundColor: grown ? colors.chartBar : colors.hairline }]}
                    />
                  );
                })}
              </View>
              <AppText variant="caption" tone="secondary">
                {status === 'graduated'
                  ? graduationCopy.vineDone(summary.journey.total)
                  : graduationCopy.vineLeft(
                      summary.journey.day,
                      summary.journey.total,
                      Math.max(0, summary.journey.total - summary.journey.day),
                    )}
              </AppText>
            </View>
          ) : null}

          {/* 第二层：统一「记录足迹」双弹簧下划线 Tab（趋势 / 月历 / 年度） */}
          <View style={styles.footprintSection}>
            <AppText variant="title2">{t('detail.footprintTitle')}</AppText>
            <SegmentedControl underline options={footprintOptions} value={activeTab} onChange={setView} />
            <ContentTransition value={activeTab} style={styles.footprintBody}>
              {activeTab === 'trend' && latestMeasure ? (
                <QuantityTrend project={project} measure={latestMeasure} />
              ) : activeTab === 'month' ? (
                <ProjectCalendar
                  projectId={project.id}
                  today={today}
                  weekStart={weekStart}
                  flowerColor={color.base}
                  unit={project.unit}
                />
              ) : (
                <ProjectYear year={year} cells={yearCells} doneColor={colors.primary} />
              )}
            </ContentTransition>
          </View>

          <View style={styles.extraCards}>
            <WaterSourceCard project={project} />
            {isDaziEnabled() ? <ProjectNestCard projectId={project.id} active={status === 'active'} /> : null}
          </View>

          {/* 第三层：最近记录与手账心得（不展示空的成绩记录区块） */}
          <View style={styles.recentSection}>
            <View style={styles.recentHead}>
              <AppText variant="title2">{detailCopy.recent}</AppText>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => router.push({ pathname: '/history', params: { projectId: project.id } })}
                style={({ pressed }) => [styles.seeAll, pressed && styles.pressed]}
              >
                <AppText variant="callout" tone="link">
                  {detailCopy.seeAll}
                </AppText>
                <Icon name="chevron-right" size={16} color={colors.link} />
              </Pressable>
            </View>

            {recent.length === 0 ? (
              <View style={[styles.emptyRecent, { borderTopColor: colors.hairline }]}>
                <SpotIllustration spot="notebook" size={44} />
                <AppText variant="callout" tone="secondary">
                  {detailCopy.noRecent}
                </AppText>
              </View>
            ) : (
              <View style={[styles.recentList, { borderTopColor: colors.hairline }]}>
                {recent.map((item, index) => (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openDayRecords(project.id, item.date)}
                    key={item.id}
                    style={({ pressed }) => [
                      styles.recentItem,
                      index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.recentMainRow}>
                      <View style={styles.recentLeft}>
                        <AppText variant="callout" color={colors.text} style={styles.recentDate}>
                          {formatMonthDay(item.date)}
                        </AppText>
                        <AppText variant="numberS" tone="secondary">
                          {recordTimeLabel(item)}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          {item.sessionId
                            ? t('source.focus')
                            : item.source === 'app'
                              ? t('source.manual')
                              : item.source === 'widget'
                                ? t('source.widgetShort')
                                : t('source.reminderShort')}
                        </AppText>
                      </View>
                      <AppText variant="numberS" color={colors.text} style={styles.bold}>
                        {format(item.valueMinor ?? 1)} {formatUnit(project.unit, item.valueMinor ?? 1)}
                      </AppText>
                    </View>
                    {item.note ? (
                      <AppText variant="caption" tone="secondary" numberOfLines={2} style={styles.recentNote}>
                        {t('detail.noteQuote', { note: item.note })}
                      </AppText>
                    ) : null}
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </Animated.ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  floatingTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: screenLayer.header,
  },
  floatingBarInner: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: inset.page,
  },
  floatingSide: {
    width: 98,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  floatingRight: {
    justifyContent: 'flex-end',
  },
  floatingTitleBox: {
    flex: 1,
    height: 40,
    justifyContent: 'center',
  },
  floatingTitleLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingTitleText: {
    textAlign: 'center',
  },
  floatingHairline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  content: {
    paddingHorizontal: inset.page,
    gap: 22,
    paddingBottom: space.giant,
  },
  heroBlock: { gap: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroLeft: { flex: 1, gap: 4 },
  todayMetric: { marginTop: 6, gap: 2 },
  periodTagRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  doneBadge: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  bigNumRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  bigNumUnit: { fontVariant: ['tabular-nums'] },
  progressTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: 7, borderRadius: 4 },
  motto: { marginTop: -4 },
  statsBand: {
    flexDirection: 'row',
    gap: space.sm,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  journeyBox: {
    borderRadius: radius.card,
    padding: 14,
    gap: 8,
  },
  vine: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  leaf: { width: 14, height: 10, borderRadius: 6 },
  footprintSection: { gap: 10 },
  footprintBody: { paddingTop: 4 },
  yearBlock: { gap: 10 },
  yearHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  yearLegend: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 9, height: 9, borderRadius: 2.5 },
  yearHeat: { alignItems: 'center' },
  yearAxis: { flexDirection: 'row', justifyContent: 'space-between' },
  extraCards: { gap: space.md },
  recentSection: { gap: 10 },
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 36 },
  emptyRecent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  recentList: { borderTopWidth: StyleSheet.hairlineWidth },
  recentItem: { paddingVertical: 12, gap: 4 },
  recentMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  recentLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  recentDate: { width: 62 },
  recentNote: { paddingLeft: 2 },
  bold: { fontWeight: '600' },
  pressed: { opacity: 0.68 },
});
