/**
 * 根布局专用的系统语言动态监听（依赖 expo-localization 的 useLocales）。
 * 独立于 @/i18n 入口，避免轻量组件测试因 mock react-native 而触发 expo-localization 原生链加载。
 */
import { useLocales } from 'expo-localization';
import { useEffect } from 'react';

import { syncLanguagePreference } from './index';
import type { AppLocale, LanguagePreference } from './locale';

export function useSystemLocaleSync(
  preference: LanguagePreference,
  onLocaleChanged?: (locale: AppLocale) => void,
): void {
  const deviceLocales = useLocales();
  useEffect(() => {
    const { locale, changed } = syncLanguagePreference(preference, deviceLocales);
    if (changed) onLocaleChanged?.(locale);
  }, [deviceLocales, onLocaleChanged, preference]);
}
