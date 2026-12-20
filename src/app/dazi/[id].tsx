/** 指定搭子小窝路由壳 */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { isDaziEnabled } from '@/features/dazi/gate';
import { NestHomeScreen } from '@/features/dazi/nest/NestHomeScreen';

export default function DaziNestRoute() {
  const { id, projectId, welcome } = useLocalSearchParams<{ id?: string; projectId?: string; welcome?: string }>();
  if (!isDaziEnabled() || !id) return <Redirect href="/" />;
  return (
    <NestHomeScreen
      initialNestId={id}
      welcome={welcome === '1'}
      pendingShareProjectId={typeof projectId === 'string' ? projectId : undefined}
    />
  );
}
