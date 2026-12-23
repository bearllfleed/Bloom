/**
 * 标记当前主导航页签是否由 iOS 原生 Liquid Glass NativeTabs 承载，
 * 以便列表底部留白避免重复叠加自绘底栏高度。
 */
import { createContext, use } from 'react';

export const NativeTabBarContext = createContext(false);

export function useUsingNativeTabBar(): boolean {
  return use(NativeTabBarContext);
}
