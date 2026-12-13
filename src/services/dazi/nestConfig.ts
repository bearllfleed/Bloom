/**
 * 搭子小窝 V2 连接配置校验：沿用 V1 resolveDaziConfig 的开发门控与协议校验，仅切换为 /v2/dazi。
 */
import { resolveDaziConfig, type DaziConfig } from './config';

export type { DaziConfig };

export function resolveNestConfig(rawUrl = process.env.EXPO_PUBLIC_DAZI_URL): DaziConfig {
  const cfg = resolveDaziConfig(rawUrl);
  if (!cfg.configured || !cfg.endpoint) {
    return { configured: false, endpoint: null };
  }
  return {
    configured: true,
    endpoint: cfg.endpoint.replace(/\/v1\/dazi$/, '/v2/dazi'),
  };
}
