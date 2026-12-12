/**
 * 语义颜色：每个变量都有浅色、深色两个取值。
 * 组件只能用这里的语义名，不能直接写色值。
 */
import { ink, night, paper, sage, semantic } from './palette';

export type ColorScheme = 'light' | 'dark';

export interface SemanticColors {
  /** 全局背景 */
  background: string;
  /** 保留向后兼容的弱点色 */
  dot: string;
  card: string;
  sunken: string;
  /** 卡片细边框 */
  cardEdge: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  hairline: string;
  /** 弱底：未完成热力格、禁用底、分段控件底 */
  weak: string;
  /** 链接与强调文字 */
  link: string;
  /** 主按钮 */
  primary: string;
  primaryEdge: string;
  /** 主按钮上的文字 */
  onPrimary: string;
  /** 次按钮边框 */
  secondaryEdge: string;
  /** 选中日期、开关轨道等强调底色 */
  accent: string;
  chartBar: string;
  accentSoft: string;
  accentSofter: string;
  focusRing: string;
  /** 撤销条 */
  toast: string;
  onToast: string;
  toastAction: string;
  /** 弹层遮罩 */
  scrim: string;
  success: string;
  successText: string;
  warning: string;
  warningText: string;
  danger: string;
  dangerText: string;
  /** 小圆点（有计划但没完成的过去日期） */
  missedDot: string;
  /** 卡片阴影色 */
  shadow: string;
  hiddenBadge: string;
  hiddenBadgeInk: string;
}

const light: SemanticColors = {
  background: paper.base,
  dot: 'rgba(26,29,28,0.03)',
  card: paper.card,
  sunken: paper.sunken,
  cardEdge: ink[200],
  text: ink[900],
  textSecondary: ink[600],
  textMuted: '#676F6B',
  hairline: '#E6E9E6',
  weak: ink[100],
  link: '#245D4E',
  primary: sage[500],
  primaryEdge: sage[600],
  onPrimary: '#FFFFFF',
  secondaryEdge: ink[200],
  accent: sage[500],
  chartBar: '#559384',
  accentSoft: sage[100],
  accentSofter: sage[50],
  focusRing: sage[300],
  toast: 'rgba(26,29,28,0.92)',
  onToast: '#FFFFFF',
  toastAction: '#7AD0B4',
  scrim: 'rgba(17,21,20,0.32)',
  success: semantic.success.graphic,
  successText: semantic.success.text,
  warning: semantic.warning.graphic,
  warningText: semantic.warning.text,
  danger: semantic.danger.graphic,
  dangerText: semantic.danger.text,
  missedDot: '#CBD1CE',
  shadow: '#111514',
  hiddenBadge: '#40574F',
  hiddenBadgeInk: paper.base,
};

const dark: SemanticColors = {
  background: night.base,
  dot: 'rgba(255,255,255,0.04)',
  card: night.card,
  sunken: night.sunken,
  cardEdge: night.edge,
  text: night.text,
  textSecondary: night.textSecondary,
  textMuted: night.textMuted,
  hairline: night.hairline,
  weak: night.weak,
  link: '#7AD0B4',
  primary: sage.dark,
  primaryEdge: sage.darkDeep,
  onPrimary: '#0F1A16',
  secondaryEdge: night.hairline,
  accent: sage.dark,
  chartBar: '#498C79',
  accentSoft: '#213B33',
  accentSofter: '#1B2C26',
  focusRing: sage.dark,
  toast: night.text,
  onToast: '#121413',
  toastAction: sage[500],
  scrim: 'rgba(0,0,0,0.62)',
  success: '#4CC29E',
  successText: '#7EDCC2',
  warning: '#E6AE4C',
  warningText: '#F2C97D',
  danger: '#E86F73',
  dangerText: '#F59B9E',
  missedDot: '#3B423F',
  shadow: '#000000',
  hiddenBadge: '#344D44',
  hiddenBadgeInk: sage[100],
};

export const colorSchemes: Record<ColorScheme, SemanticColors> = { light, dark };

/** 热力 0–4 级（鼠尾草绿单色梯度） */
export const heatColors: Record<ColorScheme, readonly [string, string, string, string, string]> = {
  light: ['#EEF0ED', '#CFE6DD', '#93CBB6', '#4E9E84', '#2F6F5E'],
  dark: ['#252A28', '#1F3A32', '#2B5B4D', '#438D77', '#6BC4A8'],
};
