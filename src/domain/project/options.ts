export type ProjectSlot = 'any' | 'morning' | 'afternoon' | 'evening';
export interface ProjectOptions {
  slot?: ProjectSlot;
  reminderText?: string;
  repeatMinutes?: 10 | 20 | 30;
  reminderSound?: 'default' | 'soft';
  presets?: number[];
}
export const projectSlots = [
  { value: 'any', label: '任意' },
  { value: 'morning', label: '早晨' },
  { value: 'afternoon', label: '午后' },
  { value: 'evening', label: '晚上' },
] as const;
export function matchesSlot(slot: ProjectSlot | undefined, filter: ProjectSlot) {
  return filter === 'any' || !slot || slot === 'any' || slot === filter;
}
