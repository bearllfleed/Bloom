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
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { kv } from '@/platform/kv';
import { notifications } from '@/platform/notifications';
import { playSound } from '@/platform/sound';
import type { ReminderDraft } from '@/services/projectService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { DisclosureIcon } from '@/ui/components/DisclosureIcon';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { type } from '@/ui/tokens';
import { SketchStepper } from '@/ui/windowJournal/SketchPrimitives';
import { ProjectSheet, SheetHero, SheetChoice } from './ProjectSheet';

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
  const { t } = useT('project');

  const [items, setItems] = useState(reminders);
  const [done, setDone] = useState(skipDone);
  const [period, setPeriod] = useState(skipPeriodMet);
  const [adding, setAdding] = useState<{ hour: number; minute: number } | null>(null);
  const [text, setText] = useState(options?.reminderText ?? '');
  const [expanded, setExpanded] = useState<'repeat' | 'sound' | null>(null);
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
    'weekdays' in rule && rule.weekdays && rule.weekdays.length < 7
      ? reminderCopy.weekdays(describeWeekdays(rule.weekdays))
      : rule.kind === 'monthDates'
        ? reminderCopy.monthDates(describeMonthDates(rule.dates))
        : undefined;
  const activeTime = items.find((item) => item.enabled)?.time;
  const previewTime = adding ? pad(adding.hour) + ':' + pad(adding.minute) : activeTime;
  const divider = { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline };
  const toggle = (key: 'repeat' | 'sound', label: string, summary: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: expanded === key }}
      onPress={() => setExpanded(expanded === key ? null : key)}
      style={[styles.row, divider]}
    >
      <AppText style={styles.flex}>{label}</AppText>
      <AppText tone="secondary">{summary}</AppText>
      <DisclosureIcon name="chevron-right" degrees={90} open={expanded === key} />
    </Pressable>
  );
  return (
    <ProjectSheet
      title={reminderCopy.title}
      disabled={!!adding}
      onDone={() =>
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
    >
      <SheetHero
        picture="reminder"
        label={
          adding
            ? t('reminder.heroAdd')
            : items.filter((i) => i.enabled).length > 1
              ? t('reminder.heroFirst')
              : t('reminder.heroTime')
        }
        value={previewTime ?? (items.length ? reminderCopy.off : reminderCopy.unset)}
        hint={hint}
      />
      {items.map((item) => (
        <View key={item.time} style={divider}>
          <SwipeToDelete
            label={t('actions.delete', { ns: 'common' })}
            onDelete={() => setItems((list) => list.filter((row) => row.time !== item.time))}
          >
            <View style={[styles.row, { backgroundColor: colors.background }]}>
              <AppText style={styles.flex}>{t('reminder.heroTime')}</AppText>
              <AppText tone="secondary">{item.time}</AppText>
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
        <Pressable accessibilityRole="button" onPress={() => void add()} style={[styles.add, divider]}>
          <Icon name="plus" size={17} color={colors.primary} />
          <AppText variant="callout" color={colors.primary} style={styles.bold}>
            {reminderCopy.add}
          </AppText>
        </Pressable>
      ) : null}
      {adding ? (
        <View style={[styles.picker, divider]}>
          <View style={styles.pickerRow}>
            <AppText variant="callout" tone="secondary">
              {reminderCopy.hour}
            </AppText>
            <SketchStepper
              value={adding.hour}
              min={0}
              max={23}
              unit={reminderCopy.hour}
              accessibilityLabel={t('reminder.hourA11y')}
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
              accessibilityLabel={t('reminder.minuteA11y')}
              onChange={(minute) => setAdding({ ...adding, minute })}
            />
          </View>
          <View style={styles.pickerRow}>
            <Pressable accessibilityRole="button" style={styles.action} onPress={() => setAdding(null)}>
              <AppText tone="secondary">{t('actions.cancel', { ns: 'common' })}</AppText>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.action} onPress={confirmAdd}>
              <AppText tone="link">{reminderCopy.addThis}</AppText>
            </Pressable>
          </View>
        </View>
      ) : null}
      {!(rule.measure && periodKind !== 'day') ? (
        <View style={[styles.row, divider]}>
          <AppText variant="body" style={styles.flex}>
            {reminderCopy.skipDone}
          </AppText>
          <CandySwitch value={done} onValueChange={setDone} accessibilityLabel={reminderCopy.skipDone} />
        </View>
      ) : null}
      {periodKind !== 'day' ? (
        <View style={[styles.row, divider]}>
          <AppText variant="body" style={styles.flex}>
            {periodKind === 'month' ? reminderCopy.skipPeriodMonth : reminderCopy.skipPeriod}
          </AppText>
          <CandySwitch value={period} onValueChange={setPeriod} accessibilityLabel={reminderCopy.skipPeriod} />
        </View>
      ) : null}
      <View style={[styles.row, divider]}>
        <AppText>{t('reminder.textLabel')}</AppText>
        <TextInput
          accessibilityLabel={t('reminder.textLabel')}
          placeholder={t('reminder.defaultPlaceholder')}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          value={text}
          onChangeText={setText}
          maxLength={60}
          style={[type.callout, styles.textInput, { color: colors.text }]}
        />
      </View>
      {toggle(
        'repeat',
        t('reminder.repeatLabel'),
        repeat === '0' ? t('reminder.repeatOff') : t('reminder.repeatMinutes', { count: Number(repeat) }),
      )}
      {expanded === 'repeat' ? (
        <View style={[styles.row, divider]}>
          {['0', '10', '20', '30'].map((m) => (
            <SheetChoice
              key={m}
              selected={m === repeat}
              label={m === '0' ? t('reminder.repeatOff') : t('reminder.repeatMinutes', { count: Number(m) })}
              onPress={() => {
                setRepeat(m);
                setExpanded(null);
              }}
            />
          ))}
        </View>
      ) : null}
      {Platform.OS === 'ios' ? (
        <>
          {toggle(
            'sound',
            t('reminder.soundLabel'),
            sound === 'soft' ? t('reminder.soundSoft') : t('reminder.soundDefault'),
          )}
          {expanded === 'sound' ? (
            <View style={[styles.row, divider]}>
              {(['default', 'soft'] as const).map((v) => (
                <SheetChoice
                  key={v}
                  label={v === 'soft' ? t('reminder.soundSoft') : t('reminder.soundDefault')}
                  selected={sound === v}
                  onPress={() => {
                    setSound(v);
                    setExpanded(null);
                    if (v === 'soft') void playSound('softReminder', { bypassThrottle: true, bypassFocusMute: true });
                  }}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <AppText tone="secondary" variant="caption">
          {t('reminder.androidSoundHint')}
        </AppText>
      )}
      <Pressable accessibilityRole="button" style={styles.action} onPress={onOpenCheck}>
        <AppText variant="caption" tone="link">
          {reminderCopy.checkTitle}
        </AppText>
      </Pressable>
    </ProjectSheet>
  );
}
const styles = StyleSheet.create({
  row: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTail: { marginLeft: 4 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46 },
  action: { minHeight: 44, justifyContent: 'center' },
  picker: { paddingTop: 8, gap: 4 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 42 },
  textInput: { flex: 1, padding: 0, minHeight: 44, textAlign: 'right' },
  bold: { fontWeight: '500' },
  flex: { flex: 1 },
});
