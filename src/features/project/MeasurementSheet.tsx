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
  const [unit, setUnit] = useState(measure ? draft.unit : '毫升');
  const [precision, setPrecision] = useState(measure?.precision ?? 0);
  const [target, setTarget] = useState(
    measure ? formatValue('times' in rule ? rule.times : rule.timesPerDay, measure) : '',
  );
  const [quick, setQuick] = useState(measure?.quick ? formatValue(measure.quick, measure) : '');
  const [days, setDays] = useState<Weekday[]>(rule.kind === 'weekdays' ? rule.weekdays : [1, 2, 3, 4, 5, 6, 7]);
  const goal = parseValue(target, precision);
  const step = parseValue(quick, precision);
  return (
    <KeyboardScrollView contentContainerStyle={{ gap: 12 }}>
      <SheetTitle
        title="数值目标"
        subtitle={locked ? '已有记录，单位和精度不可修改' : '按实际数量累计，例如每天喝水 2000 毫升'}
      />
      <AppText variant="caption">计量单位</AppText>
      <TextField editable={!locked} value={unit} onChangeText={setUnit} maxLength={8} />
      {!locked ? (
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
      <AppText variant="caption">每日目标 · {unit}</AppText>
      <TextField
        placeholder="输入目标值"
        value={target}
        maxLength={12}
        keyboardType="decimal-pad"
        onChangeText={setTarget}
      />
      <AppText variant="caption">轻点增加 · 留空则每次输入</AppText>
      <TextField placeholder="可选" value={quick} maxLength={12} keyboardType="decimal-pad" onChangeText={setQuick} />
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
        disabled={!goal || !unit.trim() || !days.length || (!!quick && !step)}
        onPress={() => {
          if (!goal) return;
          const config = { mode: 'amount' as const, precision, quick: step ?? undefined };
          save({ unit: unit.trim(), rule: { kind: 'weekdays', weekdays: days, timesPerDay: goal, measure: config } });
        }}
      />
    </KeyboardScrollView>
  );
}
