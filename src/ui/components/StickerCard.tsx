/**
 * 现代卡片容器：纯白/浮层底、圆角 16、极细描边与轻量阴影（已移除底部厚边）。
 * 可点击时按下轻缩到 0.98；长按时轻抬到 1.02。
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { springs, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, shadow } from '@/ui/tokens';

export interface StickerCardProps {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  /** 卡片底色，默认语义"卡片"色 */
  background?: string;
  /** 厚边颜色，默认语义"卡片厚边"色 */
  edgeColor?: string;
  padding?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function StickerCard({
  children,
  onPress,
  onLongPress,
  background,
  edgeColor,
  padding = inset.card,
  style,
  accessibilityLabel,
}: StickerCardProps) {
  const { colors } = useTheme();
  const interactive = onPress !== undefined || onLongPress !== undefined;

  const body = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: background ?? colors.card,
          borderColor: edgeColor ?? colors.cardEdge,
          padding,
          shadowColor: colors.shadow,
        },
      ]}
    >
      {children}
    </View>
  );

  if (!interactive) return <View style={style}>{body}</View>;

  return (
    <InteractiveCard style={style} onPress={onPress} onLongPress={onLongPress} accessibilityLabel={accessibilityLabel}>
      {body}
    </InteractiveCard>
  );
}

function InteractiveCard({ children, style, onPress, onLongPress, accessibilityLabel }: StickerCardProps) {
  const scale = useSharedValue(1);
  const reduced = useMotionReduced();
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[animated, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        onLongPress={
          onLongPress
            ? () => {
                if (!reduced) scale.value = withSpring(1.03, springs.gentle);
                onLongPress();
              }
            : undefined
        }
        onPressIn={() => {
          if (!reduced) scale.value = withSpring(0.98, springs.press);
        }}
        onPressOut={() => {
          scale.value = reduced ? 1 : withSpring(1, springs.press);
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
    shadowOffset: { width: 0, height: shadow.raised.offsetY },
    shadowRadius: shadow.raised.blur / 2,
    shadowOpacity: shadow.raised.opacity,
    elevation: 1,
  },
});
