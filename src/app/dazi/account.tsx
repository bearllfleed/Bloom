/** 搭子账号登录与设备管理入口 */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { AccountHomeScreen } from '@/features/dazi/account/AccountHomeScreen';
import { isDaziEnabled } from '@/features/dazi/gate';

export default function DaziAccountRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return <AccountHomeScreen from={typeof from === 'string' ? from : undefined} />;
}
