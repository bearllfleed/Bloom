/**
 * 弹性下划线标签栏：
 * - 通过双弹簧（前沿快弹簧 + 后沿慢弹簧）驱动下划线两端，实现「先延伸、再收拢」的有机拉长动效；
 * - 支持 compact（左对齐紧凑，用于回顾/成就图鉴）与 equal（等宽均分，用于全部项目）两种排版；
 * - 遵守系统减弱动态设置（降级为平滑位移，无弹性拉伸）。
 */
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { haptics } from '@/platform/haptics';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

import { fontFamily } from '@/ui/tokens';
import { PencilLine } from '@/ui/windowJournal/PencilLine';

import { AppText } from './AppText';
import { useFormFontStyle } from './formFont';

export interface UnderlineTabOption<T extends string> {
  value: T;
  label: string;
}

export interface TabLayout {
  x: number;
  width: number;
}

export interface IndicatorSpan {
  start: number;
  end: number;
}

export function resolveIndicatorSpan(tab: TabLayout, layout: 'compact' | 'equal'): IndicatorSpan {
  if (layout === 'compact') {
    return { start: tab.x, end: tab.x + tab.width };
  }
  const insetX = Math.min(10, Math.max(0, (tab.width - 36) / 4));
  return {
    start: tab.x + insetX,
    end: Math.max(tab.x + insetX, tab.x + tab.width - insetX),
  };
}

export function indicatorMoveDirection(current: IndicatorSpan, next: IndicatorSpan): 'right' | 'left' | 'none' {
  const currentCenter = (current.start + current.end) / 2;
  const nextCenter = (next.start + next.end) / 2;
  if (Math.abs(nextCenter - currentCenter) < 0.5) return 'none';
  return nextCenter > currentCenter ? 'right' : 'left';
}

export interface UnderlineTabsProps<T extends string> {
  options: readonly UnderlineTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layout?: 'compact' | 'equal';
  /** 组件内部是否触发选中触感；调用方已通过 feedback.select 处理时保持 false */
  haptic?: boolean;
  pencil?: boolean;
  disabled?: boolean;
  /** 需要面板确认的选项关闭预选，等外部 value 更新后再移动下划线。 */
  optimistic?: boolean;
  /** 是否将 onChange 放入 React transition，避免重列表切换阻塞首帧动效 */
  deferChange?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function UnderlineTabs<T extends string>({
  options,
  value,
  onChange,
  layout = 'compact',
  haptic = false,
  pencil = false,
  disabled = false,
  optimistic = true,
  deferChange = false,
  style,
}: UnderlineTabsProps<T>) {
  const { colors } = useTheme();
  const formFont = useFormFontStyle();
  const reduced = useMotionReduced();
  const [visualValue, setVisualValue] = useState<T>(value);
  const requestedValue = useRef(value);
  const [measured, setMeasured] = useState(false);

  const layoutsRef = useRef<Partial<Record<T, TabLayout>>>({});
  const currentSpanRef = useRef<IndicatorSpan | null>(null);
  const activeValueRef = useRef<T>(value);

  const startX = useSharedValue(0);
  const endX = useSharedValue(0);

  useEffect(() => {
    requestedValue.current = value;
    setVisualValue(value);
  }, [value]);

  const moveIndicator = useCallback(
    (nextValue: T, animate: boolean) => {
      const tabLayout = layoutsRef.current[nextValue];
      if (!tabLayout) return;

      const nextSpan = resolveIndicatorSpan(tabLayout, layout);
      const prevSpan = currentSpanRef.current;
      const prevValue = activeValueRef.current;

      if (!prevSpan) {
        currentSpanRef.current = nextSpan;
        activeValueRef.current = nextValue;
        startX.value = nextSpan.start;
        endX.value = nextSpan.end;
        setMeasured(true);
        return;
      }

      const sameSpan = Math.abs(prevSpan.start - nextSpan.start) < 0.5 && Math.abs(prevSpan.end - nextSpan.end) < 0.5;
      if (prevValue === nextValue && sameSpan) return;

      currentSpanRef.current = nextSpan;
      activeValueRef.current = nextValue;

      if (!animate || prevValue === nextValue) {
        if (reduced || !animate) {
          startX.value = nextSpan.start;
          endX.value = nextSpan.end;
        } else {
          startX.value = withTiming(nextSpan.start, timing.fast);
          endX.value = withTiming(nextSpan.end, timing.fast);
        }
        return;
      }

      if (reduced) {
        startX.value = withTiming(nextSpan.start, timing.reduced);
        endX.value = withTiming(nextSpan.end, timing.reduced);
        return;
      }

      const direction = indicatorMoveDirection(prevSpan, nextSpan);
      if (direction === 'right') {
        endX.value = withSpring(nextSpan.end, springs.elasticLead);
        startX.value = withSpring(nextSpan.start, springs.elasticTrail);
      } else if (direction === 'left') {
        startX.value = withSpring(nextSpan.start, springs.elasticLead);
        endX.value = withSpring(nextSpan.end, springs.elasticTrail);
      } else {
        startX.value = withSpring(nextSpan.start, springs.elasticLead);
        endX.value = withSpring(nextSpan.end, springs.elasticLead);
      }
    },
    [endX, layout, reduced, startX],
  );

  useEffect(() => {
    moveIndicator(visualValue, true);
  }, [moveIndicator, visualValue]);

  const handleTabLayout = useCallback(
    (optionValue: T, event: LayoutChangeEvent) => {
      const { x, width } = event.nativeEvent.layout;
      layoutsRef.current[optionValue] = { x, width };
      if (optionValue === visualValue) {
        moveIndicator(optionValue, currentSpanRef.current !== null);
      }
    },
    [moveIndicator, visualValue],
  );

  const indicatorStyle = useAnimatedStyle(() => {
    const left = Math.min(startX.value, endX.value);
    const width = Math.max(0, Math.abs(endX.value - startX.value));
    return {
      transform: [{ translateX: left }],
      width,
    };
  });

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.root,
        layout === 'compact' && styles.compactRoot,
        { borderBottomColor: pencil ? 'transparent' : colors.hairline },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.value === visualValue;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onLayout={(event) => handleTabLayout(option.value, event)}
            onPress={() => {
              if (option.value === requestedValue.current) return;
              if (haptic) haptics.selection();
              if (optimistic) {
                requestedValue.current = option.value;
                setVisualValue(option.value);
                moveIndicator(option.value, true);
              }
              if (deferChange) {
                startTransition(() => {
                  onChange(option.value);
                });
              } else {
                onChange(option.value);
              }
            }}
            style={layout === 'equal' ? styles.equalTab : styles.compactTab}
          >
            <AppText
              variant="callout"
              color={selected ? colors.primary : disabled ? colors.textMuted : colors.textSecondary}
              style={[selected && styles.activeLabel, pencil && styles.bookLabel, pencil && formFont]}
              numberOfLines={1}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
      {measured ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.indicator, pencil ? styles.pencil : { backgroundColor: colors.primary }, indicatorStyle]}
        >
          {pencil ? (
            <View style={{ width: '64%' }}>
              <PencilLine color={colors.primary} />
            </View>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    position: 'relative',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compactRoot: {
    gap: 24,
  },
  compactTab: {
    minHeight: 42,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 6,
  },
  equalTab: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 4,
  },
  activeLabel: {
    fontWeight: '700',
  },
  bookLabel: { fontFamily: fontFamily.form, fontSize: 17, lineHeight: 24, fontWeight: '400' },
  pencil: { height: 8, paddingHorizontal: 0, alignItems: 'center' },
  indicator: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 3,
    borderRadius: 1.5,
  },
});
