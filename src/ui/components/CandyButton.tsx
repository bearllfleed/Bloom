/**
 * 主/次操作按钮：窗边日记统一圆角矩形按钮（大 14 / 中 12 / 小 10），平坦温润材质、无厚边无光泽。
 * 保留 CandyButton 导出名以兼容现有页面引用。
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily, type TypeVariant } from '@/ui/tokens';

import { AppText } from './AppText';
import { useFormFontStyle } from './formFont';

export type CandyButtonVariant = 'primary' | 'secondary' | 'text' | 'danger';
export type CandyButtonSize = 'lg' | 'md' | 'sm';

const HEIGHTS: Record<CandyButtonSize, number> = { lg: 50, md: 44, sm: 36 };
const RADII: Record<CandyButtonSize, number> = { lg: 14, md: 12, sm: 10 };
const LABEL_VARIANT: Record<CandyButtonSize, TypeVariant> = { lg: 'title3', md: 'callout', sm: 'caption' };

export interface CandyButtonProps {
  label: string;
  serif?: boolean;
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
  serif = false,
  onPress,
  variant = 'primary',
  size = 'lg',
  disabled = false,
  loading = false,
  sound: _sound = false,
  icon,
  style,
  accessibilityLabel,
  accessibilityHint,
}: CandyButtonProps) {
  const { colors, scheme } = useTheme();
  const formFont = useFormFontStyle();
  const height = HEIGHTS[size];
  const radius = RADII[size];
  const pressed = useSharedValue(0);
  const reduced = useMotionReduced();
  const inactive = disabled || loading;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1 : 1 - pressed.value * 0.018 }],
    opacity: (disabled && variant !== 'text' ? 0.62 : 1) * (1 - pressed.value * 0.14),
  }));

  const palette = {
    primary: { face: colors.primary, border: 'transparent', text: colors.onPrimary },
    secondary: { face: colors.sunken, border: 'transparent', text: colors.text },
    danger: {
      face: scheme === 'dark' ? '#C95448' : '#C24332',
      border: 'transparent',
      text: '#FFFDF7',
    },
    text: { face: 'transparent', border: 'transparent', text: colors.link },
  }[variant];
  const face = disabled && variant !== 'text' ? colors.sunken : palette.face;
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
          {
            height,
            borderRadius: radius,
            paddingHorizontal: size === 'sm' ? 14 : 18,
            backgroundColor: face,
            borderColor,
            borderWidth: borderColor !== 'transparent' ? StyleSheet.hairlineWidth : 0,
          },
          animatedStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={textColor} />
        ) : (
          <>
            {icon}
            <AppText
              variant={LABEL_VARIANT[size]}
              color={textColor}
              numberOfLines={1}
              style={[styles.label, serif && styles.serif, serif && formFont]}
            >
              {label}
            </AppText>
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  serif: { fontFamily: fontFamily.form, fontSize: 19, lineHeight: 26, fontWeight: '400', letterSpacing: 1 },
  label: { fontWeight: '600' },
});
