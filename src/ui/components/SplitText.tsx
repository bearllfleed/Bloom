/**
 * 逐字/逐词入场标题（y-motion split-title，仅用于一次性欢迎页主标题）：
 * - 中文按字符拆分、英文按单词包裹再错峰上浮，彻底避免英文单词在行尾被拆成两半；
 * - 读屏将整句作为单一标题朗读，不拆字打扰辅助功能；
 * - 减弱动态时直接呈现普通整句 AppText。
 */
import { memo, useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { curves, useMotionReduced } from '@/ui/motion';
import { duration } from '@/ui/tokens';

import { AppText, type AppTextProps } from './AppText';
import { hasCjkText, splitCharacters, splitTextGroups } from './splitTextGroups';

export { splitCharacters, splitTextGroups };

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
  const groups = useMemo(() => splitTextGroups(text), [text]);
  const isLatin = useMemo(() => !hasCjkText(text), [text]);
  // 英文字符数通常多于中文，适度收紧单字符错峰时长，保持总入场节奏轻快
  const effectiveStagger = isLatin ? Math.min(charStaggerMs, 24) : charStaggerMs;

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
      {groups.map((group) => (
        <View key={`${group.startIndex}-${group.chars.join('')}`} style={styles.wordGroup}>
          {group.chars.map((char, offset) => (
            <SplitChar
              key={`${group.startIndex + offset}-${char}`}
              char={char}
              index={group.startIndex + offset}
              delayMs={delayMs}
              charStaggerMs={effectiveStagger}
              distance={distance}
              variant={variant}
              tone={tone}
              color={color}
            />
          ))}
        </View>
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
  wordGroup: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
  },
  charMask: {
    overflow: 'hidden',
    paddingVertical: 2,
  },
});
