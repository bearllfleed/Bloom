/**
 * 搭子小窝宠物场景与矢量插画组件：
 * - 复刻原型草地/夜色场景、可交互猫狗矢量插画与轻弹跳动效（支持深浅色与减弱动态）；
 * - 预留 3D 渲染桥接接口 NestPetVisualProps / renderPetVisual，不做 3D 建模；
 * - 提供成员头像、宠物切换小头像与互动矢量图标。
 */
import { memo, useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import type { Pet, Reaction } from '@/domain/dazi/nest';
import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { springs, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius } from '@/ui/tokens';

export type NestPetVisualAction = 'idle' | 'happy' | 'pawBump' | 'rest' | 'petted';

/** 预留给未来 3D 或烘焙动效渲染器的桥接接口 */
export interface NestPetVisualProps {
  pet: Pet;
  petName: string;
  stage: string;
  footprints: number;
  action: NestPetVisualAction;
  reducedMotion: boolean;
  onPetPress?: () => void;
}

const OUTLINE = '#52362E';
const EYE_INK = '#472E28';

/** 完整猫/狗矢量立绘（支持身体或仅头部） */
export const NestPetIllustration = memo(function NestPetIllustration({
  pet,
  size = 132,
  showBody = true,
}: {
  pet: Pet;
  size?: number;
  showBody?: boolean;
}) {
  const dog = pet === 'dog';
  const viewBox = showBody ? '0 0 160 145' : '14 7 132 102';
  const height = showBody ? Math.round((size * 145) / 160) : Math.round((size * 102) / 132);

  return (
    <Svg width={size} height={height} viewBox={viewBox}>
      <G fill="#FFF8EB" stroke={OUTLINE} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round">
        {showBody ? (
          <G>
            <Path
              d="M104 121Q123 125 132 106C142 84 159 105 146 121Q133 141 103 134"
              fill={dog ? '#B86B39' : '#FFB44F'}
            />
            <Path d="M133 109q10 0 14 7" stroke="#E18C32" fill="none" />
            <Path
              d="M49 85C38 103 31 132 50 135Q80 140 110 135C128 132 122 103 111 85"
              fill={dog ? '#D98745' : '#FFBC56'}
            />
            <Ellipse cx={80} cy={114} rx={25} ry={22} stroke="none" />
            <Path d="M48 96q28 30 63 0l-5-12H50z" fill="#64B59E" />
            <Circle cx={80} cy={109} r={6} fill="#FFCE55" strokeWidth={2} />
            <Path d="M52 121q16-4 17 9t-23 6q-9-3 1-13zM108 121q-16-4-17 9t23 6q9-3-1-13z" />
            <Path d="M50 136v-4m8 5v-4m44 4v-4m8 3v-4" strokeWidth={2} />
          </G>
        ) : null}
        <G>
          {dog ? (
            <>
              <Path d="M27 49Q29 15 80 16Q130 15 133 54L136 77C133 116 28 115 24 75Z" fill="#FFF5DD" />
              <Path d="M45 22C38 4 5 53 14 68Q26 86 38 52z" fill="#B96A3A" />
              <Path d="M115 22c7-18 40 31 31 46q-12 18-24-16z" fill="#B96A3A" />
              <Path d="M97 25q26 2 27 28t-24 22q-20-3-15-26z" fill="#DA9059" stroke="none" />
            </>
          ) : (
            <>
              <Path d="M26 53Q22 0 37 9L61 23Q80 18 99 23L123 9Q138 0 134 53C163 119 0 119 26 53Z" fill="#FFBE63" />
              <Path d="M33 41l1-22 17 10q-9 2-18 12" fill="#FB9482" stroke="none" />
              <Path d="M127 41l-1-22-17 10q9 2 18 12" fill="#FB9482" stroke="none" />
              <Path d="M24 66C46 75 55 63 69 48Q80 36 91 48C104 61 121 74 136 66C137 112 24 112 24 66" stroke="none" />
              <Path d="M67 24q4 18 6 0m5-2q3 23 6 0m5 2q3 17 6 0" fill="none" stroke="#DE872C" strokeWidth={2} />
              <Path d="M33 71l-17-3m19 10-17 4m109-11 17-3m-19 10 17 4" strokeWidth={2.4} fill="none" />
            </>
          )}
          <Ellipse cx={56} cy={59} rx={5} ry={6.5} fill={EYE_INK} stroke="none" />
          <Ellipse cx={104} cy={59} rx={5} ry={6.5} fill={EYE_INK} stroke="none" />
          <Circle cx={55} cy={57} r={1.8} fill="#FFFFFF" stroke="none" />
          <Circle cx={103} cy={57} r={1.8} fill="#FFFFFF" stroke="none" />
          <Ellipse cx={45} cy={71} rx={9} ry={5} fill="#F7A496" stroke="none" />
          <Ellipse cx={115} cy={71} rx={9} ry={5} fill="#F7A496" stroke="none" />
          <Path d="M74 62q6-4 12 0l-6 6Z" strokeWidth={2.5} fill={dog ? OUTLINE : '#EE8A7F'} />
          <Path d="M68 71q4 8 12-3 8 11 12 3" fill="none" />
          {dog ? <Path d="M74 75q5 19 12 0" fill="#FF9C88" /> : null}
        </G>
      </G>
    </Svg>
  );
});

/** 小巧宠物头像（用于组切换芯片与小窝列表） */
export const PetAvatarBadge = memo(function PetAvatarBadge({ pet, size = 22 }: { pet: Pet; size?: number }) {
  const { scheme } = useTheme();
  const bg = pet === 'cat' ? (scheme === 'dark' ? '#3E2E1E' : '#FFF1D6') : scheme === 'dark' ? '#3A2A22' : '#F6E6D7';

  return (
    <View style={[styles.petAvatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }]}>
      <NestPetIllustration pet={pet} size={Math.round(size * 0.88)} showBody={false} />
    </View>
  );
});

