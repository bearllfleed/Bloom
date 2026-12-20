/**
 * 提醒设置面板（手绘水彩手账版）：最多 8 个时间，可开关、左滑删除。
 * 第一次添加时先问一句，再弹出系统通知权限。
 */
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { describeMonthDates, describeWeekdays } from '@/domain/project';
import type { ProjectOptions } from '@/domain/project/options';
import { periodTypeOf } from '@/domain/rule';
import type { FrequencyRule } from '@/domain/types';
import { reminderCopy } from '@/copy/phase2';
import { clock } from '@/platform/clock';
import { kv } from '@/platform/kv';
import { notifications } from '@/platform/notifications';
import { playSound } from '@/platform/sound';
import type { ReminderDraft } from '@/services/projectService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space, type } from '@/ui/tokens';
import {
  SketchBox,
  SketchButton,
  SketchInputBox,
  SketchStepper,
  SketchTabs,
  SketchUnderline,
  useSketchPalette,
} from '@/ui/windowJournal/SketchPrimitives';

const PRIMER_KEY = 'notificationPrimerSeen';
const MAX = 8;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function nextHour(): { hour: number; minute: number } {
  const hour = Math.floor(clock.wallClock().minutes / 60);
  return { hour: (hour + 1) % 24, minute: 0 };
}

