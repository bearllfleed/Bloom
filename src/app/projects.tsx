/**
 * 全部项目（独立栈页，从今日「全部项目 ›」进入，返回保留原日期、过滤和滚动位置）：
 * 进行中 / 已暂停 / 已毕业三组，支持管理模式拖拽排序与上移/下移。
 */
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formCopy, projectsCopy } from '@/copy/project';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { closeActiveProjectSwipe, ProjectListCard } from '@/features/projects/ProjectListCard';
import { SortList } from '@/features/projects/SortList';
import { useT } from '@/i18n';
import { projectService } from '@/services/projectService';
import { clock } from '@/platform/clock';
import { getDayView, getProjectGroups, type ProjectSummary } from '@/services/queries';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { RoundIconButton, TopBar } from '@/ui/components/TopBar';
import { useMotionReduced } from '@/ui/motion';
import { ContentTransition } from '@/ui/motion/ContentTransition';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, inset, space } from '@/ui/tokens';

const listTransition = LinearTransition.duration(duration.list);

type Group = 'active' | 'paused' | 'graduated';

export default function ProjectsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useT('project');
  const reduced = useMotionReduced();
  const [group, setGroup] = useState<Group>('active');
  const [sorting, setSorting] = useState(false);
  const weekStart = usePrefs((state) => state.weekStart);
  const groups = useLiveQuery(getProjectGroups, [weekStart], ['projects', 'checkins', 'clock']);
  const day = useLiveQuery(() => getDayView(clock.today()), [weekStart], ['projects', 'checkins', 'clock']);
  const items = useMemo(() => new Map(day.items.map((item) => [item.project.id, item])), [day]);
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
    closeActiveProjectSwipe(true);
    setGroup(next);
    setSorting(false);
  }, []);

  useEffect(() => () => closeActiveProjectSwipe(true), []);

  const renderItem = useCallback(
    ({ item }: { item: ProjectSummary }) => <ProjectListCard summary={item} day={items.get(item.project.id)} />,
    [items],
  );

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
    <DotPaper>
      <TopBar
        wideActions
        title={t('list.allTitle')}
        onBack={() => router.back()}
        right={
          <>
            {canSort || sorting ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  closeActiveProjectSwipe(true);
                  setSorting((s) => !s);
                }}
                hitSlop={8}
                style={[styles.sortButton, { backgroundColor: sorting ? colors.accentSoft : 'transparent' }]}
              >
                <AppText variant="callout" tone="link">
                  {sorting ? projectsCopy.sortDone : projectsCopy.sort}
                </AppText>
              </Pressable>
            ) : null}
            {!sorting ? (
              <RoundIconButton icon="plus" label={formCopy.newTitle} onPress={() => router.push('/project/new')} />
            ) : null}
          </>
        }
      />
      <View style={styles.segment}>
        <SegmentedControl underline options={options} value={group} onChange={handleGroupChange} />
      </View>
      {sorting && group === 'active' ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.giant }]}
        >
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
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.giant }]}
          />
        </ContentTransition>
      )}
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  sortButton: { paddingHorizontal: 6, paddingVertical: 8, borderRadius: 16, minHeight: 36, justifyContent: 'center' },
  segment: { paddingHorizontal: inset.page, paddingTop: space.xs, paddingBottom: space.md },
  content: { paddingHorizontal: inset.page, gap: 0, paddingTop: space.xs },
});
