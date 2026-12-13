/**
 * 搭子连接配置校验：仅在 __DEV__ 且开发版 variant，且显式配置了安全的 EXPO_PUBLIC_DAZI_URL 时允许连接。
 * 仅允许 HTTPS，或本机模拟器回环地址（localhost / 127.0.0.1 / 10.0.2.2）的 HTTP。
 */
import { appVariant } from '@/platform/appVariant';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

export interface DaziConfig {
  configured: boolean;
  endpoint: string | null;
}

export function resolveDaziConfig(rawUrl = process.env.EXPO_PUBLIC_DAZI_URL): DaziConfig {
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  if (!isDev || appVariant !== 'development') {
    return { configured: false, endpoint: null };
  }
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) {
    return { configured: false, endpoint: null };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password || !parsed.hostname) {
      return { configured: false, endpoint: null };
    }
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const allowed = protocol === 'https:' || (protocol === 'http:' && LOOPBACK_HOSTS.has(host));
    if (!allowed) {
      return { configured: false, endpoint: null };
    }
    const base = trimmed.replace(/\/+$/, '');
    return { configured: true, endpoint: `${base}/v1/dazi` };
  } catch {
    return { configured: false, endpoint: null };
  }
}
