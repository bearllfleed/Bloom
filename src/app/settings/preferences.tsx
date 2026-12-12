/**
 * 偏好设置：周起始、一天的结束、首页日历、触感和音效。
 */
import { useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { DayEndHour } from '@/domain/date';
import { prefsCopy } from '@/copy/phase2';
import { openThemeColorSheet } from '@/features/settings/ThemeColorSheet';
import { haptics } from '@/platform/haptics';
import { playSound, releaseSounds } from '@/platform/sound';
import { reminderService } from '@/services/reminderService';
import { usePrefs, type Appearance, type CalendarHome } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { DotPaper } from '@/ui/components/DotPaper';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, resolveThemeColor, space, themeChoices, themeSwatches } from '@/ui/tokens';
import { resolveCustomTheme } from '@/ui/tokens/themes';

const DAY_ENDS: DayEndHour[] = [0, 1, 2, 3, 4];

export default function PreferencesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, scheme, surfaces } = useTheme();
  const prefs = usePrefs();
  const theme = resolveThemeColor(prefs.themeColor);
  const customTheme = resolveCustomTheme(prefs.customTheme);

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={prefsCopy.title} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView contentContainerStyle={styles.content}>
          <StickerCard>
            <AppText variant="body">{prefsCopy.appearance}</AppText>
            <SegmentedControl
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
          </StickerCard>

          <StickerCard>
            <View style={styles.themeHeader}>
              <AppText variant="body">{prefsCopy.themeColor}</AppText>
              <AppText variant="callout" tone="link">
                {customTheme ?? prefsCopy.themes[theme]}
              </AppText>
            </View>
            <View accessibilityRole="radiogroup" style={styles.swatches}>
              {themeChoices.map((choice) => {
                const selected = !customTheme && choice === theme;
                const color = themeSwatches[choice][scheme];
                return (
                  <Pressable
                    key={choice}
                    accessibilityRole="radio"
                    accessibilityLabel={prefsCopy.themes[choice]}
                    accessibilityState={{ checked: selected }}
                    style={({ pressed }) => [styles.swatchItem, { opacity: pressed ? 0.7 : 1 }]}
                    onPress={() => {
                      if (selected) return;
                      haptics.selection();
                      prefs.update({ themeColor: choice, customTheme: null });
                    }}
                  >
                    <View style={[styles.ring, { borderColor: selected ? color : 'transparent' }]}>
                      <View
                        style={[
                          styles.swatch,
                          { backgroundColor: color, backgroundImage: surfaces.highlight, boxShadow: surfaces.pressed },
                        ]}
                      >
                        {selected ? <Icon name="check" size={19} color={colors.onPrimary} /> : null}
                      </View>
                    </View>
                    <AppText numberOfLines={1} variant="micro" tone={selected ? 'link' : 'secondary'}>
                      {prefsCopy.themes[choice]}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <CandyButton size="sm" variant="text" label="自定义主题色" onPress={openThemeColorSheet} />
          </StickerCard>

          <StickerCard>
            <AppText variant="body">{prefsCopy.weekStart}</AppText>
            <SegmentedControl
              options={[
                { value: '1', label: prefsCopy.monday },
                { value: '7', label: prefsCopy.sunday },
              ]}
              value={String(prefs.weekStart)}
              onChange={(value) => prefs.update({ weekStart: value === '7' ? 7 : 1 })}
            />
            <AppText variant="caption" tone="secondary" style={styles.hint}>
              {prefsCopy.weekHint}
            </AppText>
          </StickerCard>

          <StickerCard>
            <AppText variant="body">{prefsCopy.dayEnd}</AppText>
            <View style={styles.hours}>
              {DAY_ENDS.map((hour) => {
                const selected = prefs.dayEndHour === hour;
                return (
                  <AppText
                    key={hour}
                    variant="callout"
                    tone={selected ? 'link' : 'secondary'}
                    onPress={() => prefs.update({ dayEndHour: hour })}
                    accessibilityRole="button"
                    style={[styles.hour, selected && { backgroundColor: colors.accentSofter }]}
                  >
                    {hour}:00
                  </AppText>
                );
              })}
            </View>
            {prefs.dayEndHour !== 0 ? (
              <AppText variant="caption" tone="secondary">
                {prefsCopy.dayEndHint}
              </AppText>
            ) : null}
          </StickerCard>

          <StickerCard>
            <AppText variant="body">{prefsCopy.calendar}</AppText>
            <SegmentedControl
              options={[
                { value: 'remember', label: prefsCopy.remember },
                { value: 'month', label: prefsCopy.month },
                { value: 'week', label: prefsCopy.week },
              ]}
              value={prefs.calendarHome}
              onChange={(value) => {
                const home = value as CalendarHome;
                prefs.update(home === 'remember' ? { calendarHome: home } : { calendarHome: home, calendarMode: home });
              }}
            />
          </StickerCard>

          <StickerCard>
            <View style={styles.flag}>
              <AppText variant="body" style={styles.flex}>
                {prefsCopy.haptics}
              </AppText>
              <CandySwitch
                value={prefs.haptics}
                accessibilityLabel={prefsCopy.haptics}
                onValueChange={(haptics) => prefs.update({ haptics })}
              />
            </View>
            <View style={styles.flag}>
              <AppText variant="body" style={styles.flex}>
                {prefsCopy.sound}
              </AppText>
              <CandySwitch
                value={prefs.sound}
                accessibilityLabel={prefsCopy.sound}
                onValueChange={(enabled) => {
                  prefs.update({ sound: enabled });
                  if (enabled) void playSound('checkIn');
                  else releaseSounds();
                  reminderService.kick();
                }}
              />
            </View>
            <AppText variant="caption" tone="secondary" style={styles.hint}>
              {prefsCopy.soundHint}
              {Platform.OS === 'ios' ? prefsCopy.silentHint : null}
            </AppText>
          </StickerCard>
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  themeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  swatches: { flexDirection: 'row', marginTop: space.md, marginHorizontal: -space.xs },
  swatchItem: { flex: 1, alignItems: 'center', gap: space.xs },
  ring: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.md, paddingBottom: space.giant },
  hint: { marginTop: space.sm },
  hours: { flexDirection: 'row', marginTop: space.xs },
  hour: { flex: 1, textAlign: 'center', paddingVertical: 12, borderRadius: 14, overflow: 'hidden' },
  flag: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  flex: { flex: 1 },
});
