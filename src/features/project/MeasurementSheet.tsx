/**
 * 数值 / 时长目标设置面板（日系绘本水彩手账版）：
 * - 顶部水彩圆晕手绘物件 + 标题 + 实时规则预览；
 * - 柔和亚麻手绘分段（日目标 / 周累计 / 月累计）+ 暖象牙细墨框输入框（内嵌单位与手绘小物件）；
 * - 7 枚分层苔绿水彩手绘任务日圆章（一～日）与快捷切换；
 * - 底部水彩苔绿细墨线主按钮「完成」。
 */
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { formatValue, parseValue } from '@/domain/quantity';
import type { Weekday } from '@/domain/types';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import type { ProjectDraft } from '@/services/projectService';
import { AppText } from '@/ui/components/AppText';
import { Collapsible } from '@/ui/components/Collapsible';
import { DisclosureIcon } from '@/ui/components/DisclosureIcon';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space, type } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import {
  SketchButton,
  SketchChip,
  SketchDayCircle,
  SketchInputBox,
  SketchTabs,
  SketchUnderline,
  useSketchPalette,
} from '@/ui/windowJournal/SketchPrimitives';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

const QUICK_UNIT_PRESETS: readonly { unit: string; target: string; quick: string; presets: readonly string[] }[] = [
  { unit: '毫升', target: '2000', quick: '250', presets: ['250', '500'] },
  { unit: '杯', target: '8', quick: '1', presets: ['1', '2'] },
  { unit: '页', target: '20', quick: '5', presets: ['5', '10', '20'] },
  { unit: '公里', target: '3', quick: '1', presets: ['1', '3', '5'] },
  { unit: '步', target: '8000', quick: '1000', presets: ['2000', '5000'] },
];

const QUICK_DURATION_TARGETS = ['15', '25', '30', '45', '60'] as const;
const ALL_WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7];
const WORKDAYS: Weekday[] = [1, 2, 3, 4, 5];

function arraysMatch(a: readonly Weekday[], b: readonly Weekday[]): boolean {
  return a.length === b.length && a.every((v) => b.includes(v));
}

