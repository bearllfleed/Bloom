/**
 * 间距、圆角、阴影、厚边（设计规范第 5 节）。所有尺寸都在 4px 网格上。
 */

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 40,
  giant: 48,
} as const;

/** 常用场景的间距 */
export const inset = {
  page: 20,
  compactPage: 16,
  card: 16,
  cardGap: 12,
  section: 24,
  iconText: 12,
  titleToContent: 12,
} as const;

export const FLOATING_TAB_BAR_HEIGHT = 64;
export const FLOATING_TAB_BAR_BOTTOM_GAP = 8;
/** 悬浮底栏占用的底部留白（不含系统安全区） */
export const FLOATING_TAB_BAR_CLEARANCE = FLOATING_TAB_BAR_HEIGHT + FLOATING_TAB_BAR_BOTTOM_GAP + 20;

export const radius = {
  card: 16,
  small: 10,
  input: 12,
  sheet: 24,
  badgeCell: 16,
  menu: 14,
  /** 胶囊：高度的一半，调用处按高度计算 */
  pill: (height: number) => height / 2,
} as const;

/** 内圆角 = 外圆角 − 内边距，最小 4 */
export function nestedRadius(outer: number, padding: number): number {
  return Math.max(4, outer - padding);
}

export const shadow = {
  raised: { offsetY: 2, blur: 10, opacity: 0.04 },
  lifted: { offsetY: 6, blur: 18, opacity: 0.08 },
  overlay: { offsetY: 14, blur: 36, opacity: 0.14 },
} as const;

/** 已移除糖果厚边，保留常量零值以兼容现有引用 */
export const edge = {
  height: 0,
  pressedHeight: 0,
  pressDepth: 0,
} as const;

export const hitTarget = 44;
export const tabHeaderHeight = 56;

export const screenLayer = {
  header: 2,
  overlay: 3,
} as const;
