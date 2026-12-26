/** 新建与编辑共用的项目表单。 */
import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeInUp,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canSaveIcon } from '@/domain/membership/appearance';
import { hasAppearancePro } from '@/stores/appearanceAccess';
import { formatMonthDay } from '@/domain/date';
import { describeRule, durationLabel, isSameRule, type DurationPreset } from '@/domain/project';
import type { LocalDate, WeekStart } from '@/domain/types';
import { randomEncouragement } from '@/copy/encouragement';
import { reminderCopy } from '@/copy/phase2';
import { confirmCopy, formCopy, scheduleCopy } from '@/copy/project';
import { templates, type ProjectTemplate } from '@/copy/templates';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import { notifications, type PermissionState } from '@/platform/notifications';
import type { ProjectDraft, SaveError } from '@/services/projectService';
import { overlay } from '@/stores/overlayQueue';
import { AppText, useFormFontStyle } from '@/ui/components/AppText';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { dismissOnBlank, KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { ListRow } from '@/ui/components/ListRow';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily, inset, space, spring, type } from '@/ui/tokens';
import { PencilLine } from '@/ui/windowJournal/PencilLine';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { applyTemplate, isDraftDirty, switchRecordMode } from './draft';
import { FormArtwork } from './FormArtwork';
import { FrequencySheet } from './FrequencySheet';
import { IconPickerSheet, recommendedColorOf } from './IconPickerSheet';
import { FormAction, FormTabs } from './FormGlass';
import { groupTargetDigits } from './groupTargetDigits';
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

