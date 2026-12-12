/**
 * 徽章组件（方案 B：高精扁平微缩场景插画 WebP + 无黑线渐变等级金属光环）：
 * - 已获得：圆形高精微缩插画 + 4 档无黑线渐变外环（暖铜 / 鼠尾草银 / 流光金 / 极光）+ 顶部玻璃内高光；
 * - 未获得 / 隐藏神秘：现代圆角六边形浅灰占位 + 柔和内高光 + 极简锁/问号（对标 iBetter 成就馆）；
 * - mode="static"：纯静态渲染路径（React.memo），零 SharedValue、零 AnimatedProps、不订阅焦点上下文；
 * - mode="idle" / "celebrate"：iBetter 风格放射光束与四角星闪烁 + 弹入动画。
 */
import { memo, useEffect } from 'react';
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

import type { BadgeTier, SeriesId } from '@/domain/achievement/catalog';
import { timing, useMotionReduced } from '@/ui/motion';
import { useIdleMotion } from '@/ui/motion/idle';
import { partMatrix } from '@/ui/motion/matrix';
import { AnimatedG } from '@/ui/motion/svg';

import { BADGE_ARTWORK } from './artwork';
import { BadgeDigits } from './BadgeDigits';
import { BadgeMotif } from './motifs';
import { BADGE_MOTION, badgeVisual, type BadgeMode } from './visual';

const VIEW = 200;
const CENTER = 100;
const RAY_REST = 0.45;
const STAR_REST = 0.8;

/** 四档等级的无黑线金属/釉面渐变环色板 */
const TIER_RING: Record<BadgeTier, readonly [string, string, string]> = {
  bud: ['#F0C5A2', '#D4956A', '#AE6D42'],
  floret: ['#BDECE0', '#6BC4A8', '#35846E'],
  bloom: ['#FFF0A6', '#F2C14E', '#C98A1C'],
  rainbow: ['#7AD0B4', '#6BA9E0', '#B38CE6'],
};

/** 12 道 iBetter 风格细长放射光束与断点 */
const RAY_ANGLES = Array.from({ length: 12 }, (_, i) => (i * Math.PI * 2) / 12);

const SPARKLE_STARS = [
  { id: 'star-a', cx: 34, cy: 48, r: 8.5, color: '#FFF0A6' },
  { id: 'star-b', cx: 166, cy: 52, r: 6.5, color: '#FFFFFF' },
  { id: 'star-c', cx: 158, cy: 158, r: 5.5, color: '#FFF0A6' },
  { id: 'star-d', cx: 44, cy: 156, r: 6, color: '#BCECE0' },
] as const;

function starPath(cx: number, cy: number, r: number) {
  const a = r * 0.24;
  return `M${cx} ${cy - r}Q${cx + a} ${cy - a} ${cx + r} ${cy}Q${cx + a} ${cy + a} ${cx} ${cy + r}Q${cx - a} ${cy + a} ${cx - r} ${cy}Q${cx - a} ${cy - a} ${cx} ${cy - r}Z`;
}

/** 柔和圆角六边形路径（用于未获得/神秘徽章） */
const LOCKED_HEX_CLEAN =
  'M92 22.5 Q100 18 108 22.5 L161 53.2 Q169 57.8 169 67 L169 133 Q169 142.2 161 146.8 L108 177.5 Q100 182 92 177.5 L39 146.8 Q31 142.2 31 133 L31 67 Q31 57.8 39 53.2 Z';

function LockedHexBadge({
  size,
  obscured,
  accessibilityLabel,
}: {
  size: number;
  obscured: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <View style={{ width: size, height: size }}>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
      >
        <Defs>
          <LinearGradient id="locked-hex-grad" x1="20%" y1="10%" x2="80%" y2="90%">
            <Stop offset="0%" stopColor="#ECEFEE" />
            <Stop offset="100%" stopColor="#DCE1DF" />
          </LinearGradient>
        </Defs>
        <Path d={LOCKED_HEX_CLEAN} fill="url(#locked-hex-grad)" />
        <Path d={LOCKED_HEX_CLEAN} fill="none" stroke="#FFFFFF" strokeWidth={2.5} opacity={0.65} />
        {obscured ? (
          <G>
            {/* 极简圆润问号 */}
            <Path
              d="M84 82 C84 68 95 62 103 62 C113 62 120 69 120 78 C120 88 108 92 103 98 C100 101 100 105 100 110"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={11}
              strokeLinecap="round"
            />
            <Circle cx={100} cy={131} r={6.5} fill="#FFFFFF" />
          </G>
        ) : (
          <G>
            {/* 极简柔和锁标 */}
            <Path
              d="M84 94 V82 C84 72 91 66 100 66 C109 66 116 72 116 82 V94"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={8.5}
              strokeLinecap="round"
            />
            <Path
              d="M78 92 H122 Q130 92 130 100 V126 Q130 134 122 134 H78 Q70 134 70 126 V100 Q70 92 78 92 Z"
              fill="#FFFFFF"
            />
            <Circle cx={100} cy={113} r={5} fill="#D5DBD8" />
          </G>
        )}
      </Svg>
    </View>
  );
}

