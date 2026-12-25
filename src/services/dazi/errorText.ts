/**
 * 搭子/账号服务错误码本地化映射（统一替代脆弱的中文正则透传）。
 * - 优先按服务端返回的稳定 code 查 errors.json；
 * - 仅在 zh-Hans 下兼容服务端脱敏后的细粒度提示，繁中/英文一律走本地化错误码或按状态码兜底；
 * - 严格脱敏，永不反射令牌、验证码、邮箱、URL 或服务端内部栈信息。
 */
import { getCurrentLocale, i18n, translate } from '@/i18n/core';

const SENSITIVE_PATTERN = /bearer|authorization|https?:\/\/|<[^>]+>|stack|sql|select\s|insert\s|token|secret/i;

export function daziErrorText(code: string): string {
  return translate(`dazi.${code}`, { ns: 'errors' });
}

export function resolveDaziServerError(params: {
  code?: unknown;
  raw?: unknown;
  sensitive: readonly string[];
  status: number;
  scope: 'account' | 'nest' | 'dazi';
}): string {
  const { code, raw, sensitive, status, scope } = params;
  const locale = getCurrentLocale();

  if (typeof code === 'string' && code.length > 0) {
    const key = `dazi.${code}`;
    if (i18n.exists(key, { ns: 'errors', lng: locale })) {
      // 在 zh-Hans 下如果服务端给出了更具体的合法脱敏说明（如限流倒计时秒数），优先保留
      if (locale === 'zh-Hans' && typeof raw === 'string') {
        const msg = raw.trim();
        const safe =
          msg.length > 0 &&
          msg.length <= 120 &&
          !sensitive.some((s) => msg.includes(s)) &&
          !SENSITIVE_PATTERN.test(msg);
        if (safe) return msg;
      }
      return translate(key, { ns: 'errors', lng: locale });
    }
  }

  if (locale === 'zh-Hans' && typeof raw === 'string') {
    const msg = raw.trim();
    const safe =
      msg.length > 0 && msg.length <= 120 && !sensitive.some((s) => msg.includes(s)) && !SENSITIVE_PATTERN.test(msg);
    if (safe && /[\u4e00-\u9fff]/.test(msg)) {
      return msg;
    }
  }

  if (status === 401) return daziErrorText(scope === 'account' ? 'AUTH_INVALID' : 'TOKEN_INVALID');
  if (status === 403) return daziErrorText('FORBIDDEN');
  if (status === 404) return daziErrorText(scope === 'nest' ? 'NEST_NOT_FOUND' : 'NOT_FOUND');
  if (status === 409) return daziErrorText('CONFLICT');
  if (status === 410) return daziErrorText('GONE');
  if (status === 429) return daziErrorText('RATE_LIMITED');
  if (status >= 500) return daziErrorText('SERVER_UNAVAILABLE');
  return daziErrorText('VALIDATION_ERROR');
}
