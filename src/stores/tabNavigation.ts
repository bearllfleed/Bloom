/**
 * 底部主导航状态与滚动到顶信号：
 * - 重复点击当前页签时通知对应列表回顶，保留当前日期和筛选，不触发多余震动；
 * - 跟踪悬浮底栏当前是否可见，供 ToastView 精准避让底栏（无需耦合 expo-router）。
 */
import { create } from 'zustand';

export type PrimaryTabKey = 'today' | 'nest' | 'stats' | 'achievements';

interface TabNavState {
  tabBarVisible: boolean;
  setTabBarVisible: (visible: boolean) => void;
  scrollTopToken: Record<PrimaryTabKey, number>;
  triggerScrollTop: (tab: PrimaryTabKey) => void;
}

export const useTabNavigation = create<TabNavState>((set) => ({
  tabBarVisible: true,
  setTabBarVisible: (tabBarVisible) => set({ tabBarVisible }),
  scrollTopToken: {
    today: 0,
    nest: 0,
    stats: 0,
    achievements: 0,
  },
  triggerScrollTop: (tab) =>
    set((state) => ({
      scrollTopToken: {
        ...state.scrollTopToken,
        [tab]: state.scrollTopToken[tab] + 1,
      },
    })),
}));
