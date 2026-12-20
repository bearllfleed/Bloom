/**
 * 一级「搭子」页签路由（/nest）：
 * 当开发门控开启时作为第二栏入口展示；关闭时安全回到今日。
 */
import { Redirect } from 'expo-router';

import { isDaziEnabled } from '@/features/dazi/gate';
import { NestTabView } from '@/features/dazi/nest/NestTabView';

export default function NestTabScreen() {
  if (!isDaziEnabled()) return <Redirect href="/" />;
  return <NestTabView />;
}
