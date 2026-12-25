/**
 * 底部面板（设计规范第 8 节、动效 M15）：顶部圆角 28、抓手 36×5、遮罩墨色 30%。
 * 键盘弹出时整体上移；系统已经把窗口缩小的部分不再重复上移。
 */
import { useCallback, useEffect, useRef } from 'react';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { BlurView } from 'expo-blur';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
import { useReduceTransparency } from '@/ui/windowJournal/GlassSurface';
import { translate } from '@/i18n/core';
import { overlay, useOverlayStore, type SheetSpec } from '@/stores/overlayQueue';
import { dismissOnBlank, KeyboardDismissBar } from '@/ui/components/KeyboardForm';
import { curves, springs, timing, useMotionReduced } from '@/ui/motion';
import { sheetReleaseDuration, shouldDismissSheet } from '@/ui/motion/sheetRelease';
import { useKeyboardHeight } from '@/ui/motion/useKeyboardHeight';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { focusPalette, radius } from '@/ui/tokens';

export function SheetView({ sheet }: { sheet: SheetSpec }) {
  const { colors, scheme, surfaces } = useTheme();
  const reduceTransparency = useReduceTransparency();
  const frost = sheet.surface === 'measurement' && !reduceTransparency;
  const isFocus = sheet.surface === 'focus';
  const panelBg = isFocus ? focusPalette.sheet : scheme === 'dark' ? colors.card : colors.background;
  const panelEdge = isFocus ? focusPalette.hairline : colors.cardEdge;
  const handleBg = isFocus ? focusPalette.hairline : colors.hairline;
  const scrimBg = isFocus ? 'rgba(6, 15, 18, 0.64)' : colors.scrim;
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const reduced = useMotionReduced();
  const height = useSharedValue(screenHeight);
  const progress = useSharedValue(1);
  const origin = useSharedValue(0);
  const closing = useSharedValue(false);
  const requested = useRef(false);
  const topmost = useOverlayStore((state) => state.sheets.at(-1)?.id === sheet.id && !state.dialog && !state.menu);
  const keyboardVisible = useKeyboardHeight() > 0 && topmost;

  useEffect(() => {
    if (!requested.current) progress.value = reduced ? withTiming(0, timing.reduced) : withSpring(0, springs.soft);
  }, [progress, reduced]);

  const animateClose = useCallback(
    (releaseMs?: number) => {
      if (requested.current) return;
      requested.current = true;
      closing.value = true;
      Keyboard.dismiss();
      const id = sheet.id;
      const exit =
        releaseMs === undefined || reduced ? timing.sheetOut : { duration: releaseMs, easing: curves.sheetRelease };
      progress.value = withTiming(1, reduced ? timing.reduced : exit, (finished) => {
        if (finished) scheduleOnRN(overlay.closeSheet, id);
      });
    },
    [closing, progress, reduced, sheet.id],
  );

  const close = useCallback(() => animateClose(), [animateClose]);
  const tryDismiss = useCallback(
    (releaseMs?: number) => {
      if (requested.current) return;
      if (keyboardVisible || Keyboard.isVisible()) {
        Keyboard.dismiss();
        progress.value = withTiming(0, timing.release);
        return;
      }
      if (sheet.canDismiss && !sheet.canDismiss()) {
        progress.value = withTiming(0, timing.release);
        return;
      }
      animateClose(releaseMs);
    },
    [animateClose, keyboardVisible, progress, sheet],
  );

  useEffect(() => {
    if (!topmost) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      tryDismiss();
      return true;
    });
    return () => subscription.remove();
  }, [topmost, tryDismiss]);

  const pan = usePanGesture({
    enabled: topmost,
    activeOffsetY: 6,
    onActivate: () => {
      'worklet';
      if (closing.value || keyboardVisible) return;
      cancelAnimation(progress);
      origin.value = progress.value;
    },
    onUpdate: (e) => {
      'worklet';
      if (!keyboardVisible && !closing.value)
        progress.value = Math.min(1, Math.max(0, origin.value + e.translationY / height.value));
    },
    onDeactivate: (e) => {
      'worklet';
      if (closing.value) return;
      if (!e.canceled && (keyboardVisible || shouldDismissSheet(height.value, e.translationY, e.velocityY))) {
        const remaining = height.value * (1 - progress.value);
        scheduleOnRN(tryDismiss, sheetReleaseDuration(remaining, e.velocityY));
      } else progress.value = withTiming(0, timing.release);
    },
  });

  const panelStyle = useAnimatedStyle(() => ({
    opacity: reduced ? 1 - progress.value : 1,
    transform: [{ translateY: reduced ? 0 : progress.value * height.value }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));

  return (
    <KeyboardAvoidingView
      enabled={topmost}
      behavior="padding"
      style={[styles.container, { paddingTop: insets.top + 24 }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: scrimBg }, scrimStyle]}>
        <Pressable
          accessible={!keyboardVisible}
          accessibilityLabel={translate('a11y.close', { ns: 'common' })}
          style={StyleSheet.absoluteFill}
          onPress={() => tryDismiss()}
        />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        onLayout={(event) => {
          height.value = Math.max(1, event.nativeEvent.layout.height);
        }}
        {...dismissOnBlank}
        style={[
          styles.panel,
          {
            backgroundColor: frost ? 'transparent' : panelBg,
            boxShadow: surfaces.dock,
            borderTopColor: frost ? '#ffffff65' : panelEdge,
            paddingBottom: keyboardVisible ? 0 : insets.bottom + 16,
          },
          panelStyle,
        ]}
      >
        {frost && (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { overflow: 'hidden', borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
            ]}
          >
            <BlurView
              style={[StyleSheet.absoluteFill, { height: 120 }]}
              intensity={28}
              tint={scheme === 'dark' ? 'dark' : 'light'}
            />
            <Svg width="100%" height="120">
              <Defs>
                <LinearGradient id="paperFade" x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0%" stopColor={panelBg} stopOpacity={0.9} />
                  <Stop offset="100%" stopColor={panelBg} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#paperFade)" />
            </Svg>
            <View style={{ flex: 1, backgroundColor: panelBg }} />
          </View>
        )}
        <GestureDetector gesture={pan}>
          <View style={styles.handleArea}>
            <View style={[styles.handle, { backgroundColor: handleBg }]} />
          </View>
        </GestureDetector>
        {sheet.render(close)}
        {keyboardVisible ? <KeyboardDismissBar /> : null}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
  panel: {
    flexShrink: 1,
    borderTopLeftRadius: radius.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: 20,
  },
  handleArea: { height: 28, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 36, height: 5, borderRadius: 2.5 },
});