export function ReminderSheet({
  options,
  reminders,
  skipDone,
  skipPeriodMet,
  rule,
  onDone,
  onOpenCheck,
}: {
  options?: ProjectOptions;
  reminders: ReminderDraft[];
  skipDone: boolean;
  skipPeriodMet: boolean;
  rule: FrequencyRule;
  onDone: (value: {
    options: ProjectOptions;
    reminders: ReminderDraft[];
    skipDone: boolean;
    skipPeriodMet: boolean;
  }) => void;
  onOpenCheck: () => void;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const [items, setItems] = useState(reminders);
  const [done, setDone] = useState(skipDone);
  const [period, setPeriod] = useState(skipPeriodMet);
  const [adding, setAdding] = useState<{ hour: number; minute: number } | null>(null);
  const [text, setText] = useState(options?.reminderText ?? '');
  const [textFocused, setTextFocused] = useState(false);
  const [sound, setSound] = useState(options?.reminderSound ?? 'default');
  const [repeat, setRepeat] = useState(String(options?.repeatMinutes ?? 0));
  const periodKind = periodTypeOf(rule);

  const add = async () => {
    if (items.length >= MAX) return;
    if (items.length === 0 && !kv.getString(PRIMER_KEY)) {
      kv.setString(PRIMER_KEY, '1');
      const agreed = await overlay.confirm({
        title: reminderCopy.primerTitle,
        message: reminderCopy.primerMessage,
        confirmLabel: reminderCopy.primerYes,
        cancelLabel: reminderCopy.primerNo,
      });
      if (agreed) await notifications.request();
    }
    setAdding(nextHour());
  };

  const confirmAdd = () => {
    if (!adding) return;
    const time = `${pad(adding.hour)}:${pad(adding.minute)}`;
    if (items.some((item) => item.time === time)) {
      overlay.toast(reminderCopy.duplicate);
      return;
    }
    setItems((list) => [...list, { time, enabled: true }].sort((a, b) => a.time.localeCompare(b.time)));
    setAdding(null);
  };

  const hint =
    rule.kind === 'weekdays' && rule.weekdays.length < 7
      ? reminderCopy.weekdays(describeWeekdays(rule.weekdays))
      : rule.kind === 'monthDates'
        ? reminderCopy.monthDates(describeMonthDates(rule.dates))
        : null;

  return (
    <KeyboardScrollView contentContainerStyle={styles.root}>
      <SheetTitle title={reminderCopy.title} />
      {items.map((item, idx) => (
        <View key={item.time}>
          {idx > 0 ? <SketchUnderline dashed seed={70 + idx} strokeWidth={1} /> : null}
          <SwipeToDelete label="删除" onDelete={() => setItems((list) => list.filter((row) => row.time !== item.time))}>
            <View style={[styles.row, { backgroundColor: colors.card }]}>
              <AppText variant="numberS">{item.time}</AppText>
              <View style={styles.rowTail}>
                <CandySwitch
                  value={item.enabled}
                  accessibilityLabel={item.time}
                  onValueChange={(enabled) =>
                    setItems((list) => list.map((row) => (row.time === item.time ? { ...row, enabled } : row)))
                  }
                />
              </View>
            </View>
          </SwipeToDelete>
        </View>
      ))}
      {items.length < MAX && !adding ? (
        <Pressable accessibilityRole="button" onPress={() => void add()} style={styles.add}>
          <Icon name="plus" size={17} color={colors.primary} />
          <AppText variant="callout" color={colors.primary} style={styles.bold}>
            {reminderCopy.add}
          </AppText>
        </Pressable>
      ) : null}
      {adding ? (
        <SketchBox radius={14} seed={68} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.picker}>
          <View style={styles.pickerRow}>
            <AppText variant="callout" tone="secondary">
              {reminderCopy.hour}
            </AppText>
            <SketchStepper
              value={adding.hour}
              min={0}
              max={23}
              unit={reminderCopy.hour}
              accessibilityLabel="小时"
              onChange={(hour) => setAdding({ ...adding, hour })}
            />
          </View>
          <View style={styles.pickerRow}>
            <AppText variant="callout" tone="secondary">
              {reminderCopy.minute}
            </AppText>
            <SketchStepper
              value={adding.minute}
              min={0}
              max={59}
              unit={reminderCopy.minute}
              accessibilityLabel="分钟"
              onChange={(minute) => setAdding({ ...adding, minute })}
            />
          </View>
          <SketchButton label={reminderCopy.addThis} onPress={confirmAdd} size="md" />
        </SketchBox>
      ) : null}

      <SketchUnderline dashed seed={69} strokeWidth={1} />
      <View style={styles.flags}>
        {!(rule.measure && periodKind !== 'day') ? (
          <View style={styles.flag}>
            <AppText variant="body" style={styles.flex}>
              {reminderCopy.skipDone}
            </AppText>
            <CandySwitch value={done} onValueChange={setDone} accessibilityLabel={reminderCopy.skipDone} />
          </View>
        ) : null}
        {periodKind !== 'day' ? (
          <View style={styles.flag}>
            <AppText variant="body" style={styles.flex}>
              {periodKind === 'month' ? reminderCopy.skipPeriodMonth : reminderCopy.skipPeriod}
            </AppText>
            <CandySwitch value={period} onValueChange={setPeriod} accessibilityLabel={reminderCopy.skipPeriod} />
          </View>
        ) : null}
      </View>
      {hint ? (
        <AppText variant="caption" tone="secondary">
          {hint}
        </AppText>
      ) : null}
      <Pressable onPress={onOpenCheck} hitSlop={6}>
        <AppText variant="caption" tone="link">
          {reminderCopy.checkTitle}
        </AppText>
      </Pressable>
      <SketchInputBox focused={textFocused} seed={71}>
        <TextInput
          placeholder="提醒文案（留空使用默认）"
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          value={text}
          onChangeText={setText}
          maxLength={60}
          onFocus={() => setTextFocused(true)}
          onBlur={() => setTextFocused(false)}
          style={[type.callout, styles.textInput, { color: colors.text }]}
        />
      </SketchInputBox>
      <AppText variant="caption" tone="secondary">
        未完成再提醒
      </AppText>
      <SketchTabs
        options={[
          { value: '0', label: '关闭' },
          { value: '10', label: '10 分钟' },
          { value: '20', label: '20 分钟' },
          { value: '30', label: '30 分钟' },
        ]}
        value={repeat}
        onChange={setRepeat}
      />
      <AppText variant="caption" tone="secondary">
        {Platform.OS === 'ios' ? '通知铃声' : '此设备使用系统默认通知铃声'}
      </AppText>
      {Platform.OS === 'ios' ? (
        <SketchTabs
          options={[
            { value: 'default', label: '系统默认' },
            { value: 'soft', label: '轻音' },
          ]}
          value={sound}
          onChange={(next) => {
            setSound(next);
            if (next === 'soft') void playSound('softReminder', { bypassThrottle: true, bypassFocusMute: true });
          }}
        />
      ) : null}
      <SketchButton
        label={reminderCopy.done}
        onPress={() =>
          onDone({
            options: {
              ...options,
              reminderText: text.trim() || undefined,
              reminderSound: sound,
              repeatMinutes: repeat === '0' ? undefined : (Number(repeat) as 10 | 20 | 30),
            },
            reminders: items,
            skipDone: done,
            skipPeriodMet: period,
          })
        }
      />
    </KeyboardScrollView>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.md, paddingBottom: space.sm },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  rowTail: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  picker: { padding: 14, gap: 12 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  flags: { gap: space.md },
  flag: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  textInput: { flex: 1, padding: 0, margin: 0 },
  bold: { fontWeight: '600' },
  flex: { flex: 1 },
});
