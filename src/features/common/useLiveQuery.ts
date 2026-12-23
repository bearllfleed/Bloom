/**
 * 随指定数据域修订自动刷新的查询。
 * deps 是调用方入参（如选中日期）；domains 必须显式列出查询真正读取的数据域。
 * 当所在页面切到后台（非聚焦 Tab）时暂停重算；回到前台时仅当订阅域确实发生变更才触发重渲染与重算，
 * 避免快速切换页签时因焦点变化引发无关整页重渲染。
 */
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { useDataVersion, type DataDomain } from '@/stores/dataVersion';
import { useScreenActiveSource } from '@/ui/motion/screenActive';

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
}

function readRevision(domains: readonly DataDomain[]): string {
  const state = useDataVersion.getState();
  let key = '';
  for (let i = 0; i < domains.length; i++) {
    if (i > 0) key += ':';
    key += state[domains[i]!];
  }
  return key;
}

export function useLiveQuery<T>(query: () => T, deps: readonly unknown[], domains: readonly DataDomain[]): T {
  const screen = useScreenActiveSource();
  const domainsRef = useRef(domains);
  domainsRef.current = domains;

  const committedRevRef = useRef<string | null>(null);
  if (committedRevRef.current === null) {
    committedRevRef.current = readRevision(domains);
  }

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const notifyIfActive = () => {
        if (screen.isActive()) onStoreChange();
      };
      const unsubData = useDataVersion.subscribe(notifyIfActive);
      const unsubScreen = screen.subscribe(notifyIfActive);
      return () => {
        unsubData();
        unsubScreen();
      };
    },
    [screen],
  );

  const getSnapshot = () => {
    if (!screen.isActive()) return committedRevRef.current!;
    return readRevision(domainsRef.current);
  };

  const revision = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useLayoutEffect(() => {
    committedRevRef.current = revision;
  }, [revision]);

  const cache = useRef<{ revision: string; deps: readonly unknown[]; value: T } | null>(null);
  if (!cache.current || cache.current.revision !== revision || !sameDeps(cache.current.deps, deps)) {
    cache.current = { revision, deps, value: query() };
  }
  return cache.current.value;
}
