/**
 * 搭子账号设备信息读取：安全提取平台（ios / android）与可读设备名称。
 * 在原生模块缺失或桌面测试环境下回退到安全的默认标签，不影响个人或 V2 启动。
 */
import * as Device from 'expo-device';
import { Platform } from 'react-native';

export type AccountDevicePlatform = 'ios' | 'android';

export interface AccountDeviceInfo {
  platform: AccountDevicePlatform;
  deviceLabel: string;
}

const MAX_DEVICE_LABEL_LEN = 64;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

function sanitizeLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(CONTROL_CHARS_RE, '').trim();
  if (!cleaned) return fallback;
  const chars = [...cleaned];
  return chars.length <= MAX_DEVICE_LABEL_LEN ? cleaned : chars.slice(0, MAX_DEVICE_LABEL_LEN).join('');
}

export function getAccountDeviceInfo(): AccountDeviceInfo {
  const platform: AccountDevicePlatform = Platform.OS === 'ios' ? 'ios' : 'android';
  const fallbackLabel = platform === 'ios' ? 'iPhone' : 'Android 设备';
  try {
    const candidate = Device?.deviceName ?? Device?.modelName;
    return {
      platform,
      deviceLabel: sanitizeLabel(candidate, fallbackLabel),
    };
  } catch {
    return {
      platform,
      deviceLabel: fallbackLabel,
    };
  }
}
