/**
 * 确认框：居中卡片，标题 + 说明 + 两个操作按钮（已移除插画）。
 * 危险操作的确认按钮用危险色文字；点遮罩等同"取消"。
 */
import { Pressable, StyleSheet, View } from 'react-native';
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
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(160)}
      style={[StyleSheet.absoluteFill, styles.center]}
    >
      <Pressable
        accessibilityLabel="关闭"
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
        style={[
          styles.card,
          { backgroundColor: colors.card, backgroundImage: surfaces.glass, boxShadow: surfaces.raised },
        ]}
      >
        <AppText variant="title3" align="center">
          {dialog.title}
        </AppText>
        {dialog.message ? (
          <AppText variant="callout" tone="secondary" align="center">
            {dialog.message}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          <CandyButton
            label={dialog.cancelLabel}
            variant="secondary"
            size="md"
            style={styles.flex}
            onPress={() => overlay.closeDialog(false)}
          />
          <CandyButton
            label={dialog.confirmLabel}
            variant={dialog.destructive ? 'danger' : 'primary'}
            size="md"
            style={styles.flex}
            onPress={() => overlay.closeDialog(true)}
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', padding: space.xxxl },
  card: {
    width: '100%',
    maxWidth: 320,
    borderRadius: radius.card + 4,
    padding: space.xxl,
    alignItems: 'center',
    gap: space.md,
  },
  actions: { flexDirection: 'row', gap: space.md, marginTop: space.sm, alignSelf: 'stretch' },
  flex: { flex: 1 },
});
