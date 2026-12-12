export function foldProgress(start: number, translation: number, distance: number) {
  'worklet';
  return Math.min(1, Math.max(0, start - translation / Math.max(1, distance)));
}

export function foldTarget(progress: number, velocity: number, distance: number) {
  'worklet';
  if (Math.abs(velocity) >= 650) return velocity < 0 ? 1 : 0;
  return foldProgress(progress, velocity * 0.14, distance) >= 0.5 ? 1 : 0;
}
