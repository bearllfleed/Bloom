/**
 * 今日打卡圆环按钮：
 * - 待打卡：干净的圆环按钮；多次打卡时外圈分段，每打一次亮一段；
 * - 完成：圆心由项目色/主题色平滑充盈，对勾描边弹出，周围 8 颗极简几何微光粒子轻散；
 * - 撤销：平滑回退；不可打卡时点击轻摇提示。
 */
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { haptics } from '@/platform/haptics';
import { curves, springs, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration } from '@/ui/tokens';

const SIZE = 52;
const HIT = 56;
const C = SIZE / 2;
const RING_RADIUS = 23.5;
const MAX_SEGMENTS = 8;
const BURST_COUNT = 8;
const CHECK_LEN = 26;

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function isLightHex(hex: string): boolean {
  const h = hex.replace('#', '');
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 190;
}

export interface BloomButtonProps {
  completed: boolean;
  segments?: { done: number; total: number };
  color: string;
  deepColor: string;
  met?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onDisabledPress?: () => void;
  accessibilityLabel: string;
}

function arcPath(index: number, total: number): { d: string; length: number } {
  const gapDeg = total > 1 ? 10 : 0;
  const span = 360 / total - gapDeg;
  const start = -90 + index * (360 / total) + gapDeg / 2;
  const end = start + span;
  const toXY = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return [C + RING_RADIUS * Math.cos(rad), C + RING_RADIUS * Math.sin(rad)];
  };
  const [x1, y1] = toXY(start);
  const [x2, y2] = toXY(end);
  if (total === 1) {
    return {
      d: `M ${C} ${C - RING_RADIUS} A ${RING_RADIUS} ${RING_RADIUS} 0 1 1 ${C - 0.01} ${C - RING_RADIUS}`,
      length: 2 * Math.PI * RING_RADIUS,
    };
  }
  return {
    d: `M ${x1} ${y1} A ${RING_RADIUS} ${RING_RADIUS} 0 ${span > 180 ? 1 : 0} 1 ${x2} ${y2}`,
    length: (span / 360) * 2 * Math.PI * RING_RADIUS,
  };
}

function RingSegment({
  index,
  total,
  filled,
  color,
  track,
}: {
  index: number;
  total: number;
  filled: SharedValue<number>;
  color: string;
  track: string;
}) {
  const { d, length } = arcPath(index, total);
  const props = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - filled.value) }));
  return (
    <G>
      <Path d={d} stroke={track} strokeWidth={2.8} strokeLinecap="round" fill="none" />
      <AnimatedPath
        d={d}
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
        fill="none"
        strokeDasharray={`${length} ${length}`}
        animatedProps={props}
      />
    </G>
  );
}

function BurstSpark({ index, burst, color }: { index: number; burst: SharedValue<number>; color: string }) {
  const angle = ((index * 360) / BURST_COUNT) * (Math.PI / 180);
  const distance = 22 + (index % 2) * 8;
  const style = useAnimatedStyle(() => ({
    opacity: burst.value === 0 ? 0 : 1 - burst.value,
    transform: [
      { translateX: Math.cos(angle) * distance * burst.value },
      { translateY: Math.sin(angle) * distance * burst.value },
      { scale: 1 - 0.5 * burst.value },
    ],
  }));
  return <Animated.View pointerEvents="none" style={[styles.burst, { backgroundColor: color }, style]} />;
}

