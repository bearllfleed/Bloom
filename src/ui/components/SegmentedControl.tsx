/**
 * 分段控件：
 * - underline=true：复用双弹簧弹性下划线 UnderlineTabs，用于页面级视图切换；
 * - 默认胶囊分段：暖米凹槽（colors.sunken，去浅绿）+ 暖纸浮块（colors.card），
 *   双弹簧（前沿快弹簧 + 后沿慢弹簧）有机滑动；支持 surface="focus" 适配专注夜窗。
 */
import { startTransition, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { haptics } from '@/platform/haptics';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

import { AppText } from './AppText';
import { UnderlineTabs } from './UnderlineTabs';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export type SegmentedControlSurface = 'default' | 'focus';

export interface SegmentedControlProps<T extends string> {
  underline?: boolean;
  surface?: SegmentedControlSurface;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

const HEIGHT = 40;
const PAD = 3;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  underline = false,
  surface = 'default',
}: SegmentedControlProps<T>) {
  if (underline) {
    return <UnderlineTabs options={options} value={value} onChange={onChange} layout="equal" haptic deferChange />;
  }

  return <CapsuleSegmentedControl options={options} value={value} onChange={onChange} surface={surface} />;
}

function CapsuleSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  surface = 'default',
}: Omit<SegmentedControlProps<T>, 'underline'>) {
  const { colors, scheme, surfaces } = useTheme();
  const reduced = useMotionReduced();
  const [width, setWidth] = useState(0);
  const [visualValue, setVisualValue] = useState<T>(value);
  const requestedValue = useRef(value);
  const lastIndexRef = useRef<number | null>(null);
  const lastWidthRef = useRef(0);

  useEffect(() => {
    requestedValue.current = value;
    setVisualValue(value);
  }, [value]);

  const index = Math.max(
    0,
    options.findIndex((o) => o.value === visualValue),
  );
  const segment = width > 0 ? (width - PAD * 2) / Math.max(1, options.length) : 0;
  const startX = useSharedValue(0);
  const endX = useSharedValue(0);

  const animateThumbTo = (nextIndex: number, prevIndex: number | null, segWidth: number, animate: boolean) => {
    const nextStart = nextIndex * segWidth;
    const nextEnd = nextStart + segWidth;
    cancelAnimation(startX);
    cancelAnimation(endX);

    if (!animate || prevIndex === null || prevIndex === nextIndex) {
      startX.value = nextStart;
      endX.value = nextEnd;
      return;
    }

    if (reduced) {
      startX.value = withTiming(nextStart, timing.reduced);
      endX.value = withTiming(nextEnd, timing.reduced);
      return;
    }

    if (nextIndex > prevIndex) {
      endX.value = withSpring(nextEnd, springs.elasticLead);
      startX.value = withSpring(nextStart, springs.elasticTrail);
    } else {
      startX.value = withSpring(nextStart, springs.elasticLead);
      endX.value = withSpring(nextEnd, springs.elasticTrail);
    }
  };

  useEffect(() => {
    if (segment <= 0) return;
    const widthChanged = Math.abs(lastWidthRef.current - segment) > 0.5;
    const prevIndex = lastIndexRef.current;
    lastWidthRef.current = segment;
    lastIndexRef.current = index;

    if (prevIndex === null || widthChanged) {
      animateThumbTo(index, null, segment, false);
      return;
    }
    if (prevIndex === index) return;
    animateThumbTo(index, prevIndex, segment, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, reduced, segment]);

  const thumb = useAnimatedStyle(() => {
    const left = Math.min(startX.value, endX.value);
    const thumbWidth = Math.max(0, Math.abs(endX.value - startX.value));
    return {
      transform: [{ translateX: left }],
      width: thumbWidth,
    };
  });

  const isFocus = surface === 'focus';
  const trackBg = isFocus ? 'rgba(255, 242, 213, 0.08)' : colors.sunken;
  const thumbBg = isFocus ? 'rgba(246, 207, 135, 0.22)' : scheme === 'dark' ? '#49494D' : colors.card;
  const thumbBorder = isFocus
    ? 'rgba(246, 207, 135, 0.26)'
    : scheme === 'dark'
      ? 'rgba(233, 231, 227, 0.12)'
      : 'rgba(66, 51, 28, 0.06)';
  const activeColor = isFocus ? colors.focusGold : colors.primary;
  const idleColor = isFocus ? colors.focusSecondary : colors.textSecondary;

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.root, { backgroundColor: trackBg }]}
    >
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              backgroundColor: thumbBg,
              borderColor: thumbBorder,
              boxShadow: isFocus ? undefined : surfaces.pressed,
            },
            thumb,
          ]}
        />
      ) : null}
      {options.map((option, optionIndex) => {
        const selected = option.value === visualValue;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={styles.item}
            onPress={() => {
              if (option.value === requestedValue.current) return;
              haptics.selection();
              const prevIdx = lastIndexRef.current ?? index;
              requestedValue.current = option.value;
              setVisualValue(option.value);
              if (segment > 0) {
                lastIndexRef.current = optionIndex;
                animateThumbTo(optionIndex, prevIdx, segment, true);
              }
              startTransition(() => {
                onChange(option.value);
              });
            }}
          >
            <AppText
              variant="callout"
              color={selected ? activeColor : idleColor}
              style={selected && styles.selectedLabel}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { height: HEIGHT, borderRadius: 12, flexDirection: 'row', padding: PAD },
  thumb: {
    position: 'absolute',
    top: PAD,
    left: PAD,
    height: HEIGHT - PAD * 2,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  selectedLabel: { fontWeight: '600' },
});
