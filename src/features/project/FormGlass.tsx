import { useId, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily } from '@/ui/tokens';
import { GlassSurface, useReduceTransparency } from '@/ui/windowJournal/GlassSurface';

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
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const [width, setWidth] = useState(0);
  const slot = (width - 8) / options.length;
  const x = slot * options.findIndex((item) => item.value === value);
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: withTiming(x, { duration: reduced ? 0 : 270 }) }],
  }));
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { backgroundColor: colors.weak }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <Glaze />
      {slot > 0 && (
        <Animated.View pointerEvents="none" style={[styles.thumb, { width: slot }, motion]}>
          <GlassSurface borderRadius={24} variant="pill" style={styles.lens} />
        </Animated.View>
      )}
      {options.map((item) => (
        <Pressable
          key={item.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: item.value === value, disabled }}
          disabled={disabled}
          style={styles.tab}
          onPress={() => {
            if (item.value !== value) {
              haptics.selection();
              onChange(item.value);
            }
          }}
        >
          <AppText
            variant="callout"
            numberOfLines={1}
            color={item.value === value ? colors.primary : colors.textSecondary}
            style={item.value === value ? styles.bold : undefined}
          >
            {item.label}
          </AppText>
        </Pressable>
      ))}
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
      <AppText style={styles.label} color="#fffdf6">
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    borderRadius: 28,
    paddingHorizontal: 4,
    marginVertical: 6,
    boxShadow: '0 2px 6px #60472412',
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
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 46, paddingVertical: 8 },
  thumb: { position: 'absolute', left: 4, top: 4, bottom: 4 },
  lens: { flex: 1, borderWidth: 1, borderColor: '#ffffff80', boxShadow: '0 2px 5px #372a161f' },
  bold: { fontWeight: '600' },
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
