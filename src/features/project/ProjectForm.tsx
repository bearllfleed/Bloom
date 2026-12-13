/**
 * 创建/编辑项目表单（第 1 期 1-3）：全屏模态，可下滑关闭；有改动时关闭先确认。
 * - 新建：模板芯片仅在名称为空时显示，点一下填好所有项；
 * - 选图标后，没手动选过颜色时颜色跟随图标分类的推荐色；
 * - 编辑：频率改动后提示"从今天起按新频率计算"；已毕业项目频率、日期、时长置灰。
 */
import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  FadeInUp,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatMonthDay } from '@/domain/date';
import { describeRule, durationLabel, isSameRule, type DurationPreset } from '@/domain/project';
import type { LocalDate, WeekStart } from '@/domain/types';
import { randomEncouragement } from '@/copy/encouragement';
import { reminderCopy } from '@/copy/phase2';
import { confirmCopy, formCopy } from '@/copy/project';
import { templates, type ProjectTemplate } from '@/copy/templates';
import { haptics } from '@/platform/haptics';
import { notifications, type PermissionState } from '@/platform/notifications';
import type { ProjectDraft, SaveError } from '@/services/projectService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { CandyButton } from '@/ui/components/CandyButton';
import { Chip } from '@/ui/components/Chip';
import { dismissOnBlank, KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { ListRow } from '@/ui/components/ListRow';
import { projectColorOf } from '@/ui/components/ProjectBadge';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { RoundIconButton } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { ProjectIcon } from '@/ui/icons/ProjectIcon';
import { useMotionReduced } from '@/ui/motion';
import { useIdleMotion } from '@/ui/motion/idle';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { PROJECT_COLOR_IDS, duration, inset, radius, space, spring } from '@/ui/tokens';

import { MeasurementSheet } from './MeasurementSheet';
import { PaletteSheet } from './PaletteSheet';
import { formatValue } from '@/domain/quantity';
import { projectSlots } from '@/domain/project/options';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { applyTemplate, isDraftDirty } from './draft';
import { FrequencySheet } from './FrequencySheet';
import { IconPickerSheet, recommendedColorOf } from './IconPickerSheet';
import { ReminderSheet } from './ReminderSheet';
import { ScheduleSheet } from './ScheduleSheet';

export interface ProjectFormProps {
  mode: 'create' | 'edit';
  initial: ProjectDraft;
  today: LocalDate;
  weekStart: WeekStart;
  /** 编辑时：项目名（标题用）、是否已毕业、最早记录日期 */
  originalName?: string;
  graduated?: boolean;
  earliestRecord?: LocalDate | null;
  /** 再来一轮时替换标题 */
  heading?: string;
  /** 从搭子受邀新建时锁定记录方式，保证与目标项目兼容 */
  lockedRecordMode?: 'count' | 'amount' | 'duration';
  extraSettings?: React.ReactNode;
  onSubmit: (draft: ProjectDraft) => { ok: true } | { ok: false; error: SaveError };
  onClose: () => void;
}

function ProjectPreview({
  value,
  icon,
  onChange,
  onOpen,
}: {
  value: string;
  icon: string;
  onChange: (id: string) => void;
  onOpen: () => void;
}) {
  const { colors, scheme } = useTheme();
  const animate = useIdleMotion();
  const color = projectColorOf(value);
  const tint = scheme === 'dark' ? `${color.base}33` : color.tint;
  const [previous, setPrevious] = useState(tint);
  const [width, setWidth] = useState(0);
  const [origin, setOrigin] = useState<number | null>(null);
  const reveal = useSharedValue(1);
  const turn = useSharedValue(1);
  const lastIcon = useRef(icon);
  useEffect(() => {
    if (lastIcon.current !== icon && animate) {
      turn.value = 0;
      turn.value = withSpring(1, spring.bouncy);
    } else if (!animate) turn.value = 1;
    lastIcon.current = icon;
  }, [animate, icon, turn]);
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.7 + turn.value * 0.3 }, { rotate: `${(turn.value - 1) * 15}deg` }],
  }));
  const waveStyle = useAnimatedStyle(() => ({ transform: [{ scale: reveal.value }] }));
  const reach = Math.hypot(width, 200);
  const ripple = animate && origin !== null && PROJECT_COLOR_IDS[origin] === value && width > 0;
  return (
    <View style={styles.head} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: ripple ? previous : tint }]} />
      {ripple ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              width: reach * 2,
              height: reach * 2,
              borderRadius: reach,
              left: space.sm + (width - space.sm * 2) * (((origin % 6) + 0.5) / 6) - reach,
              bottom: space.sm + (origin < 6 ? 66 : 22) - reach,
              backgroundColor: colors.background,
              overflow: 'hidden',
            },
            waveStyle,
          ]}
        >
          <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
        </Animated.View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={formCopy.changeIcon}
        onPress={onOpen}
        style={styles.iconButton}
      >
        <Animated.View style={iconStyle}>
          <ProjectIcon id={icon} size={52} sticker />
        </Animated.View>
        <AppText variant="callout" tone="link">
          {formCopy.changeIcon}
        </AppText>
        <Icon name="chevron-right" size={16} color={colors.link} />
      </Pressable>
      <View style={styles.dots}>
        {PROJECT_COLOR_IDS.map((id, index) => {
          const c = projectColorOf(id);
          const selected = id === value;
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={c.name}
              accessibilityState={{ selected }}
              onPress={() => {
                if (!selected && animate) {
                  setPrevious(tint);
                  setOrigin(index);
                  reveal.value = 0;
                  reveal.value = withTiming(1, { duration: duration.slow });
                }
                onChange(id);
              }}
              style={styles.dotCell}
            >
              <View style={[styles.dotRing, { borderColor: selected ? colors.text : 'transparent' }]}>
                <View style={[styles.dot, { backgroundColor: c.base }]}>
                  {selected ? <Icon name="check" size={14} color={c.onBase} /> : null}
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ProjectForm({
  mode,
  initial,
  today,
  weekStart,
  originalName,
  graduated = false,
  earliestRecord = null,
  heading,
  lockedRecordMode,
  extraSettings,
  onSubmit,
  onClose,
}: ProjectFormProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  const [draft, setDraft] = useState(initial);
  const [shuffleCount, setShuffleCount] = useState(0);
  const [colorTouched, setColorTouched] = useState(mode === 'edit');
  const [nameError, setNameError] = useState<string | null>(null);
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  useEffect(() => {
    void notifications.permission().then(setPermission);
  }, [draft.reminders]);
  const dice = useSharedValue(0);
  const dirty = isDraftDirty(draft, initial);

  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    void overlay
      .confirm({
        title: confirmCopy.discardTitle,
        confirmLabel: confirmCopy.discardConfirm,
        cancelLabel: confirmCopy.discardCancel,
        destructive: true,
      })
      .then((discard) => {
        if (discard) repeat();
      });
  });

  const set = (patch: Partial<ProjectDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const pickTemplate = (t: ProjectTemplate) => {
    haptics.selection();
    setDraft((d) => applyTemplate(d, t));
    setColorTouched(true);
    setNameError(null);
  };

  const locked = () => overlay.toast(formCopy.graduatedLocked);

  const openMeasurement = () =>
    overlay.openSheet((close) => (
      <MeasurementSheet
        draft={draft}
        locked={mode === 'edit'}
        save={(patch) => {
          set(patch);
          close();
        }}
      />
    ));
  const openFrequency = () => {
    if (graduated) return locked();
    overlay.openSheet((close) => (
      <FrequencySheet
        rule={draft.rule}
        unit={draft.unit}
        weekStart={weekStart}
        onDone={(rule, unit) => {
          set({ rule, unit });
          close();
        }}
      />
    ));
  };

  const openSchedule = (focus: 'start' | 'duration') => {
    if (graduated) return locked();
    overlay.openSheet((close) => (
      <ScheduleSheet
        value={{
          startDate: draft.startDate,
          endDate: draft.endDate,
          durationPreset: (draft.durationPreset as DurationPreset | null) ?? (draft.endDate ? 'custom' : 'forever'),
        }}
        today={today}
        weekStart={weekStart}
        earliestRecord={earliestRecord}
        focus={focus}
        onDone={(v) => {
          set({ startDate: v.startDate, endDate: v.endDate, durationPreset: v.durationPreset });
          close();
        }}
      />
    ));
  };

  const openReminders = () => {
    overlay.openSheet((close) => (
      <ReminderSheet
        options={draft.options}
        reminders={draft.reminders}
        skipDone={draft.remindSkipDone}
        skipPeriodMet={draft.remindSkipPeriodMet}
        rule={draft.rule}
        onOpenCheck={() => {
          close();
          router.push('/settings/reminders');
        }}
        onDone={(value) => {
          set({
            reminders: value.reminders,
            remindSkipDone: value.skipDone,
            remindSkipPeriodMet: value.skipPeriodMet,
            options: value.options,
          });
          close();
          void notifications.permission().then(setPermission);
        }}
      />
    ));
  };

  const enabledTimes = draft.reminders.filter((item) => item.enabled).map((item) => item.time);
  const reminderLabel =
    enabledTimes.length > 0
      ? enabledTimes.join('、')
      : draft.reminders.length > 0
        ? reminderCopy.off
        : reminderCopy.unset;

  const openIcons = () => {
    overlay.openSheet((close) => (
      <IconPickerSheet
        value={draft.iconId}
        onPick={(iconId) => {
          const recommended = recommendedColorOf(iconId);
          setDraft((d) => ({ ...d, iconId, colorId: !colorTouched && recommended ? recommended : d.colorId }));
          close();
        }}
      />
    ));
  };

  const shuffle = () => {
    dice.value = 0;
    if (!reduced) dice.value = withTiming(1, { duration: 300 });
    haptics.selection();
    setShuffleCount((count) => count + 1);
    set({ motto: randomEncouragement(draft.motto) });
  };
  const diceStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${dice.value * 360}deg` }] }));

  const submit = () => {
    if (draft.name.trim() === '') {
      setNameError(formCopy.nameEmpty);
      return;
    }
    const result = onSubmit(draft);
    if (!result.ok) {
      if (result.error === 'nameEmpty') setNameError(formCopy.nameEmpty);
      else if (result.error === 'startAfterRecords' && earliestRecord) {
        overlay.toast(formCopy.earliestRecord(formatMonthDay(earliestRecord)));
      }
      return;
    }
    disablePrevention();
    onClose();
  };

  const ruleChanged = mode === 'edit' && !isSameRule(draft.rule, initial.rule);
  const title = heading ?? (mode === 'create' ? formCopy.newTitle : formCopy.editTitle(originalName ?? draft.name));

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.topBar} {...dismissOnBlank}>
        <RoundIconButton icon="close" label={formCopy.close} onPress={onClose} />
        <AppText variant="title2" numberOfLines={1} style={styles.title}>
          {title}
        </AppText>
        <View style={styles.topSpacer} />
      </View>
      <KeyboardForm>
        <KeyboardScrollView contentContainerStyle={styles.content}>
          <TextField
            value={draft.name}
            onChangeText={(name) => {
              set({ name });
              if (nameError && name.trim()) setNameError(null);
            }}
            maxLength={formCopy.nameMax}
            countFrom={15}
            placeholder={formCopy.namePlaceholder}
            large
            textAlign="center"
            error={nameError}
          />

          {mode === 'create' && draft.name === '' ? (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.templates}
            >
              {templates.map((t) => (
                <Chip key={t.id} label={t.name} onPress={() => pickTemplate(t)} />
              ))}
            </ScrollView>
          ) : null}

          <ProjectPreview
            icon={draft.iconId}
            value={draft.colorId}
            onOpen={openIcons}
            onChange={(colorId) => {
              haptics.selection();
              setColorTouched(true);
              set({ colorId });
            }}
          />
          <StickerCard padding={0}>
            <ListRow
              icon="edit"
              label="更多项目色"
              value={projectColorOf(draft.colorId).name}
              onPress={() =>
                overlay.openSheet((close) => (
                  <PaletteSheet
                    initial={projectColorOf(draft.colorId).base}
                    save={(colorId) => {
                      setColorTouched(true);
                      set({ colorId });
                      close();
                    }}
                  />
                ))
              }
            />
            <ListRow
              icon="repeat"
              label="记录方式"
              value={draft.rule.measure?.mode === 'duration' ? '时长' : draft.rule.measure ? '数值' : '次数'}
              disabled={graduated || Boolean(lockedRecordMode)}
              hint={lockedRecordMode ? '需与搭子项目记录方式一致，每日目标可自由调整' : undefined}
              hintTone="secondary"
              onPress={
                graduated || lockedRecordMode
                  ? undefined
                  : () =>
                      overlay.openSheet((close) => (
                        <View style={{ gap: 12 }}>
                          <AppText variant="title3">记录方式</AppText>
                          <CandyButton
                            label="次数 · 每次加一"
                            variant="secondary"
                            disabled={mode === 'edit' && !!initial.rule.measure}
                            onPress={() => {
                              if (draft.rule.measure) set({ unit: '次', rule: { kind: 'daily', timesPerDay: 1 } });
                              close();
                            }}
                          />
                          <CandyButton
                            label="数值 · 按量累计"
                            disabled={mode === 'edit' && !initial.rule.measure}
                            onPress={() => {
                              close();
                              openMeasurement();
                            }}
                          />
                          <CandyButton
                            label="时长 · 按分钟或专注计时"
                            disabled={mode === 'edit' && initial.rule.measure?.mode !== 'duration'}
                            variant="secondary"
                            onPress={() => {
                              close();
                              overlay.openSheet((closeDuration) => (
                                <MeasurementSheet
                                  draft={
                                    draft.rule.measure?.mode === 'duration'
                                      ? draft
                                      : {
                                          ...draft,
                                          unit: '分钟',
                                          rule: {
                                            kind: 'daily',
                                            timesPerDay: 1800,
                                            measure: { mode: 'duration', precision: 0 },
                                          },
                                        }
                                  }
                                  locked={mode === 'edit'}
                                  save={(patch) => {
                                    set(patch);
                                    closeDuration();
                                  }}
                                />
                              ));
                            }}
                          />
                        </View>
                      ))
              }
            />
            <ListRow
              icon="repeat"
              label={formCopy.frequency}
              value={describeRule(draft.rule, draft.unit)}
              onPress={draft.rule.measure ? openMeasurement : openFrequency}
              disabled={graduated}
              hint={
                draft.rule.measure
                  ? (ruleChanged ? '明日起生效 · ' : '') +
                    (draft.rule.measure.quick
                      ? '轻点 +' + formatValue(draft.rule.measure.quick, draft.rule.measure) + draft.unit
                      : '每次输入数量')
                  : ruleChanged
                    ? formCopy.ruleChangeHint
                    : undefined
              }
            />
            <ListRow
              icon="calendar"
              label={formCopy.startDate}
              value={draft.startDate === today ? '今天' : formatMonthDay(draft.startDate)}
              onPress={() => openSchedule('start')}
              disabled={graduated}
              showDivider
            />
            <ListRow
              icon="hourglass"
              label={formCopy.duration}
              value={durationLabel(
                (draft.durationPreset as DurationPreset | null) ?? null,
                draft.startDate,
                draft.endDate,
              )}
              onPress={() => openSchedule('duration')}
              disabled={graduated}
              showDivider
            />
            <ListRow
              icon="bell"
              label={reminderCopy.row}
              value={reminderLabel}
              hint={permission === 'denied' && draft.reminders.length > 0 ? reminderCopy.permissionOff : undefined}
              hintTone="warning"
              onHintPress={() => router.push('/settings/reminders')}
              onPress={openReminders}
              showDivider
            />
          </StickerCard>

          <StickerCard>
            <AppText variant="caption">今日展示时段 · 不限制打卡</AppText>
            <SegmentedControl
              options={projectSlots}
              value={draft.options?.slot ?? 'any'}
              onChange={(slot) => set({ options: { ...draft.options, slot } })}
            />
          </StickerCard>
          <StickerCard>
            <View style={styles.mottoHead}>
              <Icon name="note" size={22} />
              <AppText variant="body" style={styles.flex}>
                {formCopy.motto}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={formCopy.shuffle}
                onPress={shuffle}
                hitSlop={8}
                style={styles.shuffle}
              >
                <Animated.View style={diceStyle}>
                  <Icon name="dice" size={20} color={colors.link} />
                </Animated.View>
                <AppText variant="callout" tone="link">
                  {formCopy.shuffle}
                </AppText>
              </Pressable>
            </View>
            <Animated.View
              key={shuffleCount}
              entering={reduced ? undefined : FadeInUp.duration(200)}
              exiting={reduced ? undefined : FadeOutUp.duration(120)}
            >
              <TextField
                value={draft.motto}
                onChangeText={(motto) => set({ motto })}
                maxLength={formCopy.mottoMax}
                countFrom={0}
              />
            </Animated.View>
          </StickerCard>

          <StickerCard padding={0}>
            <ListRow
              icon="edit"
              label={formCopy.note}
              right={
                <CandySwitch
                  value={draft.noteEnabled}
                  onValueChange={(noteEnabled) => set({ noteEnabled })}
                  accessibilityLabel={formCopy.note}
                />
              }
            />
          </StickerCard>
          {extraSettings}
        </KeyboardScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12, backgroundColor: colors.background }]}>
          <CandyButton label={mode === 'create' ? formCopy.create : formCopy.save} onPress={submit} />
        </View>
      </KeyboardForm>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: inset.page },
  title: { flex: 1, textAlign: 'center' },
  topSpacer: { width: 40 },
  content: { padding: inset.page, gap: space.lg, paddingBottom: space.xxl },
  head: { borderRadius: radius.card, padding: space.sm, overflow: 'hidden', gap: space.xs },
  iconButton: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: space.xs },
  dots: { flexDirection: 'row', flexWrap: 'wrap' },
  dotCell: { width: '16.6666%', height: 44, alignItems: 'center', justifyContent: 'center' },
  dotRing: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  templates: { gap: space.sm },
  mottoHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: space.md },
  shuffle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footer: { paddingHorizontal: inset.page, paddingTop: 12 },
});
