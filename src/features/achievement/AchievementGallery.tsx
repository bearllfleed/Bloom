/**
 * 成就图鉴（docs/window-journal/collection.jpg 中图 & interaction.md 6）：
 * - 顶栏：宋体「成就图鉴」 + 右上「已收集 X / Y」；
 * - 下划线筛选：全部 / 已收集 / 待收集；
 * - 双列方形纪念画（大字号窄屏自动变一列），标题和日期放在画外；
 * - 首辑四幅手绘水粉画置顶展示（写给自己、首次完成、迈出起点、满月徽章），其余成就同画幅统一装裱；
 * - 普通未获得显示淡彩与条件，隐藏成就使用神秘封套，不泄露条件；
 * - 点击打开全屏液态玻璃单幅浏览，关闭还原原滚动位置和筛选。
 */
import { useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, View, useWindowDimensions, type FlatList } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Metrics } from '@/domain/achievement';
import { ACHIEVEMENTS, type AchievementDef } from '@/domain/achievement/catalog';
import {
  badgeDisplayName,
  badgeGalleryHint,
  galleryCounts,
  type GalleryFilter,
} from '@/domain/achievement/presentation';
import { formatMonthDay, localDateFromTimestamp } from '@/domain/date';
import { achievementCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { achievementService } from '@/services/achievementService';
import { useNewBadges } from '@/stores/achievementSignals';
import { usePrefs } from '@/stores/prefsStore';
import { useTabNavigation } from '@/stores/tabNavigation';
import { Badge } from '@/ui/badges';
import { AppText } from '@/ui/components/AppText';
import {
  COLLAPSIBLE_TABS_HEIGHT,
  COLLAPSIBLE_TITLE_EXPANDED,
  CollapsibleGlassHeader,
} from '@/ui/components/CollapsibleGlassHeader';
import { DotPaper } from '@/ui/components/DotPaper';
import { useUsingNativeTabBar } from '@/ui/components/tabBarMode';
import { EmptyState } from '@/ui/components/EmptyState';
import { StaggerItem } from '@/ui/components/StaggerItem';
import { UnderlineTabs } from '@/ui/components/UnderlineTabs';
import { useMotionReduced } from '@/ui/motion';
import type { SourceRect } from '@/ui/motion/flip';
import { useCommitPerfTrace } from '@/ui/motion/useCommitPerfTrace';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_CLEARANCE, inset } from '@/ui/tokens';
import { ALBUM_PRINTS } from '@/ui/windowJournal/assets';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';

import { openBadgeDetail } from './BadgeDetailSheet';

const FEATURED_ORDER = ['A05', 'A02', 'A01', 'A15'] as const;

function orderedAchievements(owned: ReadonlySet<string>, filter: GalleryFilter): AchievementDef[] {
  const featuredSet = new Set<string>(FEATURED_ORDER);
  const featured = FEATURED_ORDER.map((id) => ACHIEVEMENTS.find((a) => a.id === id)).filter((a): a is AchievementDef =>
    Boolean(a),
  );
  const rest = ACHIEVEMENTS.filter((a) => !featuredSet.has(a.id));
  const combined = [...featured, ...rest];
  if (filter === 'owned') return combined.filter((a) => owned.has(a.id));
  if (filter === 'locked') return combined.filter((a) => !owned.has(a.id));
  return combined;
}

