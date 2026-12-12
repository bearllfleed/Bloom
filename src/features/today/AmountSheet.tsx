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
  onPerfect?: () => void;
}
export function openAmount(input: InputProps) {
  overlay.hideToast();
  overlay.openSheet((close) => <AmountInput {...input} close={close} />);
}
function AmountInput({ project, date, measure, total, close, onPerfect }: InputProps & { close: () => void }) {
  const [raw, setRaw] = useState('');
  const saving = useRef(false);
  const value = parseValue(raw, measure.precision);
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
      {measure.quick ? (
        <CandyButton
          size="sm"
          variant="secondary"
          label={formatValue(measure.quick, measure) + ' ' + project.unit}
          onPress={() => setRaw(formatValue(measure.quick!, measure))}
        />
      ) : null}
      {value ? (
        <AppText tone="link">
          记录后合计 {formatValue(total + value, measure)} {project.unit}
        </AppText>
      ) : raw ? (
        <AppText tone="danger">请输入正数，整数部分最多六位，小数不超过 {measure.precision} 位</AppText>
      ) : null}
      <CandyButton
        label="记录"
        sound={false}
        disabled={!value}
        onPress={() => {
          if (!value || saving.current) return;
          saving.current = true;
          if (checkInWithFeedback(project, date, onPerfect, value)) close();
          else saving.current = false;
        }}
      />
      <CandyButton label="取消" variant="text" onPress={close} />
    </KeyboardScrollView>
  );
}
