import { AndroidImportance } from 'expo-notifications';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const projectId =
  Constants.easConfig?.projectId ??
  Constants.expoConfig?.extra?.eas?.projectId ??
  process.env.EXPO_PUBLIC_BLOOM_EAS_PROJECT_ID;
export const supportsNestPush =
  Boolean(projectId) &&
  ((Platform.OS === 'ios' && Constants.expoConfig?.extra?.enableRemoteNotifications !== false) ||
    Platform.OS === 'android');

export async function nestPushToken(requestPermission: boolean, devicePushToken?: Notifications.DevicePushToken) {
  if (!supportsNestPush) throw Error('当前安装包未配置远程通知');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('bloom-dazi', {
      name: '搭子互动',
      importance: AndroidImportance.DEFAULT,
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && requestPermission && permission.canAskAgain)
    permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) {
    if (!requestPermission) return null;
    throw Error('请在系统设置中允许日芽发送通知');
  }
  try {
    return (await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken })).data;
  } catch {
    throw Error('暂时无法登记通知，请检查网络和安装包配置');
  }
}
export function onNestTokenChange(callback: (token: Notifications.DevicePushToken) => void) {
  const subscription = Notifications.addPushTokenListener(callback);
  return () => subscription.remove();
}
