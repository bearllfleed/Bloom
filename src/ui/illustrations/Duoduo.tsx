/**
 * 极简伴侣小徽章（已去兔耳、去花朵、去粉腮红）：圆润几何形象，仅用于欢迎页、空状态、毕业回顾与头像。
 * 保持 Duoduo 导出名与 props 签名，以兼容既有调用与已保存的 avatarId。
 */
import { memo, useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import { useIdleMotion } from '@/ui/motion/idle';
import { useTheme } from '@/ui/theme/ThemeProvider';

export type DuoduoMood = 'expectant' | 'happy' | 'cheer' | 'surprised' | 'sleepy' | 'puzzled';
export type DuoduoPose = 'none' | 'wave' | 'seed' | 'cloud' | 'sleep' | 'write';
export type DuoduoAccessory =
  'plain' | 'strawHat' | 'headband' | 'headphones' | 'glasses' | 'flower' | 'scarf' | 'gradCap';

/** 8 个头像的顺序与中文名（保持 ID 向后兼容） */
export const DUODUO_AVATARS: readonly { id: DuoduoAccessory; name: string }[] = [
  { id: 'plain', name: '经典' },
  { id: 'strawHat', name: '渔夫帽' },
  { id: 'headband', name: '运动带' },
  { id: 'headphones', name: '耳机' },
  { id: 'glasses', name: '眼镜' },
  { id: 'flower', name: '微光星' },
  { id: 'scarf', name: '围巾' },
  { id: 'gradCap', name: '学士帽' },
];

const INK = '#1A1D1C';
const BODY = '#FAFBF9';
const SHADE = '#DFEDE8';
const SAGE = '#2F6F5E';
const MINT = '#6BC4A8';
const AMBER = '#DBB556';
const SODA = '#68A4CC';
const CORAL = '#D9788C';
const CLOUD = '#EAF2F7';

function Silhouette({ fill, stroke, width }: { fill: string; stroke: string; width: number }) {
  return (
    <G fill={fill} stroke={stroke} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round">
      <Rect x={24} y={32} width={72} height={68} rx={34} />
      <Ellipse cx={46} cy={104} rx={7} ry={4.5} />
      <Ellipse cx={74} cy={104} rx={7} ry={4.5} />
    </G>
  );
}

function Eyes({ mood }: { mood: DuoduoMood }) {
  const dot = (cx: number, r = 3.2) => (
    <G key={cx}>
      <Circle cx={cx} cy={65} r={r} fill={INK} />
      <Circle cx={cx + 1} cy={63.8} r={r / 3} fill="#FFFFFF" />
    </G>
  );
  const arc = (x: number, up: boolean) => (
    <Path
      key={x}
      d={up ? `M${x} 67q4.5-5.5 9 0` : `M${x} 65q4.5 4 9 0`}
      stroke={INK}
      strokeWidth={2.6}
      strokeLinecap="round"
      fill="none"
    />
  );
  switch (mood) {
    case 'happy':
      return <>{[arc(42, true), arc(69, true)]}</>;
    case 'sleepy':
      return <>{[arc(42, false), arc(69, false)]}</>;
    case 'surprised':
      return <>{[dot(47, 4.2), dot(73, 4.2)]}</>;
    case 'cheer':
      return (
        <>
          {dot(47)}
          {dot(73)}
          <Path d="M41 56l8 2.5M79 56l-8 2.5" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
        </>
      );
    case 'puzzled':
      return (
        <>
          {dot(47)}
          {arc(69, true)}
          <Path d="M88 49c2.5 3.5 2.5 6.5 0 7.5-2.5-1-2.5-4 0-7.5z" fill={SODA} stroke={INK} strokeWidth={1.6} />
        </>
      );
    default:
      return <>{[dot(47), dot(73)]}</>;
  }
}

function Mouth({ mood }: { mood: DuoduoMood }) {
  if (mood === 'happy' || mood === 'cheer') {
    return <Path d="M54 74q6 7 12 0z" fill={MINT} stroke={INK} strokeWidth={2.2} strokeLinejoin="round" />;
  }
  if (mood === 'surprised') return <Ellipse cx={60} cy={76} rx={2.8} ry={3.5} fill={INK} />;
  if (mood === 'sleepy') return <Circle cx={60} cy={76} r={1.8} fill={INK} />;
  if (mood === 'puzzled')
    return <Path d="M55 76q2.5-2 5 0t5 0" stroke={INK} strokeWidth={2.2} strokeLinecap="round" fill="none" />;
  return <Path d="M56 75q4 3.5 8 0" stroke={INK} strokeWidth={2.2} strokeLinecap="round" fill="none" />;
}

function Pose({ pose }: { pose: DuoduoPose }) {
  if (pose === 'wave') {
    return (
      <G stroke={INK} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
        <Ellipse cx={102} cy={72} rx={6} ry={8} fill={BODY} transform="rotate(-20 102 72)" />
        <Path d="M110 58l4-3M112 66l4 0" strokeWidth={2.2} fill="none" />
      </G>
    );
  }
  if (pose === 'seed') {
    // 举着一颗金色小星徽（替代原捧种子）
    return (
      <G stroke={INK} strokeWidth={2} strokeLinejoin="round">
        <Path d="M60 88l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z" fill={AMBER} />
      </G>
    );
  }
  if (pose === 'sleep') {
    return (
      <G stroke={INK} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <Path d="M88 26h8l-8 8h8" />
        <Path d="M100 13h5l-5 6h5" strokeWidth={2} />
      </G>
    );
  }
  if (pose === 'write') {
    return (
      <G stroke={INK} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M30 110l14-5 14 5-14 4z" fill="#FFFFFF" />
        <Path d="M30 110v4l14 4 14-4v-4" fill={SHADE} />
        <Path d="M37 109l7-2.5 7 2.5" stroke={SAGE} strokeWidth={1.8} fill="none" />
        <Path d="M78 102l10-11 4 3-10 11z" fill={AMBER} />
        <Path d="M78 102l-1 4 4 3 1-4z" fill="#FFFFFF" />
      </G>
    );
  }
  return null;
}

/** 头像配饰 */
function Accessory({ kind }: { kind: DuoduoAccessory }) {
  switch (kind) {
    case 'strawHat':
      return (
        <G stroke={INK} strokeWidth={2.4} strokeLinejoin="round">
          <Ellipse cx={60} cy={38} rx={42} ry={6.5} fill="#D8C9B4" />
          <Path d="M36 38c0-11 10-17 24-17s24 6 24 17z" fill="#F4F0EC" />
          <Path d="M37 33h46" stroke={SAGE} strokeWidth={4} />
        </G>
      );
    case 'headband':
      return (
        <G stroke={INK} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round">
          <Path d="M26 52c5-14 17-20 34-20s29 6 34 20" stroke={SAGE} strokeWidth={5} fill="none" />
          <Circle cx={60} cy={32} r={4} fill={MINT} />
        </G>
      );
    case 'headphones':
      return (
        <G stroke={INK} strokeWidth={2.4} strokeLinejoin="round">
          <Path d="M22 64c0-23 16-34 38-34s38 11 38 34" stroke={SODA} strokeWidth={5} fill="none" />
          <Ellipse cx={23} cy={66} rx={6.5} ry={10.5} fill={SODA} />
          <Ellipse cx={97} cy={66} rx={6.5} ry={10.5} fill={SODA} />
        </G>
      );
    case 'glasses':
      return (
        <G stroke={INK} strokeWidth={2.2} fill="none">
          <Circle cx={47} cy={65} r={9} fill="#FFFFFF" fillOpacity={0.35} />
          <Circle cx={73} cy={65} r={9} fill="#FFFFFF" fillOpacity={0.35} />
          <Path d="M56 64q4-2.5 8 0" strokeLinecap="round" />
        </G>
      );
    case 'flower':
      // 原「抱花」改为「微光星徽」
      return (
        <G stroke={INK} strokeWidth={2} strokeLinejoin="round">
          <Path d="M60 83l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z" fill={AMBER} />
        </G>
      );
    case 'scarf':
      return (
        <G stroke={INK} strokeWidth={2.2} strokeLinejoin="round">
          <Path d="M30 88c13 6 47 6 60 0l-1 8c-14 6-44 6-58 0z" fill={CORAL} />
          <Path d="M70 93l4 14 8-2-4-14z" fill={CORAL} />
          <Path d="M73 100l7-2" stroke="#FFFFFF" strokeWidth={2} />
        </G>
      );
    case 'gradCap':
      return (
        <G stroke={INK} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round">
          <Path d="M42 33v7c10 4.5 26 4.5 36 0v-7" fill={INK} />
          <Path d="M27 29l33-12 33 12-33 12z" fill={INK} />
          <Path d="M89 31v12" stroke={AMBER} strokeWidth={2.4} />
          <Circle cx={89} cy={45} r={3} fill={AMBER} />
        </G>
      );
    default:
      return null;
  }
}

function CloudBed() {
  return (
    <Path
      d="M18 112c-8 0-12-7-8-13 2-4 7-5 10-4 1-7 9-11 16-8 4-6 14-7 19-1 6-4 16-2 18 5 6-3 14 0 15 7 7 0 11 7 8 12-2 3-5 4-8 4z"
      fill={CLOUD}
      stroke={INK}
      strokeWidth={2.6}
      strokeLinejoin="round"
    />
  );
}

export interface DuoduoProps {
  size?: number;
  mood?: DuoduoMood;
  pose?: DuoduoPose;
  accessory?: DuoduoAccessory;
  crop?: 'full' | 'head';
  breathing?: boolean;
}

function Breathing({ size, children }: { size: number; children: ReactNode }) {
  const idleAllowed = useIdleMotion();
  const breath = useSharedValue(1);
  useEffect(() => {
    if (!idleAllowed) return;
    breath.value = withRepeat(
      withSequence(withTiming(1.02, { duration: 1600 }), withTiming(1, { duration: 1600 })),
      -1,
      false,
    );
    return () => {
      cancelAnimation(breath);
      breath.value = 1;
    };
  }, [breath, idleAllowed]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: breath.value }], transformOrigin: 'bottom' }));
  return (
    <Animated.View
      style={[{ width: size, height: size }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </Animated.View>
  );
}

export const Duoduo = memo(function Duoduo({
  size = 140,
  mood = 'expectant',
  pose = 'none',
  accessory = 'plain',
  crop = 'full',
  breathing = false,
}: DuoduoProps) {
  const { scheme } = useTheme();
  const outlineColor = scheme === 'dark' ? 'rgba(241,243,242,0.85)' : null;

  const art = (
    <Svg width={size} height={size} viewBox={crop === 'head' ? '14 18 92 92' : '0 0 120 120'}>
      {pose === 'cloud' ? <CloudBed /> : null}
      {outlineColor ? <Silhouette fill={outlineColor} stroke={outlineColor} width={8} /> : null}
      <Silhouette fill={BODY} stroke={INK} width={2.6} />
      {/* 顶部鼠尾草色几何装饰冠 */}
      <Circle cx={60} cy={32} r={5} fill={MINT} stroke={INK} strokeWidth={2.2} />
      {/* 底部轻微阴影弧 */}
      <Path d="M35 88c14 7 36 7 50 0" stroke={SHADE} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Eyes mood={mood} />
      <Mouth mood={mood} />
      <Accessory kind={accessory} />
      <Pose pose={pose} />
    </Svg>
  );
  if (breathing) return <Breathing size={size}>{art}</Breathing>;
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {art}
    </View>
  );
});
