import { requireNativeView } from 'expo';
import { startTransition, type ComponentType } from 'react';
import { StyleSheet } from 'react-native';

import { useTheme } from '@/ui/theme/ThemeProvider';

import { isAndroidBackdropReady } from './AndroidBackdropSurface';
import type { NativeSegmentedControlProps } from './NativeSegmentedControl';

interface NativeTabOption {
  value: string;
  label: string;
  disabled: boolean;
}

interface BloomLiquidGlassTabsNativeProps {
  options: NativeTabOption[];
  selectedValue: string;
  disabled: boolean;
  isDark: boolean;
  accentColor: string;
  idleTextColor: string;
  trackColor: string;
  controlHeight: number;
  optimistic: boolean;
  onSelectionChange?: (event: { nativeEvent: { value: string } }) => void;
  style?: object;
}

const NativeTabs: ComponentType<BloomLiquidGlassTabsNativeProps> | null = (() => {
  if (!isAndroidBackdropReady()) return null;
  try {
    return requireNativeView<BloomLiquidGlassTabsNativeProps>('BloomLiquidGlass', 'BloomLiquidGlassTabsView');
  } catch {
    return null;
  }
})();

export function NativeSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  tone = 'sage',
  surface = 'default',
  optimistic = true,
  deferChange = false,
  controlHeight = 44,
}: NativeSegmentedControlProps<T>) {
  const { colors, scheme } = useTheme();
  if (!NativeTabs) return null;

  const isFocus = surface === 'focus';
  const isDark = isFocus || scheme === 'dark';
  const accentColor = isFocus ? colors.focusGold : tone === 'emphasis' ? colors.emphasis : colors.primary;
  const idleTextColor = isFocus ? colors.focusSecondary : colors.textSecondary;
  const trackColor = isFocus
    ? 'rgba(255, 242, 213, 0.12)'
    : isDark
      ? 'rgba(40, 40, 43, 0.56)'
      : 'rgba(239, 231, 215, 0.62)';

  return (
    <NativeTabs
      options={options.map((o) => ({ value: o.value, label: o.label, disabled: Boolean(o.disabled) }))}
      selectedValue={value}
      disabled={disabled}
      isDark={isDark}
      accentColor={accentColor}
      idleTextColor={idleTextColor}
      trackColor={trackColor}
      controlHeight={controlHeight}
      optimistic={optimistic}
      onSelectionChange={(event) => {
        const next = event.nativeEvent.value;
        const matched = options.find((o) => o.value === next);
        if (!matched || disabled || matched.disabled || matched.value === value) return;
        if (deferChange) {
          startTransition(() => onChange(matched.value));
        } else {
          onChange(matched.value);
        }
      }}
      style={[styles.host, { height: controlHeight }]}
    />
  );
}

const styles = StyleSheet.create({
  host: {
    width: '100%',
    alignSelf: 'stretch',
  },
});
