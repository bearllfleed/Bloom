/**
 * 纯 TypeScript i18n 内核（零 React / Expo / 上层依赖）。
 * 领域层（src/domain）、服务层、平台层与测试均可安全引用。
 */
import { createInstance, type i18n as I18nInstance, type TOptions } from 'i18next';

import { isAppLocale, SUPPORTED_LOCALES, type AppLocale } from './locale';
import { DEFAULT_NS, I18N_NAMESPACES, resources, type I18nNamespace } from './resources';

type LocaleListener = (locale: AppLocale) => void;

const listeners = new Set<LocaleListener>();

export const i18n: I18nInstance = createInstance();

let currentLocale: AppLocale = 'zh-Hans';

// 同步初始化：所有三语言资源已内置于 bundle，确保首帧及领域纯函数调用零异步延迟。
void i18n.init({
  lng: currentLocale,
  fallbackLng: {
    'zh-Hant': ['zh-Hans', 'en'],
    'zh-Hans': ['en'],
    default: ['en'],
  },
  supportedLngs: [...SUPPORTED_LOCALES],
  ns: [...I18N_NAMESPACES],
  defaultNS: DEFAULT_NS,
  resources,
  interpolation: {
    escapeValue: false,
  },
  returnNull: false,
  returnEmptyString: false,
});

export function getCurrentLocale(): AppLocale {
  return currentLocale;
}

/** 同步切换内核生效语言；若语言未变化返回 false。 */
export function setCurrentLocale(next: AppLocale): boolean {
  if (!isAppLocale(next) || next === currentLocale) return false;
  currentLocale = next;
  void i18n.changeLanguage(next);
  listeners.forEach((listener) => listener(next));
  return true;
}

export function subscribeLocale(listener: LocaleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const rawT = i18n.t.bind(i18n) as unknown as (k: string, o?: Record<string, unknown>) => unknown;

/**
 * 同步翻译辅助函数（支持在 domain/service 中按显式 lng 或当前生效语言取值）。
 */
export function translate(key: string, options?: TOptions & { ns?: I18nNamespace; lng?: AppLocale }): string {
  const result = rawT(key, {
    lng: options?.lng ?? currentLocale,
    ...options,
  });
  return typeof result === 'string' ? result : String(result);
}

/** 读取数组型翻译资源（如鼓励语、随机宠物名等）。 */
export function translateArray(key: string, options?: { ns?: I18nNamespace; lng?: AppLocale }): string[] {
  const result = rawT(key, {
    lng: options?.lng ?? currentLocale,
    returnObjects: true,
    ...options,
  });
  return Array.isArray(result) ? result.map((item) => String(item)) : [];
}
