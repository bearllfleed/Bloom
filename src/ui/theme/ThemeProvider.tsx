/**
 * 主题：根据「外观」偏好（跟随系统 / 浅色 / 深色）提供语义颜色，并携带当前生效语言。
 * 组件通过 useTheme() 取色；语言切换时所有订阅 useTheme() 的界面也会同步重绘。
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { useLocale, type AppLocale } from '@/i18n';
import { effectiveAppearance, type CheckinEffect, type ThemeId } from '@/domain/membership/appearance';
import { useAppearancePro } from '@/stores/appearanceAccess';
import { usePrefs } from '@/stores/prefsStore';
import { themeFor, type ColorScheme } from '@/ui/tokens';

export type Theme = ReturnType<typeof themeFor> & { locale: AppLocale; checkinEffect: CheckinEffect };

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const appearance = usePrefs((s) => s.appearance);
  const locale = useLocale();
  const scheme: ColorScheme = appearance === 'system' ? (system === 'dark' ? 'dark' : 'light') : appearance;
  const { theme, effect } = effectiveAppearance(
    usePrefs((s) => s.themeColor),
    usePrefs((s) => s.checkinEffect),
    useAppearancePro(),
  );
  const value = useMemo(
    () => ({ ...themeFor(scheme, theme), locale, checkinEffect: effect }),
    [locale, scheme, theme, effect],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme 必须在 ThemeProvider 内使用');
  return theme;
}

export function ThemePreview({ id, scheme, children }: { id: ThemeId; scheme: ColorScheme; children: ReactNode }) {
  const locale = useLocale();
  const value = useMemo<Theme>(
    () => ({ ...themeFor(scheme, id), locale, checkinEffect: 'classic' }),
    [scheme, id, locale],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
