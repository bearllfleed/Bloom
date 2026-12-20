/** 新建与编辑共用的项目表单。 */
import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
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
import { formatValue } from '@/domain/quantity';
import type { LocalDate, WeekStart } from '@/domain/types';
import { randomEncouragement } from '@/copy/encouragement';
import { reminderCopy } from '@/copy/phase2';
import { confirmCopy, formCopy } from '@/copy/project';
import { templates, type ProjectTemplate } from '@/copy/templates';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import { notifications, type PermissionState } from '@/platform/notifications';
import type { ProjectDraft, SaveError } from '@/services/projectService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { dismissOnBlank, KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { ListRow } from '@/ui/components/ListRow';
import { UnderlineTabs } from '@/ui/components/UnderlineTabs';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space, spring, type } from '@/ui/tokens';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { applyTemplate, isDraftDirty } from './draft';
import { FrequencySheet } from './FrequencySheet';
import { IconPickerSheet, recommendedColorOf } from './IconPickerSheet';
import { MeasurementSheet } from './MeasurementSheet';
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

const MODE_HINTS: Record<'count' | 'amount' | 'duration', string> = {
  count: '每次完成点一下，适合早睡、散步、背单词',
  amount: '按数量累计，适合喝水、读书、跑步',
  duration: '计时或手动补记，适合冥想、阅读、学习',
};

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
  const { width, fontScale } = useWindowDimensions();
  const compact = width <= 360;
  const paddingHorizontal = compact ? inset.compactPage : inset.page;
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  const [draft, setDraft] = useState(initial);
  const [shuffleCount, setShuffleCount] = useState(0);
  const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);
  const [mottoFocused, setMottoFocused] = useState(false);
  const [permission, setPermission] = useState<PermissionState>('undetermined');

  useEffect(() => {
    void notifications.permission().then(setPermission);
  }, [draft.reminders]);

  const dice = useSharedValue(0);
  const iconPop = useSharedValue(1);
  const prevIconRef = useRef(draft.iconId);
  useEffect(() => {
    if (prevIconRef.current !== draft.iconId && !reduced) {
      iconPop.value = 0.76;
      iconPop.value = withSpring(1, spring.bouncy);
    }
    prevIconRef.current = draft.iconId;
  }, [draft.iconId, iconPop, reduced]);
  const iconPopStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconPop.value }],
  }));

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
    feedback.select();
    setDraft((d) => ({ ...applyTemplate(d, t), noteEnabled: false }));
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
          setDraft((d) => ({ ...d, iconId, colorId: recommended ?? d.colorId }));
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
      feedback.error('empty-project');
      setNameError(formCopy.nameEmpty);
      nameInput.current?.focus();
      return;
    }
    const cleanDraft: ProjectDraft = {
      ...draft,
      noteEnabled: false,
      options: draft.options ? { ...draft.options, slot: undefined } : draft.options,
    };
    const result = onSubmit(cleanDraft);
    if (!result.ok) {
      feedback.error('project-' + result.error);
      if (result.error === 'nameEmpty') setNameError(formCopy.nameEmpty);
      else if (result.error === 'startAfterRecords' && earliestRecord) {
        overlay.toast(formCopy.earliestRecord(formatMonthDay(earliestRecord)));
      }
      return;
    }
    if (mode === 'edit') feedback.mutateSuccess();
    disablePrevention();
    onClose();
  };

  const recordMode: 'count' | 'amount' | 'duration' = draft.rule.measure?.mode ?? 'count';
  const ruleChanged = mode === 'edit' && !isSameRule(draft.rule, initial.rule);
  const title = heading ?? (mode === 'create' ? formCopy.newTitle : formCopy.editTitle(originalName ?? draft.name));
  const availableTemplates = lockedRecordMode
    ? templates.filter((t) => (t.rule.measure?.mode ?? 'count') === lockedRecordMode)
    : templates;
  const nameLen = [...draft.name].length;
  const mottoLen = [...draft.motto].length;

  const handleModeChange = (kind: 'count' | 'amount' | 'duration') => {
    if (kind === recordMode) return;
    if (kind === 'count') {
      set({
        unit: '次',
        rule: { kind: 'daily', timesPerDay: 1 },
        options: { ...draft.options, presets: [] },
      });
      return;
    }
    overlay.openSheet((close) => (
      <MeasurementSheet
        draft={{
          ...draft,
          unit: kind === 'duration' ? '分钟' : '毫升',
          rule: {
            kind: 'daily',
            timesPerDay: kind === 'duration' ? 1800 : 2000,
            measure: { mode: kind, precision: 0, quick: kind === 'duration' ? undefined : 250 },
          },
          options: { ...draft.options, presets: [] },
        }}
        locked={false}
        save={(patch) => {
          set(patch);
          close();
        }}
      />
    ));
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={[styles.topBar, { paddingHorizontal }]} {...dismissOnBlank}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={formCopy.close}
          onPress={onClose}
          style={({ pressed }) => [styles.topSide, pressed && styles.pressed]}
        >
          <Icon name="close" size={22} />
        </Pressable>
        <AppText variant="title2" numberOfLines={1} accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        <View style={styles.topSide} />
      </View>

      <KeyboardForm>
        <KeyboardScrollView contentContainerStyle={[styles.content, { paddingHorizontal }]}>
          <View style={styles.heroRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={formCopy.changeIcon}
              onPress={openIcons}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Animated.View style={iconPopStyle}>
                <SpotIllustration iconId={draft.iconId} name={draft.name} size={compact ? 68 : 84} />
              </Animated.View>
              <View style={styles.editIcon}>
                <Icon name="edit" size={15} color={colors.link} />
              </View>
            </Pressable>
            <View style={styles.nameColumn}>
              <View
                style={[
                  styles.nameInputRow,
                  {
                    borderBottomColor: nameError ? colors.danger : nameFocused ? colors.primary : colors.hairline,
                  },
                ]}
              >
                <TextInput
                  ref={nameInput}
                  accessibilityLabel="项目名称"
                  maxFontSizeMultiplier={1.3}
                  value={draft.name}
                  onChangeText={(name) => {
                    set({ name });
                    if (nameError && name.trim()) setNameError(null);
                  }}
                  maxLength={formCopy.nameMax}
                  placeholder={formCopy.namePlaceholder}
                  placeholderTextColor={colors.textMuted}
                  selectionColor={colors.accent}
                  returnKeyType="done"
                  onFocus={() => setNameFocused(true)}
                  onBlur={() => setNameFocused(false)}
                  style={[
                    compact || fontScale > 1.1 ? type.title2 : type.title1,
                    styles.nameInput,
                    { color: colors.text },
                  ]}
                />
                {nameLen >= 15 ? (
                  <AppText variant="micro" tone={nameLen >= formCopy.nameMax - 2 ? 'warning' : 'muted'}>
                    {nameLen}/{formCopy.nameMax}
                  </AppText>
                ) : null}
              </View>
              {nameError ? (
                <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
                  {nameError}
                </AppText>
              ) : null}
            </View>
          </View>

          {mode === 'create' && availableTemplates.length > 0 ? (
            <View>
              <AppText variant="label" tone="secondary">
                常用模板
              </AppText>
              <FadingHorizontalScroll keyboardShouldPersistTaps="handled" contentContainerStyle={styles.templates}>
                {availableTemplates.map((t) => {
                  const active = draft.name.trim() === t.name && draft.iconId === t.iconId;
                  return (
                    <Pressable
                      key={t.id}
                      accessibilityRole="button"
                      accessibilityLabel={`使用模板 ${t.name}`}
                      accessibilityState={{ selected: active }}
                      onPress={() => pickTemplate(t)}
                      style={({ pressed }) => [
                        styles.template,
                        active && { backgroundColor: colors.weak },
                        pressed && styles.pressed,
                      ]}
                    >
                      <SpotIllustration iconId={t.iconId} name={t.name} size={32} />
                      <AppText variant="callout" color={active ? colors.primary : colors.text}>
                        {t.name}
                      </AppText>
                    </Pressable>
                  );
                })}
              </FadingHorizontalScroll>
            </View>
          ) : null}

          <View>
            <AppText variant="title3" accessibilityRole="header">
              记录方式
            </AppText>
            <UnderlineTabs
              layout="equal"
              haptic
              optimistic={false}
              disabled={graduated || !!lockedRecordMode || mode === 'edit'}
              value={recordMode}
              options={[
                { value: 'count', label: '次数' },
                { value: 'amount', label: '按量' },
                { value: 'duration', label: '时长' },
              ]}
              onChange={handleModeChange}
            />
            <AppText variant="caption" tone="secondary" style={styles.modeHint}>
              {lockedRecordMode ? '记录方式与搭子一致，目标可调整' : MODE_HINTS[recordMode]}
            </AppText>
            <ListRow
              icon="repeat"
              label={draft.rule.measure ? '计划与目标' : formCopy.frequency}
              value={describeRule(draft.rule, draft.unit)}
              onPress={draft.rule.measure ? openMeasurement : openFrequency}
              disabled={graduated}
              hint={ruleChanged ? (draft.rule.measure ? '明日起生效' : formCopy.ruleChangeHint) : undefined}
            />
            {draft.rule.measure?.mode === 'amount' ? (
              <ListRow
                icon="plus"
                label="每次记录"
                value={
                  draft.rule.measure.quick
                    ? `${formatValue(draft.rule.measure.quick, draft.rule.measure)} ${draft.unit}`
                    : '手动输入'
                }
                onPress={openMeasurement}
                disabled={graduated}
                showDivider
              />
            ) : null}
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
          </View>

          <View style={[styles.motto, { backgroundColor: colors.journalBg }]}>
            <View style={styles.mottoHead}>
              <AppText variant="callout" style={[styles.flex, styles.bold]}>
                {formCopy.motto}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={formCopy.shuffle}
                onPress={shuffle}
                hitSlop={8}
                style={({ pressed }) => [styles.shuffle, pressed && styles.pressed]}
              >
                <Animated.View style={diceStyle}>
                  <Icon name="dice" size={17} color={colors.link} />
                </Animated.View>
                <AppText variant="caption" tone="link" style={styles.bold}>
                  {formCopy.shuffle}
                </AppText>
              </Pressable>
            </View>
            <Animated.View
              key={shuffleCount}
              entering={reduced ? undefined : FadeInUp.duration(200)}
              exiting={reduced ? undefined : FadeOutUp.duration(120)}
            >
              <TextInput
                accessibilityLabel={formCopy.motto}
                maxFontSizeMultiplier={1.3}
                multiline
                value={draft.motto}
                onChangeText={(motto) => set({ motto })}
                maxLength={formCopy.mottoMax}
                placeholder="写一句温柔提醒自己的话…"
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setMottoFocused(true)}
                onBlur={() => setMottoFocused(false)}
                style={[
                  type.body,
                  styles.mottoInput,
                  { color: colors.text, borderBottomColor: mottoFocused ? colors.primary : 'transparent' },
                ]}
              />
            </Animated.View>
            {mottoFocused || mottoLen >= 30 ? (
              <AppText variant="micro" tone="secondary" align="right" style={styles.counter}>
                {mottoLen}/{formCopy.mottoMax}
              </AppText>
            ) : null}
          </View>

          {extraSettings}
        </KeyboardScrollView>

        <View
          style={[
            styles.footer,
            { paddingHorizontal, paddingBottom: insets.bottom + 12, backgroundColor: colors.background },
          ]}
        >
          {mode === 'create' && draft.startDate !== today ? (
            <AppText variant="caption" align="center" tone="secondary" style={styles.startHint}>
              {formatMonthDay(draft.startDate)} 开始
            </AppText>
          ) : null}
          <CandyButton label={mode === 'create' ? formCopy.create : formCopy.save} onPress={submit} />
        </View>
      </KeyboardForm>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: { height: 56, flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center' },
  topSide: { width: 48, height: 48, justifyContent: 'center' },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingTop: space.sm,
    gap: space.lg,
    paddingBottom: space.xxl,
  },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  nameColumn: { flex: 1, gap: space.xs },
  nameInputRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderBottomWidth: 1 },
  nameInput: { flex: 1, minHeight: 48, padding: 0, margin: 0 },
  editIcon: { position: 'absolute', bottom: 0, right: 0 },
  templates: { gap: 8, paddingTop: 4, paddingRight: space.md },
  template: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  modeHint: { marginTop: space.sm, marginBottom: space.xs },
  motto: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xs, borderRadius: 14 },
  mottoHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  shuffle: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 48 },
  mottoInput: {
    padding: 0,
    paddingBottom: space.sm,
    minHeight: 44,
    textAlignVertical: 'top',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  counter: { marginVertical: space.xs, fontVariant: ['tabular-nums'] },
  footer: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingTop: space.md, gap: 6 },
  startHint: { marginBottom: 2 },
  bold: { fontWeight: '600' },
  pressed: { opacity: 0.65 },
});
