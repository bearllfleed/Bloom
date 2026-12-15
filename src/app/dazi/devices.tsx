/** M1 搭子账号登录设备与撤销其他设备二次验证路由壳 */
import { Redirect } from 'expo-router';

import { AccountDevicesScreen } from '@/features/dazi/account/AccountDevicesScreen';
import { isDaziEnabled } from '@/features/dazi/gate';

export default function DaziDevicesRoute() {
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return <AccountDevicesScreen />;
}
