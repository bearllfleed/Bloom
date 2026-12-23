/**
 * 通栏手绘窗景（今日窗台 / 搭子窗座 / 夜读台灯）：
 * - 支持触摸宠物微弹跳 + 飘落橙花瓣反馈；
 * - 支持全勤时在窗台开出一朵橙花（撤销随状态回退）。
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

import { WINDOW_SCENES, sceneCoverThemeOf, type WindowSceneKind } from './assets';
import { SpotIllustration } from './SpotIllustration';
import { PoppyMark } from './PoppyMark';

export interface WindowSceneProps {
  kind: WindowSceneKind;
  /** 限制最大高度（小屏适配用） */
  maxHeight?: number;
  /** 固定高度覆盖 */
  height?: number;
  /** 通顶融合留白高度（状态栏 + 顶栏）：用画面顶部取色向上延展并柔和羽化，不遮挡画中角色 */
  topBleed?: number;
  /** 今日全勤时在窗台多开一朵花 */
  perfectBloom?: boolean;
  /** 外部触发飘落花瓣（如收到花/送出花） */
  petalTrigger?: number;
  clapTrigger?: number;
  /** 外部触发碰爪/欢迎微动 */
  welcomeTrigger?: number;
  /** 是否允许摸宠物 */
  interactive?: boolean;
  accessibilityLabel?: string;
  onPressPet?: () => void;
  children?: ReactNode;
}

export function WindowScene({
  kind,
  maxHeight,
  height: fixedHeight,
  topBleed = 0,
  perfectBloom = false,
  petalTrigger = 0,
  clapTrigger = 0,
  welcomeTrigger = 0,
  interactive = true,
  accessibilityLabel,
  onPressPet,
  children,
}: WindowSceneProps) {
  const { width, height: screenHeight } = useWindowDimensions();
  const { scheme } = useTheme();
  const reduced = useMotionReduced();
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const featherGradId = `ws-top-${rawId}`;
  const coverTone = sceneCoverThemeOf(kind, scheme);
  const [clapping, setClapping] = useState(false);
  useEffect(() => {
    if (!clapTrigger) return;
    setClapping(true);
    const timer = setTimeout(() => setClapping(false), 850);
    return () => clearTimeout(timer);
  }, [clapTrigger]);
  const [petalKey, setPetalKey] = useState(0);

  const computedHeight =
    fixedHeight ?? Math.round(Math.min(width / 2, screenHeight * 0.24, maxHeight ?? Number.POSITIVE_INFINITY));

  const petalProgress = useSharedValue(0);

  const playPetal = () => {
    if (reduced) return;
    setPetalKey((k) => k + 1);
    petalProgress.value = 0;
    petalProgress.value = withTiming(1, { duration: 920, easing: Easing.out(Easing.quad) });
  };

  useEffect(() => {
    if (petalTrigger > 0) playPetal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petalTrigger]);

  useEffect(() => {
    if (welcomeTrigger > 0) playPetal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [welcomeTrigger]);

  const petalStyle = useAnimatedStyle(() => ({
    opacity: petalProgress.value === 0 ? 0 : Math.min(1, petalProgress.value * 4) * (1 - petalProgress.value),
    transform: [
      { translateY: -54 * petalProgress.value },
      { translateX: Math.sin(petalProgress.value * Math.PI * 2) * 8 },
      { rotate: `${22 * petalProgress.value}deg` },
      { scale: 0.75 + 0.3 * Math.sin(petalProgress.value * Math.PI) },
    ],
  }));

  const handlePress = () => {
    if (!interactive) return;
    if (!reduced) {
      playPetal();
    }
    onPressPet?.();
  };

  const sceneBody = (
    <View style={[styles.wrap, { height: computedHeight, backgroundColor: coverTone.topTint }]}>
      <Animated.View key={kind} entering={reduced ? undefined : FadeIn.duration(180)} style={StyleSheet.absoluteFill}>
        <Image source={WINDOW_SCENES[kind]} style={styles.image} resizeMode="cover" accessibilityIgnoresInvertColors />
      </Animated.View>

      {/* 深色模式下给窗景加一层克制的暮色暗纱，不反相原画 */}
      {scheme === 'dark' && kind !== 'focus' ? <View pointerEvents="none" style={styles.darkVeil} /> : null}

      {/* 通顶模式在画幅极上沿加柔和羽化，消除顶栏取色区与画布的横线接缝 */}
      {topBleed > 0 ? (
        <View pointerEvents="none" style={styles.topFeather}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
            <Defs>
              <LinearGradient id={featherGradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={coverTone.topTint} stopOpacity="1" />
                <Stop offset="48%" stopColor={coverTone.topTint} stopOpacity="0.45" />
                <Stop offset="100%" stopColor={coverTone.topTint} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill={`url(#${featherGradId})`} />
          </Svg>
        </View>
      ) : null}

      {children}
      {clapping ? (
        <Animated.View
          key={'clap' + clapTrigger}
          entering={reduced ? undefined : FadeIn.duration(100)}
          exiting={reduced ? undefined : FadeOut.duration(140)}
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 12,
            left: '42%',
            backgroundColor: '#FFFAF0',
            borderRadius: 36,
            padding: 6,
          }}
        >
          <SpotIllustration spot="clap" size={54} />
        </Animated.View>
      ) : null}

      {/* 今日全勤窗台新开一朵花 */}
      {perfectBloom && kind === 'today' ? (
        <Animated.View
          entering={reduced ? undefined : FadeIn.duration(360)}
          exiting={reduced ? undefined : FadeOut.duration(220)}
          pointerEvents="none"
          style={styles.perfectFlower}
        >
          <PoppyMark size={26} rotation={-10} />
        </Animated.View>
      ) : null}

      {/* 摸猫/送花飘落的一朵小花 */}
      {!reduced && petalKey > 0 ? (
        <Animated.View pointerEvents="none" style={[styles.petal, petalStyle]}>
          <PoppyMark size={28} />
        </Animated.View>
      ) : null}
    </View>
  );

  const content =
    topBleed > 0 ? (
      <View style={[styles.bleedShell, { backgroundColor: coverTone.topTint }]}>
        {/* 向上延展 260pt，下拉越界回弹时不露纸白缝 */}
        <View pointerEvents="none" style={[styles.overscrollFill, { backgroundColor: coverTone.topTint }]} />
        <View style={{ height: topBleed, backgroundColor: coverTone.topTint }} />
        {sceneBody}
      </View>
    ) : (
      sceneBody
    );

  if (!interactive || !onPressPet) return content;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={handlePress}
      style={styles.pressable}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: { width: '100%' },
  bleedShell: {
    width: '100%',
    position: 'relative',
  },
  overscrollFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -260,
    height: 262,
  },
  wrap: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#F3E7CC',
  },
  topFeather: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '24%',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  darkVeil: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(28, 28, 30, 0.28)',
  },
  perfectFlower: {
    position: 'absolute',
    right: '8%',
    bottom: 14,
  },
  petal: {
    position: 'absolute',
    left: '56%',
    top: '44%',
  },
});
