/**
 * 页面背景容器：统一消费窗边纸色（日间 #FFFAF0 / 夜间 #15282B）。
 */
import { StyleSheet, View, type ViewProps } from 'react-native';

import { useTheme } from '@/ui/theme/ThemeProvider';

export function DotPaper({ style, children, ...rest }: ViewProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.root, { backgroundColor: colors.background }, style]} {...rest}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