const PrintTile = memo(function PrintTile({
  def,
  index,
  wave,
  size,
  unlocked,
  unlockedAt,
  progress,
  isNew,
  registerFrame,
  onPress,
}: {
  def: AchievementDef;
  index: number;
  wave: number;
  size: number;
  unlocked: boolean;
  unlockedAt: number | null;
  progress: Metrics;
  isNew: boolean;
  registerFrame: (id: string, node: ComponentRef<typeof View> | null) => void;
  onPress: (rect: SourceRect | null) => void;
}) {
  const { t } = useT('achievement');
  const { colors, scheme } = useTheme();
  const frameRef = useRef<ComponentRef<typeof View>>(null);
  const customPrint = ALBUM_PRINTS[def.id];
  const hiddenLocked = def.hidden && !unlocked;
  const name = badgeDisplayName(def, unlocked);
  const current = progress[def.metric] ?? null;
  const subtitle = unlocked
    ? unlockedAt
      ? formatMonthDay(localDateFromTimestamp(unlockedAt))
      : t('gallery.filterOwned')
    : hiddenLocked
      ? t('gallery.mysteryPrint')
      : (badgeGalleryHint(def, current, false) ?? def.condition);

  const handleFrameRef = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      frameRef.current = node;
      registerFrame(def.id, node);
    },
    [def.id, registerFrame],
  );

  const handlePress = useCallback(() => {
    const node = frameRef.current;
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, w, h) => {
        onPress(w > 0 && h > 0 ? { x, y, width: w, height: h } : null);
      });
      return;
    }
    onPress(null);
  }, [onPress]);

  return (
    <StaggerItem index={index} wave={wave} playKey="achievement-gallery">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('gallery.tileA11y', {
          name,
          status: unlocked ? t('gallery.filterOwned') : t('gallery.filterLocked'),
          subtitle,
        })}
        onPress={handlePress}
        style={({ pressed }) => [styles.tile, { width: size }, pressed && styles.pressed]}
      >
        <View
          ref={handleFrameRef}
          collapsable={false}
          style={[
            styles.frame,
            {
              width: size,
              height: size,
              backgroundColor: hiddenLocked
                ? colors.hiddenBadge
                : customPrint
                  ? customPrint.dominantLight
                  : scheme === 'dark'
                    ? colors.journalBg
                    : '#F4ECDC',
            },
          ]}
        >
          {hiddenLocked ? (
            <View style={styles.sealedWrap}>
              <View style={[styles.sealedFlap, { borderBottomColor: colors.hairline }]} />
              <PoppyMark size={24} color={colors.petal} />
            </View>
          ) : customPrint ? (
            <>
              <Image
                source={customPrint.source}
                style={[styles.fullImg, !unlocked && styles.lockedImg]}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
              {!unlocked ? (
                <View
                  style={[
                    styles.lockedVeil,
                    { backgroundColor: scheme === 'dark' ? 'rgba(28, 28, 30, 0.2)' : 'rgba(255, 250, 240, 0.2)' },
                  ]}
                />
              ) : null}
            </>
          ) : (
            <View style={[styles.badgeArtWrap, !unlocked && styles.lockedImg]}>
              <Badge id={def.id} size={Math.round(size * 0.68)} mode="static" locked={!unlocked} rays={false} />
            </View>
          )}

          {isNew ? (
            <View style={[styles.newDot, { backgroundColor: colors.petal, borderColor: colors.background }]} />
          ) : null}
        </View>

        <AppText
          variant="callout"
          color={unlocked ? colors.text : colors.textSecondary}
          numberOfLines={1}
          style={styles.tileTitle}
        >
          {name}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={2} style={styles.tileSub}>
          {subtitle}
        </AppText>
      </Pressable>
    </StaggerItem>
  );
});

