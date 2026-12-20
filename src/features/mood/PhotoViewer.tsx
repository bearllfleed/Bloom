/**
 * 图片查看（第 3 期 3-9）：全屏墨色背景、左右滑动切换、双指缩放、双击放大、下滑关闭，
 * 顶部显示"2/5"。不引入新依赖：RN Image + Gesture Handler + Reanimated。
 * 关闭时通过 onClose 回到调用页面；调用页面自己决定显示在详情还是编辑页。
 */
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { clampPhotoIndex } from '@/domain/mood';
import { moodCopy } from '@/copy/phase3';
import { feedback } from '@/platform/feedback';
import { media } from '@/platform/media';
import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { curves, springs, timing, useMotionReduced } from '@/ui/motion';
import { computeFlipDelta, containedImageRect, isValidSourceRect, type SourceRect } from '@/ui/motion/flip';
import { sheetReleaseDuration } from '@/ui/motion/sheetRelease';
import { screenLayer } from '@/ui/tokens';
import { GlassSurface } from '@/ui/windowJournal/GlassSurface';

const INK = '#181014';
const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.2;

export interface ViewerPhoto {
  fileName: string;
  width?: number;
  height?: number;
}

export interface PhotoViewerProps {
  photos: readonly ViewerPhoto[];
  initialIndex: number;
  onClose: () => void;
  sourceRect?: SourceRect | null;
  resolveSourceRect?: (index: number, onResolved: (rect: SourceRect | null) => void) => void;
}

