/**
 * 顶栏（设计规范第 8 节）：高 56；左侧返回，中间标题，右侧操作。普通页面使用无底色图标。
 * 内容滚动后显示 1px 分隔线（由 scrolled 控制）。
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { translate } from '@/i18n/core';
import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset } from '@/ui/tokens';

import { AppText } from './AppText';

export function RoundIconButton({ icon, onPress, label }: { icon: UiIconName; onPress: () => void; label: string }) {
  const { colors } = useTheme();
  const primary = icon === 'plus';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.round, { opacity: pressed ? 0.8 : 1 }]}
    >
      <Icon name={icon} size={20} color={primary ? colors.primary : colors.text} />
    </Pressable>
  );
}

export interface TopBarProps {
  title?: string;
  onBack?: () => void;
  right?: ReactNode;
  wideActions?: boolean;
  scrolled?: boolean;
}

export function TopBar({ title, onBack, right, wideActions = false, scrolled = false }: TopBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.root, { paddingTop: insets.top, borderBottomColor: scrolled ? colors.hairline : 'transparent' }]}
    >
      <View style={styles.bar}>
        <View style={[styles.side, wideActions && styles.wideSide]}>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={translate('a11y.back', { ns: 'common' })}
              onPress={onBack}
              hitSlop={4}
              style={({ pressed }) => [styles.plainBack, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name="back" size={22} />
            </Pressable>
          ) : null}
        </View>
        <AppText variant="title2" numberOfLines={1} style={styles.title} accessibilityRole="header">
          {title}
        </AppText>
        <View style={[styles.side, wideActions && styles.wideSide, styles.right]}>{right}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: inset.page },
  side: { width: 64, flexDirection: 'row', alignItems: 'center', gap: 4 },
  wideSide: { width: 98 },
  right: { justifyContent: 'flex-end' },
  title: { flex: 1, textAlign: 'center' },
  plainBack: { width: 48, height: 48, justifyContent: 'center' },
  round: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
