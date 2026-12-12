/**
 * 原始色板（现代轻植手账）：
 * 只在 tokens 内部使用；组件一律通过 colors.ts 的语义变量取色，以支持深色模式。
 */

export const ink = {
  900: '#1A1D1C',
  600: '#5E6663',
  400: '#8A928E',
  200: '#E3E6E2',
  100: '#EEF0ED',
} as const;

export const paper = {
  base: '#F5F6F4',
  card: '#FFFFFF',
  sunken: '#ECEEEB',
} as const;

/** 主强调色：鼠尾草森绿 */
export const sage = {
  50: '#EDF4F1',
  100: '#DFEDE8',
  200: '#B8DACD',
  300: '#74B8A4',
  500: '#2F6F5E',
  600: '#24574A',
  700: '#1D473C',
  dark: '#6BC4A8',
  darkDeep: '#52A88D',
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
  success: { graphic: '#279E7B', text: '#1B755B' },
  warning: { graphic: '#D9911A', text: '#9E6506' },
  danger: { graphic: '#D6454A', text: '#B52F34' },
} as const;

/** 深色模式原始色 */
export const night = {
  base: '#121413',
  card: '#1B1E1D',
  sunken: '#232725',
  text: '#F1F3F2',
  textSecondary: '#C1CBC6',
  textMuted: '#A6B0AB',
  hairline: '#2B302E',
  weak: '#252A28',
  edge: '#2A2F2D',
} as const;
