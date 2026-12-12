/**
 * 页面背景容器：统一消费语义背景色（已移除点阵手账纹理，保留组件名以兼容各页面引用）。
 */
import { StyleSheet, View, type ViewProps } from 'react-native';

import { useTheme } from '@/ui/theme/ThemeProvider';

export function DotPaper({ style, children, ...rest }: ViewProps) {
  const { colors, surfaces } = useTheme();
  return (
    <View
      style={[styles.root, { backgroundColor: colors.background, backgroundImage: surfaces.paper }, style]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
