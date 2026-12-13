/** 搭子账号与隐私路由壳 */
import { Redirect } from 'expo-router';

import { isDaziEnabled } from '@/features/dazi/gate';
import { NestPrivacyScreen } from '@/features/dazi/nest/NestPrivacyScreen';

export default function DaziPrivacyRoute() {
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return <NestPrivacyScreen />;
}
