/**
 * 分段控件：弱底胶囊，选中滑块为纯白圆角块。
 * 点击时立刻在 UI 线程启动弹簧滑动，并通过 startTransition 派发 onChange，避免重型面板渲染阻塞滑块第一帧。
 */
import { startTransition, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { haptics } from '@/platform/haptics';
import { springs, useMotionReduced } from '@/ui/motion';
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
  const { colors } = useTheme();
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
    translateX.value = reduced ? target : withSpring(target, springs.gentle);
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
        <Animated.View style={[styles.thumb, { width: segment, backgroundColor: colors.card }, thumb]} />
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
                translateX.value = reduced ? target : withSpring(target, springs.gentle);
              }
              startTransition(() => {
                onChange(option.value);
              });
            }}
          >
            <AppText
              variant="callout"
              tone={selected ? 'primary' : 'secondary'}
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
  root: { height: HEIGHT, borderRadius: HEIGHT / 2, flexDirection: 'row', padding: PAD },
  thumb: {
    position: 'absolute',
    top: PAD,
    left: PAD,
    height: HEIGHT - PAD * 2,
    borderRadius: (HEIGHT - PAD * 2) / 2,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  selectedLabel: { fontWeight: '600' },
});
