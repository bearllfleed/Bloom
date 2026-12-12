import { duration } from '@/ui/tokens/motion';

export function shouldDismissSheet(height: number, translation: number, velocity: number) {
  'worklet';
  const threshold = Math.min(height * 0.35, Math.max(120, height * 0.26));
  return (translation > threshold && velocity > -350) || velocity > 900;
}

export function sheetReleaseDuration(remaining: number, velocity = 0) {
  'worklet';
  const downwardVelocity = Math.min(1400, Math.max(0, velocity));
  const targetSpeed = 850 + downwardVelocity * 0.65;
  const travelMs = (Math.max(0, remaining) / targetSpeed) * 1000;
  return Math.round(Math.min(duration.sheetOutLong, Math.max(duration.sheetOut + 40, travelMs)));
}
