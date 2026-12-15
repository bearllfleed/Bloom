/**
 * 搭子正式账号服务连接配置校验：
 * - 独立读取 EXPO_PUBLIC_BLOOM_ACCOUNT_URL（纯 base URL，不含路径、查询串、片段或凭据）；
 * - 仅在 __DEV__ 且 development variant 时允许启用；
 * - 仅允许 HTTPS，或本机回环地址的 HTTP；实体机联调可显式开启 RFC1918 私网 HTTP。
 */
import { appVariant } from '@/platform/appVariant';

import type { AccountConfig } from './accountTypes';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2', '[::1]', '::1']);

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

function allowsDevelopmentHttp(host: string): boolean {
  return LOOPBACK_HOSTS.has(host) || (process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP === '1' && isPrivateIpv4(host));
}

const UNCONFIGURED: AccountConfig = {
  configured: false,
  baseUrl: null,
  accountEndpoint: null,
  daziEndpoint: null,
};

export function resolveAccountConfig(rawUrl = process.env.EXPO_PUBLIC_BLOOM_ACCOUNT_URL): AccountConfig {
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  if (!isDev || appVariant !== 'development') {
    return UNCONFIGURED;
  }
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) {
    return UNCONFIGURED;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password || !parsed.hostname || parsed.search || parsed.hash) {
      return UNCONFIGURED;
    }
    // 独立 base 不含末尾路径（允许根目录斜线如 http://127.0.0.1:8787/，拒绝 /v3 等路径）
    if (parsed.pathname !== '/' && !/^\/+$/.test(parsed.pathname)) {
      return UNCONFIGURED;
    }
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const allowed = protocol === 'https:' || (protocol === 'http:' && allowsDevelopmentHttp(host));
    if (!allowed) {
      return UNCONFIGURED;
    }
    const baseUrl = parsed.origin;
    return {
      configured: true,
      baseUrl,
      accountEndpoint: `${baseUrl}/v3/account`,
      daziEndpoint: `${baseUrl}/v3/dazi`,
    };
  } catch {
    return UNCONFIGURED;
  }
}
