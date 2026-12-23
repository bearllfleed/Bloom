/**
 * 跨端液态玻璃材质封装（interaction.md 1.1 / 1.2）：
 * - iOS 26+ 且未开启「减少透明度」时，使用原生 GlassView / GlassContainer（UIVisualEffectView 液态玻璃）；
 * - 较早 iOS 未开启「减少透明度」时，降级为原生 BlurView + 薄高光描边；
 * - Android 或开启「减少透明度」时，降级为纸白 / 深青实底 + 细边，确保文字对比度 ≥ 4.5:1。
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView, isLiquidGlassAvailable, type GlassStyle } from 'expo-glass-effect';

import { AndroidBackdropSurface, isAndroidBackdropReady } from '@/ui/components/AndroidBackdropSurface';
import { useTheme } from '@/ui/theme/ThemeProvider';

let reduceTransparencyValue = false;
let reduceTransparencyInitialized = false;
const reduceTransparencyListeners = new Set<() => void>();

function ensureReduceTransparencySubscription(): void {
  if (reduceTransparencyInitialized) return;
  reduceTransparencyInitialized = true;
  AccessibilityInfo?.isReduceTransparencyEnabled?.()
    ?.then((value) => {
      const next = Boolean(value);
      if (next !== reduceTransparencyValue) {
        reduceTransparencyValue = next;
        reduceTransparencyListeners.forEach((listener) => listener());
      }
    })
    .catch(() => {});
  AccessibilityInfo?.addEventListener?.('reduceTransparencyChanged', (value) => {
    const next = Boolean(value);
    if (next !== reduceTransparencyValue) {
      reduceTransparencyValue = next;
      reduceTransparencyListeners.forEach((listener) => listener());
    }
  });
}

function subscribeReduceTransparency(onChange: () => void): () => void {
  ensureReduceTransparencySubscription();
  reduceTransparencyListeners.add(onChange);
  return () => {
    reduceTransparencyListeners.delete(onChange);
  };
}

function readReduceTransparency(): boolean {
  return reduceTransparencyValue;
}

export function useReduceTransparency(): boolean {
  return useSyncExternalStore(subscribeReduceTransparency, readReduceTransparency, readReduceTransparency);
}

export function isNativeLiquidGlassReady(): boolean {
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
  /** Android 12+ 使用 Kyant0/AndroidLiquidGlass 采样指定 sibling nativeID 视图 */
  backdropSourceId?: string;
  /** 切换页面或内容变更时触发 Android Backdrop 重录 */
  backdropRefreshKey?: string;
  style?: StyleProp<ViewStyle>;
}

export interface GlassGroupProps {
  children?: ReactNode;
  /** iOS 26 液态玻璃相邻元素融合距离（pt） */
  spacing?: number;
  style?: StyleProp<ViewStyle>;
}

function resolveNativeGlassTint(variant: GlassVariant, dark: boolean): string {
  // iOS 26+ UIGlassEffect 自带光学磨砂与边缘折射，过高的底色透明度会盖住折射层次。
  switch (variant) {
    case 'darkCircle':
    case 'darkPill':
      return 'rgba(20, 32, 35, 0.18)';
    case 'scenePill':
      return dark ? 'rgba(28, 28, 30, 0.16)' : 'rgba(255, 250, 240, 0.22)';
    case 'menu':
      return dark ? 'rgba(40, 40, 43, 0.30)' : 'rgba(255, 252, 245, 0.36)';
    case 'toast':
      return dark ? 'rgba(40, 40, 43, 0.28)' : 'rgba(255, 252, 245, 0.34)';
    case 'pill':
      return dark ? 'rgba(40, 40, 43, 0.16)' : 'rgba(255, 250, 240, 0.20)';
    case 'lightCircle':
      return dark ? 'rgba(40, 40, 43, 0.12)' : 'rgba(255, 250, 240, 0.16)';
    case 'dock':
    default:
      return dark ? 'rgba(40, 40, 43, 0.14)' : 'rgba(255, 250, 240, 0.18)';
  }
}

function resolveTint(variant: GlassVariant, dark: boolean): string {
  switch (variant) {
    case 'darkCircle':
    case 'darkPill':
      return 'rgba(20, 32, 35, 0.28)';
    case 'scenePill':
      return dark ? 'rgba(28, 28, 30, 0.38)' : 'rgba(255, 250, 240, 0.56)';
    case 'menu':
      return dark ? 'rgba(40, 40, 43, 0.78)' : 'rgba(255, 252, 245, 0.80)';
    case 'toast':
      return dark ? 'rgba(40, 40, 43, 0.76)' : 'rgba(255, 252, 245, 0.78)';
    case 'pill':
      return dark ? 'rgba(40, 40, 43, 0.64)' : 'rgba(255, 250, 240, 0.68)';
    case 'lightCircle':
      return dark ? 'rgba(40, 40, 43, 0.50)' : 'rgba(255, 250, 240, 0.58)';
    case 'dock':
    default:
      return dark ? 'rgba(40, 40, 43, 0.62)' : 'rgba(255, 250, 240, 0.68)';
  }
}

function resolveBorder(variant: GlassVariant, dark: boolean): string {
  switch (variant) {
    case 'darkCircle':
    case 'darkPill':
      return 'rgba(255, 242, 213, 0.28)';
    case 'scenePill':
      return dark ? 'rgba(233, 231, 227, 0.26)' : 'rgba(255, 252, 245, 0.82)';
    case 'lightCircle':
      return dark ? 'rgba(233, 231, 227, 0.16)' : 'rgba(233, 224, 205, 0.78)';
    default:
      return dark ? 'rgba(233, 231, 227, 0.15)' : 'rgba(233, 224, 205, 0.90)';
  }
}

export function GlassGroup({ children, spacing = 10, style }: GlassGroupProps) {
  const reduceTransparency = useReduceTransparency();
  if (!reduceTransparency && isNativeLiquidGlassReady() && GlassContainer) {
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
  backdropSourceId,
  backdropRefreshKey,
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
        ? 'rgba(40, 40, 43, 0.90)'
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

  if (!reduceTransparency && isNativeLiquidGlassReady()) {
    // 原生 GlassView 不叠加描边与 overflow:hidden，保留 UIKit 液态玻璃的高光折射边缘。
    return (
      <GlassView
        glassEffectStyle={resolvedGlassStyle}
        tintColor={resolveNativeGlassTint(variant, isDarkScheme)}
        isInteractive={isInteractive}
        colorScheme={useDark ? 'dark' : 'light'}
        style={[{ borderRadius, boxShadow }, style]}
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

  if (!reduceTransparency && backdropSourceId && isAndroidBackdropReady()) {
    const blurRadiusDp = variant === 'dock' ? 10 : 12;
    const refractionHeightDp = variant === 'dock' ? 16 : 12;
    const refractionAmountDp = variant === 'dock' ? 28 : 20;
    return (
      <View style={[{ borderRadius }, style]}>
        <AndroidBackdropSurface
          sourceNativeId={backdropSourceId}
          refreshKey={backdropRefreshKey}
          borderRadius={borderRadius}
          tintColor={resolveNativeGlassTint(variant, isDarkScheme)}
          fallbackColor={solidBg}
          isDark={useDark}
          blurRadiusDp={blurRadiusDp}
          refractionHeightDp={refractionHeightDp}
          refractionAmountDp={refractionAmountDp}
          depthEffect
          highlightAlpha={useDark ? 0.55 : 0.88}
          shadowAlpha={useDark ? 0.34 : 0.14}
          style={StyleSheet.absoluteFill}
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
});
