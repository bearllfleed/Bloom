/**
 * 打卡记录（第 1 期 1-7）：按项目筛选 + 按月分段（月份标题吸顶）。
 * 按归属日期倒序、同一天按实际时间倒序；首次加载最近 3 个月，滚到底再加载。
 * 左滑删除（5 秒撤销）；点一行打开记录详情；当天有心情时在日期分组底部展示，点击进入详情。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatYearMonth } from '@/domain/date';
import type { MoodEntity } from '@/domain/mood';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { historyCopy } from '@/copy/project';
import { moodCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { RecordDay, RecordFilters } from '@/features/history/RecordList';
import { readMoodPath } from '@/features/mood/links';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { useT } from '@/i18n';
import { moodService } from '@/services/moodService';
import { getHistoryMonth, getHistoryMonths, listProjects, type HistoryDay } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { EmptyState } from '@/ui/components/EmptyState';
import { ExpandableSearchTopBar } from '@/ui/components/ExpandableSearchTopBar';
import { closeActiveSwipeToDelete } from '@/ui/components/SwipeToDelete';
import { Icon } from '@/ui/icons/Icon';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

const PAGE_MONTHS = 3;
const NO_MOODS: readonly MoodEntity[] = [];

export function filterHistoryDays(
  days: readonly HistoryDay[],
  projects: ReadonlyMap<string, ProjectEntity>,
  query: string,
): HistoryDay[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...days];
  const out: HistoryDay[] = [];
  for (const day of days) {
    const records = day.records.filter((record) => {
      const project = projects.get(record.projectId);
      if (project?.name.toLowerCase().includes(q)) return true;
      if (record.note?.toLowerCase().includes(q)) return true;
      return false;
    });
    if (records.length > 0) out.push({ date: day.date, records });
  }
  return out;
}

function groupMoodsByDate(moods: readonly MoodEntity[]): Map<LocalDate, MoodEntity[]> {
  const map = new Map<LocalDate, MoodEntity[]>();
  for (const mood of moods) {
    const list = map.get(mood.date) ?? [];
    list.push(mood);
    map.set(mood.date, list);
  }
  return map;
}

const DayGroup = memo(function DayGroup({
  day,
  projects,
  dayMoods,
  searching,
}: {
  searching: boolean;
  day: HistoryDay;
  projects: Map<string, ProjectEntity>;
  dayMoods: readonly MoodEntity[];
}) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View>
      <RecordDay day={day} projects={projects} group={!searching} />
      {dayMoods.map((mood) => {
        const projectSummary = mood.projects.map((p) => p.projectNameSnapshot).join(' · ');
        const summary = mood.text || projectSummary || (mood.face ? moodCopy.faces[mood.face] : moodCopy.read);
        return (
          <Pressable
            key={mood.id}
            accessibilityRole="button"
            accessibilityLabel={moodCopy.read}
            onPress={() => router.push(readMoodPath(mood.id))}
            style={styles.moodRow}
          >
            {mood.face ? (
              <MoodFaceIcon face={mood.face} size={32} />
            ) : (
              <Icon name="cloud" size={16} color={colors.textMuted} />
            )}
            <AppText variant="caption" tone="secondary" numberOfLines={1} style={styles.recordName}>
              {summary}
            </AppText>
            <Icon name="chevron-right" size={14} color={colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
});

export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('project');
  const params = useLocalSearchParams<{ projectId?: string }>();
  const [filter, setFilter] = useState<string | null>(params.projectId ?? null);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(PAGE_MONTHS);
  const searching = query.trim().length > 0;

  const projects = useLiveQuery(listProjects, [], ['projects']);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const months = useLiveQuery(
    () =>
      getHistoryMonths(filter).map(({ month, count }) => {
        let data: HistoryDay[] | undefined;
        return () => ({
          key: month,
          title: historyCopy.monthTitle(formatYearMonth(`${month}-01`), count),
          data: (data ??= getHistoryMonth(month, filter)),
        });
      }),
    [filter],
    ['projects', 'checkins'],
  );
  // 一次按日分组全部心情，不为每一天单独查库
  const moods = useLiveQuery(() => moodService.list(), [], ['moods']);
  const moodsByDate = useMemo(
    () =>
      groupMoodsByDate(
        filter === null ? moods : moods.filter((mood) => mood.projects.some((project) => project.projectId === filter)),
      ),
    [filter, moods],
  );
  const sections = useMemo(() => {
    const source = searching ? months : months.slice(0, loaded);
    return source
      .map((load) => {
        const raw = load();
        if (!searching) return raw;
        const filteredDays = filterHistoryDays(raw.data, projectMap, query);
        const count = filteredDays.reduce((sum, day) => sum + day.records.length, 0);
        return {
          ...raw,
          title: historyCopy.monthTitle(formatYearMonth(`${raw.key}-01`), count),
          data: filteredDays,
        };
      })
      .filter((section) => !searching || section.data.length > 0);
  }, [loaded, months, projectMap, query, searching]);

  const changeFilter = (next: string | null) => {
    if (filter === next) return;
    setLoaded(PAGE_MONTHS);
    setFilter(next);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ExpandableSearchTopBar
        title={historyCopy.title}
        onBack={() => router.back()}
        query={query}
        onChangeQuery={setQuery}
        placeholder={t('history.searchPlaceholder')}
      />
      <RecordFilters projects={projects} filter={filter} onChange={changeFilter} padding={inset.page} />
      <ContentTransition value={searching ? `${filter ?? 'all'}:q` : filter} style={styles.root}>
        <SectionList
          showsVerticalScrollIndicator={false}
          sections={sections}
          onScrollBeginDrag={closeActiveSwipeToDelete}
          initialNumToRender={5}
          maxToRenderPerBatch={4}
          windowSize={5}
          keyExtractor={(day) => day.date}
          stickySectionHeadersEnabled
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.giant }]}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (!searching && loaded < months.length) setLoaded((n) => n + PAGE_MONTHS);
          }}
          renderSectionHeader={({ section }) => (
            <View style={[styles.sectionHead, { backgroundColor: colors.background }]}>
              <AppText variant="callout" tone="secondary">
                {section.title}
              </AppText>
            </View>
          )}
          renderItem={({ item }) => (
            <DayGroup
              searching={searching}
              day={item}
              projects={projectMap}
              dayMoods={moodsByDate.get(item.date) ?? NO_MOODS}
            />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            searching ? (
              <EmptyState
                actionLabel={t('history.clearSearch')}
                onAction={() => setQuery('')}
                message={t('history.searchEmpty')}
                mood="puzzled"
              />
            ) : filter === null ? (
              <EmptyState
                message={historyCopy.empty}
                actionLabel={historyCopy.emptyAction}
                onAction={() => router.navigate('/')}
              />
            ) : (
              <EmptyState
                actionLabel={t('history.clearFilter')}
                onAction={() => changeFilter(null)}
                message={historyCopy.emptyFiltered}
                mood="puzzled"
              />
            )
          }
        />
      </ContentTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { paddingHorizontal: inset.page },
  sectionHead: { paddingVertical: space.sm },
  separator: { height: space.sm },
  recordName: { flex: 1 },
  moodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: 10,
    paddingRight: inset.card,
  },
});
