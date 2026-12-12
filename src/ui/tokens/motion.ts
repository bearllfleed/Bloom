/**
 * 动效参数（设计规范 9.1）。所有动画只从这里取时长、缓动与弹簧参数。
 */

export const duration = {
  /** 按下 */
  instant: 70,
  release: 150,
  tab: 150,
  date: 180,
  segment: 200,
  list: 220,
  sheetIn: 260,
  sheetOut: 180,
  sheetOutLong: 440,
  checkin: 350,
  roll: 280,
  /** 颜色与状态 */
  fast: 140,
  /** 面板、切换 */
  base: 240,
  /** 进入 */
  slow: 360,
  /** 花苞绽放 */
  bloom: 520,
  /** 减弱动态时的统一淡入淡出 */
  reduced: 160,
} as const;

/** 三次贝塞尔控制点，交给 Reanimated 的 Easing.bezier 使用 */
export const easing = {
  standard: [0.2, 0.8, 0.2, 1],
  enter: [0, 0, 0.2, 1],
  exit: [0.4, 0, 1, 1],
  sheetRelease: [0.25, 0.25, 0.4, 1],
} as const;

export const spring = {
  /** 按压 */
  press: { damping: 20, stiffness: 420, mass: 0.6 },
  /** 弹跳（收敛阻尼，保留利落弹性） */
  bouncy: { damping: 18, stiffness: 300, mass: 0.9 },
  /** 柔和 */
  gentle: { damping: 22, stiffness: 220, mass: 1 },
  /** 稳落：几乎无回弹，用于面板滑入等大位移 */
  soft: { damping: 26, stiffness: 200, mass: 1 },
} as const;

/** 页面进入：淡入上移的距离与子元素间隔 */
export const enter = {
  distance: 8,
  stagger: 40,
  maxItems: 6,
} as const;
