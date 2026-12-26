import { create } from 'zustand';
import { isDevToolsEnabled } from '@/platform/appVariant';
import type { createMembershipService } from '@/services/membership/membershipService';

type Service = ReturnType<typeof createMembershipService>;
const useAccess = create<{ service?: Service; demo: boolean; revision: number }>(() => ({ demo: false, revision: 0 }));

// 不写入偏好和备份。只由个人订阅服务驱动，搭子账号和模拟购买不能授权外观。
export function bindAppearanceAccess(service: Service) {
  useAccess.setState({ service });
  const unsubscribe = service.subscribe(() => useAccess.setState((s) => ({ revision: s.revision + 1 })));
  return () => {
    unsubscribe();
    if (useAccess.getState().service === service) useAccess.setState({ service: undefined });
  };
}

export function setAppearanceDemo(enabled: boolean) {
  if (__DEV__ && isDevToolsEnabled) useAccess.setState({ demo: enabled });
}
export function useAppearanceDemo() {
  return useAccess((s) => s.demo);
}
export function hasAppearancePro() {
  const { service, demo } = useAccess.getState();
  return (__DEV__ && isDevToolsEnabled && demo) || service?.access('appearance.themes') === 'allowed';
}
export function useAppearancePro() {
  return useAccess(hasAppearancePro);
}
