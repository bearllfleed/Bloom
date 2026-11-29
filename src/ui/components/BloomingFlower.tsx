/**
 * 会生长的花（日历格完美日庆祝用）：growth 从 0 到 1，由 bloom.ts 的分段曲线驱动。
 * growth = 1 时画面与 FlowerGlyph（outlined）完全一致，播完直接换回静态花不会跳。
 * 14px 的格子里画不下茎和叶，所以只用 budProgress / petalProgress / centerProgress。
 */
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, G } from 'react-native-svg';

import { budProgress, centerProgress, petalProgress } from '@/ui/motion/bloom';

import { INK, LEMON, PETAL_CENTERS } from './FlowerMark';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const CENTER = 12;
const PETAL_R = 4.6;
const CENTER_R = 3.2;

interface PartProps {
  growth: SharedValue<number>;
  color: string;
}

/** 第 index 片花瓣：从花心位置长出来，沿径向移到自己的位置并变大 */
function Petal({ index, growth, color }: PartProps & { index: number }) {
  const [px, py] = PETAL_CENTERS[index];
  const props = useAnimatedProps(() => {
    const p = petalProgress(growth.value, index);
    return { cx: CENTER + (px - CENTER) * p, cy: CENTER + (py - CENTER) * p, r: PETAL_R * p };
  });
  return <AnimatedCircle animatedProps={props} fill={color} />;
}

/** 花苞：先于花瓣出现，后面被花瓣和花心盖住 */
function Bud({ growth, color }: PartProps) {
  const props = useAnimatedProps(() => ({ r: CENTER_R * budProgress(growth.value) }));
  return <AnimatedCircle animatedProps={props} cx={CENTER} cy={CENTER} fill={color} />;
}

function Center({ growth }: { growth: SharedValue<number> }) {
  const props = useAnimatedProps(() => ({ r: CENTER_R * centerProgress(growth.value) }));
  return <AnimatedCircle animatedProps={props} cx={CENTER} cy={CENTER} fill={LEMON} />;
}

export interface BloomingFlowerProps {
  size: number;
  petal: string;
  growth: SharedValue<number>;
}

export function BloomingFlower({ size, petal, growth }: BloomingFlowerProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G stroke={INK} strokeWidth={1.4}>
        <Bud growth={growth} color={petal} />
        {PETAL_CENTERS.map((_, i) => (
          <Petal key={i} index={i} growth={growth} color={petal} />
        ))}
        <Center growth={growth} />
      </G>
    </Svg>
  );
}