const emptyFormFont = () => undefined;
const useFormFont = (useFormFontStyle as typeof useFormFontStyle | undefined) ?? emptyFormFont;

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
  const { colors, scheme } = useTheme();
  const { t, locale } = useT('project');
  const formFont = useFormFont();
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width <= 360;
  const paddingHorizontal = compact ? inset.compactPage : inset.page;
  const pageWidth = Math.min(width, 680) - paddingHorizontal * 2;
  const small = compact || height < 800;
  const artSize = Math.min(small ? 118 : 146, pageWidth * 0.46);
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
    overlay.openSheet(
      (close) => (
        <MeasurementSheet
          draft={draft}
          locked={mode === 'edit'}
          save={(patch) => {
            set(patch);
            close();
          }}
        />
      ),
      { surface: 'measurement' },
    );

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
      ? enabledTimes.join(t('rule.listSeparator'))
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
    if (!canSaveIcon(draft.iconId, mode === 'edit' ? initial.iconId : undefined, hasAppearancePro())) {
      overlay.toast(t('personal.chooseFree', { ns: 'settings' }));
      openIcons();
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
    const next = switchRecordMode(draft, kind);
    if (kind === 'count') {
      setDraft(next);
      return;
    }
    overlay.openSheet(
      (close) => (
        <MeasurementSheet
          draft={next}
          locked={false}
          save={(patch) => {
            set(patch);
            close();
          }}
        />
      ),
      { surface: 'measurement' },
    );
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
        <AppText variant="title2" numberOfLines={1} accessibilityRole="header" style={[styles.title, formFont]}>
          {title}
        </AppText>
        <View style={styles.topSide} />
      </View>

      <KeyboardForm>
        <KeyboardScrollView contentContainerStyle={[styles.content, { paddingHorizontal }]}>
          <View style={styles.heroRow}>
            <View style={styles.nameColumn}>
              <View style={styles.nameInputRow}>
                {!draft.name && !nameFocused ? (
                  <AppText
                    pointerEvents="none"
                    style={[
                      styles.namePrompt,
                      formFont,
                      locale === 'en'
                        ? {
                            fontSize: Math.min(24, (pageWidth - artSize - 10) / 7.8),
                            lineHeight: Math.min(32, (pageWidth - artSize - 10) / 5.9),
                          }
                        : {
                            fontSize: Math.min(29, (pageWidth - artSize - 10) / 4.4),
                            lineHeight: Math.min(39, (pageWidth - artSize - 10) / 3.55),
                          },
                    ]}
                    maxFontSizeMultiplier={1}
                  >
                    {t('form.namePromptMultiline')}
                  </AppText>
                ) : null}
                <TextInput
                  ref={nameInput}
                  accessibilityLabel={t('form.nameA11y')}
                  maxFontSizeMultiplier={1.3}
                  value={draft.name}
                  onChangeText={(name) => {
                    set({ name: name.replace(/[\r\n]/g, '') });
                    if (nameError && name.trim()) setNameError(null);
                  }}
                  maxLength={formCopy.nameMax}
                  placeholder={nameFocused ? t('form.nameInputPlaceholder') : undefined}
                  multiline
                  submitBehavior="blurAndSubmit"
                  scrollEnabled={false}
                  placeholderTextColor={colors.textMuted}
                  selectionColor={colors.accent}
                  returnKeyType="done"
                  onFocus={() => setNameFocused(true)}
                  onBlur={() => setNameFocused(false)}
                  style={[
                    {
                      fontSize: nameLen > 10 || fontScale > 1.1 ? 20 : small ? 25 : 29,
                      fontFamily: fontFamily.display,
                    },
                    formFont,
                    !draft.name && !nameFocused && StyleSheet.absoluteFill,
                    styles.nameInput,
                    { color: colors.text },
                  ]}
                />
              </View>
              <PencilLine color={nameError ? colors.danger : colors.primary} />
              {nameLen >= 15 ? (
                <AppText variant="micro" tone={nameLen >= formCopy.nameMax - 2 ? 'warning' : 'muted'}>
                  {nameLen}/{formCopy.nameMax}
                </AppText>
              ) : null}
              {nameError ? (
                <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
                  {nameError}
                </AppText>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={formCopy.changeIcon}
              onPress={openIcons}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Animated.View style={iconPopStyle}>
                <FormArtwork
                  iconId={draft.iconId}
                  name={draft.name}
                  mode={recordMode}
                  unit={draft.unit}
                  size={artSize}
                />
              </Animated.View>
              <View style={styles.editIcon}>
                <Icon name="edit" size={15} color={colors.link} />
              </View>
            </Pressable>
          </View>

          {mode === 'create' && availableTemplates.length > 0 ? (
            <View>
              <AppText variant="title3" style={[styles.sectionTitle, formFont]}>
                {t('form.templatesTitle')}
              </AppText>
              <FadingHorizontalScroll
                fadeWidth={10}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.templates}
              >
                {availableTemplates.map((tmpl) => {
                  const active = draft.name.trim() === tmpl.name && draft.iconId === tmpl.iconId;
                  return (
                    <Pressable
                      key={tmpl.id}
                      accessibilityRole="button"
                      accessibilityLabel={t('form.useTemplateA11y', { name: tmpl.name })}
                      accessibilityState={{ selected: active }}
                      onPress={() => pickTemplate(tmpl)}
                      style={({ pressed }) => [styles.template, { width: pageWidth / 4 }, pressed && styles.pressed]}
                    >
                      <SpotIllustration iconId={tmpl.iconId} name={tmpl.name} size={small ? 46 : 54} />
                      <AppText
                        variant="caption"
                        style={[styles.templateLabel, active && { backgroundColor: colors.weak }]}
                        color={active ? colors.primary : colors.text}
                      >
                        {tmpl.name}
                      </AppText>
                    </Pressable>
                  );
                })}
              </FadingHorizontalScroll>
            </View>
          ) : null}

          <View>
            <AppText variant="title3" style={[styles.sectionTitle, formFont]} accessibilityRole="header">
              {t('form.recordModeTitle')}
            </AppText>
            <FormTabs
              disabled={graduated || !!lockedRecordMode || mode === 'edit'}
              optimistic={false}
              value={recordMode}
              options={[
                { value: 'count', label: t('form.modeCount') },
                { value: 'amount', label: t('form.modeAmount') },
                { value: 'duration', label: t('form.modeDuration') },
              ]}
              onChange={handleModeChange}
            />
            {lockedRecordMode ? (
              <AppText variant="caption" tone="secondary" style={styles.modeHint}>
                {t('form.lockedModeHint')}
              </AppText>
            ) : null}
            <ListRow
              compact
              label={
                recordMode === 'count'
                  ? formCopy.frequency
                  : recordMode === 'amount'
                    ? t('measurement.amountTitle')
                    : t('measurement.durationTitle')
              }
              value={describeRule(draft.rule, draft.unit).replace(/\d{4,}/, groupTargetDigits)}
              onPress={draft.rule.measure ? openMeasurement : openFrequency}
              disabled={graduated}
              hint={
                ruleChanged
                  ? draft.rule.measure
                    ? t('form.measureRuleChangeHint')
                    : formCopy.ruleChangeHint
                  : undefined
              }
            />

            <ListRow
              compact
              label={reminderCopy.row}
              value={reminderLabel}
              hint={permission === 'denied' && draft.reminders.length > 0 ? reminderCopy.permissionOff : undefined}
              hintTone="warning"
              onHintPress={() => router.push('/settings/reminders')}
              onPress={openReminders}
            />
            <ListRow
              compact
              label={formCopy.startDate}
              value={draft.startDate === today ? scheduleCopy.today : formatMonthDay(draft.startDate)}
              onPress={() => openSchedule('start')}
              disabled={graduated}
            />
            <ListRow
              compact
              label={formCopy.duration}
              value={durationLabel(
                (draft.durationPreset as DurationPreset | null) ?? null,
                draft.startDate,
                draft.endDate,
              )}
              onPress={() => openSchedule('duration')}
              disabled={graduated}
            />
          </View>

          <View style={styles.motto}>
            <Image
              source={require('../../../assets/window-journal/form-quote.webp')}
              resizeMode="stretch"
              style={[styles.quote, { opacity: scheme === 'dark' ? 0.2 : 0.85 }]}
              accessible={false}
            />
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
            </Pressable>
            <Animated.View
              style={styles.flex}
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
                placeholder={t('form.mottoPlaceholder')}
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setMottoFocused(true)}
                onBlur={() => setMottoFocused(false)}
                style={[
                  type.body,
                  styles.mottoInput,
                  formFont,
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
              {t('list.startsOn', { date: formatMonthDay(draft.startDate) })}
            </AppText>
          ) : null}
          <FormAction wide label={mode === 'create' ? formCopy.create : formCopy.save} onPress={submit} />
        </View>
      </KeyboardForm>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: { height: 46, flexDirection: 'row', alignItems: 'center' },
  title: { fontFamily: fontFamily.form, fontWeight: '400', fontSize: 19, flex: 1, textAlign: 'center' },
  topSide: { width: 48, height: 48, justifyContent: 'center' },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    gap: 10,
    paddingBottom: 8,
  },
  sectionTitle: { fontFamily: fontFamily.form, fontWeight: '400', fontSize: 18, lineHeight: 26 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameColumn: { flex: 1, gap: 3, paddingLeft: 2 },
  namePrompt: { fontFamily: fontFamily.form, fontWeight: '400' },
  nameInputRow: { minHeight: 48, justifyContent: 'center' },
  nameInput: { minHeight: 48, padding: 0, margin: 0 },
  editIcon: { position: 'absolute', bottom: 4, right: 0 },
  templates: { paddingTop: 6 },
  templateLabel: { paddingHorizontal: 9, paddingVertical: 2, borderRadius: 12, overflow: 'hidden' },
  template: { alignItems: 'center', gap: 3, borderRadius: 12 },
  modeHint: { marginVertical: 4 },
  motto: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 10 },
  quote: { position: 'absolute', width: '94%', height: 42, alignSelf: 'center', left: '3%' },
  shuffle: { width: 38, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  mottoInput: {
    fontFamily: fontFamily.display,
    textAlign: 'center',
    paddingVertical: 10,
    minHeight: 44,
    paddingRight: 38,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  counter: { position: 'absolute', bottom: -8, right: 0 },
  footer: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingTop: space.md, gap: 6 },
  startHint: { marginBottom: 2 },

  pressed: { opacity: 0.65 },
});
