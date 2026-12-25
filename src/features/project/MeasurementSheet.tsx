/** 日、周、月共用的目标编辑页。时长以分钟编辑、秒保存。 */
import { type ComponentRef, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { weekdayChar, weekdayShortLabel } from '@/domain/date';
import { describeWeekdays } from '@/domain/project';
import { formatValue, parseValue } from '@/domain/quantity';
import type { Weekday } from '@/domain/types';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import type { ProjectDraft } from '@/services/projectService';
import { UnderlineTabs } from '@/ui/components/UnderlineTabs';
import { AppText, useFormFontStyle } from '@/ui/components/AppText';
import { Collapsible } from '@/ui/components/Collapsible';
import { DisclosureIcon } from '@/ui/components/DisclosureIcon';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily, space, type } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SketchChip, SketchDayCircle, SketchInputBox, useSketchPalette } from '@/ui/windowJournal/SketchPrimitives';
import { Icon } from '@/ui/icons/Icon';

import { FormAction, FormTabs } from './FormGlass';
import { groupTargetDigits } from './groupTargetDigits';
import { FormArtwork, presentationForUnit } from './FormArtwork';

const emptyFormFont = () => undefined;
const useFormFont = (useFormFontStyle as typeof useFormFontStyle | undefined) ?? emptyFormFont;

const QUICK_UNIT_PRESET_SPECS: readonly {
  unitKey: 'ml' | 'cup' | 'page' | 'km' | 'step';
  target: string;
  quick: string;
  presets: readonly string[];
}[] = [
  { unitKey: 'ml', target: '2000', quick: '250', presets: ['250', '500'] },
  { unitKey: 'cup', target: '8', quick: '1', presets: ['1', '2'] },
  { unitKey: 'page', target: '20', quick: '5', presets: ['5', '10', '20'] },
  { unitKey: 'km', target: '3', quick: '1', presets: ['1', '3', '5'] },
  { unitKey: 'step', target: '8000', quick: '1000', presets: ['2000', '5000'] },
];

const QUICK_DURATION_TARGETS = {
  day: ['15', '25', '30', '45', '60'],
  week: ['90', '150', '210', '300', '420'],
  month: ['450', '750', '900', '1200', '1800'],
};
const ALL_WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7];
const WORKDAYS: Weekday[] = [1, 2, 3, 4, 5];

function arraysMatch(a: readonly Weekday[], b: readonly Weekday[]): boolean {
  return a.length === b.length && a.every((v) => b.includes(v));
}

