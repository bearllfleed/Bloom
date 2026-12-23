import type { StyleProp, ViewStyle } from 'react-native';

export interface AndroidBackdropSurfaceProps {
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
  depthEffect?: boolean;
  chromaticAberration?: boolean;
  trackPosition?: boolean;
  highlightAlpha?: number;
  shadowAlpha?: number;
  style?: StyleProp<ViewStyle>;
}

export function isAndroidBackdropReady(): boolean {
  return false;
}

export function isAndroidLensReady(): boolean {
  return false;
}

export function AndroidBackdropSurface(_props: AndroidBackdropSurfaceProps) {
  return null;
}
