/**
 * 液态玻璃分段选项卡：
 * - iOS 26+ 且未开启「减少透明度」时：直接使用 @expo/ui/swift-ui 原生 Picker(.segmented)，
 *   即苹果系统级 UISegmentedControl 液态玻璃（真实光学折射放大透镜、原生拖动与触感、零 JS 帧开销）；
 * - iOS < 26 且未开启「减少透明度」时：降级为原生 BlurView 磨砂胶囊 + 弹性浮块；
 * - Android 或开启「减少透明度」时：降级为高对比度实底槽 + 弹性浮块。
 */
import { BlurView } from 'expo-blur';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { isNativeLiquidGlassReady, useReduceTransparency } from '@/ui/windowJournal/GlassSurface';

import { isAndroidBackdropReady } from './AndroidBackdropSurface';
import { NativeSegmentedControl } from './NativeSegmentedControl';

export interface LiquidGlassTabOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export type LiquidGlassTabsTone = 'sage' | 'emphasis';
export type LiquidGlassTabsSurface = 'default' | 'focus';

export interface LiquidGlassTabsProps<T extends string> {
  options: readonly LiquidGlassTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  /** 禁用整个控件（如编辑项目时锁定记录方式） */
  disabled?: boolean;
  /** 降级胶囊总高度（默认 44） */
  height?: number;
  /** 降级轨道内边距（默认 4） */
  padding?: number;
  /** 降级模式选中文字语义色：sage（表单/目标）或 emphasis（偏好设置） */
  tone?: LiquidGlassTabsTone;
  /** 适配默认页面或专注夜窗深色面板 */
  surface?: LiquidGlassTabsSurface;
  /** 降级模式项的无障碍角色：表单用 'tab'，偏好设置用 'radio' */
  itemRole?: 'tab' | 'radio';
  /** 等待外部确认弹窗后再移动滑块时传 false */
  optimistic?: boolean;
  /** 将 onChange 放入 React transition，避免主题切换等重渲染阻塞首帧动画 */
  deferChange?: boolean;
}

export function LiquidGlassTabs<T extends string>(props: LiquidGlassTabsProps<T>) {
  const reduceTransparency = useReduceTransparency();
  const useNativeGlass = !reduceTransparency && (isNativeLiquidGlassReady() || isAndroidBackdropReady());

  if (useNativeGlass) {
    return (
      <NativeSegmentedControl
        options={props.options}
        value={props.value}
        onChange={props.onChange}
        disabled={props.disabled}
        tone={props.tone}
        surface={props.surface}
        optimistic={props.optimistic}
        deferChange={props.deferChange}
        controlHeight={props.height}
      />
    );
  }

  return <FallbackCapsuleTabs {...props} reduceTransparency={reduceTransparency} />;
}

