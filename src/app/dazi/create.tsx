/** 创建搭子小窝路由壳（保留 parseDaziModeParam 兼容导出并延迟加载页面以避免无关测试加载服务端依赖） */
import { lazy, Suspense } from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

import type { Rule } from '@/domain/dazi/contract';
import { isDaziEnabled } from '@/features/dazi/gate';

const LazyNestCreateScreen = lazy(() =>
  import('@/features/dazi/nest/NestCreateScreen').then((mod) => ({ default: mod.NestCreateScreen })),
);

export function parseDaziModeParam(raw: unknown): Rule['mode'] | undefined {
  if (raw === 'private' || raw === 'common' || raw === 'challenge') return raw;
  return undefined;
}

export default function DaziCreateRoute() {
  const { projectId } = useLocalSearchParams<{ projectId?: string }>();
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return (
    <Suspense fallback={null}>
      <LazyNestCreateScreen initialProjectId={typeof projectId === 'string' ? projectId : undefined} />
    </Suspense>
  );
}