function PresetChoice({
  label,
  active,
  pill = false,
  onPress,
}: {
  label: string;
  active: boolean;
  pill?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={{ top: 5, bottom: 5 }}
      style={[styles.dayPreset, active && pill && { backgroundColor: colors.weak }]}
    >
      <AppText
        variant="caption"
        color={active ? colors.primary : colors.textSecondary}
        style={active ? { fontWeight: '600' } : undefined}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

export function MeasurementSheet({
  draft,
  locked,
  save,
}: {
  draft: ProjectDraft;
  locked: boolean;
  save: (patch: Partial<ProjectDraft>) => void;
}) {
  const { colors } = useTheme();
  const { t, locale } = useT('project');
  const formFont = useFormFont();
  const sketch = useSketchPalette();
  const { rule } = draft;
  const measure = rule.measure;
  const duration = measure?.mode === 'duration';

  const quickUnitPresets = QUICK_UNIT_PRESET_SPECS.map((spec) => ({
    ...spec,
    unit: t(`units.${spec.unitKey}`),
  }));

  const [unit, setUnit] = useState(() =>
    measure ? draft.unit : duration ? t('units.minute', { count: 30 }) : t('units.ml'),
  );
  const [precision, setPrecision] = useState<0 | 1 | 2>(measure?.precision ?? 0);
  const [target, setTarget] = useState(
    measure
      ? duration
        ? String(('times' in rule ? rule.times : rule.timesPerDay) / 60)
        : formatValue('times' in rule ? rule.times : rule.timesPerDay, measure)
      : '',
  );
  const [quick, setQuick] = useState(measure?.quick ? formatValue(measure.quick, measure) : '');
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>(
    rule.kind === 'weeklyTimes' ? 'week' : rule.kind === 'monthlyTimes' ? 'month' : 'day',
  );
  const [presetChips, setPresetChips] = useState<string[]>(() =>
    (draft.options?.presets ?? []).map((value) => (measure ? formatValue(value, measure) : '')).filter(Boolean),
  );
  const [presetDraft, setPresetDraft] = useState('');
  const [presetError, setPresetError] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [focusedField, setFocusedField] = useState<'unit' | 'quick' | 'preset' | null>(null);
  const [days, setDays] = useState<Weekday[]>(
    ('weekdays' in rule ? rule.weekdays : undefined) ?? [1, 2, 3, 4, 5, 6, 7],
  );

  const parsedPresets = presetChips.map((item) => parseValue(item, precision));
  const invalidPresets =
    parsedPresets.length > 4 || parsedPresets.includes(null) || new Set(parsedPresets).size !== parsedPresets.length;
  const goal = duration ? (parseValue(target, 0) ?? 0) * 60 : parseValue(target, precision);
  const step = parseValue(quick, precision);

  const [showUnits, setShowUnits] = useState(false);
  const quickInput = useRef<ComponentRef<typeof TextInput>>(null);
  const { width, height } = useWindowDimensions();
  const artSize = Math.min(98, width * 0.26, height * 0.12);
  const targetInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [editingTarget, setEditingTarget] = useState(false);
  const shownTarget = editingTarget ? target : groupTargetDigits(target);
  const numberSize = Math.max(22, Math.min(52, (width - 132) / (Math.max(4, shownTarget.length) * 0.63)));
  const handleAddPreset = () => {
    const cleaned = presetDraft.trim();
    if (!cleaned) return;
    if (presetChips.length >= 4) {
      setPresetError(t('measurement.presetLimit'));
      return;
    }
    const parsed = parseValue(cleaned, precision);
    if (!parsed) {
      setPresetError(t('measurement.presetInvalid', { count: precision }));
      return;
    }
    const normalized = formatValue(parsed, { mode: 'amount', precision });
    if (presetChips.includes(normalized)) {
      setPresetError(t('measurement.presetDuplicate'));
      return;
    }
    haptics.selection();
    setPresetChips((prev) => [...prev, normalized]);
    setPresetDraft('');
    setPresetError(null);
  };

  const isEveryDay = arraysMatch(days, ALL_WEEKDAYS);
  const isWorkdays = arraysMatch(days, WORKDAYS);
  const presentation = presentationForUnit(unit);
  const subject = draft.name.trim() || (duration ? t('measurement.subjectFocus') : presentation.subject);
  const fixedDays = period === 'day' && !isEveryDay;
  const heading = fixedDays
    ? days.length
      ? t('frequency.heroWeekdays', { weekdays: describeWeekdays(days) })
      : t('frequency.pickDays')
    : period === 'day'
      ? t('measurement.dailyAchieve')
      : period === 'week'
        ? t('measurement.weeklyAchieve')
        : t('measurement.monthlyAchieve');
  const goalInputA11y = fixedDays
    ? t('measurement.taskDayGoalA11y')
    : period === 'day'
      ? t('measurement.dailyGoalA11y')
      : period === 'week'
        ? t('measurement.weeklyGoalA11y')
        : t('measurement.monthlyGoalA11y');
  const divider = { borderBottomColor: colors.hairline, borderBottomWidth: StyleSheet.hairlineWidth };

  return (
    <KeyboardScrollView contentContainerStyle={styles.body}>
      <View style={styles.heroRow}>
        <View style={styles.heroText}>
          <AppText variant="title2" style={[styles.heading, formFont]} accessibilityRole="header">
            {duration ? t('measurement.durationTitle') : t('measurement.amountTitle')}
          </AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={2}>
            {subject} · {heading}
          </AppText>
        </View>
        <FormArtwork
          iconId={draft.iconId}
          name={draft.name}
          mode={duration ? 'duration' : 'amount'}
          unit={unit}
          size={artSize}
        />
      </View>
      <FormTabs
        options={[
          { value: 'day', label: t('measurement.tabDay') },
          { value: 'week', label: t('measurement.tabWeek') },
          { value: 'month', label: t('measurement.tabMonth') },
        ]}
        value={period}
        onChange={setPeriod}
      />

      <View style={[styles.numberRow, divider]}>
        <TextInput
          ref={targetInput}
          accessibilityLabel={goalInputA11y}
          value={shownTarget}
          onFocus={() => setEditingTarget(true)}
          onBlur={() => setEditingTarget(false)}
          onChangeText={setTarget}
          maxLength={12}
          keyboardType="decimal-pad"
          placeholder="0"
          selectTextOnFocus
          maxFontSizeMultiplier={1.1}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          style={[styles.number, formFont, { fontSize: numberSize, color: colors.primary }]}
        />
        <AppText style={[styles.unitSuffix, formFont]} numberOfLines={1}>
          {unit.trim() || t('measurement.unitPlaceholder')}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('measurement.editGoalA11y')}
          style={styles.edit}
          onPress={() => targetInput.current?.focus()}
        >
          <Icon name="edit" size={15} color={colors.primary} />
        </Pressable>
      </View>
      {locked || period !== 'day' ? (
        <AppText variant="caption" tone="secondary">
          {[locked ? t('measurement.lockedHint') : '', period !== 'day' ? t('measurement.periodProrateHint') : '']
            .filter(Boolean)
            .join(' · ')}
        </AppText>
      ) : null}
      {!duration ? (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showUnits, disabled: locked }}
            disabled={locked}
            onPress={() => setShowUnits((v) => !v)}
            style={styles.setting}
          >
            <AppText style={styles.flex}>{t('measurement.unitLabel')}</AppText>
            <AppText tone="secondary">{unit.trim() || t('measurement.chooseUnit')}</AppText>
            {!locked ? <DisclosureIcon name="chevron-right" degrees={90} open={showUnits} /> : null}
          </Pressable>
          <Collapsible open={showUnits && !locked} contentStyle={styles.unitSection}>
            <View style={styles.quickUnits}>
              {quickUnitPresets.map((preset) => (
                <SketchChip
                  key={preset.unitKey}
                  label={preset.unit}
                  active={unit.trim() === preset.unit}
                  onPress={() => {
                    feedback.select();
                    setUnit(preset.unit);
                    if (!target || quickUnitPresets.some((p) => p.target === target)) {
                      setTarget(preset.target);
                    }
                    if (!quick || quickUnitPresets.some((p) => p.quick === quick)) {
                      setQuick(preset.quick);
                    }
                    if (presetChips.length === 0) {
                      setPresetChips([...preset.presets]);
                    }
                  }}
                />
              ))}
            </View>
            <SketchInputBox focused={focusedField === 'unit'} disabled={locked} seed={31}>
              <TextInput
                accessibilityLabel={t('measurement.customUnitA11y')}
                editable={!locked}
                value={unit}
                onChangeText={setUnit}
                maxLength={8}
                placeholder={t('measurement.customUnitPlaceholder')}
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setFocusedField('unit')}
                onBlur={() => setFocusedField((f) => (f === 'unit' ? null : f))}
                style={[type.callout, styles.inlineInput, { color: colors.text }]}
              />
            </SketchInputBox>
          </Collapsible>
          <View style={[styles.setting, divider]}>
            <Pressable style={styles.flex} onPress={() => quickInput.current?.focus()}>
              <AppText>{t('measurement.quickStepLabel')}</AppText>
            </Pressable>
            {quick ? <AppText>+</AppText> : null}
            <TextInput
              accessibilityLabel={t('measurement.quickStepLabel')}
              accessibilityHint={t('measurement.quickStepHint')}
              ref={quickInput}
              value={quick}
              onChangeText={setQuick}
              maxLength={12}
              keyboardType="decimal-pad"
              placeholder={t('measurement.manualInputPlaceholder')}
              placeholderTextColor={colors.textMuted}
              selectTextOnFocus
              selectionColor={colors.accent}
              onFocus={() => setFocusedField('quick')}
              onBlur={() => setFocusedField(null)}
              style={[type.body, styles.quickInput, { color: colors.textSecondary }]}
            />
            {quick ? (
              <AppText tone="secondary" numberOfLines={1} style={styles.quickUnit}>
                {unit.trim()}
              </AppText>
            ) : null}
            <Pressable
              hitSlop={10}
              accessibilityLabel={t('measurement.editQuickStepA11y')}
              onPress={() => quickInput.current?.focus()}
            >
              <JournalIcon name="right" size={16} color={colors.textSecondary} />
            </Pressable>
          </View>
          {focusedField === 'quick' ? (
            <AppText variant="caption" tone="secondary">
              {t('measurement.quickStepHint')}
            </AppText>
          ) : null}
        </View>
      ) : (
        <View style={[styles.durationRow, divider]}>
          <AppText>{t('measurement.quickDurations')}</AppText>
          <View style={[styles.quickUnits, { justifyContent: 'space-between' }]}>
            {QUICK_DURATION_TARGETS[period].map((mins) => (
              <PresetChoice
                key={mins}
                pill
                label={t('measurement.minShort', { count: Number(mins) })}
                active={target.trim() === mins}
                onPress={() => {
                  feedback.select();
                  setTarget(mins);
                }}
              />
            ))}
          </View>
        </View>
      )}
      <View style={[styles.days, !duration && divider]}>
        <View style={styles.labelRow}>
          <AppText>{t('measurement.taskDays')}</AppText>
          <View style={styles.quickUnits}>
            {[
              { label: t('measurement.everyDay'), active: isEveryDay, value: ALL_WEEKDAYS },
              { label: t('measurement.workdays'), active: isWorkdays, value: WORKDAYS },
            ].map((option) => (
              <PresetChoice
                key={option.label}
                label={option.label}
                active={option.active}
                onPress={() => {
                  haptics.selection();
                  setDays(option.value);
                }}
              />
            ))}
          </View>
        </View>
        <View style={styles.weekdayRow}>
          {ALL_WEEKDAYS.map((day) => {
            const active = days.includes(day);
            return (
              <SketchDayCircle
                wash
                key={day}
                label={weekdayChar(day, locale)}
                active={active}
                seed={day + 40}
                accessibilityLabel={weekdayShortLabel(day, locale)}
                onPress={() => {
                  haptics.selection();
                  setDays(active ? days.filter((entry) => entry !== day) : [...days, day].sort((a, b) => a - b));
                }}
              />
            );
          })}
        </View>
      </View>

      {/* 3. 高级设置（小数精度 + 常用量胶囊，默认折叠） */}
      {!duration ? (
        <View style={styles.advancedWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showAdvanced }}
            onPress={() => {
              haptics.selection();
              setShowAdvanced((v) => !v);
            }}
            style={styles.advancedToggle}
          >
            <AppText>{t('measurement.moreSettings')}</AppText>
            <DisclosureIcon open={showAdvanced} degrees={180} size={15} color={colors.textSecondary} />
          </Pressable>
          <Collapsible open={showAdvanced} contentStyle={styles.advancedBody}>
            {!locked ? (
              <View style={styles.fieldBlock}>
                <AppText variant="caption" tone="secondary">
                  {t('measurement.precisionLabel')}
                </AppText>
                <UnderlineTabs
                  layout="equal"
                  pencil
                  haptic
                  options={[
                    { value: '0', label: t('measurement.precision0') },
                    { value: '1', label: t('measurement.precision1') },
                    { value: '2', label: t('measurement.precision2') },
                  ]}
                  value={String(precision)}
                  onChange={(value) => setPrecision(Number(value) as 0 | 1 | 2)}
                />
              </View>
            ) : null}

            <View style={styles.fieldBlock}>
              <AppText variant="caption" tone="secondary">
                {t('measurement.quickPresetsLabel')}
              </AppText>
              {presetChips.length > 0 ? (
                <View style={styles.presetChipRow}>
                  {presetChips.map((val) => (
                    <Pressable
                      key={val}
                      accessibilityRole="button"
                      accessibilityLabel={t('measurement.removePresetA11y', { value: val })}
                      onPress={() => {
                        haptics.selection();
                        setPresetChips((prev) => prev.filter((item) => item !== val));
                        setPresetError(null);
                      }}
                      style={[styles.presetTag, { backgroundColor: sketch.trackFill }]}
                    >
                      <AppText variant="caption" color={colors.text}>
                        {val} {unit.trim()}
                      </AppText>
                      <JournalIcon name="close" size={12} color={colors.textSecondary} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {presetChips.length < 4 ? (
                <View style={styles.presetAddRow}>
                  <SketchInputBox focused={focusedField === 'preset'} seed={35} style={styles.presetAddInput}>
                    <TextInput
                      value={presetDraft}
                      onChangeText={(next) => {
                        setPresetDraft(next);
                        setPresetError(null);
                      }}
                      maxLength={10}
                      keyboardType="decimal-pad"
                      placeholder={t('measurement.presetInputPlaceholder')}
                      placeholderTextColor={colors.textMuted}
                      onFocus={() => setFocusedField('preset')}
                      onBlur={() => setFocusedField((f) => (f === 'preset' ? null : f))}
                      onSubmitEditing={handleAddPreset}
                      style={[type.callout, styles.inlineInput, { color: colors.text }]}
                    />
                  </SketchInputBox>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('measurement.addPresetA11y')}
                    onPress={handleAddPreset}
                    style={({ pressed }) => [
                      styles.addBtn,
                      { backgroundColor: sketch.tabActiveFill, borderColor: sketch.ink },
                      pressed && styles.pressed,
                    ]}
                  >
                    <AppText variant="caption" color={colors.text} style={styles.bold}>
                      {t('measurement.addPreset')}
                    </AppText>
                  </Pressable>
                </View>
              ) : null}
              {presetError ? (
                <AppText variant="caption" tone="danger">
                  {presetError}
                </AppText>
              ) : null}
              {invalidPresets ? (
                <AppText variant="caption" tone="danger">
                  {t('measurement.invalidPresets')}
                </AppText>
              ) : null}
            </View>
          </Collapsible>
        </View>
      ) : null}

      {(target && !goal) || (quick && !step) ? (
        <AppText variant="caption" tone="danger">
          {t('measurement.invalidNumber', { count: precision })}
        </AppText>
      ) : null}

      <FormAction
        label={t('measurement.done')}
        disabled={
          invalidPresets || !goal || (duration && goal > 99999999) || !unit.trim() || !days.length || (!!quick && !step)
        }
        onPress={() => {
          if (!goal) return;
          const config = {
            mode: duration ? ('duration' as const) : ('amount' as const),
            precision,
            quick: duration ? undefined : (step ?? undefined),
          };
          save({
            unit: unit.trim(),
            options: {
              ...draft.options,
              presets: parsedPresets.filter((value): value is number => value !== null),
            },
            rule:
              period === 'day'
                ? { kind: 'weekdays', weekdays: days, timesPerDay: goal, measure: config }
                : {
                    kind: period === 'week' ? 'weeklyTimes' : 'monthlyTimes',
                    weekdays: days,
                    times: goal,
                    measure: config,
                  },
          });
        }}
      />
    </KeyboardScrollView>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingBottom: 15 },
  flex: { flex: 1 },
  heading: { fontFamily: fontFamily.form, fontWeight: '400', fontSize: 26, lineHeight: 37, letterSpacing: 1 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  heroText: { flex: 1, gap: 6 },
  numberRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 95, paddingBottom: 12 },
  number: { fontFamily: fontFamily.form, padding: 0, minHeight: 52, minWidth: 36, flexShrink: 1 },
  edit: { flexGrow: 1, minWidth: 32, minHeight: 48, alignItems: 'flex-end', justifyContent: 'center' },
  setting: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 6 },
  durationRow: { gap: 6, paddingVertical: 8 },
  quickInput: { padding: 0, textAlign: 'right', minWidth: 30, minHeight: 44, maxWidth: '34%' },
  quickUnit: { maxWidth: '23%' },
  days: { paddingBottom: 20, gap: 8 },
  dayPreset: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
    minWidth: 44,
    paddingHorizontal: 4,
    borderRadius: 18,
  },
  unitSection: { gap: 10, paddingVertical: 10 },
  fieldBlock: { gap: 8 },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  quickUnits: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  inlineInput: {
    flex: 1,
    padding: 0,
    margin: 0,
  },
  unitSuffix: { maxWidth: '36%', marginTop: 22, fontFamily: fontFamily.form, fontSize: 17, lineHeight: 24 },
  weekdayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  advancedWrap: {
    gap: 2,
  },
  advancedToggle: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  advancedBody: {
    paddingTop: space.sm,
    gap: space.md,
  },
  presetChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 12,
  },
  presetAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  presetAddInput: {
    flex: 1,
    minHeight: 40,
  },
  addBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bold: { fontWeight: '600' },
  pressed: { opacity: 0.72 },
});