const AVATAR_SWATCHES_LIGHT = ['#FBE0BC', '#E5DFF6', '#C7EADD', '#FFE1E6', '#DDF0FA', '#F4E5C8'] as const;
const AVATAR_SWATCHES_DARK = ['#4B3B2B', '#37324B', '#254239', '#4A2F36', '#263C4A', '#443928'] as const;

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** 成员圆形头像（按成员标识稳定配色，含清晰代称首字） */
export const MemberAvatar = memo(function MemberAvatar({
  memberId,
  alias,
  size = 28,
  ringColor,
}: {
  memberId: string;
  alias: string;
  size?: number;
  ringColor?: string;
}) {
  const { colors, scheme } = useTheme();
  const palette = scheme === 'dark' ? AVATAR_SWATCHES_DARK : AVATAR_SWATCHES_LIGHT;
  const idx = hashString(`${memberId}:${alias}`) % palette.length;
  const char = [...alias.trim()].at(-1) ?? '搭';

  return (
    <View
      style={[
        styles.memberAvatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette[idx],
          borderColor: ringColor ?? colors.card,
        },
      ]}
    >
      <AppText
        variant="micro"
        style={{
          fontSize: Math.max(10, Math.round(size * 0.44)),
          lineHeight: Math.max(13, Math.round(size * 0.52)),
          fontWeight: '700',
          color: colors.text,
        }}
      >
        {char}
      </AppText>
    </View>
  );
});

