import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';

import type { AndroidBackdropSurfaceProps } from './AndroidBackdropSurface';

interface BloomLiquidGlassModuleShape {
  sdkInt: number;
  supportsBlur: boolean;
  supportsLens: boolean;
}

interface NativeSurfaceProps {
  sourceNativeId: string;
  overlayNativeId?: string;
  refreshKey?: string;
  borderRadius: number;
  tintColor: string;
  fallbackColor: string;
  isDark: boolean;
  blurRadiusDp: number;
  refractionHeightDp: number;
  refractionAmountDp: number;
  depthEffect: boolean;
  chromaticAberration: boolean;
  trackPosition: boolean;
  highlightAlpha: number;
  shadowAlpha: number;
  style?: AndroidBackdropSurfaceProps['style'];
}

let cachedModule: BloomLiquidGlassModuleShape | null | undefined;

function getModule(): BloomLiquidGlassModuleShape | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    cachedModule = requireOptionalNativeModule<BloomLiquidGlassModuleShape>('BloomLiquidGlass');
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

export function isAndroidBackdropReady(): boolean {
  return Boolean(getModule()?.supportsBlur);
}

export function isAndroidLensReady(): boolean {
  return Boolean(getModule()?.supportsLens);
}

const NativeSurface: ComponentType<NativeSurfaceProps> | null = (() => {
  if (!isAndroidBackdropReady()) return null;
  try {
    return requireNativeView<NativeSurfaceProps>('BloomLiquidGlass', 'BloomGlassSurfaceView');
  } catch {
    return null;
  }
})();

export function AndroidBackdropSurface({
  sourceNativeId,
  overlayNativeId,
  refreshKey,
  borderRadius,
  tintColor,
  fallbackColor,
  isDark,
  blurRadiusDp,
  refractionHeightDp,
  refractionAmountDp,
  depthEffect = true,
  chromaticAberration = false,
  trackPosition = false,
  highlightAlpha = 0.8,
  shadowAlpha = 0.16,
  style,
}: AndroidBackdropSurfaceProps) {
  if (!NativeSurface) return null;

  return (
    <NativeSurface
      sourceNativeId={sourceNativeId}
      overlayNativeId={overlayNativeId}
      refreshKey={refreshKey}
      borderRadius={borderRadius}
      tintColor={tintColor}
      fallbackColor={fallbackColor}
      isDark={isDark}
      blurRadiusDp={blurRadiusDp}
      refractionHeightDp={refractionHeightDp}
      refractionAmountDp={refractionAmountDp}
      depthEffect={depthEffect}
      chromaticAberration={chromaticAberration}
      trackPosition={trackPosition}
      highlightAlpha={highlightAlpha}
      shadowAlpha={shadowAlpha}
      style={style}
    />
  );
}
