/**
 * 按量 / 时长打卡输入面板（手绘水彩手账版）：
 * - 顶部项目水粉物件 + 实时已记录摘要；
 * - 柔和铅笔框输入框（内嵌单位）+ 无框快捷常用量胶囊 + 暖纸实时合计提示；
 * - 底部水彩苔绿主按钮。
 */
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { formatMonthDay } from '@/domain/date';
import { formatValue, parseValue } from '@/domain/quantity';
import type { Measurement, ProjectEntity } from '@/domain/types';
import { useT } from '@/i18n';
import { haptics } from '@/platform/haptics';
import { checkinService } from '@/services/checkinService';
import { healthWaterService } from '@/services/healthWaterService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space, type } from '@/ui/tokens';
import {
  SketchBox,
  SketchButton,
  SketchChip,
  SketchInputBox,
  useSketchPalette,
} from '@/ui/windowJournal/SketchPrimitives';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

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
  const { colors } = useTheme();
  const { t } = useT('today');
  const sketch = useSketchPalette();
  const [raw, setRaw] = useState(edit ? formatValue(edit.value, measure) : '');
  const [focused, setFocused] = useState(true);
  const saving = useRef(false);
  const parsed = parseValue(raw, measure.precision);
  const value = parsed === null ? null : measure.mode === 'duration' ? parsed * 60 : parsed;
  const water = measure.mode === 'amount' ? healthWaterService.day(project, date) : null;
  const manualTotal = water?.manual ?? total;

  const quickValues = Array.from(new Set([...(project.options?.presets ?? []), measure.quick, recentValue])).filter(
    (entry): entry is number => entry !== undefined,
  );

  return (
    <KeyboardScrollView contentContainerStyle={styles.body}>
      <View style={styles.heroRow}>
        <View style={[styles.heroIconWrap, { backgroundColor: colors.sunken }]}>
          <SpotIllustration iconId={project.iconId} name={project.name} size={36} />
        </View>
        <View style={styles.heroText}>
          <AppText variant="title2" accessibilityRole="header" numberOfLines={1}>
            {project.name}
          </AppText>
          <AppText variant="caption" tone="secondary">
            {t('amount.recordedSummary', {
              date: formatMonthDay(date),
              value: formatValue(total, measure),
              unit: project.unit,
            })}
          </AppText>
        </View>
      </View>

      <SketchInputBox focused={focused} seed={81}>
        <TextInput
          value={raw}
          onChangeText={setRaw}
          placeholder={t('amount.placeholder', { unit: project.unit })}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          maxLength={12}
          keyboardType="decimal-pad"
          autoFocus
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[type.numberM, styles.input, { color: colors.text }]}
        />
        <AppText variant="callout" tone="secondary" style={styles.unitSuffix}>
          {project.unit}
        </AppText>
      </SketchInputBox>

      {!edit && measure.mode !== 'duration' && quickValues.length > 0 ? (
        <View style={styles.chips}>
          {quickValues.map((preset) => {
            const label = formatValue(preset, measure);
            const active = raw.trim() === label;
            return (
              <SketchChip
                key={preset}
                size="md"
                active={active}
                label={`${label} ${project.unit}`}
                onPress={() => {
                  haptics.selection();
                  setRaw(label);
                }}
              />
            );
          })}
        </View>
      ) : null}

      {value ? (
        <SketchBox radius={12} seed={82} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.summaryBox}>
          <AppText variant="callout" color={colors.primary}>
            {edit
              ? t('amount.editTotal', {
                  before: formatValue(manualTotal, measure),
                  after: formatValue(manualTotal + value - edit.value, measure),
                  unit: project.unit,
                })
              : t('amount.newTotal', {
                  after: formatValue(manualTotal + value, measure),
                  unit: project.unit,
                })}
          </AppText>
        </SketchBox>
      ) : raw ? (
        <AppText variant="caption" tone="danger">
          {t('amount.invalidNumber', { count: measure.precision })}
        </AppText>
      ) : null}

      <SketchButton
        label={edit ? t('amount.saveEdit') : t('amount.record')}
        disabled={!value}
        onPress={async () => {
          if (!value || saving.current) return;
          saving.current = true;
          if (!edit && healthWaterService.day(project, date)?.source === 'health') {
            const confirmed = await overlay.confirm({
              title: t('amount.switchManualTitle'),
              message: t('amount.switchManualMessage', {
                after: formatValue(manualTotal + value, measure),
                unit: project.unit,
              }),
              confirmLabel: t('amount.switchManualConfirm'),
              cancelLabel: t('cancel'),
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
            if (edit) overlay.toast(t('amount.editFailed'));
          }
        }}
      />

      <Pressable
        accessibilityRole="button"
        onPress={close}
        style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
      >
        <AppText variant="callout" tone="secondary">
          {t('cancel')}
        </AppText>
      </Pressable>
    </KeyboardScrollView>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.xs },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: { flex: 1, gap: 2 },
  input: { flex: 1, padding: 0, margin: 0 },
  unitSuffix: { fontWeight: '500' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  summaryBox: { paddingHorizontal: 14, paddingVertical: 11 },
  cancelBtn: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16 },
  pressed: { opacity: 0.65 },
});
