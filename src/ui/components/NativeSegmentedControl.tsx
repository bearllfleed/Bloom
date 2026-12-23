import type { LiquidGlassTabOption, LiquidGlassTabsSurface, LiquidGlassTabsTone } from './LiquidGlassTabs';

export interface NativeSegmentedControlProps<T extends string> {
  options: readonly LiquidGlassTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
  tone?: LiquidGlassTabsTone;
  surface?: LiquidGlassTabsSurface;
  optimistic?: boolean;
  deferChange?: boolean;
  controlHeight?: number;
}

export function NativeSegmentedControl<T extends string>(_props: NativeSegmentedControlProps<T>) {
  return null;
}
