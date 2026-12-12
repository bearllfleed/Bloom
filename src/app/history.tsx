/**
 * 打卡记录（第 1 期 1-7）：项目筛选芯片 + 按月分段（月份标题吸顶）。
 * 按归属日期倒序、同一天按实际时间倒序；首次加载最近 3 个月，滚到底再加载。
 * 左滑删除（5 秒撤销）；点一行打开记录详情；当天有心情时在日期卡片底部展示，点击进入详情。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatYearMonth, weekdayLabel } from '@/domain/date';
import type { MoodEntity } from '@/domain/mood';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { historyCopy } from '@/copy/project';
import { moodCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { openRecordDetail } from '@/features/history/RecordDetailSheet';
import { deleteRecordWithUndo, recordTimeLabel } from '@/features/history/recordActions';
import { readMoodPath } from '@/features/mood/links';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { moodService } from '@/services/moodService';
import { getHistoryMonth, getHistoryMonths, listProjects, type HistoryDay } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { Chip } from '@/ui/components/Chip';
import { EmptyState } from '@/ui/components/EmptyState';
import { ProjectBadge } from '@/ui/components/ProjectBadge';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

const PAGE_MONTHS = 3;
const NO_MOODS: readonly MoodEntity[] = [];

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
}: {
  day: HistoryDay;
  projects: Map<string, ProjectEntity>;
  dayMoods: readonly MoodEntity[];
}) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View style={[styles.day, { backgroundColor: colors.card, borderColor: colors.cardEdge }]}>
      <View style={styles.dateCol}>
        <AppText variant="numberM">{Number(day.date.slice(8))}</AppText>
        <AppText variant="micro" tone="muted">
          {weekdayLabel(day.date)}
        </AppText>
      </View>
      <View style={styles.records}>
        {day.records.map((record, index) => {
          const project = projects.get(record.projectId);
          if (!project) return null;
          return (
            <SwipeToDelete key={record.id} label={historyCopy.delete} onDelete={() => deleteRecordWithUndo(record.id)}>
              <Pressable
                accessibilityRole="button"
                onPress={() => openRecordDetail(record, project)}
                style={[
                  styles.record,
                  { backgroundColor: colors.card },
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
                ]}
              >
                <View style={styles.recordMain}>
                  <ProjectBadge iconId={project.iconId} colorId={project.colorId} size={30} />
                  <AppText variant="body" numberOfLines={1} style={styles.recordName}>
                    {project.name}
                  </AppText>
                  <AppText variant="numberS" tone="secondary">
                    {recordTimeLabel(record)}
                  </AppText>
                </View>
                {record.note ? (
                  <AppText variant="caption" tone="secondary" numberOfLines={1} style={styles.recordNote}>
                    {record.note}
                  </AppText>
                ) : null}
              </Pressable>
            </SwipeToDelete>
          );
        })}
        {dayMoods.map((mood) => {
          const projectSummary = mood.projects.map((p) => p.projectNameSnapshot).join(' · ');
          const summary = mood.text || projectSummary || (mood.face ? moodCopy.faces[mood.face] : moodCopy.read);
          return (
            <Pressable
              key={mood.id}
              accessibilityRole="button"
              accessibilityLabel={moodCopy.read}
              onPress={() => router.push(readMoodPath(mood.id))}
              style={[styles.moodRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline }]}
            >
              {mood.face ? (
                <MoodFaceIcon face={mood.face} size={20} />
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
    </View>
  );
});

export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ projectId?: string }>();
  const [filter, setFilter] = useState<string | null>(params.projectId ?? null);
  const [loaded, setLoaded] = useState(PAGE_MONTHS);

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
  const sections = useMemo(() => months.slice(0, loaded).map((load) => load()), [months, loaded]);

  const changeFilter = (next: string | null) => {
    if (filter === next) return;
    setLoaded(PAGE_MONTHS);
    setFilter(next);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <TopBar title={historyCopy.title} onBack={() => router.back()} />
      {projects.length > 0 ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label={historyCopy.all} selected={filter === null} onPress={() => changeFilter(null)} />
            {projects.map((p) => (
              <Chip key={p.id} label={p.name} selected={filter === p.id} onPress={() => changeFilter(p.id)} />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <ContentTransition value={filter} style={styles.root}>
        <SectionList
          sections={sections}
          initialNumToRender={5}
          maxToRenderPerBatch={4}
          windowSize={5}
          keyExtractor={(day) => day.date}
          stickySectionHeadersEnabled
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.giant }]}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (loaded < months.length) setLoaded((n) => n + PAGE_MONTHS);
          }}
          renderSectionHeader={({ section }) => (
            <View style={[styles.sectionHead, { backgroundColor: colors.background }]}>
              <AppText variant="callout" tone="secondary">
                {section.title}
              </AppText>
            </View>
          )}
          renderItem={({ item }) => (
            <DayGroup day={item} projects={projectMap} dayMoods={moodsByDate.get(item.date) ?? NO_MOODS} />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            filter === null ? (
              <EmptyState
                message={historyCopy.empty}
                actionLabel={historyCopy.emptyAction}
                onAction={() => router.navigate('/')}
              />
            ) : (
              <EmptyState message={historyCopy.emptyFiltered} mood="puzzled" />
            )
          }
        />
      </ContentTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  chips: { paddingHorizontal: inset.page, gap: space.sm, paddingBottom: space.md },
  list: { paddingHorizontal: inset.page },
  sectionHead: { paddingVertical: space.sm },
  separator: { height: space.sm },
  day: {
    flexDirection: 'row',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  dateCol: { width: 56, alignItems: 'center', paddingVertical: space.sm, gap: 2 },
  records: { flex: 1 },
  record: { paddingVertical: 12, paddingRight: inset.card, gap: 4 },
  recordMain: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  recordName: { flex: 1 },
  recordNote: { marginLeft: 38 },
  moodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: 10,
    paddingRight: inset.card,
  },
});
