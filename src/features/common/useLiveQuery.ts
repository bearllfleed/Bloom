/**
 * 随指定数据域修订自动刷新的查询。
 * deps 是调用方入参（如选中日期）；domains 必须显式列出查询真正读取的数据域。
 * 当所在页面切到后台（非聚焦 Tab）时暂停订阅与重算，避免无关后台页面抢占主线程；回到前台时再按需刷新。
 */
import { useRef } from 'react';

import { useDataVersion, type DataDomain } from '@/stores/dataVersion';
import { useScreenActive } from '@/ui/motion/idle';

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
}

export function useLiveQuery<T>(query: () => T, deps: readonly unknown[], domains: readonly DataDomain[]): T {
  const active = useScreenActive();
  const revision = useDataVersion((state) => (active ? domains.map((domain) => state[domain]).join(':') : 'paused'));
  const cache = useRef<{ revision: string; deps: readonly unknown[]; value: T } | null>(null);
  if (!cache.current || (active && (cache.current.revision !== revision || !sameDeps(cache.current.deps, deps)))) {
    cache.current = { revision, deps, value: query() };
  }
  return cache.current.value;
}
