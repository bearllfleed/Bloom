/**
 * 原始色板（日芽 · 窗边日记）：
 * 只在 tokens 内部使用；组件一律通过 colors.ts 的语义变量取色，以支持深浅色模式。
 */

export const ink = {
  900: '#352D26',
  600: '#756857',
  400: '#8E806E',
  200: '#E9E0CD',
  100: '#F5EFE0',
} as const;

export const paper = {
  base: '#FFFAF0',
  card: '#FFFDF7',
  sunken: '#F3ECDD',
  journal: '#F7EEDB',
  mist: '#E7EDDC',
} as const;

/** 主强调色：窗边深叶绿（日间） / 鼠尾草绿（夜间） */
export const sage = {
  50: '#F2F5EC',
  100: '#E7EDDC',
  200: '#C9D8BD',
  300: '#88A682',
  500: '#405B3F',
  600: '#334B32',
  700: '#273A26',
  dark: '#A5BC98',
  darkDeep: '#849E79',
} as const;

/** 窗边强调色：柿红花瓣与杏桃胶囊 */
export const persimmon = {
  light: '#AC471C',
  dark: '#E6A477',
  petalLight: '#D96127',
  petalDark: '#EA925F',
  pillLight: '#FBE8D6',
  pillDark: 'rgba(230, 164, 119, 0.15)',
  dotLight: '#DF803C',
  dotDark: '#E6A477',
} as const;

/** 保留点缀色给徽章与部分统计图表 */
export const accent = {
  lemon: '#DBB556',
  mint: '#5FAEA0',
  soda: '#68A4CC',
  grape: '#9C84C7',
  coral: '#D9788C',
} as const;

export const semantic = {
  success: { graphic: '#405B3F', text: '#334B32' },
  warning: { graphic: '#C97F16', text: '#8F5808' },
  danger: { graphic: '#B83630', text: '#9E2B25' },
} as const;

/** 深色模式原始色（暖炭灰） */
export const night = {
  base: '#1C1C1E',
  card: '#28282B',
  sunken: '#353538',
  journal: '#2D2C2E',
  text: '#E9E7E3',
  textSecondary: '#A5A39F',
  textMuted: '#9D9B98',
  hairline: '#404043',
  weak: '#353538',
  edge: '#404043',
} as const;

/** 专注夜窗专属色 */
export const focusPalette = {
  bg: '#112A30',
  sheet: '#19363B',
  text: '#FFF2D5',
  secondary: '#C6CAB6',
  gold: '#F6CF87',
  onGold: '#392E1E',
  hairline: '#395056',
} as const;
