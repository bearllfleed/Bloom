/**
 * 全部项目列表卡片：参考「今日」左滑交互，右侧展开操作按钮（编辑、暂停/恢复、删除），
 * 一次仅展开一行；删除使用实底正红背景（colors.dangerSolid），避免深色模式下偏粉。
 */
import { useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { formatMonthDay } from '@/domain/date';
import { projectsCopy } from '@/copy/project';
import { subtitleOf } from '@/features/today/TodayCard';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import type { DayItem, ProjectSummary } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { deleteProject, pauseProject, resumeProject } from './projectActions';

let activeSwipeable: SwipeableMethods | null = null;

/** 关闭当前已左滑展开的项目行（immediate=true 用于切tab、进入排序或离开页面时直接复位） */
export function closeActiveProjectSwipe(immediate = false): void {
  if (immediate) {
    activeSwipeable?.reset?.();
  } else {
    activeSwipeable?.close();
  }
  activeSwipeable = null;
}

interface SwipeActionItem {
  key: 'edit' | 'pause' | 'resume' | 'delete';
  label: string;
  icon: UiIconName;
  tone: 'neutral' | 'emphasis' | 'primary' | 'danger';
  onPress: () => void;
}

const SWIPE_BTN_WIDTH = 58;
const SWIPE_BTN_GAP = 6;
const SWIPE_STRIP_PAD_LEFT = 10;
const DANGER_FOREGROUND = '#FFFDF7';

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
  const bg =
    action.tone === 'danger'
      ? colors.dangerSolid
      : action.tone === 'primary'
        ? colors.primary
        : action.tone === 'emphasis'
          ? colors.tabPill
          : colors.sunken;
  const fg =
    action.tone === 'danger'
      ? DANGER_FOREGROUND
      : action.tone === 'primary'
        ? colors.onPrimary
        : action.tone === 'emphasis'
          ? colors.emphasis
          : colors.text;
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
        style={({ pressed }) => [styles.swipeBtn, { backgroundColor: bg }, pressed && styles.pressed]}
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

export const ProjectListCard = memo(function ProjectListCard({
  summary,
  day,
}: {
  summary: ProjectSummary;
  day?: DayItem;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useT('project');
  const { project, status } = summary;
  const paused = status === 'paused';
  const graduated = status === 'graduated';
  const notStarted = status === 'notStarted';
  const swipeRef = useRef<SwipeableMethods>(null);
  const swipeOpenRef = useRef(false);
  const swipeProgress = useSharedValue(0);

  useEffect(
    () => () => {
      if (activeSwipeable && activeSwipeable === swipeRef.current) {
        activeSwipeable = null;
      }
    },
    [],
  );

  const rowActionFadeStyle = useAnimatedStyle(() => {
    const raw = Math.max(0, Math.min(1, (swipeProgress.value - 0.05) / 0.53));
    const ease = raw * raw * (3 - 2 * raw);
    return {
      opacity: 1 - ease,
      transform: [{ scale: 1 - ease * 0.08 }],
    };
  });

  const swipeActions = useMemo<SwipeActionItem[]>(() => {
    const items: SwipeActionItem[] = [
      {
        key: 'edit',
        label: projectsCopy.edit,
        icon: 'edit',
        tone: 'neutral',
        onPress: () => router.push(`/project/${project.id}/edit`),
      },
    ];
    if (status === 'active') {
      items.push({
        key: 'pause',
        label: projectsCopy.pause,
        icon: 'moon',
        tone: 'emphasis',
        onPress: () => pauseProject(project),
      });
    }
    if (paused) {
      items.push({
        key: 'resume',
        label: projectsCopy.resume,
        icon: 'sun',
        tone: 'primary',
        onPress: () => resumeProject(project),
      });
    }
    items.push({
      key: 'delete',
      label: projectsCopy.delete,
      icon: 'trash',
      tone: 'danger',
      onPress: () => void deleteProject(project),
    });
    return items;
  }, [paused, project, router, status]);

  const label = notStarted
    ? projectsCopy.startsOn(formatMonthDay(project.startDate))
    : graduated
      ? t('list.graduatedOn', { date: formatMonthDay(project.graduatedOn ?? project.endDate ?? project.startDate) })
      : paused
        ? t('list.groupPaused')
        : day
          ? day.state.dayCompleted && !day.state.period
            ? t('list.statusDone')
            : !day.state.period && !day.state.rule?.measure && day.state.target === 1
              ? t('list.statusTodo')
              : subtitleOf(day, clock.today(), clock.today())
          : t('list.statusRest');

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
          if (action.key === 'edit') {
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

  const handleRowPress = () => {
    if (swipeOpenRef.current) {
      swipeRef.current?.close();
      return;
    }
    closeActiveProjectSwipe();
    router.push(`/project/${project.id}`);
  };

  return (
    <View style={[styles.row, { borderBottomColor: colors.hairline }]}>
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[project.name, summary.ruleText, label].join(t('list.a11ySeparator'))}
          accessibilityHint={t('list.swipeHint')}
          accessibilityActions={swipeActions.map((a) => ({ name: a.key, label: a.label }))}
          onAccessibilityAction={(event) => {
            const matched = swipeActions.find((a) => a.key === event.nativeEvent.actionName);
            if (matched) matched.onPress();
          }}
          onPress={handleRowPress}
          // 外层保持不透明背景防止左滑按钮透出；暂停或按压仅降低内容透明度。
          style={[styles.main, { backgroundColor: colors.background }]}
        >
          {({ pressed }) => (
            <View style={[styles.mainInner, (pressed || paused) && styles.dimmed]}>
              <SpotIllustration iconId={project.iconId} name={project.name} size={48} />
              <View style={styles.textWrap}>
                <AppText variant="title3" numberOfLines={1}>
                  {project.name}
                </AppText>
                <AppText variant="caption" tone="secondary" numberOfLines={1}>
                  {summary.ruleText}
                </AppText>
              </View>
              <Animated.View style={[styles.rightSlot, rowActionFadeStyle]}>
                {paused ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('list.resumeA11y', { name: project.name })}
                    onPress={(event) => {
                      event.stopPropagation();
                      resumeProject(project);
                    }}
                    style={styles.resumeBtn}
                  >
                    <AppText variant="callout" tone="link">
                      {t('list.resumeAction')}
                    </AppText>
                  </Pressable>
                ) : (
                  <AppText
                    variant="callout"
                    tone={day?.state.dayCompleted ? 'link' : 'secondary'}
                    style={styles.statusText}
                    numberOfLines={1}
                  >
                    {label}
                  </AppText>
                )}
              </Animated.View>
            </View>
          )}
        </Pressable>
      </Swipeable>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { borderBottomWidth: StyleSheet.hairlineWidth },
  main: { minHeight: 84, justifyContent: 'center' },
  mainInner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  dimmed: { opacity: 0.62 },
  textWrap: { flex: 1, minWidth: 0, gap: 4 },
  rightSlot: { maxWidth: '42%', alignItems: 'flex-end', justifyContent: 'center' },
  statusText: { textAlign: 'right' },
  resumeBtn: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'flex-end' },
  swipeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SWIPE_STRIP_PAD_LEFT,
    paddingVertical: 10,
    gap: SWIPE_BTN_GAP,
  },
  swipeBtnWrap: { height: 54 },
  swipeBtn: {
    width: SWIPE_BTN_WIDTH,
    height: '100%',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  swipeBtnText: { fontWeight: '600' },
  pressed: { opacity: 0.68 },
});
