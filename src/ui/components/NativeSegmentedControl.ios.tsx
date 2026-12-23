/**
 * iOS 原生 SwiftUI Segmented Picker（@expo/ui）：
 * - 在 iOS 26 / 27 上由 UIKit / SwiftUI 直接渲染苹果原生液态玻璃分段控件（UISegmentedControl），
 *   具备系统级光学折射放大透镜、原生阻尼拖动与触感，零 JS 动画帧开销；
 * - 不叠加自定义背景或 selectedSegmentTintColor，避免遮挡原生玻璃高光折射层。
 */
import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { controlSize, disabled as disabledModifier, labelsHidden, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { useTheme } from '@/ui/theme/ThemeProvider';

import type { NativeSegmentedControlProps } from './NativeSegmentedControl';

export function NativeSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  surface = 'default',
  optimistic = true,
  deferChange = false,
  controlHeight = 44,
}: NativeSegmentedControlProps<T>) {
  const { scheme } = useTheme();
  const resolvedScheme = surface === 'focus' ? 'dark' : scheme;
  const [resetTick, setResetTick] = useState(0);
  const latestValueRef = useRef(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latestValueRef.current = value;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [value]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const modifiers = useMemo(
    () => [
      pickerStyle('segmented'),
      labelsHidden(),
      controlSize(controlHeight >= 44 ? 'large' : 'regular'),
      ...(disabled ? [disabledModifier(true)] : []),
    ],
    [controlHeight, disabled],
  );

  const handleSelectionChange = (selection: string) => {
    const matched = options.find((o) => o.value === selection);
    if (!matched || disabled || matched.disabled) {
      setResetTick((t) => t + 1);
      return;
    }
    if (matched.value === latestValueRef.current) return;
    const before = latestValueRef.current;
    if (deferChange) {
      startTransition(() => onChange(matched.value));
    } else {
      onChange(matched.value);
    }
    // 非乐观模式（如新建项目切换记录方式需弹面板确认）若外部未改 value，轻延后复位原生选中态。
    if (!optimistic) {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (latestValueRef.current === before) {
          setResetTick((t) => t + 1);
        }
      }, 120);
    }
  };

  return (
    <Host alignment="center" colorScheme={resolvedScheme} style={[styles.host, { height: controlHeight }]}>
      <Picker
        key={resetTick}
        label=""
        selection={value}
        onSelectionChange={(next) => handleSelectionChange(String(next))}
        modifiers={modifiers}
      >
        {options.map((option) => (
          <Text key={option.value} modifiers={[tag(option.value)]}>
            {option.label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    width: '100%',
    alignSelf: 'stretch',
  },
});
