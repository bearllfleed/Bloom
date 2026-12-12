/**
 * 分段控件：弱底胶囊，选中滑块为纯白圆角块。
 */
import { startTransition, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { haptics } from '@/platform/haptics';
import { timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

import { AppText } from './AppText';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

const HEIGHT = 36;
const PAD = 3;

export function SegmentedControl<T extends string>({ options, value, onChange }: SegmentedControlProps<T>) {
  const { colors, scheme, surfaces } = useTheme();
  const reduced = useMotionReduced();
  const [width, setWidth] = useState(0);
  const [visualValue, setVisualValue] = useState<T>(value);
  const lastTargetRef = useRef<number | null>(null);

  useEffect(() => {
    setVisualValue(value);
  }, [value]);

  const index = Math.max(
    0,
    options.findIndex((o) => o.value === visualValue),
  );
  const segment = width > 0 ? (width - PAD * 2) / options.length : 0;
  const translateX = useSharedValue(0);

  useEffect(() => {
    if (segment <= 0) return;
    const target = index * segment;
    if (lastTargetRef.current === null) {
      lastTargetRef.current = target;
      translateX.value = target;
      return;
    }
    if (lastTargetRef.current === target) return;
    lastTargetRef.current = target;
    cancelAnimation(translateX);
    translateX.value = reduced ? target : withTiming(target, timing.segment);
  }, [index, reduced, segment, translateX]);

  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.root, { backgroundColor: colors.weak }]}
    >
      {width > 0 ? (
        <Animated.View
          style={[
            styles.thumb,
            {
              width: segment,
              backgroundColor: scheme === 'dark' ? colors.accentSoft : colors.card,
              backgroundImage: scheme === 'dark' ? surfaces.highlight : surfaces.glass,
              boxShadow: surfaces.pressed,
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
              if (option.value === value && option.value === visualValue) return;
              haptics.selection();
              setVisualValue(option.value);
              if (segment > 0) {
                const target = optionIndex * segment;
                lastTargetRef.current = target;
                cancelAnimation(translateX);
                translateX.value = reduced ? target : withTiming(target, timing.segment);
              }
              startTransition(() => {
                onChange(option.value);
              });
            }}
          >
            <AppText variant="callout" tone={selected ? 'link' : 'secondary'} style={selected && styles.selectedLabel}>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { height: HEIGHT, borderRadius: HEIGHT / 2, flexDirection: 'row', padding: PAD },
  thumb: {
    position: 'absolute',
    top: PAD,
    left: PAD,
    height: HEIGHT - PAD * 2,
    borderRadius: (HEIGHT - PAD * 2) / 2,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  selectedLabel: { fontWeight: '600' },
});
