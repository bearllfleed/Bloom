/**
 * 现代卡片容器：纯白/浮层底、圆角 16、极细描边与轻量阴影（已移除底部厚边）。
 * 可点击时按下轻缩到 0.98；长按时轻抬到 1.02。
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius } from '@/ui/tokens';

export interface StickerCardProps {
  children: ReactNode;
  onPress?: () => void;
  onPressIn?: () => void;
  onLongPress?: () => void;
  /** 卡片底色，默认语义"卡片"色 */
  background?: string;
  /** 厚边颜色，默认语义"卡片厚边"色 */
  edgeColor?: string;
  padding?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export function StickerCard({
  children,
  onPress,
  onPressIn,
  onLongPress,
  background,
  edgeColor,
  padding = inset.card,
  style,
  accessibilityLabel,
  accessibilityHint,
}: StickerCardProps) {
  const { colors, surfaces } = useTheme();
  const interactive = onPress !== undefined || onLongPress !== undefined;

  const body = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: background ?? colors.card,
          borderColor: edgeColor ?? colors.cardEdge,
          padding,
          backgroundImage: background ? surfaces.highlight : surfaces.glass,
        },
      ]}
    >
      {children}
    </View>
  );

  const shell = [style, { borderRadius: radius.card, boxShadow: surfaces.raised }];
  if (!interactive) return <View style={shell}>{body}</View>;

  return (
    <InteractiveCard
      style={shell}
      onPress={onPress}
      onPressIn={onPressIn}
      onLongPress={onLongPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    >
      {body}
    </InteractiveCard>
  );
}

function InteractiveCard({
  children,
  style,
  onPress,
  onPressIn,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
}: StickerCardProps) {
  const scale = useSharedValue(1);
  const reduced = useMotionReduced();
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[animated, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        onLongPress={
          onLongPress
            ? () => {
                if (!reduced) scale.value = withTiming(1.02, timing.release);
                onLongPress();
              }
            : undefined
        }
        onPressIn={() => {
          onPressIn?.();
          if (!reduced) scale.value = withTiming(0.98, timing.press);
        }}
        onPressOut={() => {
          scale.value = reduced ? 1 : withTiming(1, timing.release);
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
});
