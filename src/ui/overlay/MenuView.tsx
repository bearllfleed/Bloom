/**
 * 悬浮弹出菜单：液态玻璃材质承载，圆角 16，每项图标 + 文字，高 48；从触发控件附近展开。
 */
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { translate } from '@/i18n/core';
import { overlay, type MenuSpec } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius } from '@/ui/tokens';
import { GlassSurface } from '@/ui/windowJournal/GlassSurface';

const ITEM_HEIGHT = 48;
const DEFAULT_MENU_WIDTH = 200;

export function MenuView({ menu }: { menu: MenuSpec }) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const [menuWidth, setMenuWidth] = useState(DEFAULT_MENU_WIDTH);
  const menuHeight = menu.items.length * ITEM_HEIGHT + 8;

  // 菜单尽量紧贴触发元素下方；放不下时完整翻到上方
  const top =
    menu.anchorHeight !== undefined
      ? menu.anchorY + menu.anchorHeight + 8 + menuHeight + 16 > height
        ? Math.max(48, menu.anchorY - menuHeight - 8)
        : menu.anchorY + menu.anchorHeight + 8
      : menu.anchorY + menuHeight + 24 > height
        ? Math.max(48, menu.anchorY - menuHeight - 12)
        : menu.anchorY + 12;

  const horizontalStyle =
    menu.anchorX !== undefined
      ? { left: Math.max(inset.page, Math.min(width - menuWidth - inset.page, menu.anchorX)) }
      : { right: inset.page };

  return (
    <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={StyleSheet.absoluteFill}>
      <Pressable
        accessibilityLabel={translate('a11y.closeMenu', { ns: 'common' })}
        style={StyleSheet.absoluteFill}
        onPress={() => overlay.closeMenu()}
      />
      <Animated.View
        entering={FadeIn.duration(180)}
        onLayout={(e) => {
          const measured = Math.ceil(e.nativeEvent.layout.width);
          if (measured > 0 && measured !== menuWidth) setMenuWidth(measured);
        }}
        style={[styles.menuAnchor, horizontalStyle, { top }]}
      >
        <GlassSurface variant="menu" borderRadius={radius.menu} isInteractive style={styles.menuGlass}>
          {menu.items.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="menuitem"
              onPress={() => {
                overlay.closeMenu();
                item.onPress();
              }}
              style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.accentSofter }]}
            >
              {item.icon ? (
                <Icon name={item.icon} size={20} color={item.destructive ? colors.dangerText : colors.text} />
              ) : null}
              <AppText variant="body" tone={item.destructive ? 'danger' : 'primary'}>
                {item.label}
              </AppText>
            </Pressable>
          ))}
        </GlassSurface>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  menuAnchor: {
    position: 'absolute',
    minWidth: DEFAULT_MENU_WIDTH,
  },
  menuGlass: {
    minWidth: DEFAULT_MENU_WIDTH,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  item: { height: ITEM_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
});
