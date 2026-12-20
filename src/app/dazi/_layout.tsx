/**
 * 搭子路由组：仅开发内测可进入（__DEV__ && isDevToolsEnabled），非开发访问直接重定向回首页。
 */
import { Redirect, Stack } from 'expo-router';

import { isDaziEnabled } from '@/features/dazi/gate';
import { useTheme } from '@/ui/theme/ThemeProvider';

export default function DaziLayout() {
  const { colors } = useTheme();
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="index" options={{ fullScreenGestureEnabled: false }} />
      <Stack.Screen name="[id]" options={{ fullScreenGestureEnabled: false }} />
    </Stack>
  );
}
