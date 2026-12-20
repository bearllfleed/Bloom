/**
 * 顶栏（设计规范第 8 节）：高 56；左侧 40pt 液态玻璃圆形返回按钮，中间标题，右侧操作（GlassGroup 协同）。
 * 内容滚动后显示 1px 分隔线（由 scrolled 控制）。
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset } from '@/ui/tokens';
import { GlassGroup, GlassSurface } from '@/ui/windowJournal/GlassSurface';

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
      <GlassSurface variant="lightCircle" borderRadius={20} isInteractive style={styles.roundGlass}>
        <Icon name={icon} size={20} color={primary ? colors.primary : colors.text} />
      </GlassSurface>
    </Pressable>
  );
}

export interface TopBarProps {
  title?: string;
  onBack?: () => void;
  right?: ReactNode;
  scrolled?: boolean;
  plain?: boolean;
}

export function TopBar({ title, onBack, right, scrolled = false, plain = false }: TopBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.root, { paddingTop: insets.top, borderBottomColor: scrolled ? colors.hairline : 'transparent' }]}
    >
      <View style={styles.bar}>
        <View style={[styles.side, plain && styles.plainSide]}>
          {onBack ? (
            plain ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回"
                onPress={onBack}
                hitSlop={4}
                style={({ pressed }) => [styles.plainBack, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Icon name="back" size={22} />
              </Pressable>
            ) : (
              <RoundIconButton icon="back" onPress={onBack} label="返回" />
            )
          ) : null}
        </View>
        <AppText variant="title2" numberOfLines={1} style={styles.title} accessibilityRole="header">
          {title}
        </AppText>
        <GlassGroup spacing={8} style={[styles.side, plain && styles.plainSide, styles.right]}>
          {right}
        </GlassGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: inset.page },
  side: { width: 98, flexDirection: 'row', alignItems: 'center', gap: 4 },
  plainSide: { width: 64 },
  right: { justifyContent: 'flex-end' },
  title: { flex: 1, textAlign: 'center' },
  plainBack: { width: 48, height: 48, justifyContent: 'center' },
  round: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundGlass: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
