/**
 * 数字滚动（动效 M16）：静止态仅渲染单个 AppText（避免每位挂载 10 个 Text + SharedValue），
 * 仅在数值实际变化时临时启用按位纵向滚动，动画结束后回到单节点。
 */
import { memo, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { curves, useMotionReduced } from '@/ui/motion';
import { type, type TypeVariant } from '@/ui/tokens';

import { AppText, type TextTone } from './AppText';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export interface RollingNumberProps {
  value: number;
  variant?: Extract<TypeVariant, 'numberXL' | 'numberL' | 'numberM' | 'numberS'>;
  tone?: TextTone;
  color?: string;
  /** 数字滚动时长，默认 600ms */
  durationMs?: number;
}

function Digit({
  fromDigit,
  toDigit,
  lineHeight,
  variant,
  tone,
  color,
  durationMs,
}: { fromDigit: number; toDigit: number; lineHeight: number } & Required<
  Pick<RollingNumberProps, 'variant' | 'durationMs'>
> &
  Pick<RollingNumberProps, 'tone' | 'color'>) {
  const offset = useSharedValue(-fromDigit * lineHeight);
  useEffect(() => {
    offset.value = withTiming(-toDigit * lineHeight, { duration: durationMs, easing: curves.standard });
  }, [toDigit, durationMs, lineHeight, offset]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));
  return (
    <View style={{ height: lineHeight, overflow: 'hidden' }}>
      <Animated.View style={style}>
        {DIGITS.map((d) => (
          <AppText key={d} variant={variant} tone={tone} color={color} style={{ height: lineHeight }}>
            {d}
          </AppText>
        ))}
      </Animated.View>
    </View>
  );
}

export const RollingNumber = memo(function RollingNumber({
  value,
  variant = 'numberL',
  tone,
  color,
  durationMs = 600,
}: RollingNumberProps) {
  const reduced = useMotionReduced();
  const normalized = Math.max(0, Math.round(value));
  const prevRef = useRef(normalized);
  const [roll, setRoll] = useState<{ from: number; to: number } | null>(null);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = normalized;
    if (prev === normalized || reduced) {
      setRoll(null);
      return;
    }
    setRoll({ from: prev, to: normalized });
    const timer = setTimeout(() => setRoll(null), durationMs + 60);
    return () => clearTimeout(timer);
  }, [durationMs, normalized, reduced]);

  if (!roll) {
    return (
      <AppText variant={variant} tone={tone} color={color}>
        {normalized}
      </AppText>
    );
  }

  const lineHeight = type[variant].lineHeight;
  const toChars = String(roll.to).split('');
  const fromStr = String(roll.from).padStart(toChars.length, '0');
  const fromChars = fromStr.slice(-toChars.length).split('');

  return (
    <View style={styles.row} accessible accessibilityLabel={String(normalized)}>
      {toChars.map((c, i) => (
        <Digit
          key={`${toChars.length - i}`}
          fromDigit={Number(fromChars[i])}
          toDigit={Number(c)}
          lineHeight={lineHeight}
          variant={variant}
          tone={tone}
          color={color}
          durationMs={durationMs}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
});
