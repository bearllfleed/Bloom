/** 加入搭子小窝路由壳（支持可选 token 参数） */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { isDaziEnabled } from '@/features/dazi/gate';
import { NestJoinScreen } from '@/features/dazi/nest/NestJoinScreen';

export default function DaziJoinRoute() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return <NestJoinScreen initialToken={typeof token === 'string' ? token : undefined} />;
}