function spotForUnit(unit: string, duration: boolean): 'water' | 'book' | 'footprints' {
  if (duration) return 'book';
  const trimmed = unit.trim();
  if (trimmed.includes('页') || trimmed.includes('章') || trimmed.includes('词')) return 'book';
  if (trimmed.includes('公里') || trimmed.includes('步') || trimmed.includes('米')) return 'footprints';
  return 'water';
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
  const sketch = useSketchPalette();
  const { rule } = draft;
  const measure = rule.measure;
  const duration = measure?.mode === 'duration';

  const [unit, setUnit] = useState(measure ? draft.unit : duration ? '分钟' : '毫升');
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
  const [focusedField, setFocusedField] = useState<'unit' | 'target' | 'quick' | 'preset' | null>(null);
  const [days, setDays] = useState<Weekday[]>(
    ('weekdays' in rule ? rule.weekdays : undefined) ?? [1, 2, 3, 4, 5, 6, 7],
  );

  const parsedPresets = presetChips.map((item) => parseValue(item, precision));
  const invalidPresets =
    parsedPresets.length > 4 || parsedPresets.includes(null) || new Set(parsedPresets).size !== parsedPresets.length;
  const goal = duration ? (parseValue(target, 0) ?? 0) * 60 : parseValue(target, precision);
  const step = parseValue(quick, precision);

  const periodLabel = period === 'day' ? '每天' : period === 'week' ? '每周' : '每月';
  const summaryLine = locked
    ? '已有记录，单位和精度不可修改'
    : goal && unit.trim()
      ? `${periodLabel} ${target.trim()} ${unit.trim()}${!duration && step ? ` · 轻点 +${quick.trim()}` : ''}`
      : duration
        ? '专注计时或补时累计，例如每天 30 分钟'
        : '按实际数量累计，例如每天喝水 2000 毫升';

  const handleAddPreset = () => {
    const cleaned = presetDraft.trim();
    if (!cleaned) return;
    if (presetChips.length >= 4) {
      setPresetError('最多添加 4 个常用量');
      return;
    }
    const parsed = parseValue(cleaned, precision);
    if (!parsed) {
      setPresetError(`请输入有效正数（最多 ${precision} 位小数）`);
      return;
    }
    const normalized = formatValue(parsed, { mode: 'amount', precision });
    if (presetChips.includes(normalized)) {
      setPresetError('这个常用量已经添加过了');
      return;
    }
    haptics.selection();
    setPresetChips((prev) => [...prev, normalized]);
    setPresetDraft('');
    setPresetError(null);
  };

  const isEveryDay = arraysMatch(days, ALL_WEEKDAYS);
  const isWorkdays = arraysMatch(days, WORKDAYS);
  const unitSpot = spotForUnit(unit, duration);

  return (
    <KeyboardScrollView contentContainerStyle={styles.body}>
      {/* 暖沙圆底手绘物件头卡 + 实时摘要 */}
      <View style={styles.heroRow}>
        <View style={[styles.heroIconWrap, { backgroundColor: colors.sunken }]}>
          <SpotIllustration
            iconId={draft.iconId}
            spot={!draft.iconId ? unitSpot : undefined}
            name={draft.name || (duration ? '专注' : '喝水')}
            size={38}
          />
        </View>
        <View style={styles.heroText}>
          <AppText variant="title2" accessibilityRole="header">
            {duration ? '时长目标' : '数值目标'}
          </AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={2}>
            {summaryLine}
          </AppText>
        </View>
      </View>

      {/* 1. 周期与手绘输入框 */}
      <View style={styles.section}>
        <SketchTabs
          options={[
            { value: 'day', label: '日目标' },
            { value: 'week', label: '周累计' },
            { value: 'month', label: '月累计' },
          ]}
          value={period}
          onChange={setPeriod}
        />

        {!duration ? (
          <View style={styles.unitSection}>
            <View style={styles.labelRow}>
              <AppText variant="caption" tone="secondary">
                计量单位
              </AppText>
              {!locked ? (
                <View style={styles.quickUnits}>
                  {QUICK_UNIT_PRESETS.map((preset) => (
                    <SketchChip
                      key={preset.unit}
                      label={preset.unit}
                      active={unit.trim() === preset.unit}
                      onPress={() => {
                        feedback.select();
                        setUnit(preset.unit);
                        if (!target || QUICK_UNIT_PRESETS.some((p) => p.target === target)) {
                          setTarget(preset.target);
                        }
                        if (!quick || QUICK_UNIT_PRESETS.some((p) => p.quick === quick)) {
                          setQuick(preset.quick);
                        }
                        if (presetChips.length === 0) {
                          setPresetChips([...preset.presets]);
                        }
                      }}
                    />
                  ))}
                </View>
              ) : null}
            </View>
            <SketchInputBox focused={focusedField === 'unit'} disabled={locked} seed={31}>
              <TextInput
                editable={!locked}
                value={unit}
                onChangeText={setUnit}
                maxLength={8}
                placeholder="例如：毫升、页"
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setFocusedField('unit')}
                onBlur={() => setFocusedField((f) => (f === 'unit' ? null : f))}
                style={[type.callout, styles.inlineInput, { color: colors.text }]}
              />
              <SpotIllustration spot={unitSpot} size={24} />
            </SketchInputBox>
          </View>
        ) : null}

        <View style={styles.fieldBlock}>
          <View style={styles.labelRow}>
            <AppText variant="caption" tone="secondary">
              {periodLabel}目标{period === 'day' ? '' : '（不因首尾周期折算）'}
            </AppText>
            {duration ? (
              <View style={styles.quickUnits}>
                {QUICK_DURATION_TARGETS.map((mins) => (
                  <SketchChip
                    key={mins}
                    label={`${mins}分`}
                    active={target.trim() === mins}
                    onPress={() => {
                      feedback.select();
                      setTarget(mins);
                    }}
                  />
                ))}
              </View>
            ) : null}
          </View>
          <SketchInputBox focused={focusedField === 'target'} seed={32}>
            <TextInput
              value={target}
              onChangeText={setTarget}
              maxLength={12}
              keyboardType="decimal-pad"
              placeholder="输入目标值"
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.accent}
              onFocus={() => setFocusedField('target')}
              onBlur={() => setFocusedField((f) => (f === 'target' ? null : f))}
              style={[type.numberM, styles.inlineInput, { color: colors.text }]}
            />
            <AppText variant="callout" tone="secondary" style={styles.unitSuffix}>
              {unit.trim() || (duration ? '分钟' : '单位')}
            </AppText>
          </SketchInputBox>
        </View>

        {!duration ? (
          <View style={styles.fieldBlock}>
            <AppText variant="caption" tone="secondary">
              轻点打卡增加（留空则每次手动输入）
            </AppText>
            <SketchInputBox focused={focusedField === 'quick'} seed={33}>
              <AppText variant="callout" tone="secondary">
                ＋
              </AppText>
              <TextInput
                value={quick}
                onChangeText={setQuick}
                maxLength={12}
                keyboardType="decimal-pad"
                placeholder="可选，如 250"
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setFocusedField('quick')}
                onBlur={() => setFocusedField((f) => (f === 'quick' ? null : f))}
                style={[type.numberS, styles.inlineInput, { color: colors.text }]}
              />
              <AppText variant="caption" tone="secondary" style={styles.unitSuffix}>
                {unit.trim() || '单位'}
              </AppText>
            </SketchInputBox>
          </View>
        ) : null}
      </View>

      {/* 2. 任务日（水彩苔绿手绘圆章） */}
      <View style={styles.fieldBlock}>
        <View style={styles.labelRow}>
          <AppText variant="caption" tone="secondary">
            任务日
          </AppText>
          <View style={styles.quickUnits}>
            <SketchChip
              label="每天"
              active={isEveryDay}
              onPress={() => {
                haptics.selection();
                setDays(ALL_WEEKDAYS);
              }}
            />
            <SketchChip
              label="工作日"
              active={isWorkdays}
              onPress={() => {
                haptics.selection();
                setDays(WORKDAYS);
              }}
            />
          </View>
        </View>
        <View style={styles.weekdayRow}>
          {Array.from('一二三四五六日').map((label, index) => {
            const day = (index + 1) as Weekday;
            const active = days.includes(day);
            return (
              <SketchDayCircle
                key={day}
                label={label}
                active={active}
                seed={day + 40}
                accessibilityLabel={`周${label}`}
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
          <SketchUnderline dashed seed={39} strokeWidth={1.1} />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showAdvanced }}
            onPress={() => {
              haptics.selection();
              setShowAdvanced((v) => !v);
            }}
            style={styles.advancedToggle}
          >
            <AppText variant="caption" tone="secondary" style={styles.bold}>
              更多计量设置（小数与常用量）
            </AppText>
            <DisclosureIcon open={showAdvanced} degrees={180} size={15} color={colors.textSecondary} />
          </Pressable>
          <Collapsible open={showAdvanced} contentStyle={styles.advancedBody}>
            {!locked ? (
              <View style={styles.fieldBlock}>
                <AppText variant="caption" tone="secondary">
                  小数精度
                </AppText>
                <SketchTabs
                  options={[
                    { value: '0', label: '整数' },
                    { value: '1', label: '一位小数' },
                    { value: '2', label: '两位小数' },
                  ]}
                  value={String(precision)}
                  onChange={(value) => setPrecision(Number(value) as 0 | 1 | 2)}
                />
              </View>
            ) : null}

            <View style={styles.fieldBlock}>
              <AppText variant="caption" tone="secondary">
                打卡快捷常用量（最多 4 个）
              </AppText>
              {presetChips.length > 0 ? (
                <View style={styles.presetChipRow}>
                  {presetChips.map((val) => (
                    <Pressable
                      key={val}
                      accessibilityRole="button"
                      accessibilityLabel={`移除常用量 ${val}`}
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
                      placeholder="输入常用量，如 500"
                      placeholderTextColor={colors.textMuted}
                      onFocus={() => setFocusedField('preset')}
                      onBlur={() => setFocusedField((f) => (f === 'preset' ? null : f))}
                      onSubmitEditing={handleAddPreset}
                      style={[type.callout, styles.inlineInput, { color: colors.text }]}
                    />
                  </SketchInputBox>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="添加常用量"
                    onPress={handleAddPreset}
                    style={({ pressed }) => [
                      styles.addBtn,
                      { backgroundColor: sketch.tabActiveFill, borderColor: sketch.ink },
                      pressed && styles.pressed,
                    ]}
                  >
                    <AppText variant="caption" color={colors.text} style={styles.bold}>
                      添加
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
                  请输入 1 至 4 个不重复的有效数值
                </AppText>
              ) : null}
            </View>
          </Collapsible>
        </View>
      ) : null}

      {(target && !goal) || (quick && !step) ? (
        <AppText variant="caption" tone="danger">
          请输入正数，整数部分最多六位，小数不超过 {precision} 位
        </AppText>
      ) : null}

      <SketchButton
        label="完成"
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
  body: { gap: space.md, paddingBottom: space.xs },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIconWrap: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: { flex: 1, gap: 2 },
  section: { gap: space.md },
  unitSection: { gap: 8 },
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
  unitSuffix: { fontWeight: '500' },
  weekdayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  advancedWrap: {
    gap: 2,
  },
  advancedToggle: {
    minHeight: 38,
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
