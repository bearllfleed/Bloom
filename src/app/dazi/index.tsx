/** 搭子小窝首页路由壳（支持可选 nestId 与待分享 projectId） */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { isDaziEnabled } from '@/features/dazi/gate';
import { NestHomeScreen } from '@/features/dazi/nest/NestHomeScreen';

export default function DaziIndexRoute() {
  const { nestId, projectId } = useLocalSearchParams<{ nestId?: string; projectId?: string }>();
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return (
    <NestHomeScreen
      initialNestId={typeof nestId === 'string' ? nestId : undefined}
      pendingShareProjectId={typeof projectId === 'string' ? projectId : undefined}
    />
  );
}
