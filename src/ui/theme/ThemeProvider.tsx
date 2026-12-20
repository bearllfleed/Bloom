/**
 * 主题：根据「外观」偏好（跟随系统 / 浅色 / 深色）提供语义颜色。
 * 组件通过 useTheme() 取色，禁止直接引用色板。
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { usePrefs } from '@/stores/prefsStore';
import { themeFor, type ColorScheme } from '@/ui/tokens';

export type Theme = ReturnType<typeof themeFor>;

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const appearance = usePrefs((s) => s.appearance);
  const scheme: ColorScheme = appearance === 'system' ? (system === 'dark' ? 'dark' : 'light') : appearance;
  const value = useMemo(() => themeFor(scheme), [scheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme 必须在 ThemeProvider 内使用');
  return theme;
}
