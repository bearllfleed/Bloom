/**
 * 字体可用性上下文与按语言动态解析的衬线字体 hook。
 * 独立于 AppText 导出，避免仅 mock AppText 的组件测试缺失 hook。
 */
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import type { TextStyle } from 'react-native';

import { useLocale } from '@/i18n';
import { resolveFormFontFamily } from '@/ui/tokens';

export const CustomFontsAvailableContext = createContext(true);

export function FontAvailabilityProvider({ available, children }: { available: boolean; children: ReactNode }) {
  return <CustomFontsAvailableContext.Provider value={available}>{children}</CustomFontsAvailableContext.Provider>;
}

/** 供表单、年度分享图等衬线文案动态获取当前语言对应的衬线字体样式。 */
export function useFormFontStyle(): TextStyle {
  const locale = useLocale();
  const customFontsAvailable = useContext(CustomFontsAvailableContext);
  return useMemo(
    () => ({
      fontFamily: resolveFormFontFamily(locale, customFontsAvailable),
      ...(locale === 'en' ? { letterSpacing: 0 } : undefined),
    }),
    [customFontsAvailable, locale],
  );
}