export function AchievementGallery() {
  const { t } = useT('achievement');
  const insets = useSafeAreaInsets();
  const { width, height: windowHeight, fontScale } = useWindowDimensions();
  const usingNativeTabBar = useUsingNativeTabBar();
  const reduced = useMotionReduced();
  const sidePad = width < 360 ? inset.compactPage : inset.page;
  const params = useLocalSearchParams<{ focus?: string }>();
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [filterWave, setFilterWave] = useState(0);
  const frameRefs = useRef(new Map<string, ComponentRef<typeof View>>());
  const newIds = useNewBadges((state) => state.ids);
  const weekStart = usePrefs((state) => state.weekStart);
  const dayEndHour = usePrefs((state) => state.dayEndHour);
  const startAchievementTrace = useCommitPerfTrace('interaction.achievement', filter);
  const listRef = useRef<FlatList<AchievementDef>>(null);
  const scrollTopToken = useTabNavigation((s) => s.scrollTopToken.achievements);
  const scrollY = useSharedValue(0);
  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const mountedScrollTop = useRef(scrollTopToken);
  useEffect(() => {
    if (mountedScrollTop.current === scrollTopToken) return;
    mountedScrollTop.current = scrollTopToken;
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduced });
  }, [reduced, scrollTopToken]);

  const data = useLiveQuery(
    () => achievementService.gallerySnapshot(),
    [weekStart, dayEndHour],
    ['projects', 'checkins', 'moods', 'achievements', 'clock'],
  );
  const { owned, unlocks, progress } = data;
  const unlockMap = useMemo(() => new Map(unlocks.map((u) => [u.id, u.unlockedAt])), [unlocks]);
  const newSet = useMemo(() => new Set(newIds), [newIds]);
  const counts = useMemo(() => galleryCounts(ACHIEVEMENTS, owned), [owned]);
  const items = useMemo(() => orderedAchievements(owned, filter), [filter, owned]);
  const collectionIds = useMemo(() => items.map((i) => i.id), [items]);

  const focusedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!params.focus || focusedRef.current === params.focus) return;
    focusedRef.current = params.focus;
    if (ACHIEVEMENTS.some((definition) => definition.id === params.focus)) {
      openBadgeDetail(params.focus, collectionIds);
    }
  }, [collectionIds, params.focus]);

  const columns = width < 340 && fontScale > 1.3 ? 1 : 2;
  const gap = 14;
  const pageWidth = Math.min(width, 560) - sidePad * 2;
  const tileSize = Math.floor((pageWidth - gap * (columns - 1)) / columns);
  const bottomPad = usingNativeTabBar
    ? Math.max(insets.bottom + 24, 108)
    : Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_CLEARANCE + 16;
  const headerExpandedHeight = insets.top + COLLAPSIBLE_TITLE_EXPANDED + COLLAPSIBLE_TABS_HEIGHT;

  const registerFrame = useCallback((id: string, node: ComponentRef<typeof View> | null) => {
    if (node) frameRefs.current.set(id, node);
    else frameRefs.current.delete(id);
  }, []);

  const resolveTileRect = useCallback(
    (id: string, onResolved: (rect: SourceRect | null) => void) => {
      const node = frameRefs.current.get(id);
      if (!node?.measureInWindow) {
        onResolved(null);
        return;
      }
      node.measureInWindow((x, y, w, h) => {
        const visible = w > 0 && h > 0 && y + h > 0 && y < windowHeight;
        onResolved(visible ? { x, y, width: w, height: h } : null);
      });
    },
    [windowHeight],
  );

  const handleFilterChange = useCallback(
    (next: GalleryFilter) => {
      feedback.select();
      startAchievementTrace();
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      scrollY.value = 0;
      setFilter(next);
      setFilterWave((w) => w + 1);
    },
    [scrollY, startAchievementTrace],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: AchievementDef; index: number }) => (
      <PrintTile
        def={item}
        index={index}
        wave={filterWave}
        size={tileSize}
        unlocked={owned.has(item.id)}
        unlockedAt={unlockMap.get(item.id) ?? null}
        progress={progress}
        isNew={newSet.has(item.id)}
        registerFrame={registerFrame}
        onPress={(rect) =>
          openBadgeDetail(item.id, collectionIds, {
            sourceRect: rect,
            resolveSourceRect: resolveTileRect,
          })
        }
      />
    ),
    [collectionIds, filterWave, newSet, owned, progress, registerFrame, resolveTileRect, tileSize, unlockMap],
  );

  const filters = useMemo<readonly { value: GalleryFilter; label: string }[]>(
    () => [
      { value: 'all', label: t('all') },
      { value: 'owned', label: t('gallery.filterOwned') },
      { value: 'locked', label: t('gallery.filterLocked') },
    ],
    [t],
  );

  return (
    <DotPaper>
      <CollapsibleGlassHeader
        title={t('gallery.title')}
        scrollY={scrollY}
        sidePadding={sidePad}
        right={
          <AppText variant="caption" tone="secondary">
            {t('collected', { owned: counts.owned, total: counts.total })}
          </AppText>
        }
        bottom={
          <UnderlineTabs
            deferChange
            options={filters}
            value={filter}
            onChange={handleFilterChange}
            style={{ marginHorizontal: sidePad }}
          />
        }
      />

      <Animated.FlatList
        ref={listRef}
        key={`cols-${columns}`}
        data={items}
        numColumns={columns}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        columnWrapperStyle={columns > 1 ? { gap, marginBottom: 22 } : undefined}
        ItemSeparatorComponent={columns === 1 ? () => <View style={{ height: 22 }} /> : undefined}
        contentContainerStyle={{
          paddingHorizontal: sidePad,
          paddingTop: headerExpandedHeight + 18,
          paddingBottom: bottomPad,
          maxWidth: 560,
          width: '100%',
          alignSelf: 'center',
        }}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={<EmptyState message={achievementCopy.emptyGallery} mood="expectant" pose="seed" />}
      />
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'flex-start',
  },
  frame: {
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    boxShadow: '0px 3px 8px rgba(70, 49, 31, 0.10)',
    position: 'relative',
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  lockedImg: {
    opacity: 0.7,
  },
  lockedVeil: {
    ...StyleSheet.absoluteFill,
  },
  badgeArtWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealedWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealedFlap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '38%',
    borderBottomWidth: 1,
    opacity: 0.5,
  },
  newDot: {
    position: 'absolute',
    right: 8,
    top: 8,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  tileTitle: {
    fontWeight: '600',
    fontSize: 15,
  },
  tileSub: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.78,
  },
});
