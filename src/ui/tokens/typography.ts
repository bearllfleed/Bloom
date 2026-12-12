/**
 * 字体与字号：
 * - 数字字：Inter（开源 OFL，tabular-nums 等宽对齐）；
 * - 标题与正文：系统字体。
 */
import type { TextStyle } from 'react-native';

export const fontFamily = {
  display: undefined as string | undefined,
  /** 与 @expo-google-fonts/inter 的 useFonts 键名一致 */
  numeric: 'Inter_600SemiBold',
  numericMedium: 'Inter_500Medium',
  body: undefined as string | undefined,
} as const;

type TypeStyle = Pick<TextStyle, 'fontSize' | 'lineHeight' | 'fontWeight' | 'fontFamily' | 'fontVariant'>;

const tabular: TextStyle['fontVariant'] = ['tabular-nums'];

export const type = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '700', fontFamily: fontFamily.display },
  title1: { fontSize: 24, lineHeight: 30, fontWeight: '700', fontFamily: fontFamily.display },
  title2: { fontSize: 19, lineHeight: 26, fontWeight: '600', fontFamily: fontFamily.display },
  title3: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  callout: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  micro: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  numberXL: { fontSize: 40, lineHeight: 44, fontFamily: fontFamily.numeric, fontVariant: tabular },
  numberL: { fontSize: 28, lineHeight: 32, fontFamily: fontFamily.numeric, fontVariant: tabular },
  numberM: { fontSize: 20, lineHeight: 24, fontFamily: fontFamily.numeric, fontVariant: tabular },
  numberS: { fontSize: 15, lineHeight: 20, fontFamily: fontFamily.numericMedium, fontVariant: tabular },
} satisfies Record<string, TypeStyle>;

export type TypeVariant = keyof typeof type;

/** 字体未成功注册时移除自定义字体名，让 React Native 使用系统字体。 */
export function resolveTypeStyle(variant: TypeVariant, customFontsAvailable: boolean): TextStyle {
  const style: TextStyle = type[variant];
  return !customFontsAvailable && style.fontFamily ? { ...style, fontFamily: undefined } : style;
}
