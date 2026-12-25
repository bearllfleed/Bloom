/** 开始日期与坚持周期分别编辑，确认时一起回传联动后的日期。 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  addDays,
  addMonths,
  diffDays,
  formatMonthDay,
  formatYearMonth,
  weekdayOf,
  weekdayShortLabel,
} from '@/domain/date';
import { DURATION_PRESETS, endDateForPreset, isPresetAvailable, type DurationPreset } from '@/domain/project';
import type { LocalDate, WeekStart } from '@/domain/types';
import { formCopy, scheduleCopy } from '@/copy/project';
import { useT } from '@/i18n';
import { haptics } from '@/platform/haptics';
import { overlay } from '@/stores/overlayQueue';
import { AppText, useFormFontStyle } from '@/ui/components/AppText';
import { MonthPicker } from '@/ui/components/MonthPicker';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily } from '@/ui/tokens';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';
import { SketchRadio } from '@/ui/windowJournal/SketchPrimitives';
import { ProjectSheet, SheetHero, SheetChoice } from './ProjectSheet';

type StartChoice = 'today' | 'tomorrow' | 'nextMonday' | 'pick';

export interface ScheduleValue {
  startDate: LocalDate;
  endDate: LocalDate | null;
  durationPreset: DurationPreset;
}

interface ScheduleSheetProps {
  value: ScheduleValue;
  today: LocalDate;
  weekStart: WeekStart;
  /** 编辑时最早一条记录的日期，开始日期不能晚于它 */
  earliestRecord: LocalDate | null;
  focus: 'start' | 'duration';
  onDone: (value: ScheduleValue) => void;
}

const choices = DURATION_PRESETS.filter((p) => p.id !== 'forever');

function nextMonday(today: LocalDate): LocalDate {
  const wd = weekdayOf(today);
  return addDays(today, wd === 1 ? 7 : 8 - wd);
}

function startChoiceOf(start: LocalDate, today: LocalDate): StartChoice {
  if (start === today) return 'today';
  if (start === addDays(today, 1)) return 'tomorrow';
  if (start === nextMonday(today)) return 'nextMonday';
  return 'pick';
}

const emptyFormFont = () => undefined;
const useFormFont = (useFormFontStyle as typeof useFormFontStyle | undefined) ?? emptyFormFont;