function MedallionRays({ tier, opacity = 0.75 }: { tier: BadgeTier; opacity?: number }) {
  const [c1, c2] = TIER_RING[tier];
  return (
    <G opacity={opacity} strokeLinecap="round">
      {RAY_ANGLES.map((angle, i) => {
        const even = i % 2 === 0;
        const r1 = 83;
        const r2 = even ? 95 : 90;
        const x1 = CENTER + Math.cos(angle) * r1;
        const y1 = CENTER + Math.sin(angle) * r1;
        const x2 = CENTER + Math.cos(angle) * r2;
        const y2 = CENTER + Math.sin(angle) * r2;
        return (
          <G key={i}>
            <Path
              d={`M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`}
              stroke={even ? c1 : c2}
              strokeWidth={even ? 3.2 : 2.4}
            />
            {!even ? (
              <Circle cx={CENTER + Math.cos(angle) * 96} cy={CENTER + Math.sin(angle) * 96} r={1.8} fill={c1} />
            ) : null}
          </G>
        );
      })}
    </G>
  );
}

/** 高精微缩插画勋章：圆形 WebP + 无黑线渐变等级环 + 顶部玻璃内高光 */
function MedallionArt({
  source,
  size,
  tier,
  withRays,
  accessibilityLabel,
}: {
  source: ImageSourcePropType;
  size: number;
  tier: BadgeTier;
  withRays: boolean;
  accessibilityLabel?: string;
}) {
  const [c0, c1, c2] = TIER_RING[tier];
  // 有光束时主体略微内收，给外围放射光束留出呼吸空间
  const discRatio = withRays ? 0.74 : 0.88;
  const ringStrokeRatio = withRays ? 0.045 : 0.052;
  const discSize = Math.round(size * discRatio);
  const offset = (size - discSize) / 2;
  const rOuter = (VIEW * discRatio) / 2;
  const ringStroke = VIEW * ringStrokeRatio;
  const ringR = rOuter - ringStroke / 2;
  const gradId = `medallion-ring-${tier}`;
  const glassId = `medallion-glass-${tier}`;

  return (
    <View
      style={[styles.medallionRoot, { width: size, height: size }]}
      accessible={!!accessibilityLabel}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      <View
        style={[
          styles.imageClip,
          {
            left: offset,
            top: offset,
            width: discSize,
            height: discSize,
            borderRadius: discSize / 2,
          },
        ]}
      >
        <Image source={source} style={styles.imageFill} resizeMode="cover" fadeDuration={0} />
      </View>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      >
        <Defs>
          <LinearGradient id={gradId} x1="15%" y1="10%" x2="85%" y2="90%">
            <Stop offset="0%" stopColor={c0} />
            <Stop offset="52%" stopColor={c1} />
            <Stop offset="100%" stopColor={c2} />
          </LinearGradient>
          <LinearGradient id={glassId} x1="20%" y1="0%" x2="80%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.82" />
            <Stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.1" />
            <Stop offset="100%" stopColor="#000000" stopOpacity="0.12" />
          </LinearGradient>
        </Defs>
        {/* 柔和外投影环 */}
        <Circle cx={CENTER} cy={CENTER + 2} r={rOuter} fill="none" stroke="#1A1D1C" strokeWidth={2.4} opacity={0.08} />
        {/* 等级渐变金属/釉面外环 */}
        <Circle cx={CENTER} cy={CENTER} r={ringR} fill="none" stroke={`url(#${gradId})`} strokeWidth={ringStroke} />
        {/* 内侧玻璃微光环 */}
        <Circle
          cx={CENTER}
          cy={CENTER}
          r={ringR - ringStroke * 0.45}
          fill="none"
          stroke={`url(#${glassId})`}
          strokeWidth={2.4}
        />
      </Svg>
    </View>
  );
}

