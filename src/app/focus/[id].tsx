/**
 * 夜窗专注页（docs/window-journal/daily.jpg 中图、glass.jpg 中图、interaction.md 4）：
 * - 全屏深青夜色 #112A30，隐藏底栏，顶部收起玻璃圆钮 + 项目名；
 * - 中上部极大等宽计时数字 + 柔金调整时长入口；
 * - 中下部柔边羽化夜读窗景（台灯、书本、蜷睡的小猫）；
 * - 底部柔金主按钮（开始专注 / 暂停 / 继续专注）与结束/返回按钮；
 * - 运行 3 秒后次要工具轻淡出（读屏开启时常显），点击空白唤回；
 * - 支持自然到点自动结算与「已记入 X 分钟」展示、提前结束逐日核对与放弃确认、专注日志管理。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { formatMonthDay } from '@/domain/date';
import { formatFocus, type FocusSession } from '@/domain/focus';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { focusLink } from '@/features/detail/focusLink';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { focusService, useFocusSession } from '@/services/focusService';
import { getDayRecords, getProject } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { focusPalette, inset, space } from '@/ui/tokens';
import { WINDOW_SCENES } from '@/ui/windowJournal/assets';
import { GlassGroup, GlassSurface } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';

const PRESET_MINUTES = [1, 15, 25, 45, 60] as const;

function NightSceneIllustration({ height }: { height: number }) {
  return (
    <View style={[styles.sceneBox, { height }]} pointerEvents="none">
      <Image source={WINDOW_SCENES.focus} style={styles.sceneImg} resizeMode="cover" accessibilityIgnoresInvertColors />
      {/* 上下边缘柔化融入 #112A30 夜色底 */}
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="focusTopFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={focusPalette.bg} stopOpacity="1" />
            <Stop offset="22%" stopColor={focusPalette.bg} stopOpacity="0" />
            <Stop offset="78%" stopColor={focusPalette.bg} stopOpacity="0" />
            <Stop offset="100%" stopColor={focusPalette.bg} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#focusTopFade)" />
      </Svg>
    </View>
  );
}

