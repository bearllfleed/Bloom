/**
 * 花朵生长曲线。参考 docs/动效.md「文字选区开花」的分段节奏：
 * 一个 0 到 1 的 growth 依次驱动茎、叶、花苞、花瓣、花心；growth 倒着走就是原路收回
 * （先合花瓣，再合叶，最后缩茎），不需要另写一套收回动画。
 * 全是纯函数并带 'worklet' 标记：既能在 UI 线程的 useAnimatedProps 里直接调用，也能在 jest 里测试。
 */

/** 花瓣回弹系数（文档里 easeOutBack 的系数） */
export const PETAL_OVERSHOOT = 1.1;
/** 相邻两片花瓣的开始间隔（占 growth 的比例） */
export const PETAL_STAGGER = 0.027;
/** 花瓣开始张开的 growth 位置 */
const PETAL_START = 0.42;
/** 单片花瓣从闭合到张开占的 growth 跨度 */
const PETAL_SPAN = 0.32;

export function clamp01(x: number): number {
  'worklet';
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** 先快后慢并轻微冲过终点再回落，t 在 0 到 1 */
export function easeOutBack(t: number, overshoot?: number): number {
  'worklet';
  // 默认值必须写在函数体里：worklet 只会捕获函数体引用的外部变量，默认参数里的引用在 UI 线程上找不到
  const k = overshoot ?? PETAL_OVERSHOOT;
  const u = clamp01(t) - 1;
  return 1 + (k + 1) * u * u * u + k * u * u;
}

/** 茎：growth 到 0.62 时长满 */
export function stemProgress(growth: number): number {
  'worklet';
  return clamp01(growth / 0.62);
}

/** 叶：growth 0.22 到 0.68 之间，两片依次展开 */
export function leafProgress(growth: number, index: number): number {
  'worklet';
  return clamp01((growth - (0.22 + index * 0.23)) / 0.23);
}

/** 花苞：growth 0.25 起长大，约 0.47 时到位 */
export function budProgress(growth: number): number {
  'worklet';
  return clamp01((growth - 0.25) / 0.22);
}

/** 第 index 片花瓣的张开程度，会轻微超过 1 再回落 */
export function petalProgress(growth: number, index: number): number {
  'worklet';
  return easeOutBack((growth - PETAL_START - index * PETAL_STAGGER) / PETAL_SPAN);
}

/** 花心：最后出现 */
export function centerProgress(growth: number): number {
  'worklet';
  return clamp01((growth - 0.54) / 0.3);
}
