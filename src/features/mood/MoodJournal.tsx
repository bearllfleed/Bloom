import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatYearMonth } from '@/domain/date';
import { journalMonths, type MoodEntity } from '@/domain/mood';
import { moodCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { moodService } from '@/services/moodService';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { ExpandableSearchTopBar } from '@/ui/components/ExpandableSearchTopBar';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { RoundIconButton } from '@/ui/components/TopBar';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { MoodReview } from './MoodReview';
import { journalMonthTitle } from './heading';
import { readMoodPath, writeMoodPath } from './links';
import { MoodEntry } from './MoodEntry';

export type MoodJournalFilter = 'all' | 'photos' | 'review';

export function filterMoodEntries(
  moods: readonly MoodEntity[],
  filter: MoodJournalFilter,
  query: string,
): MoodEntity[] {
  const q = query.trim().toLowerCase();
  if (!q && filter !== 'photos') return [...moods];
  return moods.filter((mood) => {
    if (filter === 'photos' && !mood.photos.length) return false;
    if (!q) return true;
    if (mood.text?.toLowerCase().includes(q)) return true;
    if (mood.face && moodCopy.faces[mood.face].toLowerCase().includes(q)) return true;
    if (mood.projects.some((p) => p.projectNameSnapshot.toLowerCase().includes(q))) return true;
    return mood.date.includes(q);
  });
}

export function MoodJournal({ initialFilter = 'all' }: { initialFilter?: MoodJournalFilter }) {
  const { t, locale } = useT('mood');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<MoodJournalFilter>(initialFilter);
  const [query, setQuery] = useState('');
  const moods = useLiveQuery(() => moodService.list(), [], ['moods']);
  const hasTodayMood = useLiveQuery(() => moodService.hasForDate(clock.today()), [], ['moods', 'clock']);
  const searching = query.trim().length > 0;
  const filters = useMemo<readonly { value: MoodJournalFilter; label: string }[]>(
    () => [
      { value: 'review', label: t('journal.reviewTab') },
      { value: 'all', label: t('all') },
      { value: 'photos', label: t('withPhotos') },
    ],
    [t],
  );
  const sections = useMemo(() => {
    const visible = filterMoodEntries(moods, filter, query);
    return journalMonths(visible).map((group) => ({
      key: group.month,
      title: journalMonthTitle(formatYearMonth(`${group.month}-01`, locale), group.moods.length),
      data: group.moods,
    }));
  }, [filter, locale, moods, query]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ExpandableSearchTopBar
        title={moodCopy.title}
        onBack={() => router.back()}
        query={query}
        onChangeQuery={setQuery}
        placeholder={t('journal.searchPlaceholder')}
        rightExtra={
          <RoundIconButton
            icon={hasTodayMood ? 'edit' : 'plus'}
            label={hasTodayMood ? moodCopy.editDay : moodCopy.dayWrite}
            onPress={() => router.push(writeMoodPath(clock.today()))}
          />
        }
      />
      <DotPaper>
        {!searching ? (
          <View style={styles.filter}>
            <SegmentedControl underline options={filters} value={filter} onChange={setFilter} />
          </View>
        ) : null}
        <ContentTransition value={searching ? 'search' : filter} style={styles.flex}>
          {!searching && filter === 'review' ? (
            <MoodReview />
          ) : (
            <SectionList
              showsVerticalScrollIndicator={false}
              sections={sections}
              initialNumToRender={6}
              maxToRenderPerBatch={5}
              windowSize={5}
              keyExtractor={(mood) => mood.id}
              stickySectionHeadersEnabled
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.giant }]}
              renderSectionHeader={({ section }) => (
                <View style={[styles.sectionHead, { backgroundColor: colors.background }]}>
                  <AppText variant="callout" tone="secondary">
                    {section.title}
                  </AppText>
                </View>
              )}
              renderItem={({ item }) => <MoodEntry mood={item} onPress={() => router.push(readMoodPath(item.id))} />}
              ListEmptyComponent={
                searching ? (
                  <EmptyState
                    message={t('journal.searchEmpty')}
                    mood="puzzled"
                    actionLabel={t('journal.clearSearch')}
                    onAction={() => setQuery('')}
                  />
                ) : filter === 'all' ? (
                  <EmptyState
                    message={moodCopy.empty}
                    mood="happy"
                    pose="write"
                    actionLabel={moodCopy.firstEntry}
                    onAction={() => router.push(writeMoodPath(clock.today()))}
                  />
                ) : (
                  <EmptyState message={moodCopy.emptyPhotos} mood="puzzled" pose="write" />
                )
              }
            />
          )}
        </ContentTransition>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  filter: { paddingHorizontal: inset.page, paddingTop: space.sm },
  list: { paddingHorizontal: inset.page, paddingTop: space.sm },
  sectionHead: { paddingVertical: space.sm },
});