/** 12 个系列各自的微缩背景渐变色板（供尚未替换 WebP 的徽章保持与方案 B 完全一致的圆形景深质感） */
const SERIES_BG: Record<SeriesId, readonly [string, string, string]> = {
  S1: ['#A6D9CC', '#4A9684', '#275E52'],
  S2: ['#7FC8B9', '#3B8278', '#1F4F4D'],
  S3: ['#92C4E8', '#4A82B5', '#2B4E78'],
  S4: ['#F7D49A', '#DC9955', '#A56333'],
  S5: ['#A8D4C9', '#579893', '#2E5D61'],
  S6: ['#F5C4A8', '#D88376', '#9C4D52'],
  S7: ['#95AEE6', '#566DA8', '#334070'],
  S8: ['#B3A6E8', '#7563B5', '#493B7D'],
  S9: ['#8AD4BE', '#3F8E79', '#21584A'],
  S10: ['#F4C7B2', '#DA8D7B', '#9D5956'],
  S11: ['#92C2DC', '#4F82A6', '#2D5270'],
  S12: ['#C8A8E8', '#8962B8', '#52367A'],
};

/** 矢量圆形微缩场景兜底：与 WebP 勋章共用同一套无黑线渐变外环与玻璃内高光 */
function VectorMedallion({
  id,
  series,
  tier,
  motif,
  digits,
  size,
  withRays,
  accessibilityLabel,
}: {
  id: string;
  series: SeriesId;
  tier: BadgeTier;
  motif: string;
  digits?: string;
  size: number;
  withRays: boolean;
  accessibilityLabel?: string;
}) {
  const [c0, c1, c2] = TIER_RING[tier];
  const [bg0, bg1, bg2] = SERIES_BG[series];
  const discRatio = withRays ? 0.74 : 0.88;
  const ringStrokeRatio = withRays ? 0.045 : 0.052;
  const rOuter = (VIEW * discRatio) / 2;
  const ringStroke = VIEW * ringStrokeRatio;
  const ringR = rOuter - ringStroke / 2;
  const innerR = rOuter - ringStroke * 0.7;
  const clipId = `vm-clip-${id}`;
  const bgId = `vm-bg-${id}`;
  const ringId = `vm-ring-${tier}`;
  const glassId = `vm-glass-${tier}`;
  const motifScale = (discRatio * 0.82).toFixed(3);
  const slotTransform = `translate(${CENTER} ${CENTER}) scale(${motifScale}) translate(-${CENTER} -${CENTER})`;
  const softColors = { primary: '#FFFFFF', deep: bg2, soft: '#FAFBF9', ink: bg2 };

  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      <Defs>
        <ClipPath id={clipId}>
          <Circle cx={CENTER} cy={CENTER} r={innerR} />
        </ClipPath>
        <LinearGradient id={bgId} x1="25%" y1="10%" x2="75%" y2="95%">
          <Stop offset="0%" stopColor={bg0} />
          <Stop offset="55%" stopColor={bg1} />
          <Stop offset="100%" stopColor={bg2} />
        </LinearGradient>
        <LinearGradient id={ringId} x1="15%" y1="10%" x2="85%" y2="90%">
          <Stop offset="0%" stopColor={c0} />
          <Stop offset="52%" stopColor={c1} />
          <Stop offset="100%" stopColor={c2} />
        </LinearGradient>
        <LinearGradient id={glassId} x1="20%" y1="0%" x2="80%" y2="100%">
          <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.82" />
          <Stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.1" />
          <Stop offset="100%" stopColor="#000000" stopOpacity="0.12" />
        </LinearGradient>
      </Defs>
      {/* 景深渐变圆底 + 远山微剪影 + 柔光束（严格裁切在圆内） */}
      <G clipPath={`url(#${clipId})`}>
        <Circle cx={CENTER} cy={CENTER} r={innerR} fill={`url(#${bgId})`} />
        <Path
          d={`M${CENTER - innerR} ${CENTER + innerR * 0.25} Q ${CENTER - innerR * 0.3} ${CENTER - innerR * 0.12} ${CENTER + innerR * 0.1} ${CENTER + innerR * 0.22} T ${CENTER + innerR} ${CENTER + innerR * 0.18} L ${CENTER + innerR} ${CENTER + innerR} L ${CENTER - innerR} ${CENTER + innerR} Z`}
          fill={bg2}
          opacity={0.28}
        />
        <Path
          d={`M${CENTER - innerR * 0.55} ${CENTER - innerR} L ${CENTER + innerR * 0.15} ${CENTER - innerR} L ${CENTER - innerR * 0.15} ${CENTER + innerR} L ${CENTER - innerR * 0.8} ${CENTER + innerR} Z`}
          fill="#FFFFFF"
          opacity={0.12}
        />
        {/* 居中微缩图形 */}
        <G transform={slotTransform} opacity={0.95}>
          {digits ? (
            <BadgeDigits value={digits} color="#FFFFFF" />
          ) : (
            <BadgeMotif motif={motif} colors={softColors} silhouette={false} />
          )}
        </G>
      </G>
      {/* 与 WebP 勋章完全一致的无黑线等级金属环与玻璃内高光 */}
      <Circle cx={CENTER} cy={CENTER + 2} r={rOuter} fill="none" stroke="#1A1D1C" strokeWidth={2.4} opacity={0.08} />
      <Circle cx={CENTER} cy={CENTER} r={ringR} fill="none" stroke={`url(#${ringId})`} strokeWidth={ringStroke} />
      <Circle
        cx={CENTER}
        cy={CENTER}
        r={ringR - ringStroke * 0.45}
        fill="none"
        stroke={`url(#${glassId})`}
        strokeWidth={2.4}
      />
    </Svg>
  );
}

