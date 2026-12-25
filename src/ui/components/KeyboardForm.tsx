import { useRef, type ComponentRef, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewProps,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { useOverlayStore } from '@/stores/overlayQueue';
import { useKeyboardHeight } from '@/ui/motion/useKeyboardHeight';
import { translate } from '@/i18n/core';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { hitTarget, space } from '@/ui/tokens';

export const keyboardScrollProps = {
  keyboardShouldPersistTaps: 'handled',
  keyboardDismissMode: Platform.OS === 'ios' ? 'interactive' : 'on-drag',
} as const;

export const dismissOnBlank = {
  onStartShouldSetResponder: () => Keyboard.isVisible(),
  onResponderRelease: () => Keyboard.dismiss(),
};

export function KeyboardScrollView({ onLayout, ...props }: ScrollViewProps) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const revealInput = () => {
    const viewport = scroll.current;
    const input = TextInput.State.currentlyFocusedInput();
    if (!viewport || !input || !viewport.contains(input)) return;
    const bounds = viewport.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const overflow = field.bottom + space.lg - bounds.bottom;
    if (overflow > 0 && field.height + space.lg <= bounds.height) {
      viewport.scrollTo({ y: viewport.scrollTop + overflow, animated: false });
    }
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      {...keyboardScrollProps}
      {...props}
      ref={scroll}
      onLayout={(event) => {
        onLayout?.(event);
        if (TextInput.State.currentlyFocusedInput()) requestAnimationFrame(revealInput);
      }}
    />
  );
}

export function KeyboardDismissBar() {
  const { colors } = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: colors.card, borderTopColor: colors.hairline }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={translate('a11y.dismissKeyboard', { ns: 'common' })}
        onPress={() => Keyboard.dismiss()}
        style={({ pressed }) => [styles.button, { opacity: pressed ? 0.55 : 1 }]}
      >
        <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.link} strokeWidth={1.7}>
          <Rect x={1.5} y={2.5} width={21} height={13} rx={2.5} />
          <Path
            d="M5.5 6.5h.1m3.1 0h.1m3.1 0h.1m3.1 0h.1m3.1 0h.1M6.9 9.4H7m3.2 0h.1m3.3 0h.1m3.2 0h.1M8.5 12.3h7M8.5 18.5 12 21.5l3.5-3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Pressable>
    </View>
  );
}

export function KeyboardForm({ children }: { children: ReactNode }) {
  const covered = useOverlayStore((state) => state.sheets.length > 0 || !!state.dialog || !!state.menu);
  const keyboard = useKeyboardHeight();
  return (
    <KeyboardAvoidingView enabled={!covered} behavior="padding" style={styles.form} {...dismissOnBlank}>
      {children}
      {!covered && keyboard > 0 ? <KeyboardDismissBar /> : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  form: { flex: 1 },
  bar: { alignItems: 'flex-end', paddingHorizontal: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  button: { width: hitTarget, height: hitTarget, alignItems: 'center', justifyContent: 'center' },
});
