/**
 * App 侧 i18n 绑定层：提供 React 重绘订阅与延迟设备语言读取。
 * 注意：领域层（src/domain）不可导入此文件，请改用 @/i18n/core 或 @/i18n/locale。
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { TOptions } from 'i18next';

import { getCurrentLocale, i18n, setCurrentLocale, subscribeLocale, translate, translateArray } from './core';
import { resolveEffectiveLocale, type AppLocale, type LanguagePreference, type SystemLocaleLike } from './locale';
import type { I18nNamespace } from './resources';

export { getCurrentLocale, i18n, setCurrentLocale, subscribeLocale, translate, translateArray } from './core';
export {
  DEFAULT_FALLBACK_LOCALE,
  isAppLocale,
  isChineseLocale,
  isLanguagePreference,
  matchLocaleTag,
  matchSystemLocale,
  resolveEffectiveLocale,
  resolveSystemLocale,
  SUPPORTED_LOCALES,
  type AppLocale,
  type LanguagePreference,
  type SystemLocaleLike,
} from './locale';
export { DEFAULT_NS, I18N_NAMESPACES, resources, type I18nNamespace } from './resources';

/** 延迟安全读取设备当前系统语言列表（兼容 mock 了 react-native 的轻量单测环境）。 */
export function getDeviceLocales(): readonly SystemLocaleLike[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-localization') as { getLocales?: () => readonly SystemLocaleLike[] };
    return typeof mod.getLocales === 'function' ? mod.getLocales() : [];
  } catch {
    return [];
  }
}

/** 按当前偏好与系统语言同步生效 locale；返回解析后的语言及是否发生了切换。 */
export function syncLanguagePreference(
  preference: LanguagePreference,
  systemLocales?: readonly SystemLocaleLike[],
): { locale: AppLocale; changed: boolean } {
  const effective = resolveEffectiveLocale(preference, systemLocales ?? getDeviceLocales());
  const changed = setCurrentLocale(effective);
  return { locale: effective, changed };
}

/** 订阅当前生效语言，切换语言时自动触发组件重绘（不依赖外部 Provider）。 */
export function useLocale(): AppLocale {
  return useSyncExternalStore(subscribeLocale, getCurrentLocale, getCurrentLocale);
}

/** 订阅当前语言并返回与当前 locale 绑定的翻译函数。 */
export function useT(defaultNs?: I18nNamespace) {
  const locale = useLocale();
  const t = useCallback(
    (key: string, options?: TOptions & { ns?: I18nNamespace; lng?: AppLocale }) =>
      translate(key, {
        ...(defaultNs ? { ns: defaultNs } : undefined),
        lng: locale,
        ...options,
      }),
    [defaultNs, locale],
  );
  const tArray = useCallback(
    (key: string, options?: { ns?: I18nNamespace; lng?: AppLocale }) =>
      translateArray(key, {
        ...(defaultNs ? { ns: defaultNs } : undefined),
        lng: locale,
        ...options,
      }),
    [defaultNs, locale],
  );
  return { t, tArray, locale, i18n };
}
