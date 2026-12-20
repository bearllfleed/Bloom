/**
 * 打卡频率面板（手绘水彩手账版）：每天 / 每周 / 每月 三个分段，各有固定、任选、累计三种方式。
 * - 切换分段时保留各自上次的选择；点任一周几或日期自动选中"固定"；
 * - 预览句随任何改动更新（旧句上淡出、新句下淡入），暖纸手账底卡搭配橙花/小圆点迷你预览；
 * - 固定几天/几号一个都没选时"确定"置灰并提示；选了 29–31 号提示月末规则。
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';

import { describeRule, hasMonthEndDates, isRuleValid } from '@/domain/project';
import type { FrequencyRule, Weekday, WeekStart } from '@/domain/types';
import { UNIT_OPTIONS, frequencyCopy } from '@/copy/project';
import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space, type } from '@/ui/tokens';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';
import {
  SketchBox,
  SketchButton,
  SketchChip,
  SketchDayCircle,
  SketchInputBox,
  SketchRadio,
  SketchStepper,
  SketchTabs,
  SketchUnderline,
  useSketchPalette,
} from '@/ui/windowJournal/SketchPrimitives';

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
const WEEKDAY_CHAR = ['', '一', '二', '三', '四', '五', '六', '日'];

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
  const sketch = useSketchPalette();
  const { height } = useWindowDimensions();
  const [s, setS] = useState(() => initialState(rule, unit));
  const [customUnit, setCustomUnit] = useState(!(UNIT_OPTIONS as readonly string[]).includes(unit));
  const [unitFocused, setUnitFocused] = useState(false);
  const current = useMemo(() => ruleOf(s), [s]);
  const valid = isRuleValid(current);
  const sentence = describeRule(current, s.unit || '次');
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

  const timesPerDayStepper = (value: number, onChange: (n: number) => void) => (
    <View style={styles.stepRow}>
      <AppText variant="body">{frequencyCopy.timesPerDay}</AppText>
      <SketchStepper
        value={value}
        min={1}
        max={20}
        onChange={onChange}
        unit={s.unit}
        accessibilityLabel="每天打卡次数"
      />
    </View>
  );

  return (
    <View style={{ maxHeight: height * 0.82, flexShrink: 1 }}>
      <SheetTitle title={frequencyCopy.title} />
      <SketchTabs
        options={[
          { value: 'day', label: frequencyCopy.daily },
          { value: 'week', label: frequencyCopy.weekly },
          { value: 'month', label: frequencyCopy.monthly },
        ]}
        value={s.period}
        onChange={(period) => setS((p) => ({ ...p, period }))}
      />
      <KeyboardScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {s.period === 'day' ? timesPerDayStepper(s.dayTimes, (n) => setS((p) => ({ ...p, dayTimes: n }))) : null}

        {s.period === 'week' ? (
          <>
            <SketchRadio
              seed={1}
              selected={s.week.mode === 'fixed'}
              label={frequencyCopy.fixedWeekdays}
              onPress={() => setWeek({ mode: 'fixed' })}
            />
            <View style={styles.weekdayRow}>
              {WEEKDAY_ORDER[weekStart].map((d) => (
                <SketchDayCircle
                  key={d}
                  seed={d + 50}
                  label={WEEKDAY_CHAR[d] ?? ''}
                  active={s.week.mode === 'fixed' && s.week.weekdays.includes(d)}
                  accessibilityLabel={`周${WEEKDAY_CHAR[d] ?? ''}`}
                  onPress={() => toggleWeekday(d)}
                />
              ))}
            </View>
            <SketchRadio
              seed={2}
              selected={s.week.mode === 'anyDays'}
              label={frequencyCopy.anyDays}
              onPress={() => setWeek({ mode: 'anyDays' })}
              right={
                <SketchStepper
                  value={s.week.days}
                  min={1}
                  max={7}
                  unit="天"
                  onChange={(n) => setWeek({ mode: 'anyDays', days: n })}
                  accessibilityLabel="每周任选天数"
                />
              }
            />
            <SketchRadio
              seed={3}
              selected={s.week.mode === 'times'}
              label={frequencyCopy.totalTimes}
              onPress={() => setWeek({ mode: 'times' })}
              right={
                <SketchStepper
                  value={s.week.times}
                  min={1}
                  max={99}
                  unit={s.unit}
                  onChange={(n) => setWeek({ mode: 'times', times: n })}
                  accessibilityLabel="每周累计次数"
                />
              }
            />
            {s.week.mode !== 'times' ? (
              <>
                <SketchUnderline dashed seed={61} strokeWidth={1} />
                {timesPerDayStepper(s.week.timesPerDay, (n) => setWeek({ timesPerDay: n }))}
              </>
            ) : null}
          </>
        ) : null}

        {s.period === 'month' ? (
          <>
            <SketchRadio
              seed={4}
              selected={s.month.mode === 'fixed'}
              label={frequencyCopy.fixedDates}
              onPress={() => setMonth({ mode: 'fixed' })}
            />
            <View style={styles.dateGrid}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
                const on = s.month.mode === 'fixed' && s.month.dates.includes(d);
                return (
                  <View key={d} style={styles.dateSlot}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${d} 号`}
                      onPress={() => toggleDate(d)}
                      style={({ pressed }) => [
                        styles.dateCell,
                        {
                          backgroundColor: on ? sketch.mossMid : sketch.inputFill,
                          borderColor: on ? sketch.inkButton : sketch.inkSoft,
                        },
                        pressed && styles.pressed,
                      ]}
                    >
                      <AppText
                        variant="callout"
                        color={on ? colors.onPrimary : colors.textSecondary}
                        style={on ? styles.bold : undefined}
                      >
                        {d}
                      </AppText>
                    </Pressable>
                  </View>
                );
              })}
            </View>
            <SketchRadio
              seed={5}
              selected={s.month.mode === 'anyDays'}
              label={frequencyCopy.anyDays}
              onPress={() => setMonth({ mode: 'anyDays' })}
              right={
                <SketchStepper
                  value={s.month.days}
                  min={1}
                  max={31}
                  unit="天"
                  onChange={(n) => setMonth({ mode: 'anyDays', days: n })}
                  accessibilityLabel="每月任选天数"
                />
              }
            />
            <SketchRadio
              seed={6}
              selected={s.month.mode === 'times'}
              label={frequencyCopy.totalTimes}
              onPress={() => setMonth({ mode: 'times' })}
              right={
                <SketchStepper
                  value={s.month.times}
                  min={1}
                  max={200}
                  unit={s.unit}
                  onChange={(n) => setMonth({ mode: 'times', times: n })}
                  accessibilityLabel="每月累计次数"
                />
              }
            />
            {s.month.mode !== 'times' ? (
              <>
                <SketchUnderline dashed seed={62} strokeWidth={1} />
                {timesPerDayStepper(s.month.timesPerDay, (n) => setMonth({ timesPerDay: n }))}
              </>
            ) : null}
          </>
        ) : null}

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

        {/* 暖纸手账实时预览卡 */}
        <SketchBox radius={16} seed={64} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.preview}>
          <Animated.View key={sentence} entering={FadeInUp.duration(180)} exiting={FadeOutUp.duration(120)}>
            <AppText variant="title3" color={colors.primary} align="center">
              {sentence}
            </AppText>
          </Animated.View>
          {s.period === 'week' ? (
            <View style={styles.miniWeek}>
              {WEEKDAY_ORDER[weekStart].map((d) => {
                const on = s.week.mode !== 'fixed' || s.week.weekdays.includes(d);
                return (
                  <View key={d} style={styles.miniDay}>
                    <AppText variant="micro" tone="muted">
                      {WEEKDAY_CHAR[d]}
                    </AppText>
                    {on ? (
                      <PoppyMark size={16} color={colors.petal} />
                    ) : (
                      <View style={[styles.miniEmptyDot, { backgroundColor: sketch.inkSoft }]} />
                    )}
                  </View>
                );
              })}
            </View>
          ) : null}
          {s.period === 'month' && s.month.mode === 'fixed' ? (
            <View style={styles.miniMonth}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <View
                  key={d}
                  style={[
                    styles.miniDot,
                    { backgroundColor: s.month.dates.includes(d) ? sketch.mossMid : sketch.inkSoft },
                  ]}
                />
              ))}
            </View>
          ) : null}
        </SketchBox>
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
      </KeyboardScrollView>
      <SketchButton
        label={frequencyCopy.done}
        disabled={!valid}
        onPress={() => onDone(current, s.unit || '次')}
        style={styles.done}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  body: { gap: space.md, paddingTop: space.md, paddingBottom: space.md },
  weekdayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 },
  dateGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  dateSlot: { width: '14.2857%', padding: 3 },
  dateCell: {
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  unitBlock: { gap: space.sm },
  unitInput: { flex: 1, padding: 0, margin: 0 },
  preview: { paddingHorizontal: 16, paddingVertical: 15, gap: space.md },
  miniWeek: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  miniDay: { alignItems: 'center', gap: 5, minHeight: 34 },
  miniEmptyDot: { width: 7, height: 7, borderRadius: 3.5, marginTop: 4.5 },
  miniMonth: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, justifyContent: 'center' },
  miniDot: { width: 9, height: 9, borderRadius: 4.5 },
  done: { marginTop: space.sm },
  bold: { fontWeight: '600' },
  pressed: { opacity: 0.72 },
});
