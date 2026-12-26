/**
 * 今日页手账项目行（docs/window-journal/daily.jpg & interaction.md 3.2）：
 * - 连续纸页布局，项目间以细线分隔；
 * - 左侧 48 手绘物件，中间名称 + 带单位进度 + 180ms 细进度条，右侧单一动作胶囊或橙花「达标」；
 * - 专注计时中，胶囊时间与专注页实时同步倒计时；
 * - 首次跨过目标时原按钮位置开出一朵橙花（360ms），撤销立即回退；
 * - 左滑从右侧展开最多三个快捷按钮（改数值/补时/备注/明细、撤销、详情），一次仅展开一行。
 */
import { useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { formatFocus, type FocusSession } from '@/domain/focus';
import { formatUnit } from '@/domain/project';
import { formatValue } from '@/domain/quantity';
import type { Nest } from '@/domain/dazi/nest';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { blockReasonCopy, todayCopy } from '@/copy/today';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { focusLink } from '@/features/detail/focusLink';
import { translate, useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { focusService, useFocusSession } from '@/services/focusService';
import { healthWaterService } from '@/services/healthWaterService';
import type { DayItem } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { projectColorOf } from '@/ui/components/ProjectBadge';
import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useScreenActive } from '@/ui/motion/idle';
import { samplePress } from '@/ui/motion/pressTrace';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { PetalBurst } from '@/ui/components/PetalBurst';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { openAmount } from './AmountSheet';
import { blockedFeedback, checkInWithFeedback, undoLatestCheckIn } from './checkInFlow';

let activeSwipeable: SwipeableMethods | null = null;

/** 关闭当前已左滑展开的今日项目行（immediate=true 用于切页瞬间直接复位，避免弹簧被系统冻结） */
export function closeActiveTodaySwipe(immediate = false): void {
  if (immediate) {
    activeSwipeable?.reset?.();
  } else {
    activeSwipeable?.close();
  }
  activeSwipeable = null;
}

/** 格式化数字加千分位（如 1,250 / 2,000 ml） */
function formatDisplayAmount(value: number, measure: NonNullable<DayItem['state']['rule']['measure']>): string {
  const raw = formatValue(value, measure);
  const [intPart, decPart] = raw.split('.');
  const formattedInt = intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
}

/** 副文案：带单位与周期语义，明确区分「今天已打卡」与「周期已达标」 */
export function subtitleOf(item: DayItem, date: LocalDate, today: LocalDate): string {
  const { project, state } = item;
  if (date > today) return translate('card.planPreview', { ns: 'today' });
  const measure = state.rule?.measure;
  if (measure) {
    const goal = state.target ?? state.period?.target ?? 0;
    const achieved = state.period?.achieved ?? state.count;
    const achievedStr = formatDisplayAmount(achieved, measure);
    const goalStr = formatDisplayAmount(goal, measure);
    if (state.period) {
      const periodLabel = translate(state.period.period.type === 'week' ? 'card.thisWeek' : 'card.thisMonth', {
        ns: 'today',
      });
      return translate('card.periodProgress', {
        ns: 'today',
        period: periodLabel,
        achieved: achievedStr,
        goal: goalStr,
        unit: project.unit,
      });
    }
    return `${achievedStr} / ${goalStr} ${project.unit}`;
  }
  if (state.period) {
    const periodLabel = translate(state.period.period.type === 'week' ? 'card.thisWeek' : 'card.thisMonth', {
      ns: 'today',
    });
    const unit =
      state.period.unit === 'days'
        ? translate('card.dayUnit', { ns: 'today', count: state.period.target })
        : formatUnit(project.unit, state.period.target);
    const cycle = translate('card.periodProgress', {
      ns: 'today',
      period: periodLabel,
      achieved: state.period.achieved,
      goal: state.period.target,
      unit,
    });
    if (state.met) return translate('card.cycleMet', { ns: 'today', cycle });
    if (state.dayCompleted) return translate('card.doneTodayCycle', { ns: 'today', cycle });
    return cycle;
  }
  if (state.target !== null && state.target > 1) {
    return `${state.count} / ${state.target} ${formatUnit(project.unit, state.target)}`;
  }
  if (state.target === 1) {
    return translate('rule.perDayOnce', { ns: 'project' });
  }
  return state.count > 0
    ? translate('card.loggedCount', {
        ns: 'today',
        count: state.count,
        unit: formatUnit(project.unit, state.count),
      })
    : project.motto;
}

/** 进度条比例（仅按量、多次或周期项目且进度 > 0 时显示） */
function progressRatioOf(item: DayItem, date: LocalDate, today: LocalDate): number | null {
  if (date > today) return null;
  const { state } = item;
  const measure = state.rule?.measure;
  if (measure) {
    const goal = state.target ?? state.period?.target ?? 0;
    const achieved = state.period?.achieved ?? state.count;
    if (goal <= 0 || achieved <= 0) return null;
    return Math.min(1, achieved / goal);
  }
  if (state.period && state.period.target > 0 && state.period.achieved > 0) {
    return Math.min(1, state.period.achieved / state.period.target);
  }
  if (state.target !== null && state.target > 1 && state.count > 0) {
    return Math.min(1, state.count / state.target);
  }
  return null;
}

function LiveFocusPillLabel({ session }: { session: FocusSession }) {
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
  const display =
    session.status === 'review'
      ? t('focus.statusReview')
      : session.status === 'paused'
        ? t('focus.statusPaused')
        : formatFocus(session.mode === 'timer' ? Math.max(0, session.target - elapsed) : elapsed);
  return (
    <>
      <JournalIcon name="play" size={14} color={colors.primary} />
      <AppText variant="callout" color={colors.primary} style={styles.pillText}>
        {display}
      </AppText>
    </>
  );
}

interface SwipeActionItem {
  key: string;
  label: string;
  icon: UiIconName;
  tone: 'neutral' | 'emphasis' | 'primary';
  onPress: () => void;
}

const SWIPE_BTN_WIDTH = 58;
const SWIPE_BTN_GAP = 6;
const SWIPE_STRIP_PAD_LEFT = 10;

function swipeStripWidthOf(count: number): number {
  if (count <= 0) return 1;
  return SWIPE_STRIP_PAD_LEFT + count * SWIPE_BTN_WIDTH + (count - 1) * SWIPE_BTN_GAP;
}

function SwipeActionButton({
  action,
  index,
  total,
  stripWidth,
  translation,
  onInvoke,
}: {
  action: SwipeActionItem;
  index: number;
  total: number;
  stripWidth: number;
  translation: SharedValue<number>;
  onInvoke: (action: SwipeActionItem) => void;
}) {
  const { colors } = useTheme();
  const bg = action.tone === 'primary' ? colors.primary : action.tone === 'emphasis' ? colors.tabPill : colors.sunken;
  const fg = action.tone === 'primary' ? colors.onPrimary : action.tone === 'emphasis' ? colors.emphasis : colors.text;
  const rankFromRight = total - 1 - index;

  const btnStyle = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, -translation.value / stripWidth));
    const ease = p * p * (3 - 2 * p);
    const opacity = p <= 0.005 ? 0 : 0.08 + ease * 0.92;
    const scale = 0.9 + ease * 0.1;
    const translateX = (1 - ease) * (8 + rankFromRight * 10);
    return {
      opacity: p <= 0.02 ? 0 : opacity,
      transform: [{ translateX }, { scale }],
    };
  });

  return (
    <Animated.View style={[styles.swipeBtnWrap, btnStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action.label}
        onPress={() => onInvoke(action)}
        style={({ pressed }) => [styles.swipeBtn, { backgroundColor: bg }, pressed && styles.rowPressed]}
      >
        <Icon name={action.icon} size={18} color={fg} />
        <AppText variant="micro" color={fg} numberOfLines={1} style={styles.swipeBtnText}>
          {action.label}
        </AppText>
      </Pressable>
    </Animated.View>
  );
}

