/**
 * 成就馆（第 3 期 3-5）：收集进度、里程碑进度条、最近获得、筛选与 12 个系列的三列虚拟化网格。
 * 徽章走纯静态渲染路径，网格行与头部 memo 化，切换筛选不重建无关节点。
 */
import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, SectionList, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Metrics } from '@/domain/achievement';
import { ACHIEVEMENTS, type AchievementDef, type SeriesDef } from '@/domain/achievement/catalog';
import {
  badgeDisplayName,
  badgeGalleryHint,
  galleryCounts,
  seriesGroups,
  seriesProgress,
  type GalleryFilter,
} from '@/domain/achievement/presentation';
import { achievementCopy } from '@/copy/phase3';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { achievementService } from '@/services/achievementService';
import { haptics } from '@/platform/haptics';
import { useNewBadges } from '@/stores/achievementSignals';
import { useOverlayStore } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { Badge } from '@/ui/badges';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StickerCard } from '@/ui/components/StickerCard';
import { useMotionReduced } from '@/ui/motion';
import { useAppActive, useScreenActive } from '@/ui/motion/idle';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, inset, space, tabHeaderHeight } from '@/ui/tokens';

import { openBadgeDetail } from './BadgeDetailSheet';
import { VineProgress } from './VineProgress';

const FILTERS: readonly { value: GalleryFilter; label: string }[] = [
  { value: 'all', label: achievementCopy.all },
  { value: 'owned', label: achievementCopy.owned },
  { value: 'locked', label: achievementCopy.locked },
];

interface GallerySection {
  series: SeriesDef;
  ownedCount: number;
  totalCount: number;
  data: AchievementDef[][];
}

function badgeRows(badges: readonly AchievementDef[]): AchievementDef[][] {
  const rows: AchievementDef[][] = [];
  for (let index = 0; index < badges.length; index += 3) rows.push(badges.slice(index, index + 3));
  return rows;
}

function NewBadge({ id, size, visible }: { id: string; size: number; visible: boolean }) {
  const screenActive = useScreenActive();
  const appActive = useAppActive();
  const reduced = useMotionReduced();
  const covered = useOverlayStore((state) => !!(state.active || state.sheets.length || state.dialog || state.menu));
  const phase = useSharedValue(1);
  useEffect(() => {
    if (!visible || !screenActive || !appActive || covered) {
      phase.value = 1;
      return;
    }
    if (reduced) {
      phase.value = 1;
      useNewBadges.getState().takeStamp(id);
      return;
    }
    if (!useNewBadges.getState().takeStamp(id)) return;
    phase.value = 0;
    phase.value = withTiming(1, { duration: duration.bloom });
    haptics.soft();
  }, [appActive, covered, id, phase, reduced, screenActive, visible]);
  const stamp = useAnimatedStyle(() => {
    const enter = Math.min(1, phase.value * 2);
    return {
      transform: [
        { rotate: `${-10 * (1 - enter)}deg` },
        { scale: 0.82 + enter * 0.18 + Math.sin(enter * Math.PI) * 0.13 },
      ],
    };
  });
  const shine = useAnimatedStyle(() => ({
    opacity: Math.sin(phase.value * Math.PI) * 0.55,
    transform: [{ translateX: (phase.value - 0.5) * size * 1.6 }, { rotate: '25deg' }],
  }));
  return (
    <Animated.View style={stamp}>
      <Badge id={id} size={size} mode="static" rays={false} />
      <View pointerEvents="none" style={[styles.shineMask, { borderRadius: size / 2 }]}>
        <Animated.View style={[styles.shine, shine]} />
      </View>
    </Animated.View>
  );
}

