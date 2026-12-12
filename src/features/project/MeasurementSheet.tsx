import { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/ui/components/AppText';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { CandyButton } from '@/ui/components/CandyButton';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { TextField } from '@/ui/components/TextField';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import type { ProjectDraft } from '@/services/projectService';
import { formatValue, parseValue } from '@/domain/quantity';
import type { Weekday } from '@/domain/types';
export function MeasurementSheet({
  draft,
  locked,
  save,
}: {
  draft: ProjectDraft;
  locked: boolean;
  save: (patch: Partial<ProjectDraft>) => void;
}) {
  const { rule } = draft;
  const measure = rule.measure;
  const duration = measure?.mode === 'duration';
  const [unit, setUnit] = useState(measure ? draft.unit : '毫升');
  const [precision, setPrecision] = useState(measure?.precision ?? 0);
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
  const [presets, setPresets] = useState(
    (draft.options?.presets ?? []).map((value) => (measure ? formatValue(value, measure) : '')).join('、'),
  );
  const values = presets.trim() ? presets.split(/[、， ]+/).map((value) => parseValue(value, precision)) : [];
  const invalidPresets = values.length > 4 || values.includes(null) || new Set(values).size !== values.length;
  const [days, setDays] = useState<Weekday[]>(
    ('weekdays' in rule ? rule.weekdays : undefined) ?? [1, 2, 3, 4, 5, 6, 7],
  );
  const goal = duration ? (parseValue(target, 0) ?? 0) * 60 : parseValue(target, precision);
  const step = parseValue(quick, precision);
  return (
    <KeyboardScrollView contentContainerStyle={{ gap: 12 }}>
      <SheetTitle
        title={duration ? '时长目标' : '数值目标'}
        subtitle={locked ? '已有记录，单位和精度不可修改' : '按实际数量累计，例如每天喝水 2000 毫升'}
      />
      <AppText variant="caption">计量单位</AppText>
      <TextField editable={!locked && !duration} value={unit} onChangeText={setUnit} maxLength={8} />
      {!locked && !duration ? (
        <SegmentedControl
          options={[
            { value: '0', label: '整数' },
            { value: '1', label: '一位小数' },
            { value: '2', label: '两位小数' },
          ]}
          value={String(precision)}
          onChange={(value) => setPrecision(Number(value) as 0 | 1 | 2)}
        />
      ) : null}
      <SegmentedControl
        options={[
          { value: 'day', label: '日目标' },
          { value: 'week', label: '周累计' },
          { value: 'month', label: '月累计' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <AppText variant="caption">
        目标 · {unit}
        {period === 'day' ? '' : ' · 不因首尾周期不足而折算'}
      </AppText>
      <TextField
        placeholder="输入目标值"
        value={target}
        maxLength={12}
        keyboardType="decimal-pad"
        onChangeText={setTarget}
      />
      <AppText variant="caption">轻点增加 · 留空则每次输入</AppText>
      <TextField placeholder="可选" value={quick} maxLength={12} keyboardType="decimal-pad" onChangeText={setQuick} />
      <AppText variant="caption">常用量 · 最多 4 个，使用顿号分隔</AppText>
      <TextField value={presets} onChangeText={setPresets} maxLength={45} placeholder="250、500" />
      {invalidPresets ? <AppText tone="danger">请输入 1 至 4 个不重复的有效数值</AppText> : null}
      <AppText variant="caption">任务日</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {Array.from('一二三四五六日').map((label, index) => {
          const day = (index + 1) as Weekday;
          return (
            <CandyButton
              key={day}
              label={label}
              size="sm"
              variant={days.includes(day) ? 'primary' : 'secondary'}
              sound={false}
              onPress={() => setDays(days.includes(day) ? days.filter((entry) => entry !== day) : [...days, day])}
            />
          );
        })}
      </View>
      {(target && !goal) || (quick && !step) ? (
        <AppText tone="danger">请输入正数，整数部分最多六位，小数不超过 {precision} 位</AppText>
      ) : null}
      <CandyButton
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
            options: { ...draft.options, presets: values.filter((value) => value !== null) },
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
