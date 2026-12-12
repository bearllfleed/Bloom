/**
 * 五种现代微立体渐变心情图标（去粗黑描边、去僵硬粉腮红）：
 * 超开心（暖阳琥珀）、开心（珊瑚暖杏）、平静（鼠尾草薄荷）、有点累（雾蓝晴空）、低落（暮色薰衣草）。
 * - 静态/小尺寸路径零 Reanimated hook，保证列表滚动流畅；
 * - 大尺寸且 idle=true 时在页面前台轻柔漂浮。
 */
import { memo, useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import type { MoodFace } from '@/domain/mood';
import { useIdleMotion } from '@/ui/motion/idle';

interface MoodPalette {
  light: string;
  mid: string;
  deep: string;
  ink: string;
  cheek: string;
  glow: string;
}

const MOOD_PALETTES: Record<MoodFace, MoodPalette> = {
  ecstatic: {
    light: '#FFF0A8',
    mid: '#F9C94E',
    deep: '#E59724',
    ink: '#5E3806',
    cheek: '#F27D3D',
    glow: '#FFFFFF',
  },
  happy: {
    light: '#FFD0C2',
    mid: '#F59684',
    deep: '#DC675D',
    ink: '#5E2421',
    cheek: '#E2564E',
    glow: '#FFF4F0',
  },
  calm: {
    light: '#B9F0DF',
    mid: '#68C7AD',
    deep: '#36937B',
    ink: '#174A3D',
    cheek: '#3E9D85',
    glow: '#EDFCF7',
  },
  tired: {
    light: '#CBE4FA',
    mid: '#7EB2E3',
    deep: '#4D80B8',
    ink: '#1E3C60',
    cheek: '#598BC4',
    glow: '#F2F8FF',
  },
  sad: {
    light: '#DFD5F7',
    mid: '#A693D8',
    deep: '#735EA8',
    ink: '#36275B',
    cheek: '#7C68B5',
    glow: '#F7F4FF',
  },
};

function SparkStar({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  const a = r * 0.28;
  const d = `M${cx} ${cy - r}Q${cx + a} ${cy - a} ${cx + r} ${cy}Q${cx + a} ${cy + a} ${cx} ${cy + r}Q${cx - a} ${cy + a} ${cx - r} ${cy}Q${cx - a} ${cy - a} ${cx} ${cy - r}Z`;
  return <Path d={d} fill={fill} />;
}

const FaceArt = memo(function FaceArt({ face }: { face: MoodFace }) {
  const p = MOOD_PALETTES[face];
  const bodyId = `mf-body-${face}`;
  const rimId = `mf-rim-${face}`;
  const tearId = `mf-tear-${face}`;

  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs>
        <RadialGradient id={bodyId} cx="36%" cy="28%" r="72%" fx="34%" fy="24%">
          <Stop offset="0%" stopColor={p.light} />
          <Stop offset="55%" stopColor={p.mid} />
          <Stop offset="100%" stopColor={p.deep} />
        </RadialGradient>
        <LinearGradient id={rimId} x1="50%" y1="0%" x2="50%" y2="100%">
          <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.55" />
          <Stop offset="45%" stopColor="#FFFFFF" stopOpacity="0" />
          <Stop offset="100%" stopColor={p.ink} stopOpacity="0.14" />
        </LinearGradient>
        <LinearGradient id={tearId} x1="30%" y1="0%" x2="70%" y2="100%">
          <Stop offset="0%" stopColor="#E6F6FF" />
          <Stop offset="100%" stopColor="#65B8F5" />
        </LinearGradient>
      </Defs>

      {/* 底部柔影 */}
      <Ellipse cx={50} cy={91} rx={27} ry={5} fill={p.deep} opacity={0.18} />

      {/* 立体渐变主体球 */}
      <Circle cx={50} cy={50} r={42} fill={`url(#${bodyId})`} />
      {/* 细腻内边缘光影 */}
      <Circle cx={50} cy={50} r={41} fill="none" stroke={`url(#${rimId})`} strokeWidth={2} />
      {/* 顶部柔和镜面高光 */}
      <Ellipse cx={39} cy={24} rx={16} ry={8} fill={p.glow} opacity={0.42} transform="rotate(-18 39 24)" />

      {/* 柔和颊晕（同色系微透，不再使用突兀粉块） */}
      {face === 'ecstatic' || face === 'happy' ? (
        <G opacity={0.28}>
          <Ellipse cx={27} cy={61} rx={8} ry={4.6} fill={p.cheek} />
          <Ellipse cx={73} cy={61} rx={8} ry={4.6} fill={p.cheek} />
        </G>
      ) : null}

      {/* 五官与专属情绪细节 */}
      {face === 'ecstatic' ? (
        <G>
          {/* 闪耀弯月笑眼 + 四角星高光 */}
          <Path d="M27 51 Q 35 40 43 51" fill="none" stroke={p.ink} strokeWidth={4.2} strokeLinecap="round" />
          <Path d="M57 51 Q 65 40 73 51" fill="none" stroke={p.ink} strokeWidth={4.2} strokeLinecap="round" />
          <SparkStar cx={22} cy={32} r={6.5} fill="#FFFFFF" />
          <SparkStar cx={80} cy={35} r={4.8} fill="#FFFFFF" />
          {/* 饱满元气笑口 + 舌尖暖色点缀 */}
          <Path d="M36 62 Q 50 80 64 62 Q 50 66 36 62 Z" fill={p.ink} />
          <Ellipse cx={50} cy={71} rx={7} ry={3.8} fill="#F27D3D" opacity={0.85} />
        </G>
      ) : face === 'happy' ? (
        <G>
          <Circle cx={35} cy={49} r={4.6} fill={p.ink} />
          <Circle cx={33.6} cy={47.3} r={1.6} fill="#FFFFFF" />
          <Circle cx={65} cy={49} r={4.6} fill={p.ink} />
          <Circle cx={63.6} cy={47.3} r={1.6} fill="#FFFFFF" />
          <Path d="M38 62 Q 50 73 62 62" fill="none" stroke={p.ink} strokeWidth={4} strokeLinecap="round" />
        </G>
      ) : face === 'calm' ? (
        <G>
          <Path d="M28 50 Q 35 56 42 50" fill="none" stroke={p.ink} strokeWidth={3.8} strokeLinecap="round" />
          <Path d="M58 50 Q 65 56 72 50" fill="none" stroke={p.ink} strokeWidth={3.8} strokeLinecap="round" />
          <Path d="M42 64 Q 50 69 58 64" fill="none" stroke={p.ink} strokeWidth={3.6} strokeLinecap="round" />
        </G>
      ) : face === 'tired' ? (
        <G>
          {/* 困倦半垂眼 */}
          <Path d="M27 49 L 42 52" fill="none" stroke={p.ink} strokeWidth={3.8} strokeLinecap="round" />
          <Path d="M73 49 L 58 52" fill="none" stroke={p.ink} strokeWidth={3.8} strokeLinecap="round" />
          <Ellipse cx={35} cy={55.5} rx={3.4} ry={2.4} fill={p.ink} opacity={0.75} />
          <Ellipse cx={65} cy={55.5} rx={3.4} ry={2.4} fill={p.ink} opacity={0.75} />
          {/* 轻叹波浪嘴 */}
          <Path d="M42 68 Q 46 64.5 50 68 T 58 68" fill="none" stroke={p.ink} strokeWidth={3.4} strokeLinecap="round" />
          {/* 晶莹渐变小汗滴 */}
          <Path d="M78 24 C 83 32 85 37 78 40 C 71 37 73 32 78 24 Z" fill={`url(#${tearId})`} />
          <Circle cx={76.5} cy={34} r={1.4} fill="#FFFFFF" opacity={0.85} />
        </G>
      ) : (
        <G>
          {/* 微蹙眉眼 */}
          <Path
            d="M27 46 Q 34 42 41 44"
            fill="none"
            stroke={p.ink}
            strokeWidth={3}
            strokeLinecap="round"
            opacity={0.75}
          />
          <Path
            d="M73 46 Q 66 42 59 44"
            fill="none"
            stroke={p.ink}
            strokeWidth={3}
            strokeLinecap="round"
            opacity={0.75}
          />
          <Circle cx={35} cy={54} r={4.2} fill={p.ink} />
          <Circle cx={33.8} cy={52.5} r={1.4} fill="#FFFFFF" />
          <Circle cx={65} cy={54} r={4.2} fill={p.ink} />
          <Circle cx={63.8} cy={52.5} r={1.4} fill="#FFFFFF" />
          {/* 微垂嘴角 */}
          <Path d="M41 71 Q 50 64 59 71" fill="none" stroke={p.ink} strokeWidth={3.6} strokeLinecap="round" />
          {/* 晶莹泪珠 */}
          <Path d="M29 61 C 32.5 67 33 71.5 29 73.5 C 25 71.5 25.5 67 29 61 Z" fill={`url(#${tearId})`} />
          <Circle cx={28} cy={69} r={1.2} fill="#FFFFFF" opacity={0.9} />
        </G>
      )}
    </Svg>
  );
});

export interface MoodFaceIconProps {
  face: MoodFace;
  size?: number;
  /** 待机轻晃；只在大尺寸（≥ 32）且页面前台时播放 */
  idle?: boolean;
}

function AnimatedMoodFace({ face, size }: { face: MoodFace; size: number }) {
  const canIdle = useIdleMotion();
  const wobble = useSharedValue(0);
  useEffect(() => {
    if (!canIdle) {
      wobble.value = 0;
      return;
    }
    wobble.value = withRepeat(
      withSequence(withTiming(1, { duration: 1900 }), withTiming(-1, { duration: 1900 })),
      -1,
      true,
    );
  }, [canIdle, wobble]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: wobble.value * 1.4 }, { rotate: `${wobble.value * 1.8}deg` }],
  }));
  return (
    <Animated.View
      style={[{ width: size, height: size }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <FaceArt face={face} />
    </Animated.View>
  );
}

/** 单个表情：小尺寸或静态态走纯 View，零 Reanimated hook */
export const MoodFaceIcon = memo(function MoodFaceIcon({ face, size = 52, idle = false }: MoodFaceIconProps) {
  if (!idle || size < 32) {
    return (
      <View
        style={{ width: size, height: size }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <FaceArt face={face} />
      </View>
    );
  }
  return <AnimatedMoodFace face={face} size={size} />;
});
