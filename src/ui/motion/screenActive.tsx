import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AppState, View } from 'react-native';

import { useMotionReduced } from './index';
import { idleMotionAllowed } from './idleState';

export interface ScreenActiveSource {
  isActive(): boolean;
  subscribe(listener: () => void): () => void;
}

const ALWAYS_ACTIVE_SOURCE: ScreenActiveSource = {
  isActive: () => true,
  subscribe: () => () => {},
};

export const ScreenActiveSourceContext = createContext<ScreenActiveSource>(ALWAYS_ACTIVE_SOURCE);

function subscribeAppState(onChange: () => void) {
  const sub = AppState?.addEventListener?.('change', onChange);
  return () => sub?.remove?.();
}

function isAppActive() {
  return !AppState || AppState.currentState === 'active';
}

/** App 是否在前台 */
export function useAppActive(): boolean {
  return useSyncExternalStore(subscribeAppState, isAppActive, isAppActive);
}

/** 获取引用稳定的页面前台状态源，订阅方可在不触发重渲染的前提下响应聚焦切换 */
export function useScreenActiveSource(): ScreenActiveSource {
  return use(ScreenActiveSourceContext);
}

/** 当前所在页面是否在前台聚焦（导航外默认为 true） */
export function useScreenActive(): boolean {
  const source = use(ScreenActiveSourceContext);
  return useSyncExternalStore(source.subscribe, source.isActive, source.isActive);
}

/**
 * 订阅所在页面前台状态而不触发组件重渲染。
 * 页面切前后台或依赖变化时，先清理上一次副作用再按最新状态执行。
 */
export function useScreenActiveEffect(
  effect: (active: boolean) => void | (() => void),
  deps: readonly unknown[],
): void {
  const source = use(ScreenActiveSourceContext);
  useEffect(() => {
    let cleanup = effect(source.isActive());
    const unsub = source.subscribe(() => {
      if (typeof cleanup === 'function') cleanup();
      cleanup = effect(source.isActive());
    });
    return () => {
      unsub();
      if (typeof cleanup === 'function') cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, ...deps]);
}

/** 此刻是否可以播放待机循环动画 */
export function useIdleMotion(): boolean {
  const reduced = useMotionReduced();
  const appActive = useAppActive();
  const screenActive = useScreenActive();
  return idleMotionAllowed(reduced, appActive, screenActive);
}

export function useDerivedActiveSource(localActive: boolean): ScreenActiveSource {
  const parentSource = use(ScreenActiveSourceContext);
  const localRef = useRef(localActive);
  localRef.current = localActive;

  const storeRef = useRef<{
    active: boolean;
    listeners: Set<() => void>;
    source: ScreenActiveSource;
  } | null>(null);

  if (!storeRef.current) {
    const listeners = new Set<() => void>();
    storeRef.current = {
      active: parentSource.isActive() && localActive,
      listeners,
      source: {
        isActive: () => storeRef.current!.active,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
    };
  }

  const sync = useCallback(() => {
    const store = storeRef.current!;
    const next = parentSource.isActive() && localRef.current;
    if (store.active === next) return;
    store.active = next;
    store.listeners.forEach((listener) => listener());
  }, [parentSource]);

  useLayoutEffect(() => {
    sync();
  }, [localActive, sync]);

  useEffect(() => parentSource.subscribe(sync), [parentSource, sync]);

  return storeRef.current.source;
}

export function ActiveRegion({ active, children }: { active: boolean; children: ReactNode }) {
  const source = useDerivedActiveSource(active);
  return (
    <ScreenActiveSourceContext value={source}>
      <View style={!active && { display: 'none' }}>{children}</View>
    </ScreenActiveSourceContext>
  );
}
