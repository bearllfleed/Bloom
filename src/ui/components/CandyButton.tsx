/**
 * 主/次操作按钮：现代扁平胶囊按钮，按压轻缩 0.98；加载态使用系统 ActivityIndicator。
 * 保留 CandyButton 导出名以兼容现有页面引用。
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { playSound } from '@/platform/sound';
import { timing, useMotionReduced } from '@/ui/motion';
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
  sound?: boolean;
  /** 左侧图标 */
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export function CandyButton({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  disabled = false,
  loading = false,
  sound = true,
  icon,
  style,
  accessibilityLabel,
  accessibilityHint,
}: CandyButtonProps) {
  const { colors, surfaces } = useTheme();
  const height = HEIGHTS[size];
  const radius = height / 2;
  const pressed = useSharedValue(0);
  const reduced = useMotionReduced();
  const inactive = disabled || loading;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: reduced || variant !== 'primary' ? 0 : pressed.value * 1.5 },
      { scale: reduced ? 1 : 1 - pressed.value * 0.02 },
    ],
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
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={() => {
        if (inactive || !onPress) return;
        if (sound && variant === 'primary') void playSound('primary');
        onPress();
      }}
      onPressIn={() => {
        pressed.value = withTiming(1, timing.press);
      }}
      onPressOut={() => {
        pressed.value = withTiming(0, timing.release);
      }}
      hitSlop={height < 44 ? (44 - height) / 2 : 0}
      style={[{ minWidth: height }, style]}
    >
      <Animated.View
        style={[
          styles.face,
          !disabled && variant === 'primary' && { backgroundImage: surfaces.highlight, boxShadow: surfaces.action },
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
