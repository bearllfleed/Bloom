import { View } from 'react-native';
import { checkinService } from '@/services/checkinService';
import { healthWaterService } from '@/services/healthWaterService';
import { useRef, useState } from 'react';
import { formatMonthDay } from '@/domain/date';
import { parseValue, formatValue } from '@/domain/quantity';
import type { ProjectEntity, Measurement } from '@/domain/types';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { TextField } from '@/ui/components/TextField';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { checkInWithFeedback } from './checkInFlow';
interface InputProps {
  project: ProjectEntity;
  date: string;
  measure: Measurement;
  total: number;
  edit?: { id: string; value: number };
  recentValue?: number;
  onPerfect?: () => void;
}
export function openAmount(input: InputProps) {
  overlay.hideToast();
  overlay.openSheet((close) => <AmountInput {...input} close={close} />);
}
function AmountInput({
  project,
  date,
  measure,
  total,
  edit,
  recentValue,
  close,
  onPerfect,
}: InputProps & { close: () => void }) {
  const [raw, setRaw] = useState(edit ? formatValue(edit.value, measure) : '');
  const saving = useRef(false);
  const parsed = parseValue(raw, measure.precision);
  const value = parsed === null ? null : measure.mode === 'duration' ? parsed * 60 : parsed;
  const water = measure.mode === 'amount' ? healthWaterService.day(project, date) : null;
  const manualTotal = water?.manual ?? total;
  return (
    <KeyboardScrollView contentContainerStyle={{ gap: 14 }}>
      <SheetTitle
        title={project.name}
        subtitle={formatMonthDay(date) + ' · 已记录 ' + formatValue(total, measure) + ' ' + project.unit}
      />
      <TextField
        value={raw}
        onChangeText={setRaw}
        placeholder={'本次数量（' + project.unit + '）'}
        maxLength={12}
        keyboardType="decimal-pad"
        autoFocus
      />
      {!edit && measure.mode !== 'duration' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {Array.from(new Set([...(project.options?.presets ?? []), measure.quick, recentValue]))
            .filter((value) => value !== undefined)
            .map((value) => (
              <CandyButton
                key={value}
                size="sm"
                variant="secondary"
                label={formatValue(value, measure) + ' ' + project.unit}
                onPress={() => setRaw(formatValue(value, measure))}
              />
            ))}
        </View>
      ) : null}
      {value ? (
        <AppText tone="link">
          {edit ? '手动原合计 ' + formatValue(manualTotal, measure) + ' → ' : ''}手动记录后合计{' '}
          {formatValue(manualTotal + value - (edit?.value ?? 0), measure)} {project.unit}
        </AppText>
      ) : raw ? (
        <AppText tone="danger">请输入正数，整数部分最多六位，小数不超过 {measure.precision} 位</AppText>
      ) : null}
      <CandyButton
        label={edit ? '保存更正' : '记录'}
        sound={false}
        disabled={!value}
        onPress={async () => {
          if (!value || saving.current) return;
          saving.current = true;
          if (!edit && healthWaterService.day(project, date)?.source === 'health') {
            const confirmed = await overlay.confirm({
              title: '这天改用手动记录？',
              message: `健康值会保留，但不计入进度。录入后手动合计为 ${formatValue(manualTotal + value, measure)} ${project.unit}。`,
              confirmLabel: '改用手动并记录',
              cancelLabel: '取消',
            });
            if (!confirmed || !healthWaterService.choose(project, date, 'manual')) {
              saving.current = false;
              return;
            }
            if (checkInWithFeedback(project, date, onPerfect, value)) close();
            else {
              healthWaterService.choose(project, date, 'health');
              saving.current = false;
            }
            return;
          }
          if (edit ? checkinService.updateValue(edit.id, value) : checkInWithFeedback(project, date, onPerfect, value))
            close();
          else {
            saving.current = false;
            if (edit) overlay.toast('未能更正，原记录未改变');
          }
        }}
      />
      <CandyButton label="取消" variant="text" onPress={close} />
    </KeyboardScrollView>
  );
}
