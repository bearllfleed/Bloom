/**
 * 五个心情表情的选择行（第 3 期 3-8、动效 M30）：
 * 点选播放"放大到 1.15 并上跳 4px、其余变 60% 透明"；再点一次取消选择。
 */
import { useEffect, useRef } from 'react';
import { useWindowDimensions, StyleSheet, Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { MOOD_FACES, type MoodFace } from '@/domain/mood';
import { moodCopy } from '@/copy/phase3';
import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { springs } from '@/ui/motion';
import { useIdleMotion } from '@/ui/motion/idle';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration } from '@/ui/tokens';

import { MoodFaceIcon } from './MoodFace';

function Option({
  face,
  selected,
  dimmed,
  onPress,
}: {
  face: MoodFace;
  selected: boolean;
  dimmed: boolean;
  onPress: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const wrap = fontScale > 1.18 || width < 345;
  const size = Math.min(54, Math.floor((width - 48) / (wrap ? 3 : 5)) - 6);
  const lift = useSharedValue(selected ? 1 : 0);
  const phase = useSharedValue(1);
  const wasSelected = useRef(selected);
  const animate = useIdleMotion();
  const { colors } = useTheme();
  useEffect(() => {
    lift.value = animate ? withSpring(selected ? 1 : 0, springs.bouncy) : selected ? 1 : 0;
    if (animate && selected && !wasSelected.current) {
      phase.value = 0;
      phase.value = withTiming(1, { duration: face === 'calm' ? duration.bloom * 2 : duration.bloom });
    } else phase.value = 1;
    wasSelected.current = selected;
  }, [lift, selected, animate, face, phase]);
  const style = useAnimatedStyle(() => {
    const beat = Math.sin(phase.value * Math.PI);
    const shift = face === 'ecstatic' ? -7 : face === 'tired' ? 6 : face === 'sad' ? 3 : 0;
    const tilt =
      face === 'happy'
        ? 9 * Math.sin(phase.value * 2 * Math.PI)
        : face === 'tired'
          ? 8 * beat
          : face === 'sad'
            ? -5 * beat
            : 0;
    return {
      transform: [
        { translateY: -4 * lift.value + shift * beat },
        { rotate: `${tilt}deg` },
        { scale: 1 + 0.08 * lift.value + (face === 'calm' ? 0.08 * beat : 0) },
      ],
      opacity: dimmed ? 0.83 : 1,
    };
  });
  const stars = useAnimatedStyle(() => ({
    opacity: Math.sin(phase.value * Math.PI),
    transform: [{ translateY: -phase.value * 8 }],
  }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={moodCopy.faces[face]}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.option,
        {
          width: wrap ? '33.33%' : '20%',
          borderBottomColor: selected ? colors.primary : 'transparent',
          borderBottomWidth: 2,
          paddingBottom: 8,
        },
      ]}
    >
      <Animated.View style={style}>
        <MoodFaceIcon face={face} size={size} />
        {face === 'ecstatic' && selected && animate ? (
          <Animated.View pointerEvents="none" style={[styles.stars, stars]}>
            <AppText color={colors.warning}>✦</AppText>
            <AppText color={colors.warning}>✦</AppText>
          </Animated.View>
        ) : null}
      </Animated.View>
      <AppText variant="caption" tone={selected ? 'primary' : 'secondary'}>
        {moodCopy.faces[face]}
      </AppText>
    </Pressable>
  );
}

export function MoodFacePicker({
  value,
  onChange,
}: {
  value: MoodFace | null;
  onChange: (face: MoodFace | null) => void;
}) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {MOOD_FACES.map((face) => (
        <Option
          key={face}
          face={face}
          selected={value === face}
          dimmed={value !== null && value !== face}
          onPress={() => {
            haptics.selection();
            onChange(value === face ? null : face);
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, justifyContent: 'center', alignItems: 'flex-end' },
  option: { alignItems: 'center', gap: 6 },
  stars: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' },
});
