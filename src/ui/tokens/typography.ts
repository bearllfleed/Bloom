/**
 * 字体与字号（日芽 · 窗边日记）：
 * - 品牌与中文分区标题：略粗宋体（iOS Songti SC / Android serif），缺省优雅回退系统粗体；
 * - 数字字：Inter（开源 OFL，tabular-nums 等宽对齐）；
 * - 正文与标签：系统中文黑体。
 */
import { Platform, type TextStyle } from 'react-native';

const serifFamily = Platform?.OS === 'ios' ? 'Songti SC' : Platform?.OS === 'android' ? 'serif' : undefined;

export const fontFamily = {
  display: serifFamily,
  /** 仅含表单、年度分享图固定文案和数字的 Noto Serif SC 子集。动态文案使用系统字体。 */
  form: 'FormSerif',
  /** 与 @expo-google-fonts/inter 的 useFonts 键名一致 */
  numeric: 'Inter_600SemiBold',
  numericMedium: 'Inter_500Medium',
  body: undefined as string | undefined,
} as const;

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

/** 字体未成功注册时仅移除自定义数字字体名，保留系统宋体与系统黑体。 */
export function resolveTypeStyle(variant: TypeVariant, customFontsAvailable: boolean): TextStyle {
  const style: TextStyle = type[variant];
  const isCustomNumeric = style.fontFamily === fontFamily.numeric || style.fontFamily === fontFamily.numericMedium;
  return !customFontsAvailable && isCustomNumeric ? { ...style, fontFamily: undefined } : style;
}
