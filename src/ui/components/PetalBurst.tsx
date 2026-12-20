/**
 * 花瓣粒子绽放（y-motion like-burst 窗边日记版）：
 * - 在触发按钮原位向四周轻柔散出 6–8 片橙花瓣/嫩叶色粒子，不用彩虹彩纸；
 * - 不叠在液态玻璃控件上，仅配合实底轻胶囊或暖纸画签使用；
 * - 减弱动态时不渲染粒子；不触发音效与震动（由 feedback.ts 统一调度）。
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { curves, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

export type PetalBurstTone = 'petal' | 'moss';

export interface BurstParticleSpec {
  id: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
  startDeg: number;
  spinDeg: number;
  color: string;
}

const PETAL_SWATCHES = ['#D96127', '#E87A3E', '#F6CF87', '#C95626', '#FFDE82'] as const;
const MOSS_SWATCHES = ['#405B3F', '#6E9472', '#F6CF87', '#E87A3E'] as const;

export function buildBurstParticles(count: number, radius: number, palette: readonly string[]): BurstParticleSpec[] {
  const safeCount = Math.max(6, Math.min(8, Math.round(count)));
  const safePalette = palette.length > 0 ? palette : PETAL_SWATCHES;
  const specs: BurstParticleSpec[] = [];
  for (let i = 0; i < safeCount; i++) {
    const baseAngle = (i / safeCount) * Math.PI * 2 - Math.PI / 2;
    // 轻微错落角度与半径，模拟手绘花瓣自然飘散，同时保持确定性便于测试
    const angleJitter = i % 2 === 0 ? 0.14 : -0.11;
    const angle = baseAngle + angleJitter;
    const distScale = i % 3 === 0 ? 1.04 : i % 3 === 1 ? 0.84 : 0.94;
    const dist = radius * distScale;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 5;
    const isLarge = i % 2 === 0;
    specs.push({
      id: i,
      dx,
      dy,
      width: isLarge ? 6 : 5,
      height: isLarge ? 9.5 : 7.5,
      startDeg: Math.round((angle * 180) / Math.PI) + 90,
      spinDeg: i % 2 === 0 ? 34 : -30,
      color: safePalette[i % safePalette.length]!,
    });
  }
  return specs;
}

const BurstPetal = memo(function BurstPetal({
  spec,
  progress,
}: {
  spec: BurstParticleSpec;
  progress: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const ease = 1 - (1 - p) * (1 - p) * (1 - p);
    const opacity = p <= 0 ? 0 : p < 0.16 ? p / 0.16 : p > 0.56 ? Math.max(0, 1 - (p - 0.56) / 0.44) : 1;
    const scale = p < 0.22 ? 0.35 + (p / 0.22) * 0.65 : 1 - ((p - 0.22) / 0.78) * 0.42;
    return {
      opacity,
      transform: [
        { translateX: spec.dx * ease },
        { translateY: spec.dy * ease - 6 * p },
        { rotate: `${spec.startDeg + spec.spinDeg * p}deg` },
        { scale },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.petal,
        {
          width: spec.width,
          height: spec.height,
          borderRadius: spec.width,
          backgroundColor: spec.color,
        },
        style,
      ]}
    />
  );
});

export interface PetalBurstProps {
  /** 单调递增的触发序号；为 0 时静止，大于 0 且变化时播放一次 */
  trigger: number;
  tone?: PetalBurstTone;
  /** 粒子数（6–8 片，默认 7） */
  count?: number;
  /** 绽放半径（pt，默认 32） */
  radius?: number;
  /** 延迟播放（ms），可用于画签滑入后再轻绽 */
  delayMs?: number;
  durationMs?: number;
}

export function PetalBurst({
  trigger,
  tone = 'petal',
  count = 7,
  radius = 32,
  delayMs = 0,
  durationMs = 560,
}: PetalBurstProps) {
  const reduced = useMotionReduced();
  const { colors } = useTheme();
  const [active, setActive] = useState(false);
  const progress = useSharedValue(0);
  const lastTriggerRef = useRef(0);

  const palette = useMemo(() => {
    if (tone === 'moss') {
      return [colors.primary, MOSS_SWATCHES[1], MOSS_SWATCHES[2], colors.petal];
    }
    return [colors.petal, PETAL_SWATCHES[1], PETAL_SWATCHES[2], PETAL_SWATCHES[3], PETAL_SWATCHES[4]];
  }, [colors.petal, colors.primary, tone]);

  const specs = useMemo(() => buildBurstParticles(count, radius, palette), [count, palette, radius]);

  useEffect(() => {
    if (reduced || trigger <= 0 || trigger === lastTriggerRef.current) return;
    lastTriggerRef.current = trigger;

    let startTimer: ReturnType<typeof setTimeout> | undefined;
    let endTimer: ReturnType<typeof setTimeout> | undefined;

    const launch = () => {
      setActive(true);
      progress.value = 0;
      const config = curves?.expand ? { duration: durationMs, easing: curves.expand } : { duration: durationMs };
      progress.value = withTiming(1, config);
      endTimer = setTimeout(() => setActive(false), durationMs + 50);
    };

    if (delayMs > 0) {
      startTimer = setTimeout(launch, delayMs);
    } else {
      launch();
    }

    return () => {
      if (startTimer) clearTimeout(startTimer);
      if (endTimer) clearTimeout(endTimer);
    };
  }, [delayMs, durationMs, progress, reduced, trigger]);

  if (reduced || !active) return null;

  return (
    <View pointerEvents="none" style={styles.layer}>
      {specs.map((spec) => (
        <BurstPetal key={spec.id} spec={spec} progress={progress} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    zIndex: 4,
  },
  petal: {
    position: 'absolute',
  },
});