export function ScheduleSheet({ value, today, weekStart, earliestRecord, focus, onDone }: ScheduleSheetProps) {
  const { colors } = useTheme();
  const { t, locale } = useT('project');
  const formFont = useFormFont();
  const [adjustEnd, setAdjustEnd] = useState(false);
  const [start, setStart] = useState(value.startDate);
  const [preset, setPreset] = useState<DurationPreset>(value.durationPreset);
  const [customEnd, setCustomEnd] = useState<LocalDate | null>(
    value.durationPreset === 'custom' ? value.endDate : null,
  );
  const [startChoice, setStartChoice] = useState<StartChoice>(startChoiceOf(value.startDate, today));
  const maxStart =
    earliestRecord !== null && earliestRecord < addMonths(today, 12) ? earliestRecord : addMonths(today, 12);

  const end = preset === 'custom' ? customEnd : endDateForPreset(preset, start);
  const valid = preset !== 'custom' || (customEnd !== null && customEnd >= today && customEnd >= start);

  const chooseStart = (choice: StartChoice, date?: LocalDate) => {
    if (date && date > maxStart) {
      overlay.toast(
        earliestRecord !== null && date > earliestRecord
          ? formCopy.earliestRecord(formatMonthDay(earliestRecord))
          : scheduleCopy.tooFar,
      );
      return;
    }
    haptics.selection();
    setStartChoice(choice);
    if (date) {
      setStart(date);
      if (preset === 'custom' && customEnd && date > customEnd) setAdjustEnd(true);
    }
  };

  const startChips: { id: StartChoice; label: string; date?: LocalDate }[] = [
    { id: 'today', label: scheduleCopy.today, date: today },
    { id: 'tomorrow', label: scheduleCopy.tomorrow, date: addDays(today, 1) },
    { id: 'nextMonday', label: scheduleCopy.nextMonday, date: nextMonday(today) },
    { id: 'pick', label: scheduleCopy.pickDate },
  ];

  const startMode = focus === 'start';
  const expired = preset !== 'custom' && !isPresetAvailable(preset, start, today);
  const minimum = start > today ? start : today;
  const divider = { borderBottomColor: colors.hairline, borderBottomWidth: StyleSheet.hairlineWidth };

  const [calendarKey, resetCalendar] = useState(0);
  const endPicker = (
    <MonthPicker
      key={minimum}
      value={customEnd && customEnd >= minimum ? customEnd : null}
      today={today}
      min={minimum}
      weekStart={weekStart}
      onChange={setCustomEnd}
      onDisabledPress={() => overlay.toast(t('schedule.endTooEarly'))}
    />
  );

  const durationDays = end ? diffDays(start, end) + 1 : 0;

  return (
    <ProjectSheet
      title={startMode ? formCopy.startDate : scheduleCopy.durationTitle}
      disabled={!valid || expired}
      onDone={() => onDone({ startDate: start, endDate: end, durationPreset: preset })}
    >
      {startMode ? (
        <>
          <View style={styles.row}>
            {startChips.map((c) => (
              <SheetChoice
                key={c.id}
                label={c.label}
                selected={startChoice === c.id}
                disabled={!!c.date && c.date > maxStart}
                onPress={() => {
                  chooseStart(c.id, c.date);
                  resetCalendar((n) => n + 1);
                }}
              />
            ))}
          </View>
          <SheetHero
            picture="date"
            label={formatYearMonth(start)}
            value={String(Number(start.slice(8)))}
            unit={t('schedule.dayHeroUnit', { weekday: weekdayShortLabel(weekdayOf(start), locale) })}
          />
          <MonthPicker
            key={calendarKey}
            value={start}
            today={today}
            max={maxStart}
            weekStart={weekStart}
            onChange={(date) => chooseStart('pick', date)}
            onDisabledPress={(date) => chooseStart('pick', date)}
          />
          {expired ? (
            <Pressable style={styles.action} onPress={() => setPreset('forever')}>
              <AppText tone="link">{t('schedule.expiredReset')}</AppText>
            </Pressable>
          ) : null}
          {preset === 'custom' && (!valid || adjustEnd) ? (
            <>
              <AppText tone="secondary" style={styles.endHint}>
                {valid ? t('schedule.endDateLabel') : t('schedule.repickEndDate')}
              </AppText>
              {endPicker}
            </>
          ) : null}
        </>
      ) : (
        <>
          <SheetHero
            picture="seedling"
            label={t('schedule.planDuration')}
            value={
              end ? String(durationDays) : preset === 'forever' ? t('schedule.foreverShort') : t('schedule.customShort')
            }
            unit={end ? t('schedule.dayUnit', { count: durationDays }) : undefined}
          />
          <View style={divider}>
            {[0, 3].map((i) => (
              <View key={i} style={styles.row}>
                {choices.slice(i, i + 3).map((p) => {
                  const available = isPresetAvailable(p.id, start, today);
                  return (
                    <SheetChoice
                      key={p.id}
                      selected={preset === p.id}
                      label={p.label}
                      disabled={!available}
                      onPress={() => {
                        if (!available) return overlay.toast(scheduleCopy.passed);
                        haptics.selection();
                        setPreset(p.id);
                      }}
                    />
                  );
                })}
              </View>
            ))}
          </View>
          <View style={[styles.action, divider]}>
            <SketchRadio
              selected={preset === 'forever'}
              label={t('duration.presets.forever')}
              onPress={() => setPreset('forever')}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: preset === 'custom' }}
            style={[styles.action, styles.row]}
            onPress={() => {
              haptics.selection();
              setPreset('custom');
            }}
          >
            <AppText>{t('schedule.customEndDate')}</AppText>
            <Icon
              name={preset === 'custom' ? 'chevron-down' : 'chevron-right'}
              size={16}
              color={colors.textSecondary}
            />
          </Pressable>
          {preset === 'custom' ? endPicker : null}
          <View style={[styles.row, styles.range]}>
            <View>
              <AppText align="center" variant="caption" tone="secondary">
                {t('schedule.rangeStart')}
              </AppText>
              <AppText style={[styles.date, formFont]}>{start.replaceAll('-', '.')}</AppText>
            </View>
            <View style={[styles.track, { borderColor: colors.hairline }]} />
            <PoppyMark size={18} color={colors.petal} />
            <View style={[styles.track, { borderColor: colors.hairline }]} />
            <View>
              <AppText align="center" variant="caption" tone="secondary">
                {t('schedule.rangeEnd')}
              </AppText>
              <AppText style={[styles.date, formFont]}>
                {end
                  ? end.replaceAll('-', '.')
                  : preset === 'forever'
                    ? t('schedule.noLimit')
                    : t('schedule.pleaseSelect')}
              </AppText>
            </View>
          </View>
        </>
      )}
    </ProjectSheet>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  action: { minHeight: 51, justifyContent: 'center' },
  range: { gap: 6, paddingVertical: 18 },
  track: { flex: 1, borderTopWidth: 1, borderStyle: 'dashed' },
  date: { fontFamily: fontFamily.form, marginTop: 4 },
  endHint: { marginVertical: 12 },
});
