/**
 * 确认框：居中卡片，标题 + 说明 + 两个操作按钮（已移除插画）。
 * 危险操作的确认按钮用危险色文字；点遮罩等同"取消"。
 */
import { Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';

import { overlay, type DialogSpec } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space, spring } from '@/ui/tokens';

export function DialogView({ dialog }: { dialog: DialogSpec }) {
  const { colors, surfaces } = useTheme();
  const reduced = useMotionReduced();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 340 || fontScale > 1.2 || Math.max(dialog.cancelLabel.length, dialog.confirmLabel.length) > 6;

  const content = (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(160)}
      style={[StyleSheet.absoluteFill, styles.center]}
    >
      <Pressable
        accessible={false}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        onPress={() => overlay.closeDialog(false)}
      />
      <Animated.View
        entering={
          reduced
            ? FadeIn.duration(160)
            : ZoomIn.springify()
                .damping(spring.soft.damping)
                .stiffness(spring.soft.stiffness)
                .mass(spring.soft.mass)
                .withInitialValues({ transform: [{ scale: 0.92 }] })
        }
        accessibilityViewIsModal
        onAccessibilityEscape={() => overlay.closeDialog(false)}
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: colors.cardEdge,
            boxShadow: surfaces.raised,
          },
        ]}
      >
        <AppText variant="title3" align="center">
          {dialog.title}
        </AppText>
        {dialog.message ? (
          <ScrollView style={styles.message} bounces={false} showsVerticalScrollIndicator={false}>
            <AppText variant="callout" tone="secondary" align="center">
              {dialog.message}
            </AppText>
          </ScrollView>
        ) : null}
        <View style={[styles.actions, stacked && styles.stacked]}>
          <CandyButton
            label={dialog.cancelLabel}
            variant="secondary"
            size="md"
            style={stacked ? undefined : styles.flex}
            onPress={() => overlay.closeDialog(false)}
          />
          <CandyButton
            label={dialog.confirmLabel}
            variant={dialog.destructive ? 'danger' : 'primary'}
            size="md"
            style={stacked ? undefined : styles.flex}
            onPress={() => overlay.closeDialog(true)}
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
  // Android 的独立窗口让系统返回键和 TalkBack 焦点都留在确认框内。
  if (Platform.OS !== 'android') return content;
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => overlay.closeDialog(false)}>
      {content}
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', padding: space.xxxl },
  card: {
    width: '100%',
    maxWidth: 320,
    maxHeight: '100%',
    borderRadius: radius.card + 4,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.xl,
    alignItems: 'center',
    gap: space.md,
  },
  actions: { flexDirection: 'row', gap: 10, marginTop: space.xs, alignSelf: 'stretch' },
  flex: { flex: 1 },
  message: { flexGrow: 0, alignSelf: 'stretch' },
  stacked: { flexDirection: 'column' },
});
