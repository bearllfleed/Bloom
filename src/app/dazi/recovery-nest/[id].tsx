/** M1 找回原小窝只读详情路由壳 */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { RecoveryNestDetailScreen } from '@/features/dazi/account/RecoveryNestDetailScreen';
import { isDaziEnabled } from '@/features/dazi/gate';

export default function DaziRecoveryNestDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!isDaziEnabled() || typeof id !== 'string' || !id) return <Redirect href="/" />;
  return <RecoveryNestDetailScreen nestId={id} />;
}
