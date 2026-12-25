/**
 * 字体与字号（日芽 / Sunsprig · 窗边日记）：
 * - zh-Hans 标题与表单衬线：iOS Songti SC / Android serif；
 * - zh-Hant 标题与表单衬线：iOS Songti TC / Android serif；
 * - en 标题与表单衬线：Lora（开源 OFL），未就绪时优雅回退 iOS Georgia / Android serif；
 * - 数字字：Inter（开源 OFL，tabular-nums 等宽对齐）；
 * - 正文与标签：系统无衬线字体。
 */
import { Platform, type TextStyle } from 'react-native';

import type { AppLocale } from '@/i18n/locale';

const hansSerif = Platform?.OS === 'ios' ? 'Songti SC' : Platform?.OS === 'android' ? 'serif' : undefined;
const hantSerif = Platform?.OS === 'ios' ? 'Songti TC' : Platform?.OS === 'android' ? 'serif' : undefined;
const latinFallbackSerif = Platform?.OS === 'ios' ? 'Georgia' : Platform?.OS === 'android' ? 'serif' : undefined;

export const fontFamily = {
  display: hansSerif,
  /** 表单与分享图衬线默认字体（动态语言请优先使用 resolveFormFontFamily / useFormFontStyle） */
  form: hansSerif,
  /** 与 @expo-google-fonts/lora 的 useFonts 键名一致 */
  latinDisplay: 'Lora_600SemiBold',
  latinForm: 'Lora_400Regular',
  /** 与 @expo-google-fonts/inter 的 useFonts 键名一致 */
  numeric: 'Inter_600SemiBold',
  numericMedium: 'Inter_500Medium',
  body: undefined as string | undefined,
} as const;

export function resolveDisplayFontFamily(locale: AppLocale, customFontsAvailable = true): string | undefined {
  if (locale === 'zh-Hant') return hantSerif;
  if (locale === 'en') return customFontsAvailable ? fontFamily.latinDisplay : latinFallbackSerif;
  return hansSerif;
}

export function resolveFormFontFamily(locale: AppLocale, customFontsAvailable = true): string | undefined {
  if (locale === 'zh-Hant') return hantSerif;
  if (locale === 'en') return customFontsAvailable ? fontFamily.latinForm : latinFallbackSerif;
  return hansSerif;
}

type TypeStyle = Pick<
  TextStyle,
  'fontSize' | 'lineHeight' | 'fontWeight' | 'fontFamily' | 'fontVariant' | 'letterSpacing'
>;

const tabular: TextStyle['fontVariant'] = ['tabular-nums'];

export const type = {
  brand: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '900',
    fontFamily: fontFamily.display,
    letterSpacing: 2,
  },
  display: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    fontFamily: fontFamily.display,
    letterSpacing: 0.4,
  },
  title1: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    fontFamily: fontFamily.display,
    letterSpacing: 0.4,
  },
  title2: {
    fontSize: 21,
    lineHeight: 28,
    fontWeight: '800',
    fontFamily: fontFamily.display,
    letterSpacing: 0.2,
  },
  title3: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  callout: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  micro: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  numberXL: { fontSize: 40, lineHeight: 46, fontFamily: fontFamily.numeric, fontVariant: tabular },
  numberL: { fontSize: 28, lineHeight: 34, fontFamily: fontFamily.numeric, fontVariant: tabular },
  numberM: { fontSize: 20, lineHeight: 24, fontFamily: fontFamily.numeric, fontVariant: tabular },
  numberS: { fontSize: 15, lineHeight: 20, fontFamily: fontFamily.numericMedium, fontVariant: tabular },
} satisfies Record<string, TypeStyle>;

export type TypeVariant = keyof typeof type;

const SERIF_VARIANTS = new Set<TypeVariant>(['brand', 'display', 'title1', 'title2']);

const serifCache = new Map<string, TextStyle>();

function cachedSerifStyle(variant: TypeVariant, locale: AppLocale, customFontsAvailable: boolean): TextStyle {
  if (locale === 'zh-Hans') return type[variant];
  const key = `${variant}:${locale}:${customFontsAvailable ? '1' : '0'}`;
  const hit = serifCache.get(key);
  if (hit) return hit;
  const base: TypeStyle = type[variant];
  const next: TextStyle =
    locale === 'en'
      ? {
          ...base,
          fontFamily: resolveDisplayFontFamily('en', customFontsAvailable),
          // Lora_600SemiBold 自带字重；英文收敛大字距避免字母松散
          fontWeight: customFontsAvailable ? undefined : base.fontWeight,
          letterSpacing: variant === 'brand' ? 0.5 : 0,
        }
      : {
          ...base,
          fontFamily: resolveDisplayFontFamily(locale, customFontsAvailable),
        };
  serifCache.set(key, next);
  return next;
}

/**
 * 解析字号层级样式：
 * - 非衬线/非数字样式直接返回静态引用，避免多余对象分配；
 * - 衬线标题按 locale 分发 Songti SC / Songti TC / Lora；
 * - 自定义字体未就绪时优雅回退系统字体。
 */
export function resolveTypeStyle(
  variant: TypeVariant,
  customFontsAvailable: boolean,
  locale: AppLocale = 'zh-Hans',
): TextStyle {
  if (SERIF_VARIANTS.has(variant)) {
    return cachedSerifStyle(variant, locale, customFontsAvailable);
  }
  const style: TextStyle = type[variant];
  const isCustomNumeric = style.fontFamily === fontFamily.numeric || style.fontFamily === fontFamily.numericMedium;
  return !customFontsAvailable && isCustomNumeric ? { ...style, fontFamily: undefined } : style;
}
