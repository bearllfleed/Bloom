/**
 * 跨端液态玻璃材质封装（interaction.md 1.1 / 1.2）：
 * - iOS 26+ 且未开启「减少透明度」时，使用原生 GlassView / GlassContainer（UIVisualEffectView 液态玻璃）；
 * - 较早 iOS 未开启「减少透明度」时，降级为原生 BlurView + 薄高光描边；
 * - Android 或开启「减少透明度」时，降级为纸白 / 深青实底 + 细边，确保文字对比度 ≥ 4.5:1。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView, isLiquidGlassAvailable, type GlassStyle } from 'expo-glass-effect';

import { useTheme } from '@/ui/theme/ThemeProvider';

export function useReduceTransparency(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo?.isReduceTransparencyEnabled?.()
      .then((value) => {
        if (active) setReduced(Boolean(value));
      })
      .catch(() => {});
    const sub = AccessibilityInfo?.addEventListener?.('reduceTransparencyChanged', (value) => {
      setReduced(Boolean(value));
    });
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}

function nativeLiquidGlassReady(): boolean {
  if (Platform?.OS !== 'ios') return false;
  try {
    return typeof isLiquidGlassAvailable === 'function' && isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

export type GlassVariant = 'dock' | 'toast' | 'menu' | 'pill' | 'scenePill' | 'lightCircle' | 'darkCircle' | 'darkPill';

export interface GlassSurfaceProps {
  children?: ReactNode;
  variant?: GlassVariant;
  borderRadius: number;
  glassStyle?: GlassStyle;
  isInteractive?: boolean;
  style?: StyleProp<ViewStyle>;
}

export interface GlassGroupProps {
  children?: ReactNode;
  /** iOS 26 液态玻璃相邻元素融合距离（pt） */
  spacing?: number;
  style?: StyleProp<ViewStyle>;
}

function resolveTint(variant: GlassVariant, dark: boolean): string {
  switch (variant) {
    case 'darkCircle':
    case 'darkPill':
      return 'rgba(20, 32, 35, 0.28)';
    case 'scenePill':
      return dark ? 'rgba(17, 42, 48, 0.38)' : 'rgba(255, 250, 240, 0.56)';
    case 'menu':
      return dark ? 'rgba(25, 48, 52, 0.78)' : 'rgba(255, 252, 245, 0.80)';
    case 'toast':
      return dark ? 'rgba(27, 50, 54, 0.76)' : 'rgba(255, 252, 245, 0.78)';
    case 'pill':
      return dark ? 'rgba(27, 50, 54, 0.64)' : 'rgba(255, 250, 240, 0.68)';
    case 'lightCircle':
      return dark ? 'rgba(29, 53, 57, 0.50)' : 'rgba(255, 250, 240, 0.58)';
    case 'dock':
    default:
      return dark ? 'rgba(29, 53, 57, 0.62)' : 'rgba(255, 250, 240, 0.68)';
  }
}

function resolveBorder(variant: GlassVariant, dark: boolean): string {
  switch (variant) {
    case 'darkCircle':
    case 'darkPill':
      return 'rgba(255, 242, 213, 0.28)';
    case 'scenePill':
      return dark ? 'rgba(255, 242, 213, 0.26)' : 'rgba(255, 252, 245, 0.82)';
    case 'lightCircle':
      return dark ? 'rgba(255, 242, 213, 0.16)' : 'rgba(233, 224, 205, 0.78)';
    default:
      return dark ? 'rgba(255, 242, 213, 0.15)' : 'rgba(233, 224, 205, 0.90)';
  }
}

export function GlassGroup({ children, spacing = 10, style }: GlassGroupProps) {
  const reduceTransparency = useReduceTransparency();
  if (!reduceTransparency && nativeLiquidGlassReady() && GlassContainer) {
    return (
      <GlassContainer spacing={spacing} style={style}>
        {children}
      </GlassContainer>
    );
  }
  return <View style={style}>{children}</View>;
}

export function GlassSurface({
  children,
  variant = 'dock',
  borderRadius,
  glassStyle,
  isInteractive = false,
  style,
}: GlassSurfaceProps) {
  const { colors, scheme = 'light', surfaces } = useTheme();
  const reduceTransparency = useReduceTransparency();
  const darkSurface = variant === 'darkCircle' || variant === 'darkPill';
  const isDarkScheme = scheme === 'dark';
  const useDark = darkSurface || isDarkScheme;

  const resolvedGlassStyle: GlassStyle = glassStyle ?? (darkSurface || variant === 'scenePill' ? 'clear' : 'regular');
  const tintColor = resolveTint(variant, isDarkScheme);
  const borderColor = resolveBorder(variant, isDarkScheme);

  const solidBg = darkSurface
    ? 'rgba(25, 54, 59, 0.92)'
    : variant === 'scenePill'
      ? isDarkScheme
        ? 'rgba(25, 54, 59, 0.90)'
        : 'rgba(255, 252, 245, 0.92)'
      : variant === 'toast'
        ? colors.toast
        : variant === 'menu'
          ? colors.card
          : isDarkScheme
            ? colors.card
            : colors.background;

  const boxShadow =
    variant === 'dock' || variant === 'toast' || variant === 'menu'
      ? (surfaces?.dock ?? surfaces?.raised)
      : variant === 'pill' || variant === 'scenePill'
        ? surfaces?.raised
        : undefined;

  const shellStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      borderRadius,
      borderColor,
      boxShadow,
    },
    style,
  ];

  if (!reduceTransparency && nativeLiquidGlassReady()) {
    return (
      <GlassView
        glassEffectStyle={resolvedGlassStyle}
        tintColor={tintColor}
        isInteractive={isInteractive}
        colorScheme={useDark ? 'dark' : 'light'}
        style={[shellStyle, styles.glassNative]}
      >
        {children}
      </GlassView>
    );
  }

  if (!reduceTransparency && Platform?.OS === 'ios') {
    const intensity = darkSurface || variant === 'scenePill' ? 38 : variant === 'menu' || variant === 'toast' ? 68 : 56;
    return (
      <View style={[shellStyle, { overflow: 'hidden', backgroundColor: tintColor }]}>
        <BlurView
          intensity={intensity}
          tint={useDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {children}
      </View>
    );
  }

  return <View style={[shellStyle, { backgroundColor: solidBg }]}>{children}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  glassNative: {
    overflow: 'hidden',
  },
});
