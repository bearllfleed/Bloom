/**
 * 心情手账路由：/mood
 */
import { useLocalSearchParams } from 'expo-router';
import { MoodJournal } from '@/features/mood';

export default function MoodJournalScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <MoodJournal key={tab} initialFilter={tab === 'review' ? 'review' : 'all'} />;
}
