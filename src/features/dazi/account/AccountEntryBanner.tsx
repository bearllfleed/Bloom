/**
 * 搭子账号与找回小窝横幅入口（供今日页「搭子」视图与独立小窝页复用）：
 * - 直接订阅 useAccountState 并在挂载时幂等调用 accountClient.restore()；
 * - 已登录时显示脱敏邮箱与找回的小窝数量，不再询问「换手机了？」；
 * - 未登录时明确测试小窝与邮箱账号分开使用、不会自动合并。
 */
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { accountCopy } from './copy';
import { accountClient, useAccountState } from './useAccountClient';

export interface AccountEntryBannerProps {
  onPress: () => void;
  compact?: boolean;
}

export function AccountEntryBanner({ onPress, compact = false }: AccountEntryBannerProps) {
  const { colors } = useTheme();
  const state = useAccountState();

  useEffect(() => {
    void accountClient.restore();
  }, []);

  const title = state.identity
    ? `搭子账号 · ${state.identity.maskedEmail}`
    : state.restoring
      ? '搭子账号'
      : state.configured
        ? '登录或注册搭子账号'
        : '找回小窝';

  const subtitle = state.identity
    ? state.overview
      ? `共 ${state.overview.nests.length} 个小窝 · 管理分享与设备`
      : '查看小窝与登录设备'
    : state.restoring
      ? accountCopy.restoringLabel
      : !state.configured
        ? '暂未开启搭子账号，不影响体验小窝'
        : accountCopy.separationNote;

  const accessibilityLabel = state.identity ? `搭子账号，${state.identity.maskedEmail}` : '找回小窝与搭子账号';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={subtitle}
      onPress={onPress}
      style={({ pressed }) => [
        compact ? styles.bannerCompact : styles.banner,
        {
          backgroundColor: colors.card,
          borderColor: colors.cardEdge,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
    >
      <Icon name="lock" size={compact ? 15 : 16} color={colors.link} />
      <View style={styles.textCol}>
        <AppText variant={compact ? 'caption' : 'callout'} numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="caption" tone="muted" numberOfLines={2}>
          {subtitle}
        </AppText>
      </View>
      <Icon name="chevron-right" size={compact ? 15 : 16} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  bannerCompact: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  textCol: { flex: 1, gap: 2 },
});
