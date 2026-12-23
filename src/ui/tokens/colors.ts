/**
 * 语义颜色：每个变量都有浅色、深色两个取值。
 * 组件只能用这里的语义名，不能直接写色值。
 */
import { focusPalette, ink, night, paper, persimmon, sage, semantic } from './palette';

export type ColorScheme = 'light' | 'dark';

export interface SemanticColors {
  /** 全局背景（暖纸 / 暖炭灰） */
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
  /** 弱底：次按钮、未完成热力格、分段控件底 */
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
  /** 选中标签、今日柱、送花等暖柿强调色 */
  emphasis: string;
  /** 橙花图形色 */
  petal: string;
  /** 悬浮底栏选中胶囊衬底 */
  tabPill: string;
  /** 心情轻条底色 */
  journalBg: string;
  /** 周历有记录圆点 */
  recordDot: string;
  /** 专注页专属色 */
  focusBg: string;
  focusSheet: string;
  focusText: string;
  focusSecondary: string;
  focusGold: string;
  focusOnGold: string;
  focusHairline: string;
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
  /** 删除按钮实底正红（深浅色均保持红色，避免深色下偏粉） */
  dangerSolid: string;
  dangerText: string;
  /** 小圆点（有计划但没完成的过去日期） */
  missedDot: string;
  /** 卡片阴影色 */
  shadow: string;
  hiddenBadge: string;
  hiddenBadgeInk: string;
}

const light = {
  dot: 'rgba(53,45,38,0.03)',
  text: ink[900],
  textSecondary: ink[600],
  textMuted: ink[400],
  emphasis: persimmon.light,
  petal: persimmon.petalLight,
  tabPill: persimmon.pillLight,
  journalBg: paper.journal,
  recordDot: persimmon.dotLight,
  focusBg: focusPalette.bg,
  focusSheet: focusPalette.sheet,
  focusText: focusPalette.text,
  focusSecondary: focusPalette.secondary,
  focusGold: focusPalette.gold,
  focusOnGold: focusPalette.onGold,
  focusHairline: focusPalette.hairline,
  toast: '#FFFDF7',
  onToast: '#352D26',
  toastAction: '#AC471C',
  scrim: 'rgba(33,28,23,0.38)',
  success: semantic.success.graphic,
  successText: semantic.success.text,
  warning: semantic.warning.graphic,
  warningText: semantic.warning.text,
  danger: semantic.danger.graphic,
  dangerSolid: semantic.danger.graphic,
  dangerText: semantic.danger.text,
  missedDot: '#D6CCB8',
};

const dark = {
  dot: 'rgba(233,231,227,0.04)',
  text: night.text,
  textSecondary: night.textSecondary,
  textMuted: night.textMuted,
  emphasis: persimmon.dark,
  petal: persimmon.petalDark,
  tabPill: persimmon.pillDark,
  journalBg: night.journal,
  recordDot: persimmon.dotDark,
  focusBg: focusPalette.bg,
  focusSheet: focusPalette.sheet,
  focusText: focusPalette.text,
  focusSecondary: focusPalette.secondary,
  focusGold: focusPalette.gold,
  focusOnGold: focusPalette.onGold,
  focusHairline: focusPalette.hairline,
  toast: night.journal,
  onToast: night.text,
  toastAction: sage.dark,
  scrim: 'rgba(9,9,10,0.68)',
  success: '#8ED09E',
  successText: '#AEE4BA',
  warning: '#F0BC68',
  warningText: '#F8D495',
  danger: '#EB7D7A',
  dangerSolid: '#C53A34',
  dangerText: '#F8ABA8',
  missedDot: '#49494D',
};

export const colorSchemes = { light, dark };
