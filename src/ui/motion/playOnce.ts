/**
 * 「只播一次」登记：入场类动效（数字滚入、柱子生长）在同一次运行内只播第一次，
 * 切走再切回来不重播，避免反复进入同一页时显得啰嗦。
 */
const played = new Set<string>();

export function hasPlayed(key: string | undefined): boolean {
  return key !== undefined && played.has(key);
}

export function markPlayed(key: string | undefined): void {
  if (key !== undefined) played.add(key);
}

/** 仅测试使用 */
export function resetPlayedForTests(): void {
  played.clear();
}