/** 草地/夜色场景背景 SVG */
const MeadowBackdrop = memo(function MeadowBackdrop() {
  const { scheme } = useTheme();
  const dark = scheme === 'dark';

  const skyTop = dark ? '#18242C' : '#DCF0EA';
  const skyMid = dark ? '#1E2D35' : '#EEF6DF';
  const sunFill = dark ? '#E8D99B' : '#FFF2AD';
  const sunGlow = dark ? '#C7B87B' : '#FFF9C4';
  const cloudFill = dark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.82)';
  const hillBack = dark ? '#26443A' : '#A4D3B0';
  const hillMid = dark ? '#1F3A31' : '#81BDA1';
  const hillFront = dark ? '#2D4A36' : '#C2DF9D';
  const hillNear = dark ? '#35543A' : '#D7E9A8';
  const shadowColor = dark ? '#0F1E17' : '#7BA363';
  const stemColor = dark ? '#4F805D' : '#6AAB78';
  const petalColor = dark ? '#DDE5DD' : '#FFFFFF';

  const daisies: readonly [number, number, number][] = [
    [22, 134, 1],
    [52, 121, 0.7],
    [76, 148, 0.8],
    [292, 140, 1],
    [314, 118, 0.6],
    [344, 152, 1.1],
    [244, 148, 0.56],
    [106, 116, 0.5],
  ];

  return (
    <Svg width="100%" height="100%" viewBox="0 0 360 162" preserveAspectRatio="none">
      <Rect x={0} y={0} width={360} height={162} fill={skyTop} />
      <Rect x={0} y={56} width={360} height={106} fill={skyMid} />
      <Circle cx={286} cy={40} r={24} fill={sunFill} />
      <Circle cx={286} cy={40} r={32} fill={sunGlow} opacity={0.34} />
      <Path
        d="M62 52q5-10 14-8c7-20 36-20 40 0q17-3 17 8zM227 67q2-11 13-10c7-21 32-18 36 0q16-4 19 10z"
        fill={cloudFill}
      />
      <Path d="M0 92Q74 42 171 102Q290 52 360 83V162H0Z" fill={hillBack} />
      <Path d="M0 92Q108 124 224 97T360 96V162H0Z" fill={hillMid} />
      <Path d="M0 121Q163 74 360 126V162H0Z" fill={hillFront} />
      <Path d="M0 144Q161 105 360 136V162H0Z" fill={hillNear} />
      <Ellipse cx={180} cy={148} rx={79} ry={8} fill={shadowColor} opacity={0.3} />
      {daisies.map(([x, y, s], i) => (
        <G key={i} transform={`translate(${x} ${y}) scale(${s})`}>
          <Path d="M0 3v15" stroke={stemColor} strokeWidth={2} />
          <Ellipse cx={0} cy={-5} rx={3.5} ry={4.8} fill={petalColor} />
          <Ellipse cx={4.8} cy={-1.5} rx={3.5} ry={4.8} fill={petalColor} transform="rotate(72)" />
          <Ellipse cx={3} cy={4} rx={3.5} ry={4.8} fill={petalColor} transform="rotate(144)" />
          <Ellipse cx={-3} cy={4} rx={3.5} ry={4.8} fill={petalColor} transform="rotate(216)" />
          <Ellipse cx={-4.8} cy={-1.5} rx={3.5} ry={4.8} fill={petalColor} transform="rotate(288)" />
          <Circle cx={0} cy={0} r={3.8} fill="#F3AE3A" />
        </G>
      ))}
    </Svg>
  );
});

export interface PetSceneStageProps {
  pet: Pet;
  petName: string;
  subtitle: string;
  stage: string;
  footprints: number;
  action?: NestPetVisualAction;
  topRight?: ReactNode;
  onPetPress?: () => void;
  renderPetVisual?: (props: NestPetVisualProps) => ReactNode;
}