const GalleryRow = memo(function GalleryRow({
  row,
  visible,
  owned,
  progress,
  newSet,
  cell,
  accentColor,
}: {
  row: readonly AchievementDef[];
  visible: boolean;
  owned: ReadonlySet<string>;
  progress: Metrics;
  newSet: ReadonlySet<string>;
  cell: number;
  accentColor: string;
}) {
  const badgeSize = Math.min(88, cell - 8);
  return (
    <View style={styles.grid}>
      {row.map((definition) => {
        const unlocked = owned.has(definition.id);
        const current = progress[definition.metric] ?? null;
        const name = badgeDisplayName(definition, unlocked);
        const hint = badgeGalleryHint(definition, current, unlocked);
        return (
          <Pressable
            key={definition.id}
            accessibilityRole="button"
            accessibilityLabel={`${name}，${unlocked ? achievementCopy.owned : achievementCopy.locked}`}
            accessibilityValue={hint ? { text: hint } : undefined}
            onPress={() => openBadgeDetail(definition.id)}
            style={[styles.cell, { width: cell }]}
          >
            <View>
              {unlocked && newSet.has(definition.id) ? (
                <NewBadge id={definition.id} size={badgeSize} visible={visible} />
              ) : (
                <Badge id={definition.id} size={badgeSize} mode="static" locked={!unlocked} rays={false} />
              )}
              {newSet.has(definition.id) ? <View style={[styles.newDot, { backgroundColor: accentColor }]} /> : null}
            </View>
            <AppText variant="callout" align="center" numberOfLines={2} tone={unlocked ? 'primary' : 'secondary'}>
              {name}
            </AppText>
            {hint ? (
              <AppText variant="label" tone="muted" align="center" numberOfLines={2}>
                {hint}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
});

export function AchievementGallery() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ focus?: string }>();
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const newIds = useNewBadges((state) => state.ids);
  const [visibleRows, setVisibleRows] = useState<Set<string>>(new Set());
  const lastVisible = useRef(new Set<string>());
  const hasNew = newIds.length > 0;
  useEffect(() => {
    if (hasNew) setVisibleRows(lastVisible.current);
  }, [hasNew]);
  const trackRows = useCallback(({ viewableItems }: { viewableItems: readonly { item: unknown }[] }) => {
    lastVisible.current = new Set(
      viewableItems.flatMap(({ item }) => (Array.isArray(item) && item.length ? [item[0].id] : [])),
    );
    if (useNewBadges.getState().ids.length) setVisibleRows(lastVisible.current);
  }, []);
  const visibility = useRef({ itemVisiblePercentThreshold: 55, minimumViewTime: 100 }).current;
  const weekStart = usePrefs((state) => state.weekStart);
  const dayEndHour = usePrefs((state) => state.dayEndHour);
  const startAchievementTrace = useCommitPerfTrace('interaction.achievement', filter);

  const data = useLiveQuery(
    () => achievementService.gallerySnapshot(),
    [weekStart, dayEndHour],
    ['projects', 'checkins', 'moods', 'achievements', 'clock'],
  );
  const { owned, unlocks, progress } = data;

  const newSet = useMemo(() => new Set(newIds), [newIds]);
  const counts = useMemo(() => galleryCounts(ACHIEVEMENTS, owned), [owned]);
  const groups = useMemo(() => seriesGroups(ACHIEVEMENTS, owned, filter), [owned, filter]);
  const sections = useMemo<GallerySection[]>(
    () =>
      groups.map((group) => {
        const seriesCounts = seriesProgress(ACHIEVEMENTS, owned, group.series.id);
        return {
          series: group.series,
          ownedCount: seriesCounts.owned,
          totalCount: seriesCounts.total,
          data: badgeRows(group.badges),
        };
      }),
    [groups, owned],
  );
  const recent = useMemo(() => unlocks.slice(-3).reverse(), [unlocks]);

  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || !params.focus) return;
    focused.current = true;
    if (ACHIEVEMENTS.some((definition) => definition.id === params.focus)) openBadgeDetail(params.focus);
  }, [params.focus]);

  const pageWidth = Math.min(width, 560) - inset.page * 2;
  const cell = (pageWidth - space.md * 2) / 3;

  const handleFilterChange = useCallback(
    (next: GalleryFilter) => {
      startAchievementTrace();
      setFilter(next);
    },
    [startAchievementTrace],
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.listHeader}>
        <View style={styles.header}>
          <AppText variant="title1" accessibilityRole="header">
            {achievementCopy.title}
          </AppText>
        </View>

        <StickerCard style={{ marginBottom: space.lg }}>
          <View style={styles.collectTop}>
            <AppText variant="numberM">{achievementCopy.collected(counts.owned, counts.total)}</AppText>
            <AppText variant="caption" tone="secondary">
              {`${Math.round(counts.ratio * 100)}%`}
            </AppText>
          </View>
          <VineProgress ratio={counts.ratio} width={pageWidth - inset.card * 2} />
          {recent.length > 0 ? (
            <View style={styles.recent}>
              <AppText variant="caption" tone="secondary">
                {achievementCopy.recent}
              </AppText>
              <View style={styles.recentList}>
                {recent.map((unlock) => (
                  <Pressable
                    key={unlock.id}
                    accessibilityRole="button"
                    accessibilityLabel={ACHIEVEMENTS.find((definition) => definition.id === unlock.id)?.name}
                    onPress={() => openBadgeDetail(unlock.id)}
                  >
                    <Badge id={unlock.id} size={44} mode="static" rays={false} />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </StickerCard>

        <SegmentedControl options={FILTERS} value={filter} onChange={handleFilterChange} />
      </View>
    ),
    [counts.owned, counts.ratio, counts.total, filter, handleFilterChange, pageWidth, recent],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: GallerySection }) => (
      <View style={styles.sectionHeader}>
        <AppText variant="title3">
          {achievementCopy.seriesTitle(section.series.name, section.ownedCount, section.totalCount)}
        </AppText>
      </View>
    ),
    [],
  );

  const renderItem = useCallback(
    ({ item: row }: { item: AchievementDef[] }) => (
      <GalleryRow
        row={row}
        visible={newSet.size > 0 && visibleRows.has(row[0].id)}
        owned={owned}
        progress={progress}
        newSet={newSet}
        cell={cell}
        accentColor={colors.accent}
      />
    ),
    [cell, colors.accent, newSet, owned, progress, visibleRows],
  );

  return (
    <DotPaper style={{ paddingTop: insets.top }}>
      <SectionList<AchievementDef[], GallerySection>
        sections={sections}
        onViewableItemsChanged={trackRows}
        viewabilityConfig={visibility}
        keyExtractor={(row) => row[0]?.id ?? 'empty'}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        initialNumToRender={4}
        maxToRenderPerBatch={2}
        windowSize={3}
        updateCellsBatchingPeriod={40}
        removeClippedSubviews
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={<EmptyState message={achievementCopy.emptyGallery} mood="expectant" pose="seed" />}
        renderSectionHeader={renderSectionHeader}
        renderItem={renderItem}
      />
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: inset.page, width: '100%', maxWidth: 560, alignSelf: 'center' },
  listHeader: { marginBottom: space.sm },
  header: { minHeight: tabHeaderHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shineMask: {
    ...StyleSheet.absoluteFill,
    margin: 5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shine: { width: 12, height: '140%', backgroundColor: '#fff' },
  collectTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.xs },
  recent: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
  recentList: { flexDirection: 'row', gap: space.sm },
  sectionHeader: { paddingTop: space.lg, paddingBottom: space.sm },
  grid: { flexDirection: 'row', columnGap: space.md, paddingBottom: space.lg },
  cell: { alignItems: 'center', gap: space.xs },
  newDot: { position: 'absolute', right: 2, top: 2, width: 8, height: 8, borderRadius: 4 },
});
