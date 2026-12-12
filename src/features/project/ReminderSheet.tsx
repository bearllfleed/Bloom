/**
 * 提醒设置面板：最多 8 个时间，可开关、左滑删除。
 * 第一次添加时先问一句，再弹出系统通知权限。
 */
import type { ProjectOptions } from '@/domain/project/options';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { TextField } from '@/ui/components/TextField';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { playSound } from '@/platform/sound';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { describeMonthDates, describeWeekdays } from '@/domain/project';
import { periodTypeOf } from '@/domain/rule';
import type { FrequencyRule } from '@/domain/types';
import { reminderCopy } from '@/copy/phase2';
import { clock } from '@/platform/clock';
import { kv } from '@/platform/kv';
import { notifications } from '@/platform/notifications';
import type { ReminderDraft } from '@/services/projectService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { Stepper } from '@/ui/components/Stepper';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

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
  const [items, setItems] = useState(reminders);
  const [done, setDone] = useState(skipDone);
  const [period, setPeriod] = useState(skipPeriodMet);
  const [adding, setAdding] = useState<{ hour: number; minute: number } | null>(null);
  const [text, setText] = useState(options?.reminderText ?? '');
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
      {items.map((item) => (
        <SwipeToDelete
          key={item.time}
          label="删除"
          onDelete={() => setItems((list) => list.filter((row) => row.time !== item.time))}
        >
          <View style={[styles.row, { borderBottomColor: colors.hairline }]}>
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
      ))}
      {items.length < MAX && !adding ? (
        <Pressable accessibilityRole="button" onPress={() => void add()} style={styles.add}>
          <Icon name="plus" size={18} color={colors.link} />
          <AppText variant="callout" tone="link">
            {reminderCopy.add}
          </AppText>
        </Pressable>
      ) : null}
      {adding ? (
        <View style={styles.picker}>
          <Stepper
            value={adding.hour}
            min={0}
            max={23}
            unit={reminderCopy.hour}
            accessibilityLabel="小时"
            onChange={(hour) => setAdding({ ...adding, hour })}
          />
          <Stepper
            value={adding.minute}
            min={0}
            max={59}
            unit={reminderCopy.minute}
            accessibilityLabel="分钟"
            onChange={(minute) => setAdding({ ...adding, minute })}
          />
          <CandyButton label={reminderCopy.addThis} size="sm" onPress={confirmAdd} />
        </View>
      ) : null}
      <View style={[styles.flags, { borderTopColor: colors.hairline }]}>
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
      <TextField placeholder="提醒文案（留空使用默认）" value={text} onChangeText={setText} maxLength={60} />
      <AppText variant="caption">未完成再提醒</AppText>
      <SegmentedControl
        options={[
          { value: '0', label: '关闭' },
          { value: '10', label: '10 分钟' },
          { value: '20', label: '20 分钟' },
          { value: '30', label: '30 分钟' },
        ]}
        value={repeat}
        onChange={setRepeat}
      />
      <AppText variant="caption">{Platform.OS === 'ios' ? '通知铃声' : '此设备使用系统默认通知铃声'}</AppText>
      {Platform.OS === 'ios' ? (
        <SegmentedControl
          options={[
            { value: 'default', label: '系统默认' },
            { value: 'soft', label: '轻音' },
          ]}
          value={sound}
          onChange={(next) => {
            setSound(next);
            if (next === 'soft') void playSound('primary');
          }}
        />
      ) : null}
      <CandyButton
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
  picker: { gap: space.sm },
  flags: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md, gap: space.md },
  flag: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
});
