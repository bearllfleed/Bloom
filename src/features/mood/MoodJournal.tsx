import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatYearMonth } from '@/domain/date';
import { journalMonths, type MoodEntity } from '@/domain/mood';
import { moodCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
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
  const base = filter === 'photos' && !q ? moods.filter((mood) => mood.photos.length > 0) : moods;
  if (!q) return [...base];
  const scoped = filter === 'photos' ? base.filter((mood) => mood.photos.length > 0) : base;
  return scoped.filter((mood) => {
    if (mood.text?.toLowerCase().includes(q)) return true;
    if (mood.face && moodCopy.faces[mood.face].toLowerCase().includes(q)) return true;
    if (mood.projects.some((p) => p.projectNameSnapshot.toLowerCase().includes(q))) return true;
    return mood.date.includes(q);
  });
}

const FILTERS: readonly { value: MoodJournalFilter; label: string }[] = [
  { value: 'review', label: '心情分析' },
  { value: 'all', label: moodCopy.all },
  { value: 'photos', label: moodCopy.withPhotos },
];

export function MoodJournal({ initialFilter = 'all' }: { initialFilter?: MoodJournalFilter }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<MoodJournalFilter>(initialFilter);
  const [query, setQuery] = useState('');
  const moods = useLiveQuery(() => moodService.list(), [], ['moods']);
  const hasTodayMood = useLiveQuery(() => moodService.hasForDate(clock.today()), [], ['moods', 'clock']);
  const searching = query.trim().length > 0;
  const sections = useMemo(() => {
    const visible = filterMoodEntries(moods, filter, query);
    return journalMonths(visible).map((group) => ({
      key: group.month,
      title: journalMonthTitle(formatYearMonth(`${group.month}-01`), group.moods.length),
      data: group.moods,
    }));
  }, [filter, moods, query]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ExpandableSearchTopBar
        title={moodCopy.title}
        onBack={() => router.back()}
        query={query}
        onChangeQuery={setQuery}
        placeholder="搜索心情、表情或关联项目"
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
            <SegmentedControl underline options={FILTERS} value={filter} onChange={setFilter} />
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
                    message="没找到相关心情"
                    mood="puzzled"
                    actionLabel="清除搜索"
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