export type BadgeProps = {
  id: string;
  size?: number;
  mode?: BadgeMode;
  locked?: boolean;
  hidden?: boolean;
  rays?: boolean;
  accessibilityLabel?: string;
};

/** 纯静态路径：零 Reanimated hook，成就馆三列滚动极顺滑 */
const StaticBadge = memo(function StaticBadge({
  id,
  size = 88,
  locked = false,
  hidden,
  rays = false,
  accessibilityLabel,
}: Omit<BadgeProps, 'mode'>) {
  const visual = badgeVisual(id, 'static', { locked, hidden });

  if (visual.locked || visual.obscured) {
    return <LockedHexBadge size={size} obscured={visual.obscured} accessibilityLabel={accessibilityLabel} />;
  }

  const art = BADGE_ARTWORK[visual.id];
  if (art) {
    return (
      <View style={{ width: size, height: size }}>
        {rays ? (
          <Svg
            width={size}
            height={size}
            viewBox={`0 0 ${VIEW} ${VIEW}`}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <MedallionRays tier={visual.tier} opacity={RAY_REST} />
          </Svg>
        ) : null}
        <MedallionArt
          source={art}
          size={size}
          tier={visual.tier}
          withRays={rays}
          accessibilityLabel={accessibilityLabel}
        />
      </View>
    );
  }

  // 与 WebP 视觉统一的圆形无黑线微缩矢量兜底
  return (
    <View style={{ width: size, height: size }}>
      {rays ? (
        <Svg
          width={size}
          height={size}
          viewBox={`0 0 ${VIEW} ${VIEW}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <MedallionRays tier={visual.tier} opacity={RAY_REST} />
        </Svg>
      ) : null}
      <VectorMedallion
        id={visual.id}
        series={visual.series}
        tier={visual.tier}
        motif={visual.motif}
        digits={visual.digits}
        size={size}
        withRays={rays}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
});

function AnimatedBadge({ id, size = 88, mode = 'idle', locked = false, hidden, rays, accessibilityLabel }: BadgeProps) {
  const visual = badgeVisual(id, mode, { locked, hidden });
  const idleAllowed = useIdleMotion();
  const reduced = useMotionReduced();
  const idle = idleAllowed && !reduced;
  const celebrate = mode === 'celebrate';
  const showRays = (rays ?? true) && !visual.locked && !visual.obscured;

  const rayClock = useSharedValue(0);
  const starClock = useSharedValue(0);
  const pop = useSharedValue(celebrate ? 0 : 1);
  const reveal = useSharedValue(celebrate ? 0 : 1);

  useEffect(() => {
    if (idle && showRays) {
      rayClock.value = withRepeat(
        withTiming(1, { duration: BADGE_MOTION.rayTurnMs, easing: Easing.linear }),
        -1,
        false,
      );
      starClock.value = withRepeat(
        withTiming(1, { duration: BADGE_MOTION.starTwinkleMs, easing: Easing.linear }),
        -1,
        false,
      );
      return;
    }
    cancelAnimation(rayClock);
    cancelAnimation(starClock);
    rayClock.value = withTiming(0, timing.base);
    starClock.value = withTiming(0, timing.base);
  }, [idle, showRays, rayClock, starClock]);

  useEffect(() => {
    if (!celebrate) return;
    if (reduced) {
      reveal.value = withTiming(1, timing.reduced);
      pop.value = 1;
      return;
    }
    reveal.value = withDelay(BADGE_MOTION.celebrateDelayMs, withTiming(1, timing.base));
    pop.value = withDelay(
      BADGE_MOTION.celebrateDelayMs,
      withSequence(
        withTiming(1.14, { duration: BADGE_MOTION.celebratePopMs / 2, easing: Easing.out(Easing.quad) }),
        withTiming(0.97, { duration: BADGE_MOTION.celebratePopMs / 3, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: BADGE_MOTION.celebratePopMs / 3, easing: Easing.inOut(Easing.quad) }),
      ),
    );
  }, [celebrate, pop, reduced, reveal]);

  const rayProps = useAnimatedProps(() => ({
    matrix: partMatrix(CENTER, CENTER, { rotate: 360 * rayClock.value }),
    opacity: RAY_REST * reveal.value + (idle ? 0.35 : 0),
  }));

  const starProps = useAnimatedProps(() => {
    const twinkle = idle ? 0.4 + 0.6 * ((Math.sin(2 * Math.PI * starClock.value) + 1) / 2) : STAR_REST;
    return { opacity: twinkle * reveal.value };
  });

  const bodyStyle = useAnimatedStyle(() => ({
    opacity: reveal.value,
    transform: [{ scale: 0.85 + 0.15 * pop.value }],
  }));

  if (visual.locked || visual.obscured) {
    return <LockedHexBadge size={size} obscured={visual.obscured} accessibilityLabel={accessibilityLabel} />;
  }

  const art = BADGE_ARTWORK[visual.id];
  if (art) {
    return (
      <View style={{ width: size, height: size }}>
        {showRays ? (
          <Svg
            width={size}
            height={size}
            viewBox={`0 0 ${VIEW} ${VIEW}`}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <AnimatedG animatedProps={rayProps}>
              <MedallionRays tier={visual.tier} opacity={1} />
            </AnimatedG>
            {SPARKLE_STARS.map((star) => (
              <AnimatedG key={star.id} animatedProps={starProps}>
                <Path d={starPath(star.cx, star.cy, star.r)} fill={star.color} />
              </AnimatedG>
            ))}
          </Svg>
        ) : null}
        <Animated.View style={[{ width: size, height: size }, bodyStyle]}>
          <MedallionArt
            source={art}
            size={size}
            tier={visual.tier}
            withRays={showRays}
            accessibilityLabel={accessibilityLabel}
          />
        </Animated.View>
      </View>
    );
  }

  // 与 WebP 视觉统一的圆形无黑线微缩矢量兜底
  return (
    <View style={{ width: size, height: size }}>
      {showRays ? (
        <Svg
          width={size}
          height={size}
          viewBox={`0 0 ${VIEW} ${VIEW}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <AnimatedG animatedProps={rayProps}>
            <MedallionRays tier={visual.tier} opacity={1} />
          </AnimatedG>
          {SPARKLE_STARS.map((star) => (
            <AnimatedG key={star.id} animatedProps={starProps}>
              <Path d={starPath(star.cx, star.cy, star.r)} fill={star.color} />
            </AnimatedG>
          ))}
        </Svg>
      ) : null}
      <Animated.View style={[{ width: size, height: size }, bodyStyle]}>
        <VectorMedallion
          id={visual.id}
          series={visual.series}
          tier={visual.tier}
          motif={visual.motif}
          digits={visual.digits}
          size={size}
          withRays={showRays}
          accessibilityLabel={accessibilityLabel}
        />
      </Animated.View>
    </View>
  );
}

export function Badge(props: BadgeProps) {
  if ((props.mode ?? 'static') === 'static') {
    return (
      <StaticBadge
        id={props.id}
        size={props.size}
        locked={props.locked}
        hidden={props.hidden}
        rays={props.rays}
        accessibilityLabel={props.accessibilityLabel}
      />
    );
  }
  return <AnimatedBadge {...props} />;
}

const styles = StyleSheet.create({
  medallionRoot: { position: 'relative' },
  imageClip: { position: 'absolute', overflow: 'hidden', backgroundColor: '#EDF4F1' },
  imageFill: { width: '100%', height: '100%' },
});
