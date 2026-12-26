/**
 * 偏好设置（手绘水彩手账版）：外观、语言、周起始、一天的结束、首页日历、触感和音效。
 */
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { DayEndHour } from '@/domain/date';
import { prefsCopy } from '@/copy/phase2';
import { accountClient, useAccountState } from '@/features/dazi/account/useAccountClient';
import { isDaziEnabled } from '@/features/dazi/gate';
import { useT, type LanguagePreference } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import { reminderService } from '@/services/reminderService';
import { usePrefs, type Appearance, type CalendarHome } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { DotPaper } from '@/ui/components/DotPaper';
import { TopBar } from '@/ui/components/TopBar';
import { openAppearance } from '@/features/appearance/entry';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';
import { SketchBox, SketchChip, SketchRow, SketchTabs, SketchUnderline } from '@/ui/windowJournal/SketchPrimitives';

const DAY_ENDS: DayEndHour[] = [0, 1, 2, 3, 4];

const LANGUAGE_OPTIONS: readonly { value: LanguagePreference; nativeLabel?: string }[] = [
  { value: 'system' },
  { value: 'zh-Hans', nativeLabel: '简体中文' },
  { value: 'zh-Hant', nativeLabel: '繁體中文' },
  { value: 'en', nativeLabel: 'English' },
];

function DaziAccountSettingsRow({ onPress }: { onPress: () => void }) {
  const { t } = useT('settings');
  const accountState = useAccountState();
  useEffect(() => {
    void accountClient.restore();
  }, []);
  const value = !accountState.configured
    ? t('prefs.daziDisabled')
    : accountState.restoring
      ? t('prefs.daziChecking')
      : accountState.identity
        ? accountState.identity.maskedEmail
        : t('prefs.daziSignIn');
  return (
    <SketchRow
      seed={137}
      icon="lock"
      label={t('prefs.daziAccount')}
      value={value}
      valueTone={accountState.identity ? 'link' : 'secondary'}
      onPress={onPress}
      showDivider
    />
  );
}