/** 宠物场景主区域：背景草地 + 左上名称与陪伴天数 + 右上管理按钮 + 可交互宠物 + 预留 3D 桥接 */
export function PetSceneStage({
  pet,
  petName,
  subtitle,
  stage,
  footprints,
  action = 'idle',
  topRight,
  onPetPress,
  renderPetVisual,
}: PetSceneStageProps) {
  const { scheme } = useTheme();
  const reduced = useMotionReduced();
  const hop = useSharedValue(0);
  const burstOpacity = useSharedValue(0);
  const burstY = useSharedValue(0);
  const [burstKey, setBurstKey] = useState(0);

  useEffect(() => {
    if (burstKey === 0 || reduced) return;
    hop.value = withSequence(withTiming(-16, { duration: 150 }), withSpring(0, springs.bouncy));
    burstOpacity.value = withSequence(withTiming(1, { duration: 120 }), withTiming(0, { duration: 850 }));
    burstY.value = 0;
    burstY.value = withTiming(-52, { duration: 950 });
  }, [burstKey, burstOpacity, burstY, hop, reduced]);

  const petMotionStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: hop.value }],
  }));

  const burstStyle = useAnimatedStyle(() => ({
    opacity: burstOpacity.value,
    transform: [{ translateY: burstY.value }],
  }));

  const handlePress = () => {
    haptics.selection();
    setBurstKey((k) => k + 1);
    onPetPress?.();
  };

  const titleColor = scheme === 'dark' ? '#F3F7F4' : '#1E352D';
  const subColor = scheme === 'dark' ? 'rgba(235,245,240,0.75)' : 'rgba(30,53,45,0.72)';

  return (
    <View style={styles.scene}>
      <View style={StyleSheet.absoluteFill}>
        <MeadowBackdrop />
      </View>

      <View style={styles.sceneOverlay}>
        <View style={styles.sceneHeader}>
          <View style={styles.petNameCol}>
            <AppText variant="title3" numberOfLines={1} style={{ color: titleColor }}>
              {petName}
            </AppText>
            <AppText variant="caption" numberOfLines={1} style={{ color: subColor }}>
              {subtitle}
            </AppText>
          </View>
          {topRight}
        </View>

        <View style={styles.petStageCenter}>
          {renderPetVisual ? (
            renderPetVisual({
              pet,
              petName,
              stage,
              footprints,
              action,
              reducedMotion: reduced,
              onPetPress: handlePress,
            })
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`摸摸${petName}`}
              onPress={handlePress}
              hitSlop={8}
              style={styles.petTapArea}
            >
              <Animated.View style={petMotionStyle}>
                <NestPetIllustration pet={pet} size={130} showBody />
              </Animated.View>
              {!reduced && burstKey > 0 ? (
                <Animated.View pointerEvents="none" style={[styles.burstHeart, burstStyle]}>
                  <ReactionGlyph reaction="highFive" size={28} />
                </Animated.View>
              ) : null}
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

/** 互动与回忆卡片用到的糖果矢量图标（花朵 / 爱心击掌 / 铃铛 / 爪印 / 鼓励信） */
export const ReactionGlyph = memo(function ReactionGlyph({
  reaction,
  size = 24,
}: {
  reaction: Reaction | 'paw';
  size?: number;
}) {
  if (reaction === 'flower') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="#3F2A33" strokeWidth={2.5}>
        <Path d="M32 31v27" stroke="#7FBF52" strokeWidth={4} strokeLinecap="round" />
        <Circle cx={32} cy={14} r={7.5} fill="#FF8FB8" />
        <Circle cx={41.5} cy={20.5} r={7.5} fill="#FF8FB8" />
        <Circle cx={37.5} cy={31} r={7.5} fill="#E8669A" />
        <Circle cx={26.5} cy={31} r={7.5} fill="#FF8FB8" />
        <Circle cx={22.5} cy={20.5} r={7.5} fill="#FF8FB8" />
        <Circle cx={32} cy={23} r={6.5} fill="#FFD66B" />
      </Svg>
    );
  }
  if (reaction === 'highFive') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="#3F2A33" strokeWidth={2.5}>
        <Path
          d="M32 52C14 40.5 8.5 30.5 12 21.5 15.5 12.5 26.5 12 32 20c5.5-8 16.5-7.5 20 1.5 3.5 9-2 19-20 30.5z"
          fill="#FF8FB8"
        />
        <Circle cx={25.5} cy={30} r={1.8} fill="#3F2A33" stroke="none" />
        <Circle cx={38.5} cy={30} r={1.8} fill="#3F2A33" stroke="none" />
      </Svg>
    );
  }
  if (reaction === 'petRemind' || reaction === 'paw') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="#3F2A33" strokeWidth={2.5}>
        <Ellipse cx={16} cy={27} rx={5} ry={6.5} fill="#D8B79A" />
        <Ellipse cx={26.5} cy={18} rx={5} ry={6.5} fill="#D8B79A" />
        <Ellipse cx={38.5} cy={18} rx={5} ry={6.5} fill="#D8B79A" />
        <Ellipse cx={48} cy={27} rx={5} ry={6.5} fill="#D8B79A" />
        <Path
          d="M18 44c0-7.5 6.5-14 14-14s14 6.5 14 14c0 5.5-4 8.5-9 8.5-2.5 0-3.5-1-5-1s-2.5 1-5 1c-5 0-9-3-9-8.5z"
          fill="#D8B79A"
        />
      </Svg>
    );
  }
  if (reaction === 'encourage') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="#3F2A33" strokeWidth={2.5}>
        <Rect x={9} y={17} width={46} height={30} rx={4} fill="#E1F7F0" />
        <Path d="M9 21l23 15 23-15" fill="#7EDCC2" />
        <Path
          d="M32 36.5c-2.6-3.4-8.2-2.2-7.4 2.2.8 3.4 7.4 7.4 7.4 7.4s6.6-4 7.4-7.4c.8-4.4-4.8-5.6-7.4-2.2z"
          fill="#FF7BA9"
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#3F2A33" strokeWidth={2}>
      <Path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.8h-15z" fill="#FFC7DB" />
      <Path d="M10 20.5a2 2 0 0 0 4 0" />
    </Svg>
  );
});

const styles = StyleSheet.create({
  scene: {
    height: 174,
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  sceneOverlay: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    justifyContent: 'space-between',
  },
  sceneHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  petNameCol: {
    flex: 1,
    gap: 2,
  },
  petStageCenter: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: -4,
  },
  petTapArea: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 120,
    minHeight: 112,
  },
  burstHeart: {
    position: 'absolute',
    top: 8,
  },
  petAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  memberAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  roundBadge: {
    borderRadius: radius.card,
  },
});
