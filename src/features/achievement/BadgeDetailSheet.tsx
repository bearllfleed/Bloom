/**
 * 单幅纪念画沉浸浏览（docs/window-journal/glass.jpg 右图 & interaction.md 6）：
 * - 全屏覆盖底栏，背景随当前画面主色柔暗取色，原画保持真实颜色；
 * - 顶部左右液态玻璃圆钮（收起 / 更多），底部悬浮玻璃底片条（点按与拖动换图，落到不同画给一次选中触感）；
 * - 首次主动揭开已获且未看过的新画时，播放一次「展画」短音与轻触（同批次仅一次）；普通翻阅与待收集无声。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  BackHandler,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { ACHIEVEMENTS, achievementById, type AchievementDef } from '@/domain/achievement/catalog';
import { badgeDisplayName } from '@/domain/achievement/presentation';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { monotonicNow } from '@/platform/monotonicNow';
import { achievementService } from '@/services/achievementService';
import { useNewBadges } from '@/stores/achievementSignals';
import { overlay } from '@/stores/overlayQueue';
import { Badge } from '@/ui/badges';
import { AppText } from '@/ui/components/AppText';
import { curves, springs, timing, useMotionReduced } from '@/ui/motion';
import { computeFlipDelta, isValidSourceRect, type SourceRect } from '@/ui/motion/flip';
import { duration, inset, space } from '@/ui/tokens';
import { ALBUM_PRINTS } from '@/ui/windowJournal/assets';
import { GlassSurface } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';

import { badgeDetail, sameSeriesBadges } from './badgeDetail';

const MAX_TILT = 12;
let viewerBatchSeq = 1;

function printBackdropFor(id: string, def: AchievementDef | undefined): string {
  if (ALBUM_PRINTS[id]) return ALBUM_PRINTS[id]!.backdrop;
  const seriesColors: Record<string, string> = {
    S1: '#5E4B3B',
    S2: '#2B4440',
    S3: '#3A4C58',
    S4: '#5B4930',
    S5: '#4A4338',
    S6: '#5D4037',
    S7: '#233642',
    S8: '#394B3E',
    S9: '#4E3F50',
    S10: '#644741',
    S11: '#35484F',
    S12: '#3B3646',
  };
  return (def && seriesColors[def.series]) ?? '#3A352E';
}

export function mixHexColor(from: string, to: string, t: number): string {
  const clamped = Math.min(1, Math.max(0, t));
  if (!/^#[0-9a-fA-F]{6}$/.test(from) || !/^#[0-9a-fA-F]{6}$/.test(to)) {
    return clamped >= 0.5 ? to : from;
  }
  const f = Number.parseInt(from.slice(1), 16);
  const b = Number.parseInt(to.slice(1), 16);
  const r = Math.round(((f >> 16) & 255) + (((b >> 16) & 255) - ((f >> 16) & 255)) * clamped);
  const g = Math.round(((f >> 8) & 255) + (((b >> 8) & 255) - ((f >> 8) & 255)) * clamped);
  const bl = Math.round((f & 255) + ((b & 255) - (f & 255)) * clamped);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1).toUpperCase()}`;
}

function PrintArtwork({ def, unlocked, size }: { def: AchievementDef; unlocked: boolean; size: number }) {
  const { t } = useT('achievement');
  const customPrint = ALBUM_PRINTS[def.id];
  const hiddenLocked = def.hidden && !unlocked;

  if (hiddenLocked) {
    return (
      <View style={[styles.printCard, { width: size, height: size, backgroundColor: '#2B3E43' }]}>
        <View style={styles.envelopeSeal}>
          <PoppyMark size={Math.round(size * 0.18)} color="#D96127" />
        </View>
        <AppText variant="caption" color="#C6CAB6" style={{ marginTop: 12 }}>
          {t('detail.mysteryCaption')}
        </AppText>
      </View>
    );
  }

  if (customPrint) {
    return (
      <View style={[styles.printCard, { width: size, height: size, overflow: 'hidden' }]}>
        <Image
          source={customPrint.source}
          style={[styles.fullImg, !unlocked && styles.lockedImg]}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
        {!unlocked ? <View style={styles.lockedOverlay} /> : null}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.printCard,
        {
          width: size,
          height: size,
          backgroundColor: unlocked ? '#F5ECD9' : '#3C4749',
        },
      ]}
    >
      <Badge
        id={def.id}
        size={Math.round(size * 0.72)}
        mode={unlocked ? 'celebrate' : 'static'}
        locked={!unlocked}
        rays={false}
      />
    </View>
  );
}

export interface OpenBadgeDetailOptions {
  sourceRect?: SourceRect | null;
  resolveSourceRect?: (id: string, onResolved: (rect: SourceRect | null) => void) => void;
}

function PrintViewerModal({
  initialId,
  collectionIds,
  batchKey,
  sourceRect,
  resolveSourceRect,
  onClose,
}: {
  initialId: string;
  collectionIds?: readonly string[];
  batchKey: string;
  sourceRect?: SourceRect | null;
  resolveSourceRect?: (id: string, onResolved: (rect: SourceRect | null) => void) => void;
  onClose: () => void;
}) {
  const { t } = useT('achievement');
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useMotionReduced();
  const [id, setId] = useState(initialId);
  const dismissNew = useNewBadges((s) => s.dismiss);
  const revealBatchRef = useRef(batchKey);
  const filmstripRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const hasFlip = !reduced && isValidSourceRect(sourceRect);

  const { unlocks, owned, progress } = achievementService.gallerySnapshot();
  const unlock = unlocks.find((item) => item.id === id) ?? null;
  const def = achievementById(id);
  const unlocked = unlock !== null;

  const info = def
    ? badgeDetail({
        def,
        unlocked,
        current: progress[def.metric] ?? null,
        unlockedAt: unlock?.unlockedAt ?? null,
      })
    : null;

  // 首次主动揭开新获得的画时播放「展画」短音与轻触（同一次浏览批次至多一次）
  useEffect(() => {
    if (!unlocked) return;
    const isUnseen = useNewBadges.getState().ids.includes(id);
    if (isUnseen) {
      dismissNew(id);
      feedback.revealNewPrint(revealBatchRef.current);
    }
  }, [dismissNew, id, unlocked]);

  const filmstripIds = useMemo(() => {
    if (collectionIds && collectionIds.length > 0) return collectionIds;
    const series = sameSeriesBadges(id).map((b) => b.id);
    return series.length > 1 ? series : ['A02', 'A05', 'A01', 'A15'];
  }, [collectionIds, id]);

  const currentIdx = Math.max(0, filmstripIds.indexOf(id));
  const safeVertical = insets.top + Math.max(insets.bottom, 16);
  const availableStage = Math.max(200, height - safeVertical - 60 - 72);
  const artSize = Math.max(150, Math.min(width - 44, availableStage - 128, 340));
  const filmstripMaxWidth = Math.max(160, width - inset.page * 2);
  const filmstripContentWidth = filmstripIds.length * 48 + Math.max(0, filmstripIds.length - 1) * 8 + 16;
  const filmstripWidth = Math.min(filmstripMaxWidth, filmstripContentWidth);

  const estimatedTargetRect = useMemo<SourceRect>(
    () => ({
      x: (width - artSize) / 2,
      y: insets.top + 60 + Math.max(0, (availableStage - artSize - 108) / 2),
      width: artSize,
      height: artSize,
    }),
    [artSize, availableStage, insets.top, width],
  );
  const targetRectRef = useRef<SourceRect>(estimatedTargetRect);
  const openStartedRef = useRef(!hasFlip);
  const closingRef = useRef(false);

  const initialDelta = hasFlip
    ? computeFlipDelta(sourceRect, estimatedTargetRect)
    : { translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, scale: 1 };
  const fromTx = useSharedValue(initialDelta.translateX);
  const fromTy = useSharedValue(initialDelta.translateY);
  const fromScale = useSharedValue(initialDelta.scale);
  const flipProgress = useSharedValue(hasFlip ? 0 : 1);
  const backdropOpacity = useSharedValue(hasFlip ? 0 : 1);
  const chromeProgress = useSharedValue(hasFlip ? 0 : 1);

  const startFlipOpen = useCallback(
    (targetRect: SourceRect) => {
      if (openStartedRef.current || !hasFlip || !sourceRect) return;
      openStartedRef.current = true;
      targetRectRef.current = targetRect;
      const delta = computeFlipDelta(sourceRect, targetRect);
      fromTx.value = delta.translateX;
      fromTy.value = delta.translateY;
      fromScale.value = delta.scale;
      const expandCfg = timing.expand ?? { duration: duration.expand };
      const baseCfg = timing.base ?? { duration: duration.base };
      flipProgress.value = withTiming(1, expandCfg);
      backdropOpacity.value = withTiming(1, baseCfg);
      chromeProgress.value = withDelay(65, withTiming(1, baseCfg));
    },
    [backdropOpacity, chromeProgress, flipProgress, fromScale, fromTx, fromTy, hasFlip, sourceRect],
  );

  useEffect(() => {
    if (!hasFlip || openStartedRef.current) return;
    const fallbackTimer = setTimeout(() => {
      startFlipOpen(targetRectRef.current);
    }, 32);
    return () => clearTimeout(fallbackTimer);
  }, [hasFlip, startFlipOpen]);

  const handleArtLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y, width: w, height: h } = e.nativeEvent.layout;
      if (w <= 0 || h <= 0) return;
      const rect: SourceRect = {
        x: (width - w) / 2,
        y: insets.top + 60 + y,
        width: w,
        height: h,
      };
      targetRectRef.current = rect;
      if (!openStartedRef.current) startFlipOpen(rect);
    },
    [insets.top, startFlipOpen, width],
  );

  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (!hasFlip) {
      onClose();
      return;
    }
    const collapseCfg = timing.collapse ?? { duration: duration.collapse };
    const exitChromeCfg = curves?.exit ? { duration: 110, easing: curves.exit } : { duration: 110 };
    const animateBack = (closeRect: SourceRect | null) => {
      tiltX.value = 0;
      tiltY.value = 0;
      if (isValidSourceRect(closeRect)) {
        const delta = computeFlipDelta(closeRect, targetRectRef.current);
        fromTx.value = delta.translateX;
        fromTy.value = delta.translateY;
        fromScale.value = delta.scale;
      } else {
        fromTx.value = 0;
        fromTy.value = 18;
        fromScale.value = 0.9;
      }
      chromeProgress.value = withTiming(0, exitChromeCfg);
      backdropOpacity.value = withTiming(0, collapseCfg);
      flipProgress.value = withTiming(0, collapseCfg, (finished) => {
        if (finished) scheduleOnRN(onClose);
      });
    };

    if (resolveSourceRect) {
      resolveSourceRect(id, animateBack);
    } else {
      animateBack(id === initialId ? (sourceRect ?? null) : null);
    }
  }, [
    backdropOpacity,
    chromeProgress,
    flipProgress,
    fromScale,
    fromTx,
    fromTy,
    hasFlip,
    id,
    initialId,
    onClose,
    resolveSourceRect,
    sourceRect,
    tiltX,
    tiltY,
  ]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleClose();
      return true;
    });
    return () => sub.remove();
  }, [handleClose]);

  const backdrop = printBackdropFor(id, def ?? undefined);
  const backdropAnimRef = useRef({ from: backdrop, to: backdrop, startedAt: 0 });
  const backdropFrom = useSharedValue(backdrop);
  const backdropTo = useSharedValue(backdrop);
  const backdropProgress = useSharedValue(1);

  useEffect(() => {
    const cur = backdropAnimRef.current;
    if (cur.to === backdrop) return;
    if (reduced) {
      backdropAnimRef.current = { from: backdrop, to: backdrop, startedAt: 0 };
      backdropFrom.value = backdrop;
      backdropTo.value = backdrop;
      backdropProgress.value = 1;
      return;
    }
    const now = monotonicNow();
    const elapsed = cur.startedAt > 0 ? Math.min(1, Math.max(0, (now - cur.startedAt) / duration.slow)) : 1;
    const startColor = elapsed >= 1 ? cur.to : mixHexColor(cur.from, cur.to, elapsed);
    backdropAnimRef.current = { from: startColor, to: backdrop, startedAt: now };
    backdropFrom.value = startColor;
    backdropTo.value = backdrop;
    backdropProgress.value = 0;
    backdropProgress.value = withTiming(1, timing.slow);
  }, [backdrop, backdropFrom, backdropProgress, backdropTo, reduced]);

  const backdropStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(backdropProgress.value, [0, 1], [backdropFrom.value, backdropTo.value]),
    opacity: backdropOpacity.value,
  }));

  useEffect(() => {
    const itemPitch = 56; // 48 thumb + 8 gap
    const targetX = Math.max(0, currentIdx * itemPitch - (filmstripMaxWidth - itemPitch) / 2);
    filmstripRef.current?.scrollTo?.({ x: targetX, animated: !reduced });
  }, [currentIdx, filmstripMaxWidth, reduced]);

  const artworkStyle = useAnimatedStyle(() => {
    const inv = 1 - flipProgress.value;
    const scale = fromScale.value + (1 - fromScale.value) * flipProgress.value;
    return {
      transform: [
        { translateX: fromTx.value * inv },
        { translateY: fromTy.value * inv },
        { scale },
        { perspective: 700 },
        { rotateX: `${tiltX.value}deg` },
        { rotateY: `${tiltY.value}deg` },
      ],
    };
  });

  const chromeStyle = useAnimatedStyle(() => ({
    opacity: chromeProgress.value,
    transform: [{ translateY: (1 - chromeProgress.value) * 10 }],
  }));

  const selectPrint = (nextId: string) => {
    if (nextId === id) return;
    if (!useNewBadges.getState().ids.includes(nextId)) feedback.select();
    setId(nextId);
  };

  const stepPrint = (delta: number) => {
    const nextIdx = currentIdx + delta;
    if (nextIdx < 0 || nextIdx >= filmstripIds.length) return;
    const nextId = filmstripIds[nextIdx];
    if (nextId) selectPrint(nextId);
  };

  const pan = usePanGesture({
    onUpdate: (e) => {
      'worklet';
      if (reduced || !unlocked) return;
      const half = artSize / 2;
      tiltY.value = Math.max(-MAX_TILT, Math.min(MAX_TILT, (e.translationX / half) * MAX_TILT));
      tiltX.value = Math.max(-MAX_TILT, Math.min(MAX_TILT, (-e.translationY / half) * MAX_TILT));
    },
    onDeactivate: (e) => {
      'worklet';
      tiltX.value = withSpring(0, springs.bouncy);
      tiltY.value = withSpring(0, springs.bouncy);
      const fastSwipe = Math.abs(e.velocityX) > 480 && Math.abs(e.translationX) > 28;
      const farSwipe = Math.abs(e.translationX) > width * 0.25;
      if ((fastSwipe || farSwipe) && Math.abs(e.translationX) > Math.abs(e.translationY) * 1.4) {
        scheduleOnRN(stepPrint, e.translationX < 0 ? 1 : -1);
        return;
      }
      const dismissDown =
        (e.translationY > 110 || e.velocityY > 950) && Math.abs(e.translationY) > Math.abs(e.translationX) * 1.5;
      if (dismissDown) {
        scheduleOnRN(handleClose);
      }
    },
  });

  if (!def || !info) return null;

  return (
    <View style={[styles.viewerRoot, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, backdropStyle]} />

      {/* 顶部玻璃圆钮 */}
      <Animated.View style={[styles.viewerTop, chromeStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('detail.closeA11y')}
          onPress={handleClose}
          hitSlop={6}
        >
          <GlassSurface variant="darkCircle" borderRadius={22} isInteractive style={styles.circleBtn}>
            <JournalIcon name="down" size={22} color="#FFF2D5" />
          </GlassSurface>
        </Pressable>
        <AppText variant="callout" color="#FFF2D5" style={styles.topLabel}>
          {t('gallery.title')}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('detail.infoA11y')}
          onPress={() =>
            overlay.toast(
              unlocked
                ? t('detail.earnedToast', { name: info.name, detail: info.earnedLine ?? t('gallery.filterOwned') })
                : def.hidden
                  ? t('detail.hiddenRevealHint')
                  : info.condition,
            )
          }
          hitSlop={6}
        >
          <GlassSurface variant="darkCircle" borderRadius={22} isInteractive style={styles.circleBtn}>
            <JournalIcon name="more" size={20} color="#FFF2D5" />
          </GlassSurface>
        </Pressable>
      </Animated.View>

      {/* 主画与说明 */}
      <View style={styles.stageWrap}>
        <View onLayout={handleArtLayout}>
          <GestureDetector gesture={pan}>
            <Animated.View style={artworkStyle}>
              <PrintArtwork def={def} unlocked={unlocked} size={artSize} />
            </Animated.View>
          </GestureDetector>
        </View>

        <Animated.View style={[styles.metaBox, chromeStyle]}>
          <AppText variant="title1" color="#FFF2D5" align="center">
            {info.name}
          </AppText>
          <AppText variant="callout" color="rgba(255, 242, 213, 0.82)" align="center">
            {unlocked && info.earnedLine ? `${info.earnedLine}  ·  ${info.condition}` : info.condition}
          </AppText>
          {!unlocked && info.remaining ? (
            <AppText variant="caption" color="rgba(255, 242, 213, 0.68)" align="center">
              {info.remaining}
            </AppText>
          ) : null}
          {!unlocked && info.ratio !== null ? (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(info.ratio * 100)}%` }]} />
            </View>
          ) : null}
        </Animated.View>
      </View>

      {/* 底部玻璃底片条 */}
      <Animated.View style={[styles.filmstripAnchor, chromeStyle]}>
        <GlassSurface
          variant="darkPill"
          borderRadius={30}
          style={[styles.filmstripGlass, { width: filmstripWidth, maxWidth: filmstripMaxWidth }]}
        >
          <ScrollView
            ref={filmstripRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filmstripScroll}
            contentContainerStyle={styles.filmstripRow}
          >
            {filmstripIds.map((itemId, idx) => {
              const itemDef = ACHIEVEMENTS.find((a) => a.id === itemId);
              if (!itemDef) return null;
              const has = owned.has(itemId);
              const selected = idx === currentIdx;
              const custom = ALBUM_PRINTS[itemId];
              return (
                <Pressable
                  key={itemId}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={badgeDisplayName(itemDef, has)}
                  onPress={() => selectPrint(itemId)}
                  style={[styles.thumbWrap, selected && styles.thumbSelected]}
                >
                  {itemDef.hidden && !has ? (
                    <View style={[styles.thumbCircle, { backgroundColor: '#2B3E43' }]}>
                      <PoppyMark size={16} color="#D96127" />
                    </View>
                  ) : custom ? (
                    <Image
                      source={custom.source}
                      style={[styles.thumbCircle, !has && styles.lockedImg]}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                  ) : (
                    <View style={[styles.thumbCircle, { backgroundColor: has ? '#F5ECD9' : '#3C4749' }]}>
                      <Badge id={itemId} size={34} mode="static" locked={!has} rays={false} />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </GlassSurface>
      </Animated.View>
    </View>
  );
}

/** 打开全屏纪念画浏览器（支持从来源画格 FLIP 连续展开与收回） */
export function openBadgeDetail(id: string, collectionIds?: readonly string[], options?: OpenBadgeDetailOptions): void {
  const batchKey = `viewer:${viewerBatchSeq++}`;
  const selfAnimated = isValidSourceRect(options?.sourceRect);
  overlay.openModal(
    (close) => (
      <PrintViewerModal
        initialId={id}
        collectionIds={collectionIds}
        batchKey={batchKey}
        sourceRect={options?.sourceRect}
        resolveSourceRect={options?.resolveSourceRect}
        onClose={close}
      />
    ),
    { selfAnimated },
  );
}

const styles = StyleSheet.create({
  viewerRoot: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
  },
  viewerTop: {
    height: 60,
    paddingHorizontal: inset.page,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
    zIndex: 10,
    elevation: 10,
  },
  circleBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topLabel: {
    fontWeight: '600',
  },
  stageWrap: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: inset.page,
    gap: space.lg,
  },
  printCard: {
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 14px 36px rgba(0, 0, 0, 0.32)',
  },
  fullImg: {
    width: '100%',
    height: '100%',
  },
  lockedImg: {
    opacity: 0.7,
  },
  lockedOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(30, 38, 40, 0.2)',
  },
  envelopeSeal: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255, 242, 213, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaBox: {
    alignItems: 'center',
    gap: 8,
    maxWidth: 320,
  },
  progressTrack: {
    width: 180,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 242, 213, 0.22)',
    overflow: 'hidden',
    marginTop: 4,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#F6CF87',
  },
  filmstripAnchor: {
    flexShrink: 0,
    alignItems: 'center',
    paddingHorizontal: inset.page,
    paddingBottom: 6,
    zIndex: 10,
    elevation: 10,
  },
  filmstripGlass: {
    height: 60,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  filmstripScroll: {
    flexGrow: 0,
    height: 60,
  },
  filmstripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 8,
    height: 60,
  },
  thumbWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    padding: 2,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbSelected: {
    borderColor: '#FFF2D5',
  },
  thumbCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
