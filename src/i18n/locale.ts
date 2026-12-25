/**
 * 语言标识、偏好类型与 BCP-47 系统语言解析（纯 TypeScript，零 React/Expo 依赖）。
 * 可在领域层、服务端、脚本与客户端共享使用。
 */

export const SUPPORTED_LOCALES = ['zh-Hans', 'zh-Hant', 'en'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];
export type LanguagePreference = 'system' | AppLocale;

export const DEFAULT_FALLBACK_LOCALE: AppLocale = 'en';

export interface SystemLocaleLike {
  languageTag?: string | null;
  languageCode?: string | null;
  languageScriptCode?: string | null;
  regionCode?: string | null;
  languageRegionCode?: string | null;
}

const TRADITIONAL_REGIONS = new Set(['TW', 'HK', 'MO']);

export function isAppLocale(value: unknown): value is AppLocale {
  return value === 'zh-Hans' || value === 'zh-Hant' || value === 'en';
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || isAppLocale(value);
}

/** 将单个 BCP-47 字符串（如 zh-TW、zh-Hant-HK、en-US、zh-CN）映射为支持的应用语言；不匹配返回 null。 */
export function matchLocaleTag(raw: string | null | undefined): AppLocale | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replaceAll('_', '-');
  const parts = normalized.split('-').filter(Boolean);
  const lang = parts[0]?.toLowerCase();
  if (lang === 'en') return 'en';
  if (lang === 'zh') {
    const rest = parts.slice(1);
    const hasHant = rest.some((p) => p.toLowerCase() === 'hant');
    const hasHans = rest.some((p) => p.toLowerCase() === 'hans');
    if (hasHant) return 'zh-Hant';
    if (hasHans) return 'zh-Hans';
    const hasTradRegion = rest.some((p) => TRADITIONAL_REGIONS.has(p.toUpperCase()));
    return hasTradRegion ? 'zh-Hant' : 'zh-Hans';
  }
  return null;
}

/** 将 expo-localization 的单条 Locale 对象映射为支持的应用语言；不匹配返回 null。 */
export function matchSystemLocale(locale: SystemLocaleLike | null | undefined): AppLocale | null {
  if (!locale) return null;
  const lang = locale.languageCode?.toLowerCase() ?? null;
  if (lang === 'en') return 'en';
  if (lang === 'zh') {
    const script = locale.languageScriptCode?.toLowerCase();
    if (script === 'hant') return 'zh-Hant';
    if (script === 'hans') return 'zh-Hans';
    const region = (locale.languageRegionCode ?? locale.regionCode)?.toUpperCase();
    if (region && TRADITIONAL_REGIONS.has(region)) return 'zh-Hant';
    // 兜底再检查完整 languageTag（处理某些平台 languageScriptCode 为 null 但 tag 含 Hant 的情况）
    const fromTag = matchLocaleTag(locale.languageTag);
    return fromTag ?? 'zh-Hans';
  }
  return matchLocaleTag(locale.languageTag);
}

/** 按设备偏好语言列表顺序匹配首个受支持语言；均不匹配时回退至默认兜底语言（en）。 */
export function resolveSystemLocale(
  locales: readonly SystemLocaleLike[] | null | undefined,
  fallback: AppLocale = DEFAULT_FALLBACK_LOCALE,
): AppLocale {
  if (!locales || locales.length === 0) return fallback;
  for (const entry of locales) {
    const matched = matchSystemLocale(entry);
    if (matched) return matched;
  }
  return fallback;
}

/** 根据用户语言偏好与系统语言列表解析当前生效语言。 */
export function resolveEffectiveLocale(
  preference: LanguagePreference,
  systemLocales: readonly SystemLocaleLike[] | null | undefined,
  fallback: AppLocale = DEFAULT_FALLBACK_LOCALE,
): AppLocale {
  if (preference !== 'system') return preference;
  return resolveSystemLocale(systemLocales, fallback);
}

/** 判断语言是否为中文（简/繁）。 */
export function isChineseLocale(locale: AppLocale): boolean {
  return locale === 'zh-Hans' || locale === 'zh-Hant';
}
