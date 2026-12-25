/**
 * 成就解锁小画签（docs/window-journal/README.md 04 & feedback.md 4.3 / 5）：
 * - 解锁成就时不弹阻塞全屏窗口，也不发出震动与音效；
 * - 在屏幕顶部安全区下方出现轻巧的小画签（单枚「收到了《首次完成》」，多枚「收到了 N 幅画」）；
 * - 绝不覆盖底部 5 秒撤销条；用户主动点开画签进入单幅图鉴时，再触发一次展画音与轻触。
 */
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { achievementById } from '@/domain/achievement/catalog';
import { useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { PetalBurst } from '@/ui/components/PetalBurst';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';

export interface UnlockBookmarkProps {
  ids: readonly string[];
  onOpen: () => void;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 4800;

export function UnlockBookmark({ ids, onOpen, onDismiss }: UnlockBookmarkProps) {
  const { t } = useT('achievement');
  const insets = useSafeAreaInsets();
  const { colors, surfaces } = useTheme();
  const reduced = useMotionReduced();

  useEffect(() => {
    const timer = setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [ids, onDismiss]);

  const first = ids[0] ? achievementById(ids[0]) : null;
  const label =
    ids.length > 1
      ? t('bookmark.multiple', { count: ids.length })
      : first
        ? t('bookmark.single', { name: first.name })
        : t('bookmark.fallback');

  return (
    <View pointerEvents="box-none" style={[styles.anchor, { top: insets.top + 8 }]}>
      <Animated.View
        entering={reduced ? undefined : FadeInUp.duration(220)}
        exiting={reduced ? undefined : FadeOutUp.duration(180)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('bookmark.openA11y', { label })}
          onPress={onOpen}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.hairline,
              boxShadow: surfaces.raised,
            },
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.markWrap}>
            <PoppyMark size={18} color={colors.petal} />
            <PetalBurst trigger={1} count={6} radius={24} delayMs={120} />
          </View>
          <AppText variant="callout" color={colors.text} numberOfLines={1} style={styles.text}>
            {label}
          </AppText>
          <AppText variant="caption" color={colors.primary} style={styles.cta}>
            {t('bookmark.open')}
          </AppText>
          <JournalIcon name="right" size={14} color={colors.primary} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    left: inset.page,
    right: inset.page,
    alignItems: 'center',
    zIndex: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 340,
  },
  markWrap: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  text: {
    fontWeight: '500',
    flexShrink: 1,
  },
  cta: {
    fontWeight: '600',
    marginLeft: 4,
  },
  pressed: {
    opacity: 0.78,
  },
});
