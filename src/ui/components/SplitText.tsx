/**
 * 逐字入场标题（y-motion split-title，仅用于一次性欢迎页主标题）：
 * - 按字符拆分，克制缓出上浮（apple 物理手感，无果冻回弹）；
 * - 读屏将整句作为单一标题朗读，不拆字打扰辅助功能；
 * - 减弱动态时直接呈现普通整句 AppText。
 */
import { memo, useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { curves, useMotionReduced } from '@/ui/motion';
import { duration } from '@/ui/tokens';

import { AppText, type AppTextProps } from './AppText';

export interface SplitTextProps {
  text: string;
  variant?: AppTextProps['variant'];
  tone?: AppTextProps['tone'];
  color?: AppTextProps['color'];
  align?: AppTextProps['align'];
  delayMs?: number;
  charStaggerMs?: number;
  distance?: number;
  accessibilityRole?: 'header' | 'text';
  style?: StyleProp<ViewStyle>;
}

export function splitCharacters(text: string): string[] {
  return Array.from(text);
}

const SplitChar = memo(function SplitChar({
  char,
  index,
  delayMs,
  charStaggerMs,
  distance,
  variant,
  tone,
  color,
}: {
  char: string;
  index: number;
  delayMs: number;
  charStaggerMs: number;
  distance: number;
  variant: AppTextProps['variant'];
  tone?: AppTextProps['tone'];
  color?: AppTextProps['color'];
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    const config = curves?.expand
      ? { duration: duration.expand, easing: curves.expand }
      : { duration: duration.expand };
    progress.value = withDelay(delayMs + index * charStaggerMs, withTiming(1, config));
  }, [charStaggerMs, delayMs, index, progress]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * distance }],
  }));

  return (
    <View style={styles.charMask} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Animated.View style={animated}>
        <AppText variant={variant} tone={tone} color={color}>
          {char}
        </AppText>
      </Animated.View>
    </View>
  );
});

export function SplitText({
  text,
  variant = 'title1',
  tone,
  color,
  align = 'center',
  delayMs = 140,
  charStaggerMs = 42,
  distance = 14,
  accessibilityRole = 'header',
  style,
}: SplitTextProps) {
  const reduced = useMotionReduced();
  const chars = useMemo(() => splitCharacters(text), [text]);

  if (reduced) {
    return (
      <AppText variant={variant} tone={tone} color={color} align={align} accessibilityRole={accessibilityRole}>
        {text}
      </AppText>
    );
  }

  const justifyContent = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';

  return (
    <View
      accessible
      accessibilityRole={accessibilityRole}
      accessibilityLabel={text}
      style={[styles.row, { justifyContent }, style]}
    >
      {chars.map((char, index) => (
        <SplitChar
          key={`${index}-${char}`}
          char={char}
          index={index}
          delayMs={delayMs}
          charStaggerMs={charStaggerMs}
          distance={distance}
          variant={variant}
          tone={tone}
          color={color}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
  },
  charMask: {
    overflow: 'hidden',
    paddingVertical: 2,
  },
});
