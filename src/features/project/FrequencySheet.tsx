/** 每天、每周、每月分别保留选择，确认前只修改面板草稿。 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { weekdayChar, weekdayShortLabel } from '@/domain/date';
import {
  defaultCountUnit,
  describeWeekdays,
  formatEnglishOrdinal,
  hasMonthEndDates,
  isRuleValid,
} from '@/domain/project';
import type { FrequencyRule, Weekday, WeekStart } from '@/domain/types';
import { UNIT_OPTIONS, frequencyCopy } from '@/copy/project';
import { useT } from '@/i18n';
import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { UnderlineTabs } from '@/ui/components/UnderlineTabs';

import { useTheme } from '@/ui/theme/ThemeProvider';
import { space, type } from '@/ui/tokens';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';
import {
  SketchChip,
  SketchDayCircle,
  SketchInputBox,
  SketchRadio,
  SketchStepper,
} from '@/ui/windowJournal/SketchPrimitives';

import { ProjectSheet, SheetHero } from './ProjectSheet';
type Period = 'day' | 'week' | 'month';
type Mode = 'fixed' | 'anyDays' | 'times';

interface State {
  period: Period;
  dayTimes: number;
  week: { mode: Mode; weekdays: Weekday[]; days: number; times: number; timesPerDay: number };
  month: { mode: Mode; dates: number[]; days: number; times: number; timesPerDay: number };
  unit: string;
}

const WEEKDAY_ORDER: Record<WeekStart, Weekday[]> = { 1: [1, 2, 3, 4, 5, 6, 7], 7: [7, 1, 2, 3, 4, 5, 6] };

function initialState(rule: FrequencyRule, unit: string): State {
  const s: State = {
    period: 'day',
    dayTimes: 1,
    week: { mode: 'anyDays', weekdays: [], days: 3, times: 5, timesPerDay: 1 },
    month: { mode: 'anyDays', dates: [], days: 10, times: 12, timesPerDay: 1 },
    unit,
  };
  switch (rule.kind) {
    case 'daily':
      s.dayTimes = rule.timesPerDay;
      break;
    case 'weekdays':
      s.period = 'week';
      s.week = { ...s.week, mode: 'fixed', weekdays: rule.weekdays, timesPerDay: rule.timesPerDay };
      break;
    case 'weeklyDays':
      s.period = 'week';
      s.week = { ...s.week, mode: 'anyDays', days: rule.days, timesPerDay: rule.timesPerDay };
      break;
    case 'weeklyTimes':
      s.period = 'week';
      s.week = { ...s.week, mode: 'times', times: rule.times };
      break;
    case 'monthDates':
      s.period = 'month';
      s.month = { ...s.month, mode: 'fixed', dates: rule.dates, timesPerDay: rule.timesPerDay };
      break;
    case 'monthlyDays':
      s.period = 'month';
      s.month = { ...s.month, mode: 'anyDays', days: rule.days, timesPerDay: rule.timesPerDay };
      break;
    case 'monthlyTimes':
      s.period = 'month';
      s.month = { ...s.month, mode: 'times', times: rule.times };
      break;
  }
  return s;
}

function ruleOf(s: State): FrequencyRule {
  if (s.period === 'day') return { kind: 'daily', timesPerDay: s.dayTimes };
  if (s.period === 'week') {
    const w = s.week;
    if (w.mode === 'fixed') {
      return { kind: 'weekdays', weekdays: [...w.weekdays].sort((a, b) => a - b), timesPerDay: w.timesPerDay };
    }
    if (w.mode === 'anyDays') return { kind: 'weeklyDays', days: w.days, timesPerDay: w.timesPerDay };
    return { kind: 'weeklyTimes', times: w.times };
  }
  const m = s.month;
  if (m.mode === 'fixed')
    return { kind: 'monthDates', dates: [...m.dates].sort((a, b) => a - b), timesPerDay: m.timesPerDay };
  if (m.mode === 'anyDays') return { kind: 'monthlyDays', days: m.days, timesPerDay: m.timesPerDay };
  return { kind: 'monthlyTimes', times: m.times };
}

interface FrequencySheetProps {
  rule: FrequencyRule;
  unit: string;
  weekStart: WeekStart;
  onDone: (rule: FrequencyRule, unit: string) => void;
}

export function FrequencySheet({ rule, unit, weekStart, onDone }: FrequencySheetProps) {
  const { colors } = useTheme();
  const { t, locale } = useT('project');

  const [s, setS] = useState(() => initialState(rule, unit));
  const [customUnit, setCustomUnit] = useState(!(UNIT_OPTIONS as readonly string[]).includes(unit));
  const [unitFocused, setUnitFocused] = useState(false);
  const current = useMemo(() => ruleOf(s), [s]);
  const valid = isRuleValid(current);

  const showUnit =
    (s.period === 'day' && s.dayTimes > 1) ||
    (s.period !== 'day' && (s[s.period].mode === 'times' || s[s.period].timesPerDay > 1));

  const setWeek = (patch: Partial<State['week']>) => setS((p) => ({ ...p, week: { ...p.week, ...patch } }));
  const setMonth = (patch: Partial<State['month']>) => setS((p) => ({ ...p, month: { ...p.month, ...patch } }));

  const toggleWeekday = (d: Weekday) => {
    haptics.selection();
    const list = s.week.weekdays.includes(d) ? s.week.weekdays.filter((x) => x !== d) : [...s.week.weekdays, d];
    setWeek({ mode: 'fixed', weekdays: list });
  };
  const toggleDate = (d: number) => {
    haptics.selection();
    const list = s.month.dates.includes(d) ? s.month.dates.filter((x) => x !== d) : [...s.month.dates, d];
    setMonth({ mode: 'fixed', dates: list });
  };

  const weekly = s.period === 'week';
  const config = weekly ? s.week : s.month;
  const update = weekly ? setWeek : setMonth;
  const unitName = s.unit || defaultCountUnit(1, locale);
  const divider = { borderBottomColor: colors.hairline, borderBottomWidth: StyleSheet.hairlineWidth };
  const label =
    current.kind === 'weekdays'
      ? current.weekdays.length === 7
        ? t('frequency.heroDaily')
        : current.weekdays.length
          ? t('frequency.heroWeekdays', { weekdays: describeWeekdays(current.weekdays) })
          : t('frequency.pickDays')
      : current.kind === 'weeklyDays'
        ? t('frequency.heroWeeklyDays', { count: current.days })
        : current.kind === 'monthlyDays'
          ? t('frequency.heroMonthlyDays', { count: current.days })
          : current.kind === 'monthDates'
            ? t('frequency.heroMonthDates')
            : current.kind === 'daily'
              ? t('frequency.heroDaily')
              : weekly
                ? t('frequency.heroWeeklyTotal')
                : t('frequency.heroMonthlyTotal');
  const perDay = (
    <SketchStepper
      value={config.timesPerDay}
      min={1}
      max={20}
      unit={unitName}
      accessibilityLabel={t('frequency.timesPerDayA11y')}
      onChange={(timesPerDay) => update({ timesPerDay })}
    />
  );
  const option = (mode: 'anyDays' | 'times') => {
    const any = mode === 'anyDays';
    const n = any ? config.days : config.times;
    const suffix = any ? t('frequency.dayUnit', { count: n }) : unitName;
    const stepperA11y = weekly
      ? any
        ? t('frequency.weeklyAnyDaysA11y')
        : t('frequency.weeklyTimesA11y')
      : any
        ? t('frequency.monthlyAnyDaysA11y')
        : t('frequency.monthlyTimesA11y');
    return (
      <View style={[styles.option, divider]}>
        <SketchRadio
          selected={config.mode === mode}
          label={any ? frequencyCopy.anyDays : frequencyCopy.totalTimes}
          onPress={() => update({ mode })}
        />
        {config.mode === mode ? (
          <SketchStepper
            value={n}
            min={1}
            max={weekly ? (any ? 7 : 99) : any ? 31 : 200}
            unit={suffix}
            accessibilityLabel={stepperA11y}
            onChange={(value) => update(any ? { days: value } : { times: value })}
          />
        ) : (
          <AppText tone="secondary" onPress={() => update({ mode })}>
            {n} {suffix} ›
          </AppText>
        )}
      </View>
    );
  };
  return (
    <ProjectSheet title={frequencyCopy.title} disabled={!valid} onDone={() => onDone(current, unitName)}>
      <UnderlineTabs
        pencil
        layout="equal"
        haptic
        options={[
          { value: 'day', label: frequencyCopy.daily },
          { value: 'week', label: frequencyCopy.weekly },
          { value: 'month', label: frequencyCopy.monthly },
        ]}
        value={s.period}
        onChange={(period) => setS((p) => ({ ...p, period }))}
      />
      <SheetHero
        picture="frequency"
        label={label}
        value={String('times' in current ? current.times : current.timesPerDay)}
        unit={'times' in current || current.kind === 'daily' ? unitName : t('frequency.perTaskDay', { unit: unitName })}
      />
      {s.period === 'day' ? (
        <View style={[styles.option, divider]}>
          <AppText>{frequencyCopy.timesPerDay}</AppText>
          <SketchStepper
            value={s.dayTimes}
            min={1}
            max={20}
            unit={unitName}
            accessibilityLabel={t('frequency.timesPerDayA11y')}
            onChange={(dayTimes) => setS((p) => ({ ...p, dayTimes }))}
          />
        </View>
      ) : (
        <>
          <View style={divider}>
            <View style={styles.option}>
              <SketchRadio
                selected={config.mode === 'fixed'}
                label={weekly ? frequencyCopy.fixedWeekdays : frequencyCopy.fixedDates}
                onPress={() => update({ mode: 'fixed' })}
              />
              {config.mode === 'fixed' ? perDay : null}
            </View>
            {weekly ? (
              <View style={styles.weekdayRow}>
                {WEEKDAY_ORDER[weekStart].map((d) => {
                  const active = s.week.mode === 'fixed' && s.week.weekdays.includes(d);
                  return (
                    <View key={d} style={styles.weekday}>
                      <SketchDayCircle
                        wash
                        seed={d + 50}
                        label={weekdayChar(d, locale)}
                        active={active}
                        accessibilityLabel={weekdayShortLabel(d, locale)}
                        onPress={() => toggleWeekday(d)}
                      />
                      <View pointerEvents="none" style={styles.mark}>
                        {active ? (
                          <PoppyMark size={17} color={colors.petal} />
                        ) : (
                          <View style={[styles.dot, { backgroundColor: colors.hairline }]} />
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={styles.dateGrid}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
                  const active = s.month.mode === 'fixed' && s.month.dates.includes(d);
                  return (
                    <Pressable
                      key={d}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={t('rule.monthDate', {
                        day: locale === 'en' ? formatEnglishOrdinal(d) : d,
                      })}
                      onPress={() => toggleDate(d)}
                      style={styles.dateSlot}
                    >
                      <AppText
                        align="center"
                        color={active ? colors.primary : colors.textSecondary}
                        style={[styles.date, active && { backgroundColor: colors.accentSoft }]}
                      >
                        {d}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
          {option('anyDays')}
          {config.mode === 'anyDays' ? (
            <View style={[styles.option, divider]}>
              <AppText>{frequencyCopy.timesPerDay}</AppText>
              {perDay}
            </View>
          ) : null}
          {option('times')}
        </>
      )}
      {showUnit ? (
        <View style={styles.unitBlock}>
          <AppText variant="caption" tone="secondary">
            {frequencyCopy.unit}
          </AppText>
          <View style={styles.chipRow}>
            {UNIT_OPTIONS.map((u) => (
              <SketchChip
                key={u}
                size="md"
                label={u}
                active={!customUnit && s.unit === u}
                onPress={() => {
                  haptics.selection();
                  setCustomUnit(false);
                  setS((p) => ({ ...p, unit: u }));
                }}
              />
            ))}
            <SketchChip
              size="md"
              label={frequencyCopy.customUnit}
              active={customUnit}
              onPress={() => {
                haptics.selection();
                setCustomUnit(true);
              }}
            />
          </View>
          {customUnit ? (
            <SketchInputBox focused={unitFocused} seed={63}>
              <TextInput
                value={(UNIT_OPTIONS as readonly string[]).includes(s.unit) ? '' : s.unit}
                onChangeText={(t) => setS((p) => ({ ...p, unit: t.trim() }))}
                maxLength={frequencyCopy.customUnitMax}
                placeholder={frequencyCopy.customUnitTitle}
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setUnitFocused(true)}
                onBlur={() => setUnitFocused(false)}
                autoFocus
                style={[type.callout, styles.unitInput, { color: colors.text }]}
              />
            </SketchInputBox>
          ) : null}
        </View>
      ) : null}

      {!valid ? (
        <AppText variant="caption" tone="danger" align="center">
          {frequencyCopy.needOneDay}
        </AppText>
      ) : null}
      {hasMonthEndDates(current) ? (
        <AppText variant="caption" tone="secondary" align="center">
          {frequencyCopy.monthEnd}
        </AppText>
      ) : null}
    </ProjectSheet>
  );
}
const styles = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 51 },
  weekdayRow: { flexDirection: 'row', paddingBottom: 16 },
  weekday: { flex: 1, height: 66, alignItems: 'center' },
  mark: { height: 20, justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dateGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 10 },
  dateSlot: { width: '14.2857%', height: 39, justifyContent: 'center', alignItems: 'center' },
  date: { width: 34, lineHeight: 34, borderRadius: 17, overflow: 'hidden' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  unitBlock: { gap: space.sm, paddingTop: 12 },
  unitInput: { flex: 1, padding: 0, margin: 0 },
});
