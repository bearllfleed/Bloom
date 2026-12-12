import { MOOD_FACES, type MoodFace } from './edit';
export interface ReviewMood {
  date: string;
  id: string;
  face: MoodFace | null;
}
export function moodDistribution(entries: readonly ReviewMood[]) {
  const counts = Object.fromEntries(MOOD_FACES.map((face) => [face, 0])) as Record<MoodFace, number>;
  let scored = 0;
  for (const entry of entries)
    if (entry.face) {
      counts[entry.face]++;
      scored++;
    }
  return { counts, scored, unscored: entries.length - scored };
}
export function moodComparison(entries: ReviewMood[], days: Map<string, boolean>) {
  const complete: ReviewMood[] = [];
  const other: ReviewMood[] = [];
  for (const entry of entries) {
    const done = days.get(entry.date);
    if (entry.face && done !== undefined) (done ? complete : other).push(entry);
  }
  return {
    done: moodDistribution(complete),
    missed: moodDistribution(other),
    enough: complete.length >= 7 && other.length >= 7,
  };
}