export default function FocusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height: screenHeight } = useWindowDimensions();
  const reduced = useMotionReduced();
  const { t } = useT('today');

  const project = useLiveQuery(() => getProject(id), [id], ['projects']);
  const session = useFocusSession((state) => state.session);
  const error = useFocusSession((state) => state.error);
  const lastCompleted = useFocusSession((state) => state.lastCompleted);
  const history = useLiveQuery(() => focusService.list(id), [id, session?.id], ['checkins', 'projects']);
  const todayRecords = useLiveQuery(
    () => (id ? getDayRecords(id, clock.today()) : null),
    [id, lastCompleted?.sessionId],
    ['checkins', 'clock'],
  );

  const [now, setNow] = useState(clock.now);
  const [minutes, setMinutes] = useState(25);
  const [mode, setMode] = useState<FocusSession['mode']>('timer');
  const [screenReader, setScreenReader] = useState(false);

  const chromeOpacity = useSharedValue(1);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled?.()
      .then((v) => setScreenReader(Boolean(v)))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('screenReaderChanged', (v) => setScreenReader(Boolean(v)));
    return () => sub?.remove?.();
  }, []);

  useEffect(() => {
    if (session?.status !== 'running') return;
    const timer = setInterval(() => setNow(clock.now()), 500);
    setNow(clock.now());
    return () => clearInterval(timer);
  }, [session]);

  const matching = session?.projectId === id ? session : null;
  const completedHere = !matching && lastCompleted?.projectId === id ? lastCompleted : null;
  const isRunning = matching?.status === 'running';

  // 运行 3 秒后淡出次要控件，时间和暂停始终保持清晰；读屏时不隐藏
  const scheduleDim = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    chromeOpacity.value = withTiming(1, { duration: reduced ? 0 : 180 });
    if (!isRunning || screenReader) return;
    idleTimer.current = setTimeout(() => {
      chromeOpacity.value = withTiming(0.28, { duration: reduced ? 0 : 420 });
    }, 3000);
  };

  useEffect(() => {
    scheduleDim();
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, screenReader]);

  const secondaryChromeStyle = useAnimatedStyle(() => ({ opacity: chromeOpacity.value }));

  const elapsed = matching ? focusService.elapsed(matching, now) : 0;
  const remaining = matching
    ? matching.mode === 'timer'
      ? Math.max(0, matching.target - elapsed)
      : elapsed
    : mode === 'timer'
      ? minutes * 60
      : 0;

  const openDurationSheet = () => {
    let draftMode = mode;
    let draftMinutes = minutes;
    overlay.openSheet(
      (close) => {
        function DurationPicker() {
          const [m, setM] = useState<FocusSession['mode']>(draftMode);
          const [mins, setMins] = useState(draftMinutes);
          const stepMinutes = (delta: number) => {
            const next = Math.max(1, Math.min(180, mins + delta));
            if (next === mins) return;
            feedback.select();
            draftMinutes = next;
            setMins(next);
          };
          return (
            <View style={styles.sheetBody}>
              <AppText variant="title2" color={focusPalette.text}>
                {t('focus.sheetTitle')}
              </AppText>
              <SegmentedControl
                surface="focus"
                options={[
                  { value: 'timer', label: t('focus.modeTimer') },
                  { value: 'stopwatch', label: t('focus.modeStopwatch') },
                ]}
                value={m}
                onChange={(nextMode) => {
                  draftMode = nextMode;
                  setM(nextMode);
                }}
              />
              {m === 'timer' ? (
                <>
                  <View style={styles.presetGrid}>
                    {PRESET_MINUTES.map((val) => {
                      const selected = mins === val;
                      return (
                        <Pressable
                          key={val}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => {
                            feedback.select();
                            draftMinutes = val;
                            setMins(val);
                          }}
                          style={[styles.presetChip, selected ? styles.presetChipSelected : styles.presetChipIdle]}
                        >
                          <AppText
                            variant="callout"
                            color={selected ? focusPalette.onGold : focusPalette.text}
                            style={styles.presetText}
                          >
                            {t('focus.minutesLabel', { count: val })}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.stepperRow}>
                    <AppText variant="callout" color={focusPalette.secondary}>
                      {t('focus.customDuration')}
                    </AppText>
                    <View style={styles.focusStepper}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('focus.decrease')}
                        disabled={mins <= 1}
                        hitSlop={4}
                        onPress={() => stepMinutes(-1)}
                        style={({ pressed }) => [
                          styles.focusStepBtn,
                          mins <= 1 && styles.disabledChip,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Icon name="minus" size={18} color={focusPalette.text} />
                      </Pressable>
                      <AppText variant="numberM" color={focusPalette.text} style={styles.focusStepVal}>
                        {mins}
                      </AppText>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('focus.increase')}
                        disabled={mins >= 180}
                        hitSlop={4}
                        onPress={() => stepMinutes(1)}
                        style={({ pressed }) => [
                          styles.focusStepBtn,
                          mins >= 180 && styles.disabledChip,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Icon name="plus" size={18} color={focusPalette.text} />
                      </Pressable>
                    </View>
                  </View>
                </>
              ) : (
                <AppText variant="caption" color={focusPalette.secondary}>
                  {t('focus.stopwatchHint')}
                </AppText>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setMode(draftMode);
                  setMinutes(draftMinutes);
                  close();
                }}
                style={({ pressed }) => [styles.sheetConfirmBtn, pressed && styles.pressed]}
              >
                <AppText variant="title3" color={focusPalette.onGold} style={styles.ctaText}>
                  {t('actions.done', { ns: 'common' })}
                </AppText>
              </Pressable>
            </View>
          );
        }
        return <DurationPicker />;
      },
      { surface: 'focus' },
    );
  };

  const openHistorySheet = () => {
    overlay.openSheet(
      (close) => (
        <View style={styles.sheetBody}>
          <AppText variant="title2" color={focusPalette.text}>
            {t('focus.logTitle')}
          </AppText>
          {history.length === 0 ? (
            <AppText variant="callout" color={focusPalette.secondary}>
              {t('focus.logEmpty')}
            </AppText>
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.logScroll}
              contentContainerStyle={styles.logList}
            >
              {history.map((entry) => {
                const contribs = focusService.contributions(entry);
                const dateSummary = contribs.map((c) => formatMonthDay(c.date)).join(t('focus.dateSeparator'));
                return (
                  <View key={entry.id} style={styles.logRow}>
                    <View style={styles.logMeta}>
                      <AppText variant="callout" color={focusPalette.text}>
                        {dateSummary || formatMonthDay(clock.today())} ·{' '}
                        {formatFocus(focusService.elapsed(entry, entry.endedAt ?? now))}
                      </AppText>
                      <AppText variant="caption" color={focusPalette.secondary}>
                        {new Date(entry.intervals[0]!.start).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </AppText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        void overlay
                          .confirm({
                            title: t('focus.deleteTitle'),
                            message: t('focus.deleteMessage', {
                              dates: dateSummary || t('focus.relatedDatesFallback'),
                            }),
                            confirmLabel: t('actions.delete', { ns: 'common' }),
                            cancelLabel: t('actions.cancel', { ns: 'common' }),
                            destructive: true,
                          })
                          .then((ok) => {
                            if (ok) {
                              focusService.remove(entry);
                              close();
                            }
                          })
                      }
                      hitSlop={8}
                    >
                      <AppText variant="caption" color="#F8ABA8">
                        {t('actions.delete', { ns: 'common' })}
                      </AppText>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      ),
      { surface: 'focus' },
    );
  };

  const sceneHeight = Math.round(Math.min(width * 0.56, screenHeight * 0.28));
  const timerFontSize = screenHeight < 700 ? 60 : 76;

  const statusText = matching
    ? matching.status === 'review'
      ? t('focus.statusReview')
      : matching.status === 'paused'
        ? t('focus.statusPaused')
        : t('focus.statusRunning')
    : mode === 'timer'
      ? t('focus.modeTimer')
      : t('focus.modeStopwatch');

  const handleStartOrToggle = () => {
    scheduleDim();
    if (!matching) {
      focusService.clearCompleted();
      if (!focusService.start(id, mode, minutes)) {
        feedback.error('focus-start');
        overlay.toast(t('focus.cannotStart'));
      }
      return;
    }
    if (matching.status === 'running') focusService.pause();
    else if (matching.status === 'paused') focusService.resume();
  };

  const handleDiscard = () => {
    void overlay
      .confirm({
        title: t('focus.discardTitle'),
        message: t('focus.discardMessage'),
        confirmLabel: t('focus.discardConfirm'),
        cancelLabel: t('focus.discardCancel'),
        destructive: true,
      })
      .then((ok) => {
        if (ok) focusService.discard();
      });
  };

  const todayTotalMinutes = todayRecords ? Math.round((todayRecords.state.count ?? 0) / 60) : 0;

  return (
    <Pressable
      style={[styles.root, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}
      onPress={scheduleDim}
    >
      <StatusBar style="light" />

      {/* 顶部栏：左玻璃收起圆钮、中项目名、右日志按钮（无音源时不展示假声音图标） */}
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('focus.minimizeA11y')}
          onPress={() => router.back()}
          hitSlop={6}
        >
          <GlassSurface variant="darkCircle" borderRadius={22} isInteractive style={styles.circleBtn}>
            <JournalIcon name="down" size={22} color={focusPalette.text} />
          </GlassSurface>
        </Pressable>

        <AppText variant="title3" color={focusPalette.text} numberOfLines={1} style={styles.projectTitle}>
          {project?.name ?? t('focus.defaultTitle')}
        </AppText>

        <Animated.View style={[styles.topRight, secondaryChromeStyle]}>
          {!isRunning && history.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('focus.logTitle')}
              onPress={openHistorySheet}
              hitSlop={6}
            >
              <GlassSurface variant="darkCircle" borderRadius={22} isInteractive style={styles.circleBtn}>
                <JournalIcon name="more" size={20} color={focusPalette.text} />
              </GlassSurface>
            </Pressable>
          ) : (
            <View style={styles.circleSpacer} />
          )}
        </Animated.View>
      </View>

      {error ? (
        <View style={styles.errorCard}>
          <AppText variant="caption" color="#F8ABA8" style={styles.errorText}>
            {error}
          </AppText>
          {matching?.status === 'review' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (focusService.save('manual')) overlay.toast(t('focus.savedToast'));
              }}
            >
              <AppText variant="caption" color={focusPalette.gold}>
                {t('focus.retrySave')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* 冲突提示：已有另一场专注 */}
      {!project ? (
        <View style={styles.centerBox}>
          <AppText variant="body" color={focusPalette.text}>
            {t('focus.projectNotFound')}
          </AppText>
          <Pressable onPress={() => router.back()} style={styles.textBtn}>
            <AppText variant="callout" color={focusPalette.gold}>
              {t('focus.backToToday')}
            </AppText>
          </Pressable>
        </View>
      ) : session && !matching ? (
        <View style={styles.centerBox}>
          <NightSceneIllustration height={sceneHeight} />
          <AppText variant="title3" color={focusPalette.text} align="center">
            {t('focus.conflictTitle')}
          </AppText>
          <AppText variant="caption" color={focusPalette.secondary} align="center">
            {t('focus.conflictMessage')}
          </AppText>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace(focusLink(session.projectId))}
            style={styles.goldCta}
          >
            <AppText variant="title3" color={focusPalette.onGold} style={styles.ctaText}>
              {t('focus.goToActive')}
            </AppText>
          </Pressable>
        </View>
      ) : completedHere ? (
        /* 自然到点或刚保存的柔和结算态 */
        <View style={styles.mainColumn}>
          <View style={styles.timerHero}>
            <AppText variant="caption" color={focusPalette.gold}>
              {t('focus.completeTag')}
            </AppText>
            <AppText variant="title1" color={focusPalette.text} align="center" style={styles.doneTitle}>
              {t('focus.loggedToast', {
                name: project.name,
                count: Math.max(1, Math.round(completedHere.totalSeconds / 60)),
              })}
            </AppText>
            {completedHere.rows.some((r) => !r.eligible) ? (
              <AppText variant="caption" color={focusPalette.secondary} align="center">
                {t('focus.nonPlanLogOnly')}
              </AppText>
            ) : (
              <AppText variant="callout" color={focusPalette.secondary} align="center">
                {t('focus.todayTotal', { count: todayTotalMinutes })}
              </AppText>
            )}
          </View>

          <NightSceneIllustration height={sceneHeight} />

          <View style={styles.bottomControls}>
            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.goldCta}>
              <AppText variant="title3" color={focusPalette.onGold} style={styles.ctaText}>
                {t('focus.returnToday')}
              </AppText>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => focusService.clearCompleted()} style={styles.textBtn}>
              <AppText variant="callout" color={focusPalette.secondary}>
                {t('focus.anotherRound')}
              </AppText>
            </Pressable>
          </View>
        </View>
      ) : matching?.status === 'review' ? (
        /* 提前结束核对页 */
        <View style={styles.mainColumn}>
          <View style={styles.timerHero}>
            <AppText variant="caption" color={focusPalette.secondary}>
              {t('focus.reviewLabel')}
            </AppText>
            <AppText
              style={[styles.timerDigits, { fontSize: timerFontSize, lineHeight: timerFontSize + 10 }]}
              accessibilityLabel={t('focus.reviewA11y', { time: formatFocus(elapsed) })}
            >
              {formatFocus(elapsed)}
            </AppText>
            <View style={styles.reviewBox}>
              {focusService.contributions(matching).map((row) => (
                <AppText key={row.date} variant="caption" color={focusPalette.secondary} align="center">
                  {formatMonthDay(row.date)} · {formatFocus(row.seconds)}
                  {row.eligible ? '' : t('focus.reviewNonPlanSuffix')}
                </AppText>
              ))}
              {elapsed <= 0 ? (
                <AppText variant="caption" color="#F8ABA8" align="center">
                  {t('focus.tooShort')}
                </AppText>
              ) : null}
            </View>
          </View>

          <NightSceneIllustration height={Math.round(sceneHeight * 0.85)} />

          <View style={styles.bottomControls}>
            <Pressable
              accessibilityRole="button"
              disabled={elapsed <= 0}
              onPress={() => {
                if (focusService.save('manual')) {
                  overlay.toast(t('focus.savedToast'));
                }
              }}
              style={[styles.goldCta, elapsed <= 0 && styles.disabledCta]}
            >
              <AppText variant="title3" color={focusPalette.onGold} style={styles.ctaText}>
                {t('focus.saveAction')}
              </AppText>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={handleDiscard} style={styles.textBtn}>
              <AppText variant="callout" color={focusPalette.secondary}>
                {t('focus.discardAction')}
              </AppText>
            </Pressable>
          </View>
        </View>
      ) : (
        /* 准备 / 运行 / 暂停主界面 */
        <View style={styles.mainColumn}>
          <View style={styles.timerHero}>
            <AppText variant="caption" color={focusPalette.secondary}>
              {statusText}
            </AppText>
            <AppText
              style={[styles.timerDigits, { fontSize: timerFontSize, lineHeight: timerFontSize + 10 }]}
              accessibilityLiveRegion="none"
            >
              {formatFocus(remaining)}
            </AppText>

            {!matching ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('focus.adjustDuration')}
                onPress={openDurationSheet}
                style={({ pressed }) => [styles.durationBtn, pressed && styles.pressed]}
              >
                <GlassSurface variant="darkPill" borderRadius={18} isInteractive style={styles.durationGlass}>
                  <AppText variant="callout" color={focusPalette.gold}>
                    {mode === 'timer' ? t('focus.adjustDuration') : t('focus.switchToTimer')}
                  </AppText>
                  <JournalIcon name="down" size={16} color={focusPalette.gold} />
                </GlassSurface>
              </Pressable>
            ) : (
              <Animated.View style={[styles.runningMeta, secondaryChromeStyle]}>
                <AppText variant="caption" color={focusPalette.secondary}>
                  {matching.status === 'paused' ? t('focus.pausedHint') : t('focus.runningHint')}
                </AppText>
              </Animated.View>
            )}
          </View>

          <NightSceneIllustration height={sceneHeight} />

          <GlassGroup spacing={12} style={styles.bottomControls}>
            {isRunning ? (
              <Pressable accessibilityRole="button" onPress={handleStartOrToggle} style={styles.glassCtaWrap}>
                <GlassSurface variant="darkPill" borderRadius={26} isInteractive style={styles.glassCta}>
                  <AppText variant="title3" color={focusPalette.text} style={styles.ctaText}>
                    {t('focus.pause')}
                  </AppText>
                </GlassSurface>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={handleStartOrToggle}
                style={({ pressed }) => [styles.goldCta, pressed && styles.pressed]}
              >
                <AppText variant="title3" color={focusPalette.onGold} style={styles.ctaText}>
                  {matching ? t('focus.resume') : t('focus.start')}
                </AppText>
              </Pressable>
            )}

            <Animated.View style={secondaryChromeStyle}>
              {matching ? (
                <GlassGroup spacing={10} style={styles.secondaryGlassRow}>
                  {matching.mode === 'timer' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('focus.addFiveA11y')}
                      disabled={matching.target > 10500}
                      onPress={() => {
                        scheduleDim();
                        focusService.addMinutes();
                      }}
                      style={({ pressed }) => [
                        matching.target > 10500 && styles.disabledChip,
                        pressed && styles.pressed,
                      ]}
                    >
                      <GlassSurface
                        variant="darkPill"
                        borderRadius={20}
                        isInteractive
                        style={styles.secondaryGlassPill}
                      >
                        <AppText variant="callout" color={focusPalette.gold} style={styles.secondaryPillText}>
                          {t('focus.addFiveLabel')}
                        </AppText>
                      </GlassSurface>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setNow(clock.now());
                      focusService.review();
                    }}
                    style={({ pressed }) => pressed && styles.pressed}
                  >
                    <GlassSurface variant="darkPill" borderRadius={20} isInteractive style={styles.secondaryGlassPill}>
                      <AppText variant="callout" color={focusPalette.text} style={styles.secondaryPillText}>
                        {t('focus.endFocus')}
                      </AppText>
                    </GlassSurface>
                  </Pressable>
                </GlassGroup>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.back()}
                  style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}
                >
                  <AppText variant="callout" color={focusPalette.secondary}>
                    {t('focus.backToToday')}
                  </AppText>
                </Pressable>
              )}
            </Animated.View>
          </GlassGroup>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: focusPalette.bg,
  },
  topBar: {
    height: 60,
    paddingHorizontal: inset.page,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleSpacer: {
    width: 44,
    height: 44,
  },
  topRight: {
    width: 44,
    alignItems: 'flex-end',
  },
  projectTitle: {
    flex: 1,
    textAlign: 'center',
    fontWeight: '600',
    paddingHorizontal: 10,
  },
  errorCard: {
    marginHorizontal: inset.page,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(184, 54, 48, 0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  errorText: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: inset.page,
    gap: space.md,
  },
  mainColumn: {
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: space.md,
  },
  timerHero: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: inset.page,
    paddingTop: space.md,
    gap: 6,
  },
  timerDigits: {
    color: focusPalette.text,
    fontFamily: 'Inter_500Medium',
    fontVariant: ['tabular-nums'],
    letterSpacing: -2,
    textAlign: 'center',
  },
  doneTitle: {
    marginTop: 6,
  },
  durationBtn: {
    minHeight: 44,
    justifyContent: 'center',
  },
  durationGlass: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
  },
  runningMeta: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
  },
  disabledChip: {
    opacity: 0.35,
  },
  reviewBox: {
    marginTop: 4,
    gap: 4,
  },
  sceneBox: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  sceneImg: {
    width: '100%',
    height: '100%',
  },
  bottomControls: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: inset.page,
  },
  secondaryGlassRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  secondaryGlassPill: {
    height: 40,
    minWidth: 104,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryPillText: {
    fontWeight: '500',
  },
  goldCta: {
    width: '76%',
    maxWidth: 300,
    height: 52,
    borderRadius: 26,
    backgroundColor: focusPalette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledCta: {
    opacity: 0.45,
  },
  glassCtaWrap: {
    width: '76%',
    maxWidth: 300,
  },
  glassCta: {
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontWeight: '600',
  },
  textBtn: {
    minHeight: 44,
    minWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  sheetBody: {
    gap: space.md,
    paddingBottom: space.sm,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipIdle: {
    backgroundColor: 'rgba(255, 242, 213, 0.08)',
    borderColor: focusPalette.hairline,
  },
  presetChipSelected: {
    backgroundColor: focusPalette.gold,
    borderColor: focusPalette.gold,
  },
  presetText: {
    fontWeight: '600',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  focusStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  focusStepBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 242, 213, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: focusPalette.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusStepVal: {
    minWidth: 40,
    textAlign: 'center',
  },
  sheetConfirmBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: focusPalette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logScroll: {
    maxHeight: 320,
  },
  logList: {
    gap: 10,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: focusPalette.hairline,
  },
  logMeta: {
    gap: 2,
  },
});
