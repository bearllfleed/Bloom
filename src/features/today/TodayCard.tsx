/**
 * 今日页项目卡片（第 1 期 1-2"项目卡片"）：左贴纸图标、中名称与副文案、右花苞按钮。
 * - 完成后底色从花苞中心圆形扩散为项目浅色（M02 卡片部分）。
 */
import { focusLink } from '@/features/detail/focusLink';
import { formatValue } from '@/domain/quantity';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { openAmount } from './AmountSheet';
import { healthWaterService } from '@/services/healthWaterService';
import { useRouter } from 'expo-router';
import { memo, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { formatClock, formatMonthDay } from '@/domain/date';
import type { Nest } from '@/domain/dazi/nest';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { blockReasonCopy, todayCopy } from '@/copy/today';
import { haptics } from '@/platform/haptics';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import type { DayItem } from '@/services/queries';
import { overlay, type MenuItem } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { BloomButton } from '@/ui/components/BloomButton';
import { CandyButton } from '@/ui/components/CandyButton';
import { ProjectBadge, projectColorOf } from '@/ui/components/ProjectBadge';
import { RippleFill } from '@/ui/components/RippleFill';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { StickerCard } from '@/ui/components/StickerCard';
import { useMotionReduced } from '@/ui/motion';
import { samplePress } from '@/ui/motion/pressTrace';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import {
  blockedFeedback,
  checkInWithFeedback,
  editLatestNote,
  undoDayCheckIns,
  undoLatestCheckIn,
} from './checkInFlow';

const BUTTON = 52;

function openUndoOptions({ project, state }: DayItem, date: LocalDate) {
  let handled = false;
  overlay.hideToast();
  overlay.openSheet((close) => {
    const choose = (action?: () => void) => {
      if (handled) return;
      handled = true;
      close();
      action?.();
    };
    return (
      <View style={styles.options}>
        <SheetTitle title={project.name} subtitle={todayCopy.undoSummary(formatMonthDay(date), state.count)} />
        <CandyButton
          label={todayCopy.menuUndo}
          sound={false}
          onPress={() => choose(() => undoLatestCheckIn(project.id, date))}
        />
        <CandyButton
          label={todayCopy.undoAll}
          variant="danger"
          onPress={() => choose(() => undoDayCheckIns(project, date))}
        />
        <CandyButton label={todayCopy.cancel} variant="text" onPress={() => choose()} />
      </View>
    );
  });
}

/** 副文案：周期型看周期进度，按天计数的看当天进度，其余显示鼓励语 */
export function subtitleOf(item: DayItem, date: LocalDate, today: LocalDate): string {
  const { project, state, lastCheckedAt } = item;
  if (date > today) return project.motto;
  const measure = state.rule?.measure;
  if (measure) {
    const goal = state.target ?? state.period?.target ?? 0;
    return (
      formatValue(state.period?.achieved ?? state.count, measure) +
      ' / ' +
      formatValue(goal, measure) +
      ' ' +
      project.unit +
      (state.period
        ? state.period.period.type === 'week'
          ? ' · 本周'
          : ' · 本月'
        : state.dayCompleted
          ? ' · 已完成'
          : measure.quick
            ? ' · +' + formatValue(measure.quick, measure)
            : ' · 记一笔')
    );
  }
  if (state.period) {
    const label = state.period.period.type === 'week' ? '本周' : '本月';
    if (state.met) return `${label}已达标`;
    const unit = state.period.unit === 'days' ? '天' : project.unit;
    return `${label} ${state.period.achieved}/${state.period.target} ${unit}`;
  }
  if (state.dayCompleted && lastCheckedAt !== null) return `已完成 ${formatClock(lastCheckedAt)}`;
  if (state.target !== null && state.target > 1) {
    if (state.count > 0 && state.target <= 99) return '还差 ' + (state.target - state.count) + ' ' + project.unit;
    return `${date === today ? '今天' : '这天'} ${state.count}/${state.target} ${project.unit}`;
  }
  return project.motto;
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
}: {
  item: DayItem;
  date: LocalDate;
  today: LocalDate;
  /** 变化时把卡片轻轻弹一下，用来响应通知点击 */
  pulseToken?: number;
  linkedNests?: readonly LinkedNestBadge[];
  renderNestAvatar?: (nest: LinkedNestBadge) => ReactNode;
  onPressLinkedNests?: (project: ProjectEntity) => void;
  onPerfectToday?: (card: ComponentRef<typeof View>, color: string) => void;
  onOpenDetail?: () => void;
}) {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { project, state } = item;
  const startCheckin = useCommitPerfTrace('interaction.checkin', state.count);
  const reduced = useMotionReduced();
  const color = projectColorOf(project.colorId);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const scale = useSharedValue(1);
  useEffect(() => {
    if (pulseToken === 0 || reduced) return;
    scale.value = withSequence(withTiming(1.02, { duration: 180 }), withTiming(1, { duration: 220 }));
  }, [pulseToken, reduced, scale]);
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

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
  const openMenu = (withDetail: boolean) => {
    const items: MenuItem[] = [];
    const water = measure?.mode === 'amount' ? healthWaterService.day(project, date) : null;
    if (water) items.push({ label: '查看饮水来源', icon: 'note', onPress: () => openDayRecords(project.id, date) });
    if (measure && date <= today && state.tapAction !== 'blocked')
      items.push({ label: measure.mode === 'duration' ? '手动补时' : '输入其他数值', icon: 'edit', onPress: input });
    if (state.count > 0 && (!water || water.manual > 0)) {
      items.push({ label: todayCopy.menuUndo, icon: 'undo', onPress: () => undoLatestCheckIn(project.id, date) });
      if (project.noteEnabled) {
        items.push({ label: todayCopy.menuNote, icon: 'note', onPress: () => editLatestNote(project, date) });
      }
    }
    if (withDetail) {
      items.push({
        label: todayCopy.menuDetail,
        icon: 'chevron-right',
        onPress: onOpenDetail ?? (() => router.push(`/project/${project.id}`)),
      });
    }
    if (!items.length) return;
    anchor.current?.measureInWindow((_x: number, y: number, _w: number, h: number) =>
      overlay.openMenu(items, y + h / 2),
    );
  };

  const blocked = date > today ? 'future' : state.tapAction === 'blocked' ? state.blockReason : null;
  const single = state.count === 1 && state.target === 1;
  const onCheckInPress = () => {
    if (blocked || state.tapAction === 'blocked') {
      haptics.warning();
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
    if (state.tapAction === 'menu') {
      if (onOpenDetail) openMenu(false);
      else if (single) undoLatestCheckIn(project.id, date);
      else openUndoOptions(item, date);
      return;
    }
    const cancel = startCheckin();
    const saved = checkInWithFeedback(project, date, () => {
      if (anchor.current) onPerfectToday?.(anchor.current, color.base);
    });
    if (!saved) cancel();
  };

  const subtitle = subtitleOf(item, date, today);
  const showCount = !measure && date <= today && state.count > 0 && (state.target !== 1 || state.count > 1);
  const countLabel = showCount ? `，当天已打卡 ${state.count} 次` : '';
  const tint = scheme === 'dark' ? `${color.base}2E` : color.tint;
  const reach = Math.hypot(size.width, size.height);
  const badges = linkedNests && linkedNests.length > 0 ? linkedNests.slice(0, 3) : null;

  return (
    <Animated.View ref={anchor} collapsable={false} style={pulseStyle}>
      <StickerCard
        padding={0}
        onPress={onOpenDetail ?? onCheckInPress}
        onPressIn={onOpenDetail ? undefined : samplePress}
        onLongPress={() => openMenu(true)}
        accessibilityLabel={`${project.name}${countLabel}，${blocked ? blockReasonCopy[blocked] : subtitle}`}
        accessibilityHint={
          onOpenDetail
            ? todayCopy.menuDetail
            : measure && state.dayCompleted
              ? '查看记录'
              : blocked
                ? undefined
                : state.tapAction === 'checkIn'
                  ? todayCopy.checkInHint
                  : single
                    ? todayCopy.undoHint
                    : todayCopy.undoOptionsHint
        }
      >
        <View
          pointerEvents={onOpenDetail ? 'auto' : badges ? 'box-none' : 'none'}
          accessibilityElementsHidden={!onOpenDetail && !badges}
          importantForAccessibility={onOpenDetail || badges ? 'auto' : 'no-hide-descendants'}
          style={styles.body}
          onLayout={(event) => setSize(event.nativeEvent.layout)}
        >
          <RippleFill
            contextKey={date}
            filled={state.bloomed}
            color={tint}
            originX={size.width - inset.card - BUTTON / 2}
            originY={size.height / 2}
            reach={reach}
          />
          <View pointerEvents={onOpenDetail ? 'auto' : 'none'} style={styles.mainContent}>
            <ProjectBadge iconId={project.iconId} colorId={project.colorId} size={48} />
            <View style={styles.text}>
              <View style={styles.titleRow}>
                <AppText variant="title3" numberOfLines={1} style={styles.name}>
                  {project.name}
                </AppText>
                {showCount ? (
                  <AppText variant="numberS" tone="secondary" numberOfLines={1}>
                    {`×${state.count}`}
                  </AppText>
                ) : null}
              </View>
              {subtitle ? (
                <AppText variant="caption" tone="secondary" numberOfLines={1}>
                  {subtitle}
                </AppText>
              ) : null}
            </View>
          </View>
          {badges ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`查看「${project.name}」关联搭子`}
              hitSlop={6}
              onPress={(event) => {
                event?.stopPropagation?.();
                onPressLinkedNests?.(project);
              }}
              style={({ pressed }) => [styles.nestBadges, pressed && styles.nestBadgesPressed]}
            >
              {badges.map((nest, index) => (
                <View key={nest.id} style={index > 0 ? styles.nestBadgeOverlap : undefined}>
                  {renderNestAvatar ? (
                    renderNestAvatar(nest)
                  ) : (
                    <View
                      style={[styles.fallbackBadge, { backgroundColor: colors.accentSoft, borderColor: colors.card }]}
                    >
                      <AppText variant="micro" tone="link">
                        {nest.pet === 'cat' ? '猫' : '狗'}
                      </AppText>
                    </View>
                  )}
                </View>
              ))}
            </Pressable>
          ) : null}
          <View pointerEvents={onOpenDetail ? 'auto' : 'none'}>
            <BloomButton
              contextKey={date}
              completed={state.bloomed}
              progressLabel={
                !measure && !state.period && state.target && state.target > 1 && state.target <= 99
                  ? state.count + '/' + state.target
                  : undefined
              }
              segments={
                measure && state.target
                  ? { done: Math.min(state.count, state.target), total: state.target }
                  : (state.segments ?? undefined)
              }
              met={state.met}
              color={color.base}
              deepColor={color.deep}
              disabled={!!blocked}
              onPress={onOpenDetail ? onCheckInPress : undefined}
              onDisabledPress={onOpenDetail && blocked ? () => blockedFeedback(blocked) : undefined}
              accessibilityLabel={project.name}
            />
          </View>
        </View>
      </StickerCard>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  options: { gap: space.sm },
  body: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: inset.card,
  },
  mainContent: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1 },
  nestBadges: {
    minWidth: 32,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  nestBadgesPressed: { opacity: 0.65 },
  nestBadgeOverlap: { marginLeft: -6 },
  fallbackBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
