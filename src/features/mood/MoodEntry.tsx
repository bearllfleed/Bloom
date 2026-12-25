import { Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { moodCopy } from '@/copy/phase3';
import { formatMonthDayWeekday } from '@/domain/date';
import type { MoodEntity } from '@/domain/mood';
import { useT } from '@/i18n';
import { media } from '@/platform/media';
import { AppText } from '@/ui/components/AppText';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { MoodFaceIcon } from './MoodFace';

type EntryProps = { onPress: () => void } & (
  { today: true; mood: MoodEntity | null } | { today?: false; mood: MoodEntity }
);

export function MoodEntry({ mood, today, onPress }: EntryProps) {
  const { t } = useT('mood');
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360 || fontScale > 1.15;
  const size = today ? (compact ? 70 : 92) : compact ? 44 : 54;
  const photos = mood?.photos ?? [];
  const face = mood?.face;
  const title = face ? moodCopy.faces[face] : mood ? t('entry.quickNote') : moodCopy.empty;
  const preview = mood
    ? mood.text.trim() || mood.projects.map((p) => p.projectNameSnapshot).join(' · ')
    : t('entry.writePrompt');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        today
          ? [styles.today, { backgroundColor: colors.journalBg }]
          : { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
        pressed && styles.pressed,
      ]}
    >
      {face ? (
        <MoodFaceIcon face={face} size={size} />
      ) : (
        <SpotIllustration spot={mood ? (photos.length ? 'camera' : 'feather') : 'pen'} size={size} />
      )}
      <View style={styles.copy}>
        <AppText variant="caption" tone={today ? 'link' : 'secondary'}>
          {today ? t('entry.today') : formatMonthDayWeekday(mood.date)}
        </AppText>
        <AppText variant={today ? 'title2' : 'title3'}>{title}</AppText>
        {preview ? (
          <AppText variant="callout" numberOfLines={today ? 3 : 2} tone={today ? 'primary' : 'secondary'}>
            {preview}
          </AppText>
        ) : null}
        {photos.length && today ? (
          <AppText variant="caption" tone="secondary">
            {t('entry.photoCount', { count: photos.length })}
          </AppText>
        ) : null}
      </View>
      {!today && photos[0] ? (
        <Image
          accessibilityLabel={t('entry.photoCount', { count: photos.length })}
          source={{ uri: media.thumbUri(photos[0].fileName) }}
          style={[styles.photo, compact && styles.smallPhoto]}
        />
      ) : null}
      <JournalIcon name="right" size={16} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 17 },
  today: { borderRadius: 18, paddingLeft: 14, paddingRight: 12, minHeight: 146, gap: 14 },
  copy: { flex: 1, gap: 4 },
  photo: { width: 68, height: 68, borderRadius: 9 },
  smallPhoto: { width: 50, height: 50 },
  pressed: { opacity: 0.7 },
});