function SwipeActionsStrip({
  actions,
  stripWidth,
  translation,
  swipeProgress,
  onInvoke,
}: {
  actions: readonly SwipeActionItem[];
  stripWidth: number;
  translation: SharedValue<number>;
  swipeProgress: SharedValue<number>;
  onInvoke: (action: SwipeActionItem) => void;
}) {
  useAnimatedReaction(
    () => Math.max(0, Math.min(1, -translation.value / stripWidth)),
    (value) => {
      swipeProgress.value = value;
    },
  );

  return (
    <View style={styles.swipeStrip}>
      {actions.map((action, index) => (
        <SwipeActionButton
          key={action.key}
          action={action}
          index={index}
          total={actions.length}
          stripWidth={stripWidth}
          translation={translation}
          onInvoke={onInvoke}
        />
      ))}
    </View>
  );
}

export type LinkedNestBadge = Pick<Nest, 'id' | 'name' | 'pet' | 'petName'>;

export const TodayCard = memo(function TodayCard({
  item,
  date,
  today,
  pulseToken = 0,
  linkedNests,
  renderNestAvatar,
  onPressLinkedNests,
  onPerfectToday,
  onOpenDetail,
  showDivider = true,
}: {
  item: DayItem;
  date: LocalDate;
  today: LocalDate;
  pulseToken?: number;
  linkedNests?: readonly LinkedNestBadge[];
  renderNestAvatar?: (nest: LinkedNestBadge) => ReactNode;
  onPressLinkedNests?: (project: ProjectEntity) => void;
  onPerfectToday?: (card: ComponentRef<typeof View>, color: string) => void;
  onOpenDetail?: () => void;
  showDivider?: boolean;
}) {
  const router = useRouter();
  const { colors, checkinEffect } = useTheme();
  const [burst, setBurst] = useState(0);
  const { t } = useT('today');
  const { fontScale } = useWindowDimensions();
  const { project, state } = item;
  const activeSession = useFocusSession((s) => (s.session?.projectId === project.id ? s.session : null));
  const startCheckin = useCommitPerfTrace('interaction.checkin', state.count);
  const reduced = useMotionReduced();
  const color = projectColorOf(project.colorId);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const swipeRef = useRef<SwipeableMethods>(null);
  const swipeOpenRef = useRef(false);

  useEffect(
    () => () => {
      if (activeSwipeable && activeSwipeable === swipeRef.current) {
        activeSwipeable = null;
      }
    },
    [],
  );

  const pulse = useSharedValue(1);
  const bloomScale = useSharedValue(1);
  const swipeProgress = useSharedValue(0);
  const barRatio = useSharedValue(progressRatioOf(item, date, today) ?? 0);
  const isCompleted = state.dayCompleted || state.bloomed;
  const prevDoneRef = useRef({ done: isCompleted, date, projectId: project.id });
  const animate = !reduced && checkinEffect !== 'off';

  useEffect(() => {
    if (pulseToken === 0 || !animate) return;
    pulse.value = withSequence(withTiming(1.015, { duration: 160 }), withTiming(1, { duration: 200 }));
  }, [pulse, pulseToken, animate]);

  useEffect(() => {
    const nextRatio = progressRatioOf(item, date, today) ?? 0;
    barRatio.value = reduced ? nextRatio : withTiming(nextRatio, { duration: 180, easing: Easing.out(Easing.quad) });
  }, [barRatio, date, item, reduced, today]);

  useEffect(() => {
    const before = prevDoneRef.current;
    prevDoneRef.current = { done: isCompleted, date, projectId: project.id };
    if (!animate || !isCompleted || before.date !== date || before.projectId !== project.id) {
      setBurst(0);
      bloomScale.value = 1;
      return;
    }
    if (!before.done) {
      if (checkinEffect === 'blossom' || checkinEffect === 'leaves') setBurst(1);
      bloomScale.value = 0.4;
      bloomScale.value = withSequence(
        withTiming(1.22, { duration: 180, easing: Easing.out(Easing.back(2)) }),
        withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }),
      );
    }
  }, [bloomScale, date, animate, isCompleted, project.id, checkinEffect]);

  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const bloomStyle = useAnimatedStyle(() => ({ transform: [{ scale: bloomScale.value }] }));
  const barStyle = useAnimatedStyle(() => ({ width: `${Math.round(barRatio.value * 100)}%` }));
  const rowActionFadeStyle = useAnimatedStyle(() => {
    const raw = Math.max(0, Math.min(1, (swipeProgress.value - 0.05) / 0.53));
    const ease = raw * raw * (3 - 2 * raw);
    return {
      opacity: 1 - ease,
      transform: [{ scale: 1 - ease * 0.08 }],
    };
  });

  const measure = state.rule?.measure;
  const input = () => {
    if (measure)
      openAmount({
        project,
        date,
        measure,
        total: state.count,
        onPerfect: () => {
          if (anchor.current) onPerfectToday?.(anchor.current, color.base);
        },
      });
  };

  const swipeActions = useMemo<SwipeActionItem[]>(() => {
    const list: SwipeActionItem[] = [];
    const water = measure?.mode === 'amount' ? healthWaterService.day(project, date) : null;
    const canInput = Boolean(measure && date <= today && state.tapAction !== 'blocked');
    const canUndo = state.count > 0 && (!water || water.manual > 0);

    if (canInput && measure) {
      list.push({
        key: 'input',
        label: measure.mode === 'duration' ? t('card.swipeLogTime') : t('card.swipeEditAmount'),
        icon: 'edit',
        tone: 'neutral',
        onPress: input,
      });
    } else if (water) {
      list.push({
        key: 'water',
        label: t('card.swipeSource'),
        icon: 'note',
        tone: 'neutral',
        onPress: () => openDayRecords(project.id, date),
      });
    } else if (state.count > 0) {
      list.push({
        key: 'records',
        label: t('card.swipeRecords'),
        icon: 'note',
        tone: 'neutral',
        onPress: () => openDayRecords(project.id, date),
      });
    }

    if (canUndo) {
      list.push({
        key: 'undo',
        label: t('card.swipeUndo'),
        icon: 'undo',
        tone: 'emphasis',
        onPress: () => undoLatestCheckIn(project.id, date),
      });
    } else if (water && list.length < 2) {
      list.push({
        key: 'water',
        label: t('card.swipeSource'),
        icon: 'note',
        tone: 'neutral',
        onPress: () => openDayRecords(project.id, date),
      });
    }

    if (!onOpenDetail) {
      list.push({
        key: 'detail',
        label: t('card.swipeDetail'),
        icon: 'chevron-right',
        tone: 'primary',
        onPress: () => router.push(`/project/${project.id}`),
      });
    }
    return list.slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, measure, onOpenDetail, project, router, state.count, state.tapAction, t, today]);

  const blocked = date > today ? 'future' : state.tapAction === 'blocked' ? state.blockReason : null;

  const onCheckInPress = () => {
    if (blocked || state.tapAction === 'blocked') {
      if (blocked) blockedFeedback(blocked);
      return;
    }
    if (measure?.mode === 'duration') {
      if (date === today) router.push(focusLink(project.id));
      else input();
      return;
    }
    if (measure) {
      if (state.target !== null && state.dayCompleted) return openDayRecords(project.id, date);
      if (healthWaterService.day(project, date)?.source === 'health') return input();
      if (!measure.quick) return input();
    }
    if (state.tapAction === 'menu' || isCompleted) {
      openDayRecords(project.id, date);
      return;
    }
    const cancel = startCheckin();
    const saved = checkInWithFeedback(project, date, () => {
      if (anchor.current) onPerfectToday?.(anchor.current, color.base);
    });
    if (!saved) cancel();
  };

  const handleRowPress = () => {
    if (swipeOpenRef.current) {
      swipeRef.current?.close();
      return;
    }
    closeActiveTodaySwipe();
    if (onOpenDetail) onOpenDetail();
    else onCheckInPress();
  };

  const subtitle = subtitleOf(item, date, today);
  const ratio = progressRatioOf(item, date, today);
  const badges = linkedNests && linkedNests.length > 0 ? linkedNests.slice(0, 3) : null;
  const stacked = fontScale > 1.25;

  const actionNode = (() => {
    if (blocked) {
      return (
        <View style={styles.doneTag}>
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {blocked === 'future' ? t('card.tagPlanned') : t('card.tagRest')}
          </AppText>
        </View>
      );
    }
    if (measure?.mode === 'duration' && date === today && activeSession) {
      return (
        <View style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
          <LiveFocusPillLabel session={activeSession} />
        </View>
      );
    }
    if (isCompleted) {
      return (
        <Animated.View style={[styles.doneTag, bloomStyle]}>
          {burst > 0 && animate && (checkinEffect === 'blossom' || checkinEffect === 'leaves') ? (
            <PetalBurst
              trigger={burst}
              tone={checkinEffect === 'leaves' ? 'moss' : 'petal'}
              radius={checkinEffect === 'leaves' ? 24 : 32}
              count={checkinEffect === 'leaves' ? 6 : 8}
            />
          ) : null}
          <PoppyMark size={19} color={colors.petal} />
          <AppText variant="caption" color={colors.primary} style={styles.doneText}>
            {t('card.met')}
          </AppText>
        </Animated.View>
      );
    }
    if (measure?.mode === 'duration') {
      return (
        <View style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
          <JournalIcon name="play" size={14} color={colors.primary} />
          <AppText variant="callout" color={colors.primary} style={styles.pillText}>
            {date === today ? t('card.actionFocus') : t('card.actionLogTime')}
          </AppText>
        </View>
      );
    }
    if (measure) {
      const label = measure.quick ? `+ ${formatDisplayAmount(measure.quick, measure)}` : t('card.actionLog');
      return (
        <View style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
          <AppText variant="callout" color={colors.primary} style={styles.pillText}>
            {label}
          </AppText>
        </View>
      );
    }
    const pillLabel = state.target !== null && state.target > 1 ? '+ 1' : t('card.actionCheckIn');
    return (
      <View style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
        <AppText variant="callout" color={colors.primary} style={styles.pillText}>
          {pillLabel}
        </AppText>
      </View>
    );
  })();

  const actionHint = blocked
    ? blockReasonCopy[blocked]
    : isCompleted
      ? t('card.hintViewRecords')
      : measure?.mode === 'duration'
        ? t('card.hintFocus')
        : measure?.quick
          ? t('card.hintAddAmount', { amount: formatDisplayAmount(measure.quick, measure), unit: project.unit })
          : t('card.hintCheckIn');

  const rowContent = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('card.rowA11y', { name: project.name, subtitle, hint: actionHint })}
      accessibilityHint={onOpenDetail ? todayCopy.menuDetail : t('card.swipeHint')}
      accessibilityActions={swipeActions.map((a) => ({ name: a.key, label: a.label }))}
      onAccessibilityAction={(event) => {
        const matched = swipeActions.find((a) => a.key === event.nativeEvent.actionName);
        if (matched) matched.onPress();
      }}
      onPress={handleRowPress}
      onPressIn={onOpenDetail ? undefined : samplePress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.background },
        stacked && styles.rowStacked,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.rowTop}>
        <SpotIllustration iconId={project.iconId} name={project.name} size={48} />

        <View style={styles.mainText}>
          <View style={styles.nameRow}>
            <AppText variant="title3" color={colors.text} numberOfLines={2} style={styles.name}>
              {project.name}
            </AppText>
            {badges ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('card.nestBadgesA11y', { name: project.name })}
                hitSlop={8}
                onPress={(event) => {
                  event?.stopPropagation?.();
                  onPressLinkedNests?.(project);
                }}
                style={({ pressed }) => [styles.nestBadges, pressed && styles.rowPressed]}
              >
                {badges.map((nest, index) => (
                  <View key={nest.id} style={index > 0 ? styles.nestBadgeOverlap : undefined}>
                    {renderNestAvatar ? (
                      renderNestAvatar(nest)
                    ) : (
                      <View
                        style={[
                          styles.fallbackBadge,
                          { backgroundColor: colors.accentSoft, borderColor: colors.background },
                        ]}
                      >
                        <AppText variant="micro" color={colors.primary}>
                          {nest.pet === 'cat' ? t('card.petCatShort') : t('card.petDogShort')}
                        </AppText>
                      </View>
                    )}
                  </View>
                ))}
              </Pressable>
            ) : null}
          </View>
          <AppText variant="caption" tone="secondary" numberOfLines={2} style={styles.subtitle}>
            {subtitle}
          </AppText>
          {ratio !== null ? (
            <View style={[styles.track, { backgroundColor: colors.hairline }]}>
              <Animated.View style={[styles.trackFill, { backgroundColor: colors.primary }, barStyle]} />
            </View>
          ) : null}
        </View>

        {!stacked ? <Animated.View style={[styles.actionWrap, rowActionFadeStyle]}>{actionNode}</Animated.View> : null}
      </View>

      {stacked ? <Animated.View style={[styles.stackedAction, rowActionFadeStyle]}>{actionNode}</Animated.View> : null}
    </Pressable>
  );

  const stripWidth = swipeStripWidthOf(swipeActions.length);
  const renderRightActions = useCallback(
    (_progress: SharedValue<number>, translation: SharedValue<number>, methods: SwipeableMethods) => (
      <SwipeActionsStrip
        actions={swipeActions}
        stripWidth={stripWidth}
        translation={translation}
        swipeProgress={swipeProgress}
        onInvoke={(action) => {
          swipeOpenRef.current = false;
          if (activeSwipeable === swipeRef.current) activeSwipeable = null;
          if (action.key === 'detail') {
            swipeProgress.value = 0;
            methods.reset?.();
          } else {
            methods.close();
          }
          action.onPress();
        }}
      />
    ),
    [stripWidth, swipeActions, swipeProgress],
  );

  return (
    <Animated.View
      ref={anchor}
      collapsable={false}
      style={[
        pulseStyle,
        showDivider && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
      ]}
    >
      {swipeActions.length > 0 ? (
        <Swipeable
          ref={swipeRef}
          friction={1.15}
          rightThreshold={Math.round(stripWidth * 0.28)}
          dragOffsetFromRight={-12}
          overshootRight={false}
          animationOptions={{ mass: 1, damping: 28, stiffness: 260, overshootClamping: true }}
          onSwipeableOpenStartDrag={() => {
            if (activeSwipeable && activeSwipeable !== swipeRef.current) {
              activeSwipeable.close();
            }
          }}
          onSwipeableWillOpen={() => {
            if (activeSwipeable && activeSwipeable !== swipeRef.current) {
              activeSwipeable.close();
            }
            activeSwipeable = swipeRef.current;
            swipeOpenRef.current = true;
            feedback.select();
          }}
          onSwipeableClose={() => {
            swipeOpenRef.current = false;
            if (activeSwipeable === swipeRef.current) {
              activeSwipeable = null;
            }
          }}
          renderRightActions={renderRightActions}
        >
          {rowContent}
        </Swipeable>
      ) : (
        rowContent
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  row: {
    minHeight: 76,
    paddingVertical: 12,
    justifyContent: 'center',
  },
  rowStacked: {
    gap: 8,
  },
  rowPressed: {
    opacity: 0.68,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  mainText: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    flexShrink: 1,
    fontWeight: '600',
  },
  subtitle: {
    marginTop: 2,
  },
  track: {
    height: 5,
    borderRadius: 4,
    overflow: 'hidden',
    maxWidth: 155,
    marginTop: 7,
  },
  trackFill: {
    height: '100%',
    borderRadius: 4,
  },
  actionWrap: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  stackedAction: {
    alignSelf: 'flex-end',
  },
  pill: {
    minWidth: 74,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  pillText: {
    fontWeight: '600',
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  swipeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SWIPE_STRIP_PAD_LEFT,
    paddingVertical: 10,
    gap: SWIPE_BTN_GAP,
  },
  swipeBtnWrap: {
    height: 54,
  },
  swipeBtn: {
    width: SWIPE_BTN_WIDTH,
    height: '100%',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  swipeBtnText: {
    fontWeight: '600',
  },
  doneTag: {
    minWidth: 68,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  doneText: {
    fontWeight: '600',
    fontSize: 13,
  },
  nestBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  nestBadgeOverlap: { marginLeft: -6 },
  fallbackBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  options: { gap: space.sm },
});
