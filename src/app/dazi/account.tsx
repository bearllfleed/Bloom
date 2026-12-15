/** M1 搭子账号登录、找回与原小窝只读列表路由壳 */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { AccountHomeScreen } from '@/features/dazi/account/AccountHomeScreen';
import { isDaziEnabled } from '@/features/dazi/gate';

export default function DaziAccountRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return <AccountHomeScreen from={typeof from === 'string' ? from : undefined} />;
}
