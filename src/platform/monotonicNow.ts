/**
 * 单调递增毫秒时间戳，仅用于声触节流与音频加载超时判定。
 * 独立于业务时钟 platform/clock，不受时间旅行偏移影响，也不引入 expo-sqlite 依赖。
 */
export function monotonicNow(): number {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  // eslint-disable-next-line no-restricted-syntax
  return Date.now();
}