export function PhotoViewer({ photos, initialIndex, onClose, sourceRect, resolveSourceRect }: PhotoViewerProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  const clampedInitial = clampPhotoIndex(initialIndex, photos.length);
  const [index, setIndex] = useState(clampedInitial);
  const hasFlip = !reduced && isValidSourceRect(sourceRect);

  const initialPhoto = photos[clampedInitial];
  const initialDelta = hasFlip
    ? computeFlipDelta(sourceRect, containedImageRect(width, height, initialPhoto?.width, initialPhoto?.height))
    : { translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, scale: 1 };

  const backdropOpacity = useSharedValue(0);
  const chromeOpacity = useSharedValue(0);
  const flipProgress = useSharedValue(hasFlip ? 0 : 1);
  const fromTx = useSharedValue(initialDelta.translateX);
  const fromTy = useSharedValue(initialDelta.translateY);
  const fromScale = useSharedValue(initialDelta.scale);
  const closing = useSharedValue(false);
  const page = useSharedValue(clampedInitial);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const zoom = useSharedValue(1);
  const pinchStart = useSharedValue(1);

  useEffect(() => {
    if (reduced) {
      backdropOpacity.value = withTiming(1, timing.reduced);
      chromeOpacity.value = withTiming(1, timing.reduced);
      flipProgress.value = 1;
      return;
    }
    if (hasFlip) {
      backdropOpacity.value = withTiming(1, timing.base);
      chromeOpacity.value = withDelay(60, withTiming(1, timing.base));
      flipProgress.value = withTiming(1, timing.expand);
      return;
    }
    backdropOpacity.value = withSpring(1, springs.soft);
    chromeOpacity.value = withSpring(1, springs.soft);
    flipProgress.value = 1;
  }, [backdropOpacity, chromeOpacity, flipProgress, hasFlip, reduced]);

  const updateIndex = (next: number) => {
    const target = clampPhotoIndex(next, photos.length);
    if (target !== index) {
      feedback.select();
      setIndex(target);
    }
  };

  const settlePage = (target: number) => {
    'worklet';
    page.value = withTiming(target, timing.base);
    offsetX.value = withTiming(0, timing.base);
    offsetY.value = withTiming(0, timing.base);
  };

  const dismiss = (velocity = 0) => {
    'worklet';
    if (closing.value) return;
    closing.value = true;
    if (reduced) {
      chromeOpacity.value = withTiming(0, timing.reduced);
      backdropOpacity.value = withTiming(0, timing.reduced, (finished) => {
        if (finished) scheduleOnRN(onClose);
      });
      return;
    }
    const release = {
      duration: sheetReleaseDuration(height - offsetY.value, velocity),
      easing: curves.sheetRelease,
    };
    chromeOpacity.value = withTiming(0, release);
    backdropOpacity.value = withTiming(0, release);
    offsetY.value = withTiming(height, release, (finished) => {
      if (finished) scheduleOnRN(onClose);
    });
  };

  const closeWithFlip = () => {
    if (closing.value) return;
    closing.value = true;
    if (reduced) {
      chromeOpacity.value = withTiming(0, timing.reduced);
      backdropOpacity.value = withTiming(0, timing.reduced, (finished) => {
        if (finished) scheduleOnRN(onClose);
      });
      return;
    }
    if (!hasFlip && !resolveSourceRect) {
      const release = {
        duration: sheetReleaseDuration(height - offsetY.value, 0),
        easing: curves.sheetRelease,
      };
      chromeOpacity.value = withTiming(0, release);
      backdropOpacity.value = withTiming(0, release);
      offsetY.value = withTiming(height, release, (finished) => {
        if (finished) scheduleOnRN(onClose);
      });
      return;
    }
    const currentPhoto = photos[index];
    const targetRect = containedImageRect(width, height, currentPhoto?.width, currentPhoto?.height);
    const animateBack = (closeRect: SourceRect | null) => {
      zoom.value = 1;
      offsetX.value = 0;
      offsetY.value = 0;
      if (isValidSourceRect(closeRect)) {
        const delta = computeFlipDelta(closeRect, targetRect);
        fromTx.value = delta.translateX;
        fromTy.value = delta.translateY;
        fromScale.value = delta.scale;
      } else {
        fromTx.value = 0;
        fromTy.value = 18;
        fromScale.value = 0.92;
      }
      chromeOpacity.value = withTiming(0, { duration: 110, easing: curves.exit });
      backdropOpacity.value = withTiming(0, timing.collapse);
      flipProgress.value = withTiming(0, timing.collapse, (finished) => {
        if (finished) scheduleOnRN(onClose);
      });
    };

    if (resolveSourceRect) {
      resolveSourceRect(index, animateBack);
    } else {
      animateBack(index === clampedInitial ? (sourceRect ?? null) : null);
    }
  };

  const closeRef = useRef(closeWithFlip);
  closeRef.current = closeWithFlip;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    activeOffsetY: [-14, 14],
    onUpdate: (e) => {
      'worklet';
      if (closing.value) return;
      if (zoom.value > 1.01) {
        offsetX.value = e.translationX;
        offsetY.value = e.translationY;
        return;
      }
      // 横向为主时翻页，纵向为主时准备下滑关闭
      if (Math.abs(e.translationX) >= Math.abs(e.translationY)) {
        offsetX.value = e.translationX;
        offsetY.value = 0;
      } else {
        offsetY.value = Math.max(0, e.translationY);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      if (zoom.value > 1.01) {
        offsetX.value = withSpring(0, springs.gentle);
        offsetY.value = withSpring(0, springs.gentle);
        return;
      }
      if ((e.translationY > 120 && Math.abs(e.translationX) < 60) || e.velocityY > 1100) {
        dismiss(e.velocityY);
        return;
      }
      const current = Math.round(page.value);
      let target = current;
      if (e.translationX < -width * 0.22 || e.velocityX < -800) target = current + 1;
      else if (e.translationX > width * 0.22 || e.velocityX > 800) target = current - 1;
      target = Math.max(0, Math.min(photos.length - 1, target));
      settlePage(target);
      if (target !== current) scheduleOnRN(updateIndex, target);
    },
  });

  const pinch = usePinchGesture({
    onActivate: () => {
      'worklet';
      pinchStart.value = zoom.value;
    },
    onUpdate: (e) => {
      'worklet';
      zoom.value = Math.max(1, Math.min(MAX_ZOOM, pinchStart.value * e.scale));
    },
    onDeactivate: () => {
      'worklet';
      if (zoom.value < 1.05) zoom.value = withSpring(1, springs.gentle);
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      'worklet';
      zoom.value = withSpring(zoom.value > 1.01 ? 1 : DOUBLE_TAP_ZOOM, springs.bouncy);
      offsetX.value = withSpring(0, springs.gentle);
      offsetY.value = withSpring(0, springs.gentle);
    },
  });

  const gesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value * (1 - Math.min(0.65, offsetY.value / height)),
  }));

  const chromeStyle = useAnimatedStyle(() => ({
    opacity: chromeOpacity.value * (1 - Math.min(1, (offsetY.value / height) * 2.2)),
  }));

  const frame = useAnimatedStyle(() => ({
    opacity: hasFlip ? 1 : backdropOpacity.value * (1 - Math.min(0.6, offsetY.value / height)),
    transform: reduced
      ? []
      : [
          { translateY: zoom.value > 1.01 ? 0 : offsetY.value },
          { scale: hasFlip ? 1 : 0.98 + backdropOpacity.value * 0.02 },
        ],
  }));

  const strip = useAnimatedStyle(() => ({
    transform: [{ translateX: -page.value * width + (zoom.value > 1.01 ? 0 : offsetX.value) }],
  }));

  const activePhotoStyle = useAnimatedStyle(() => {
    const inv = 1 - flipProgress.value;
    const flipScale = fromScale.value + (1 - fromScale.value) * flipProgress.value;
    return {
      transform: [
        { translateX: fromTx.value * inv + (zoom.value > 1.01 ? offsetX.value : 0) },
        { translateY: fromTy.value * inv + (zoom.value > 1.01 ? offsetY.value : 0) },
        { scale: flipScale * zoom.value },
      ],
    };
  });

  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, styles.viewer]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
      <GestureDetector gesture={gesture}>
        <Animated.View style={[StyleSheet.absoluteFill, frame]}>
          <Animated.View style={[styles.strip, { width: width * photos.length }, strip]}>
            {photos.map((photo, i) => (
              <View
                key={`${photo.fileName}-${i}`}
                style={{ width, height, alignItems: 'center', justifyContent: 'center' }}
              >
                <Animated.View style={i === index ? activePhotoStyle : undefined}>
                  <Image
                    source={{ uri: media.uri(photo.fileName) }}
                    style={{ width, height }}
                    resizeMode="contain"
                    accessibilityLabel={moodCopy.photoAlt(i + 1)}
                  />
                </Animated.View>
              </View>
            ))}
          </Animated.View>
        </Animated.View>
      </GestureDetector>
      {photos.length > 1 ? (
        <Animated.View
          style={[styles.thumbWrap, { bottom: Math.max(insets.bottom, 12) + 8 }, chromeStyle]}
          pointerEvents="box-none"
        >
          <GlassSurface
            variant="darkPill"
            borderRadius={22}
            style={[
              styles.thumbTray,
              { width: Math.min(width - 32, photos.length * 46 + (photos.length - 1) * 8 + 16) },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.thumbScroll}
              contentContainerStyle={styles.thumbRow}
            >
              {photos.map((photo, i) => (
                <Pressable
                  key={photo.fileName}
                  accessibilityRole="button"
                  accessibilityState={{ selected: i === index }}
                  accessibilityLabel={moodCopy.photoAlt(i + 1)}
                  onPress={() => {
                    zoom.value = 1;
                    settlePage(i);
                    updateIndex(i);
                  }}
                >
                  <Image
                    source={{ uri: media.uri(photo.fileName) }}
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 12,
                      borderWidth: i === index ? 2 : 0,
                      borderColor: '#FFF2D5',
                      opacity: i === index ? 1 : 0.62,
                    }}
                  />
                </Pressable>
              ))}
            </ScrollView>
          </GlassSurface>
        </Animated.View>
      ) : null}
      <Animated.View style={[styles.top, { paddingTop: insets.top + 8 }, chromeStyle]} pointerEvents="box-none">
        <View style={styles.topSide} />
        <GlassSurface variant="darkPill" borderRadius={18} style={styles.indexPill}>
          <AppText variant="callout" color="#FFF2D5" style={styles.indexText}>
            {`${index + 1} / ${photos.length}`}
          </AppText>
        </GlassSurface>
        <View style={[styles.topSide, styles.topRight]}>
          <Pressable accessibilityRole="button" accessibilityLabel={moodCopy.close} hitSlop={8} onPress={closeWithFlip}>
            <GlassSurface variant="darkCircle" borderRadius={22} isInteractive style={styles.circleBtn}>
              <Icon name="close" size={20} color="#FFF2D5" />
            </GlassSurface>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewer: { zIndex: screenLayer.overlay },
  backdrop: { backgroundColor: INK },
  strip: { flexDirection: 'row', height: '100%' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  topSide: { width: 44 },
  topRight: { alignItems: 'flex-end' },
  indexPill: {
    height: 36,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  circleBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 10,
    alignItems: 'center',
  },
  thumbTray: {
    height: 62,
    paddingVertical: 8,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  thumbScroll: {
    flexGrow: 0,
  },
  thumbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
