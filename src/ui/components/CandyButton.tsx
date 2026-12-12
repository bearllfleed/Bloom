/**
 * 主/次操作按钮：现代扁平胶囊按钮，按压轻缩 0.98；加载态使用系统 ActivityIndicator。
 * 保留 CandyButton 导出名以兼容现有页面引用。
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { springs } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import type { TypeVariant } from '@/ui/tokens';

import { AppText } from './AppText';

export type CandyButtonVariant = 'primary' | 'secondary' | 'text' | 'danger';
export type CandyButtonSize = 'lg' | 'md' | 'sm';

const HEIGHTS: Record<CandyButtonSize, number> = { lg: 50, md: 44, sm: 36 };
const LABEL_VARIANT: Record<CandyButtonSize, TypeVariant> = { lg: 'title3', md: 'title3', sm: 'callout' };

export interface CandyButtonProps {
  label: string;
  onPress?: () => void;
  variant?: CandyButtonVariant;
  size?: CandyButtonSize;
  disabled?: boolean;
  loading?: boolean;
  /** 左侧图标 */
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

export function CandyButton({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  disabled = false,
  loading = false,
  icon,
  style,
  accessibilityHint,
}: CandyButtonProps) {
  const { colors } = useTheme();
  const height = HEIGHTS[size];
  const radius = height / 2;
  const pressed = useSharedValue(0);
  const inactive = disabled || loading;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * 0.02 }],
    opacity: 1 - pressed.value * 0.12,
  }));

  const palette = {
    primary: { face: colors.primary, border: 'transparent', text: colors.onPrimary },
    secondary: { face: colors.card, border: colors.secondaryEdge, text: colors.text },
    danger: { face: colors.card, border: colors.secondaryEdge, text: colors.dangerText },
    text: { face: 'transparent', border: 'transparent', text: colors.link },
  }[variant];
  const face = disabled && variant !== 'text' ? colors.weak : palette.face;
  const borderColor = disabled ? 'transparent' : palette.border;
  const textColor = disabled ? colors.textMuted : palette.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => {
        pressed.value = withSpring(1, springs.press);
      }}
      onPressOut={() => {
        pressed.value = withSpring(0, springs.press);
      }}
      hitSlop={height < 44 ? (44 - height) / 2 : 0}
      style={[{ minWidth: height }, style]}
    >
      <Animated.View
        style={[
          styles.face,
          {
            height,
            borderRadius: radius,
            backgroundColor: face,
            borderColor,
            borderWidth: variant === 'secondary' || variant === 'danger' ? StyleSheet.hairlineWidth : 0,
          },
          animatedStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={textColor} />
        ) : (
          <>
            {icon}
            <AppText variant={LABEL_VARIANT[size]} color={textColor} numberOfLines={1}>
              {label}
            </AppText>
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
});
