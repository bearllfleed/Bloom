import { useLocalSearchParams } from 'expo-router';
import { AnnualReviewView } from '@/features/stats/AnnualReviewView';

export default function AnnualReviewScreen() {
  const { year } = useLocalSearchParams<{ year?: string }>();
  return <AnnualReviewView key={year} initialYear={year} />;
}
