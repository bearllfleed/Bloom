/**
 * 我的项目：进行中 / 已暂停 / 已毕业 三组；进行中可排序。
 * 使用 FlatList 虚拟化列表，切换分组不再触发全量 Keyframe 退出与布局弹簧重算。
 */
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formCopy, projectsCopy } from '@/copy/project';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { ProjectListCard } from '@/features/projects/ProjectListCard';
import { SortList } from '@/features/projects/SortList';
import { projectService } from '@/services/projectService';
import { getProjectGroups, type ProjectSummary } from '@/services/queries';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { RoundIconButton } from '@/ui/components/TopBar';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, inset, space, tabHeaderHeight } from '@/ui/tokens';

const listTransition = LinearTransition.duration(duration.list);

type Group = 'active' | 'paused' | 'graduated';

export default function ProjectsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const [group, setGroup] = useState<Group>('active');
  const [sorting, setSorting] = useState(false);
  const weekStart = usePrefs((state) => state.weekStart);
  const groups = useLiveQuery(getProjectGroups, [weekStart], ['projects', 'checkins', 'clock']);
  const list = groups[group];
  const canSort = group === 'active' && groups.active.filter((s) => s.status === 'active').length > 1;

  const options = useMemo(
    () => [
      { value: 'active' as const, label: `${projectsCopy.groupActive} ${groups.active.length}` },
      { value: 'paused' as const, label: `${projectsCopy.groupPaused} ${groups.paused.length}` },
      { value: 'graduated' as const, label: `${projectsCopy.groupGraduated} ${groups.graduated.length}` },
    ],
    [groups.active.length, groups.graduated.length, groups.paused.length],
  );

  const handleGroupChange = useCallback((next: Group) => {
    setGroup(next);
    setSorting(false);
  }, []);

  const renderItem = useCallback(({ item }: { item: ProjectSummary }) => <ProjectListCard summary={item} />, []);

  const empty =
    group === 'active' ? (
      <EmptyState
        message={projectsCopy.emptyActive}
        pose="seed"
        actionLabel={projectsCopy.emptyActiveAction}
        onAction={() => router.push('/project/new')}
      />
    ) : group === 'paused' ? (
      <EmptyState message={projectsCopy.emptyPaused} mood="sleepy" pose="cloud" />
    ) : (
      <EmptyState message={projectsCopy.emptyGraduated} mood="cheer" />
    );

  return (
    <DotPaper style={{ paddingTop: insets.top }}>
      <View style={styles.header}>
        <AppText variant="title1" accessibilityRole="header" style={styles.title}>
          {projectsCopy.title}
        </AppText>
        {canSort || sorting ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setSorting((s) => !s)}
            hitSlop={8}
            style={[styles.sortButton, { backgroundColor: sorting ? colors.accentSoft : colors.card }]}
          >
            <AppText variant="callout" tone="link">
              {sorting ? projectsCopy.sortDone : projectsCopy.sort}
            </AppText>
          </Pressable>
        ) : null}
        {!sorting ? (
          <RoundIconButton icon="plus" label={formCopy.newTitle} onPress={() => router.push('/project/new')} />
        ) : null}
      </View>
      <View style={styles.segment}>
        <SegmentedControl options={options} value={group} onChange={handleGroupChange} />
      </View>
      {sorting && group === 'active' ? (
        <ScrollView contentContainerStyle={styles.content}>
          <Animated.View entering={FadeIn.duration(160)}>
            <SortList
              projects={groups.active.filter((s) => s.status === 'active').map((s) => s.project)}
              onReorder={(ids) => {
                const notStarted = groups.active.filter((s) => s.status === 'notStarted').map((s) => s.project.id);
                const others = [...groups.paused, ...groups.graduated].map((s) => s.project.id);
                projectService.reorder([...ids, ...notStarted, ...others]);
              }}
            />
          </Animated.View>
        </ScrollView>
      ) : (
        <ContentTransition value={group} style={styles.body}>
          <Animated.FlatList
            itemLayoutAnimation={reduced ? undefined : listTransition}
            data={list}
            keyExtractor={(item) => item.project.id}
            renderItem={renderItem}
            ListEmptyComponent={empty}
            initialNumToRender={6}
            maxToRenderPerBatch={6}
            windowSize={5}
            removeClippedSubviews
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          />
        </ContentTransition>
      )}
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: inset.page,
    minHeight: tabHeaderHeight,
  },
  title: { flex: 1 },
  sortButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16 },
  segment: { paddingHorizontal: inset.page, paddingBottom: space.md },
  content: { paddingHorizontal: inset.page, gap: inset.cardGap, paddingBottom: space.giant * 2, paddingTop: space.xs },
});