export function BloomButton({
  completed,
  segments,
  color,
  deepColor,
  met = false,
  disabled = false,
  onPress,
  onDisabledPress,
  accessibilityLabel,
}: BloomButtonProps) {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const press = useSharedValue(1);
  const fill = useSharedValue(completed ? 1 : 0);
  const burst = useSharedValue(0);
  const shake = useSharedValue(0);

  const total = segments?.total ?? 1;
  const showSegments = total > 1;
  const segmentCount = showSegments ? Math.min(total, MAX_SEGMENTS) : 0;
  const continuous = total > MAX_SEGMENTS;
  const initialDone = segments?.done ?? 0;
  const initFill = (i: number) => (continuous ? (i === 0 ? initialDone / total : 0) : i < initialDone ? 1 : 0);
  const segmentFill = [
    useSharedValue(initFill(0)),
    useSharedValue(initFill(1)),
    useSharedValue(initFill(2)),
    useSharedValue(initFill(3)),
    useSharedValue(initFill(4)),
    useSharedValue(initFill(5)),
    useSharedValue(initFill(6)),
    useSharedValue(initFill(7)),
  ];

  const prev = useRef({ completed, done: segments?.done ?? 0 });

  useEffect(() => {
    const before = prev.current;
    prev.current = { completed, done: segments?.done ?? 0 };
    const done = segments?.done ?? 0;

    if (showSegments) {
      if (continuous) {
        segmentFill[0].value = withTiming(done / total, { duration: reduced ? duration.reduced : 200 });
      } else {
        segmentFill.forEach((v, i) => {
          const target = i < Math.min(done, segmentCount) ? 1 : 0;
          if (v.value !== target)
            v.value = withTiming(target, { duration: reduced ? duration.reduced : 200, easing: curves.enter });
        });
      }
    }

    if (!before.completed && completed) {
      haptics.light();
      if (reduced) {
        fill.value = withTiming(1, { duration: duration.reduced });
        return;
      }
      fill.value = withSpring(1, springs.bouncy);
      burst.value = 0;
      burst.value = withDelay(
        80,
        withTiming(1, { duration: 300, easing: curves.enter }, () => {
          burst.value = 0;
        }),
      );
    } else if (before.completed && !completed) {
      haptics.soft();
      fill.value = withTiming(0, { duration: reduced ? duration.reduced : 180, easing: curves.exit });
    } else if (!completed && done > before.done) {
      haptics.selection();
      if (!reduced) {
        press.value = withSequence(withTiming(1.06, { duration: 90 }), withSpring(1, springs.gentle));
      }
    } else if (!completed && done < before.done) {
      haptics.soft();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completed, segments?.done, segments?.total, reduced]);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }, { scale: press.value }],
    opacity: disabled ? 0.4 : 1,
  }));

  const fillCircleProps = useAnimatedProps(() => ({
    r: 19 * fill.value,
    opacity: fill.value,
  }));

  const checkProps = useAnimatedProps(() => ({
    strokeDashoffset: CHECK_LEN * (1 - fill.value),
    opacity: fill.value > 0.05 ? 1 : 0,
  }));

  const handlePress = () => {
    if (disabled) {
      haptics.warning();
      shake.value = reduced
        ? 0
        : withSequence(
            withTiming(-4, { duration: 50 }),
            withTiming(4, { duration: 50 }),
            withTiming(-4, { duration: 50 }),
            withTiming(4, { duration: 50 }),
            withTiming(-4, { duration: 50 }),
            withTiming(0, { duration: 50 }),
          );
      onDisabledPress?.();
      return;
    }
    onPress?.();
  };

  const checkColor = isLightHex(color) ? '#1A1D1C' : '#FFFFFF';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, checked: completed }}
      hitSlop={(HIT - SIZE) / 2}
      onPress={handlePress}
      onPressIn={() => {
        press.value = withSpring(0.9, springs.press);
      }}
      onPressOut={() => {
        press.value = withSpring(1, springs.press);
      }}
      style={styles.root}
    >
      <Animated.View style={[styles.box, pressStyle]}>
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
          {/* 未完成底圈 */}
          <Circle
            cx={C}
            cy={C}
            r={19}
            fill={colors.sunken}
            stroke={showSegments ? 'transparent' : colors.hairline}
            strokeWidth={2}
          />
          {/* 淡淡的未完成对勾提示 */}
          <Path
            d="M18.5 26.5l5 5 10-10"
            fill="none"
            stroke={colors.textMuted}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.35}
          />
          {/* 多次打卡分段环 */}
          {showSegments
            ? Array.from({ length: continuous ? 1 : segmentCount }, (_, i) => (
                <RingSegment
                  key={i}
                  index={i}
                  total={continuous ? 1 : segmentCount}
                  filled={segmentFill[i]}
                  color={deepColor}
                  track={colors.hairline}
                />
              ))
            : null}
          {/* 完成填充圆 */}
          <AnimatedCircle cx={C} cy={C} fill={color} animatedProps={fillCircleProps} />
          {/* 完成对勾 */}
          <AnimatedPath
            d="M18.5 26.5l5 5 10-10"
            fill="none"
            stroke={checkColor}
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={`${CHECK_LEN} ${CHECK_LEN}`}
            animatedProps={checkProps}
          />
        </Svg>

        {met && completed ? (
          <View style={[styles.metBadge, { backgroundColor: colors.success, borderColor: colors.card }]}>
            <Svg width={10} height={10} viewBox="0 0 24 24">
              <Path
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="#FFFFFF"
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </Svg>
          </View>
        ) : null}

        <View style={styles.burstOrigin} pointerEvents="none">
          {Array.from({ length: BURST_COUNT }, (_, i) => (
            <BurstSpark key={i} index={i} burst={burst} color={i % 2 === 0 ? deepColor : color} />
          ))}
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { width: SIZE, height: SIZE },
  box: { width: SIZE, height: SIZE },
  burstOrigin: { position: 'absolute', left: C - 2.5, top: C - 2.5, width: 5, height: 5 },
  burst: { position: 'absolute', width: 5, height: 5, borderRadius: 2.5 },
  metBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