export default function PreferencesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('settings');
  const prefs = usePrefs();

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={prefsCopy.title} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <SketchBox radius={16} seed={130} style={styles.card}>
            <AppText variant="title3" style={styles.cardTitle}>
              {prefsCopy.appearance}
            </AppText>
            <SketchTabs
              options={[
                { value: 'system', label: prefsCopy.appearanceSystem },
                { value: 'light', label: prefsCopy.appearanceLight },
                { value: 'dark', label: prefsCopy.appearanceDark },
              ]}
              value={prefs.appearance}
              onChange={(value) => prefs.update({ appearance: value as Appearance })}
            />
            <AppText variant="caption" tone="secondary" style={styles.hint}>
              {prefsCopy.appearanceHint}
            </AppText>
            <SketchRow seed={140} icon="star" label={t('personal.title')} onPress={openAppearance} showDivider />
          </SketchBox>

          <SketchBox radius={16} seed={139} style={styles.card}>
            <AppText variant="title3" style={styles.cardTitle}>
              {t('language.sectionTitle', { ns: 'common' })}
            </AppText>
            <View style={styles.hours}>
              {LANGUAGE_OPTIONS.map((opt) => (
                <SketchChip
                  key={opt.value}
                  size="md"
                  label={opt.nativeLabel ?? t('language.system', { ns: 'common' })}
                  active={prefs.language === opt.value}
                  onPress={() => {
                    haptics.selection();
                    prefs.update({ language: opt.value });
                  }}
                />
              ))}
            </View>
            <AppText variant="caption" tone="secondary" style={styles.hint}>
              {t('language.hint', { ns: 'common' })}
            </AppText>
          </SketchBox>

          <SketchBox radius={16} seed={131} style={styles.card}>
            <AppText variant="title3" style={styles.cardTitle}>
              {t('prefs.dateSection')}
            </AppText>
            <View style={styles.field}>
              <AppText variant="body">{prefsCopy.weekStart}</AppText>
              <SketchTabs
                options={[
                  { value: '1', label: prefsCopy.monday },
                  { value: '7', label: prefsCopy.sunday },
                ]}
                value={String(prefs.weekStart)}
                onChange={(value) => prefs.update({ weekStart: value === '7' ? 7 : 1 })}
              />
              <AppText variant="caption" tone="secondary">
                {prefsCopy.weekHint}
              </AppText>
            </View>

            <SketchUnderline dashed seed={132} strokeWidth={1} style={styles.innerDivider} />

            <View style={styles.field}>
              <AppText variant="body">{prefsCopy.dayEnd}</AppText>
              <View style={styles.hours}>
                {DAY_ENDS.map((hour) => (
                  <SketchChip
                    key={hour}
                    size="md"
                    label={`${hour}:00`}
                    active={prefs.dayEndHour === hour}
                    onPress={() => {
                      haptics.selection();
                      prefs.update({ dayEndHour: hour });
                    }}
                  />
                ))}
              </View>
              {prefs.dayEndHour !== 0 ? (
                <AppText variant="caption" tone="secondary">
                  {prefsCopy.dayEndHint}
                </AppText>
              ) : null}
            </View>

            <SketchUnderline dashed seed={133} strokeWidth={1} style={styles.innerDivider} />

            <View style={styles.field}>
              <AppText variant="body">{prefsCopy.calendar}</AppText>
              <SketchTabs
                options={[
                  { value: 'remember', label: prefsCopy.remember },
                  { value: 'month', label: prefsCopy.month },
                  { value: 'week', label: prefsCopy.week },
                ]}
                value={prefs.calendarHome}
                onChange={(value) => {
                  const home = value as CalendarHome;
                  prefs.update(
                    home === 'remember' ? { calendarHome: home } : { calendarHome: home, calendarMode: home },
                  );
                }}
              />
            </View>
          </SketchBox>

          <SketchBox radius={16} seed={134} style={styles.card}>
            <AppText variant="title3" style={styles.cardTitle}>
              {t('prefs.soundSection')}
            </AppText>
            <View style={styles.flag}>
              <View style={styles.flex}>
                <AppText variant="body">{prefsCopy.haptics}</AppText>
                <AppText variant="caption" tone="secondary" style={styles.flagHint}>
                  {prefsCopy.hapticsHint}
                </AppText>
              </View>
              <CandySwitch
                value={prefs.haptics}
                tactile={false}
                accessibilityLabel={prefsCopy.haptics}
                onValueChange={(enabled) => {
                  prefs.update({ haptics: enabled });
                  if (enabled) feedback.toggleHapticsOn();
                }}
              />
            </View>
            <SketchUnderline dashed seed={135} strokeWidth={1} />
            <View style={styles.flag}>
              <View style={styles.flex}>
                <AppText variant="body">{prefsCopy.sound}</AppText>
                <AppText variant="caption" tone="secondary" style={styles.flagHint}>
                  {prefsCopy.soundHint}
                  {Platform.OS === 'ios' ? ` ${prefsCopy.silentHint}` : ''}
                </AppText>
              </View>
              <CandySwitch
                value={prefs.sound}
                accessibilityLabel={prefsCopy.sound}
                onValueChange={(enabled) => {
                  prefs.update({ sound: enabled });
                  if (enabled) feedback.toggleSoundOn();
                  else feedback.toggleSoundOff();
                  reminderService.kick();
                }}
              />
            </View>
          </SketchBox>

          <SketchBox radius={16} seed={136} style={styles.listCard}>
            <SketchRow
              seed={138}
              label={t('reminder.checkTitle')}
              icon="bell"
              onPress={() => router.push('/settings/reminders')}
            />
            {isDaziEnabled() ? <DaziAccountSettingsRow onPress={() => router.push('/dazi/account')} /> : null}
          </SketchBox>
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: 18, paddingBottom: space.giant },
  card: { padding: 16, gap: 12 },
  listCard: { paddingVertical: 4 },
  cardTitle: { marginBottom: 2 },
  field: { gap: 8 },
  innerDivider: { marginVertical: 4 },
  hint: { marginTop: -2 },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flag: { flexDirection: 'row', alignItems: 'center', minHeight: 50, gap: space.md, paddingVertical: 2 },
  flagHint: { marginTop: 2 },
  flex: { flex: 1 },
});
