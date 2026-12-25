import { useId } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { AppText } from '@/ui/components/AppText';
import { useFormFontStyle } from '@/ui/components/formFont';
import { LiquidGlassTabs } from '@/ui/components/LiquidGlassTabs';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily } from '@/ui/tokens';
import { useReduceTransparency } from '@/ui/windowJournal/GlassSurface';

function Glaze({ action = false }: { action?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { scheme } = useTheme();
  const dark = scheme === 'dark';
  const shades = action
    ? ['#718873', '#496a4c', '#405e43', '#567453']
    : dark
      ? ['#304745', '#203838', '#283933', '#37443b']
      : ['#f9f7ee', '#e1e8d7', '#f3efdc', '#fcf8f0'];
  return (
    <View pointerEvents="none" style={styles.glaze}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1={action ? '48%' : '0%'} y1="0%" x2={action ? '49%' : '95%'} y2="100%">
            {shades.map((color, i) => (
              <Stop key={color} offset={i / 3} stopColor={color} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      <View style={[styles.rim, dark && { borderTopColor: '#ffffff35' }]} />
    </View>
  );
}

export function FormTabs<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  optimistic = true,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
  optimistic?: boolean;
}) {
  return (
    <View style={styles.tabsWrap}>
      <LiquidGlassTabs
        options={options}
        value={value}
        onChange={onChange}
        disabled={disabled}
        height={48}
        padding={4}
        tone="sage"
        itemRole="tab"
        optimistic={optimistic}
      />
    </View>
  );
}

export function FormAction({
  label,
  onPress,
  disabled = false,
  wide = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  const reduced = useReduceTransparency();
  const formFont = useFormFontStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        { width: wide ? '76%' : '62%', opacity: disabled ? 0.48 : pressed ? 0.82 : 1 },
      ]}
    >
      {!reduced && <Glaze action />}
      <AppText style={[styles.label, formFont]} color="#fffdf6">
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabsWrap: {
    marginVertical: 6,
  },
  glaze: { ...StyleSheet.absoluteFill, borderRadius: 28, overflow: 'hidden' },
  rim: {
    ...StyleSheet.absoluteFill,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#887e6124',
    borderTopColor: '#ffffffba',
    boxShadow: 'inset 0 1px 2px #ffffff52, inset 0 -1px 2px #6a653420',
  },
  action: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 28,
    backgroundColor: '#405f44',
    boxShadow: '0 4px 9px #31452b26',
    paddingVertical: 8,
  },
  label: {
    fontFamily: fontFamily.form,
    fontWeight: '400',
    fontSize: 17,
    lineHeight: 25,
    letterSpacing: 3,
    paddingLeft: 3,
  },
});
