import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { moodCopy } from '@/copy/phase3';
import { formatMonthDay } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { useT } from '@/i18n';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { readMoodPath } from '@/features/mood/links';
import { TodayCard } from '@/features/today/TodayCard';
import { moodService } from '@/services/moodService';
import { getDayView } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

export function openDay(date: LocalDate) {
  overlay.openSheet((close) => <DayList date={date} onClose={close} />);
}

function DayList({ date, onClose }: { date: LocalDate; onClose: () => void }) {
  const { t } = useT('stats');
  const router = useRouter();
  const { colors } = useTheme();
  const view = useLiveQuery(() => getDayView(date), [date], ['projects', 'checkins', 'clock']);
  const mood = useLiveQuery(() => moodService.getForDate(date), [date], ['moods']);
  const projectSummary = mood?.projects.map((project) => project.projectNameSnapshot).join(' · ');
  return (
    <View style={styles.dayList}>
      <AppText variant="title3">{formatMonthDay(date)}</AppText>
      {mood ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={moodCopy.dayRead}
          onPress={() => {
            onClose();
            router.push(readMoodPath(mood.id));
          }}
          style={[styles.dayMoodRow, { backgroundColor: colors.journalBg }]}
        >
          {mood.face ? (
            <MoodFaceIcon face={mood.face} size={20} />
          ) : (
            <Icon name="cloud" size={16} color={colors.textMuted} />
          )}
          <AppText variant="callout" numberOfLines={1} style={styles.dayMoodText}>
            {mood.text || projectSummary || (mood.face ? moodCopy.faces[mood.face] : moodCopy.dayRead)}
          </AppText>
          <Icon name="chevron-right" size={16} color={colors.textMuted} />
        </Pressable>
      ) : null}
      {view.items.map((item) => (
        <TodayCard
          key={item.project.id}
          item={item}
          date={date}
          today={view.today}
          onOpenDetail={() => {
            onClose();
            router.push(`/project/${item.project.id}`);
          }}
        />
      ))}
      {view.items.length === 0 ? (
        <AppText variant="callout" tone="muted">
          {t('dayList.empty')}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dayList: { gap: space.sm, paddingBottom: space.md },
  dayMoodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.small,
  },
  dayMoodText: { flex: 1 },
});