function FallbackCapsuleTabs<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  height = 44,
  padding = 4,
  tone = 'sage',
  surface = 'default',
  itemRole = 'tab',
  optimistic = true,
  deferChange = false,
  reduceTransparency,
}: LiquidGlassTabsProps<T> & { reduceTransparency: boolean }) {
  const { colors, scheme, surfaces } = useTheme();
  const isFocus = surface === 'focus';
  const isDark = isFocus || scheme === 'dark';
  const reduced = useMotionReduced();
  const useBlurFallback = !reduceTransparency && Platform?.OS === 'ios';

  const [width, setWidth] = useState(0);
  const [visual, setVisual] = useState<T>(value);
  const [hoveredIdx, setHoveredIdx] = useState(-1);

  const requestedValueRef = useRef(value);
  const lastIndexRef = useRef<number | null>(null);
  const lastSegRef = useRef(0);

  useEffect(() => {
    requestedValueRef.current = value;
    setVisual(value);
  }, [value]);

  const controlledIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const visualIndex = Math.max(
    0,
    options.findIndex((o) => o.value === visual),
  );
  const innerWidth = Math.max(0, width - padding * 2);
  const count = Math.max(1, options.length);
  const seg = innerWidth > 0 ? innerWidth / count : 0;

  const startX = useSharedValue(0);
  const endX = useSharedValue(0);
  const innerWidthSV = useSharedValue(0);
  const countSV = useSharedValue(count);
  const activeIdxSV = useSharedValue(visualIndex);
  const hoverIdxSV = useSharedValue(-1);
  const disabledMask = useMemo(() => options.map((o) => Boolean(o.disabled)), [options]);

  useEffect(() => {
    innerWidthSV.value = innerWidth;
    countSV.value = count;
    activeIdxSV.value = visualIndex;
  }, [activeIdxSV, count, countSV, innerWidth, innerWidthSV, visualIndex]);

  const animateThumbTo = useCallback(
    (nextIdx: number, prevIdx: number | null, segW: number, animate: boolean) => {
      const nextStart = nextIdx * segW;
      const nextEnd = nextStart + segW;
      cancelAnimation(startX);
      cancelAnimation(endX);

      if (!animate || prevIdx === null || prevIdx === nextIdx) {
        startX.value = nextStart;
        endX.value = nextEnd;
        return;
      }

      if (reduced) {
        startX.value = withTiming(nextStart, timing.reduced);
        endX.value = withTiming(nextEnd, timing.reduced);
        return;
      }

      if (nextIdx > prevIdx) {
        endX.value = withSpring(nextEnd, springs.elasticLead);
        startX.value = withSpring(nextStart, springs.elasticTrail);
      } else {
        startX.value = withSpring(nextStart, springs.elasticLead);
        endX.value = withSpring(nextEnd, springs.elasticTrail);
      }
    },
    [endX, reduced, startX],
  );

  useEffect(() => {
    if (seg <= 0) return;
    const widthChanged = Math.abs(lastSegRef.current - seg) > 0.5;
    const prevIdx = lastIndexRef.current;
    lastSegRef.current = seg;
    lastIndexRef.current = visualIndex;

    if (prevIdx === null || widthChanged) {
      animateThumbTo(visualIndex, null, seg, false);
      return;
    }
    if (prevIdx === visualIndex) return;
    animateThumbTo(visualIndex, prevIdx, seg, true);
  }, [animateThumbTo, seg, visualIndex]);

  const emitChange = useCallback(
    (next: T) => {
      if (deferChange) {
        startTransition(() => {
          onChange(next);
        });
      } else {
        onChange(next);
      }
    },
    [deferChange, onChange],
  );

  const commitSelection = useCallback(
    (nextIdx: number, fromDrag: boolean) => {
      setHoveredIdx(-1);
      if (disabled) return;
      const option = options[nextIdx];
      if (!option || option.disabled) {
        if (fromDrag && seg > 0) {
          cancelAnimation(startX);
          cancelAnimation(endX);
          const snapStart = visualIndex * seg;
          const snapEnd = snapStart + seg;
          if (reduced) {
            startX.value = withTiming(snapStart, timing.reduced);
            endX.value = withTiming(snapEnd, timing.reduced);
          } else {
            startX.value = withSpring(snapStart, springs.bouncy);
            endX.value = withSpring(snapEnd, springs.bouncy);
          }
        }
        return;
      }

      const currentRefValue = optimistic ? requestedValueRef.current : value;
      if (option.value === currentRefValue) {
        if (fromDrag && seg > 0) {
          cancelAnimation(startX);
          cancelAnimation(endX);
          const snapStart = visualIndex * seg;
          const snapEnd = snapStart + seg;
          if (reduced) {
            startX.value = withTiming(snapStart, timing.reduced);
            endX.value = withTiming(snapEnd, timing.reduced);
          } else {
            startX.value = withSpring(snapStart, springs.bouncy);
            endX.value = withSpring(snapEnd, springs.bouncy);
          }
        }
        return;
      }

      haptics.selection();
      if (optimistic) {
        const prevIdx = lastIndexRef.current ?? visualIndex;
        requestedValueRef.current = option.value;
        setVisual(option.value);
        if (seg > 0) {
          lastIndexRef.current = nextIdx;
          if (fromDrag) {
            cancelAnimation(startX);
            cancelAnimation(endX);
            const snapStart = nextIdx * seg;
            const snapEnd = snapStart + seg;
            if (reduced) {
              startX.value = withTiming(snapStart, timing.reduced);
              endX.value = withTiming(snapEnd, timing.reduced);
            } else {
              startX.value = withSpring(snapStart, springs.elasticLead);
              endX.value = withSpring(snapEnd, springs.elasticLead);
            }
          } else {
            animateThumbTo(nextIdx, prevIdx, seg, true);
          }
        }
      } else if (fromDrag && seg > 0) {
        cancelAnimation(startX);
        cancelAnimation(endX);
        const homeStart = controlledIndex * seg;
        const homeEnd = homeStart + seg;
        if (reduced) {
          startX.value = withTiming(homeStart, timing.reduced);
          endX.value = withTiming(homeEnd, timing.reduced);
        } else {
          startX.value = withSpring(homeStart, springs.bouncy);
          endX.value = withSpring(homeEnd, springs.bouncy);
        }
      }

      emitChange(option.value);
    },
    [
      animateThumbTo,
      controlledIndex,
      disabled,
      emitChange,
      endX,
      optimistic,
      options,
      reduced,
      seg,
      startX,
      value,
      visualIndex,
    ],
  );

  const handleHoverSync = useCallback((idx: number) => {
    setHoveredIdx(idx);
  }, []);

  const pan = usePanGesture({
    enabled: !disabled && options.length > 1,
    activeOffsetX: [-6, 6],
    failOffsetY: [-14, 14],
    onActivate: (event) => {
      'worklet';
      const w = innerWidthSV.value;
      const c = countSV.value;
      if (w <= 0 || c <= 1) return;
      const slotW = w / c;
      const localX = Math.max(0, Math.min(w - slotW, event.x - padding - slotW / 2));
      const idx = Math.max(0, Math.min(c - 1, Math.floor((event.x - padding) / slotW)));
      hoverIdxSV.value = idx;
      cancelAnimation(startX);
      cancelAnimation(endX);
      startX.value = localX;
      endX.value = localX + slotW;
      scheduleOnRN(handleHoverSync, idx);
    },
    onUpdate: (event) => {
      'worklet';
      const w = innerWidthSV.value;
      const c = countSV.value;
      if (w <= 0 || c <= 1) return;
      const slotW = w / c;
      const localX = Math.max(0, Math.min(w - slotW, event.x - padding - slotW / 2));
      const idx = Math.max(0, Math.min(c - 1, Math.floor(Math.max(0, Math.min(w - 1, event.x - padding)) / slotW)));
      if (idx !== hoverIdxSV.value) {
        hoverIdxSV.value = idx;
        scheduleOnRN(handleHoverSync, idx);
      }
      cancelAnimation(startX);
      cancelAnimation(endX);
      startX.value = localX;
      endX.value = localX + slotW;
    },
    onDeactivate: (event) => {
      'worklet';
      const w = innerWidthSV.value;
      const c = countSV.value;
      const finalIdx = hoverIdxSV.value;
      hoverIdxSV.value = -1;
      if (w <= 0 || c <= 1) return;
      if (event.canceled || finalIdx < 0 || finalIdx >= c) {
        const slotW = w / c;
        const homeStart = activeIdxSV.value * slotW;
        cancelAnimation(startX);
        cancelAnimation(endX);
        if (reduced) {
          startX.value = withTiming(homeStart, timing.reduced);
          endX.value = withTiming(homeStart + slotW, timing.reduced);
        } else {
          startX.value = withSpring(homeStart, springs.bouncy);
          endX.value = withSpring(homeStart + slotW, springs.bouncy);
        }
        scheduleOnRN(handleHoverSync, -1);
        return;
      }
      scheduleOnRN(commitSelection, finalIdx, true);
    },
  });

  const thumbMotionStyle = useAnimatedStyle(() => {
    const left = Math.min(startX.value, endX.value);
    const thumbWidth = Math.max(0, Math.abs(endX.value - startX.value));
    return {
      transform: [{ translateX: left }],
      width: thumbWidth,
    };
  });

  const outerRadius = height / 2;
  const thumbHeight = Math.max(0, height - padding * 2);
  const innerRadius = thumbHeight / 2;

  const activeColor = isFocus ? colors.focusGold : tone === 'emphasis' ? colors.emphasis : colors.primary;
  const idleColor = isFocus ? colors.focusSecondary : colors.textSecondary;

  const fallbackTrackBg = isFocus
    ? 'rgba(255, 242, 213, 0.08)'
    : useBlurFallback
      ? isDark
        ? 'rgba(40, 40, 43, 0.55)'
        : 'rgba(239, 231, 215, 0.55)'
      : colors.sunken;
  const fallbackThumbBg = isFocus
    ? 'rgba(246, 207, 135, 0.22)'
    : useBlurFallback
      ? isDark
        ? 'rgba(255, 255, 255, 0.15)'
        : 'rgba(255, 252, 245, 0.86)'
      : isDark
        ? '#49494D'
        : colors.card;
  const fallbackBorder = isFocus
    ? 'rgba(246, 207, 135, 0.26)'
    : isDark
      ? 'rgba(233, 231, 227, 0.14)'
      : 'rgba(66, 51, 28, 0.08)';

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const nextWidth = e.nativeEvent.layout.width;
    setWidth((prev) => (Math.abs(prev - nextWidth) > 0.5 ? nextWidth : prev));
  }, []);

  const highlightedIdx = hoveredIdx >= 0 && !disabledMask[hoveredIdx] ? hoveredIdx : visualIndex;

  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityRole="tablist"
        onLayout={handleLayout}
        style={[styles.root, { height, borderRadius: outerRadius, opacity: disabled ? 0.52 : 1 }]}
      >
        <View
          pointerEvents="none"
          style={[
            styles.fallbackTrack,
            {
              borderRadius: outerRadius,
              backgroundColor: fallbackTrackBg,
              borderColor: fallbackBorder,
            },
          ]}
        >
          {useBlurFallback ? (
            <BlurView
              intensity={48}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          ) : null}
          {seg > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.thumbWrap,
                styles.fallbackThumb,
                {
                  top: padding,
                  left: padding,
                  height: thumbHeight,
                  borderRadius: innerRadius,
                  backgroundColor: fallbackThumbBg,
                  borderColor: fallbackBorder,
                  boxShadow: surfaces?.pressed,
                },
                thumbMotionStyle,
              ]}
            />
          ) : null}
        </View>

        <View style={[styles.itemsRow, { paddingHorizontal: padding }]}>
          {options.map((option, optIdx) => {
            const selected = optimistic ? option.value === visual : option.value === value;
            const visuallyActive = optIdx === highlightedIdx;
            const itemDisabled = disabled || Boolean(option.disabled);
            return (
              <Pressable
                key={option.value}
                accessibilityRole={itemRole}
                accessibilityState={{ selected, disabled: itemDisabled }}
                disabled={itemDisabled}
                onPress={() => commitSelection(optIdx, false)}
                style={[styles.item, itemDisabled && !selected && styles.itemDisabled]}
              >
                <AppText
                  variant="callout"
                  numberOfLines={1}
                  color={visuallyActive ? activeColor : idleColor}
                  style={visuallyActive ? styles.labelActive : undefined}
                >
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'relative',
    justifyContent: 'center',
  },
  fallbackTrack: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbWrap: {
    position: 'absolute',
  },
  fallbackThumb: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  itemsRow: {
    flex: 1,
    flexDirection: 'row',
    zIndex: 2,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemDisabled: {
    opacity: 0.45,
  },
  labelActive: {
    fontWeight: '600',
  },
});
