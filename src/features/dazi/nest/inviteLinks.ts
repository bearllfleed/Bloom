const DEFAULT_IOS_STORE_URL = 'https://apps.apple.com/cn/search?term=%E6%97%A5%E8%8A%BD';
const DEFAULT_ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.bloom.habit';

function normalizeHttpsOrigin(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname !== '/' && url.pathname !== '')
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function normalizeHttpsUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function normalizeInviteCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function inviteAppUrl(token: string): string {
  return `bloom://dazi/join?token=${encodeURIComponent(normalizeInviteCode(token))}`;
}

export function invitePublicUrl(token: string, origin = process.env.EXPO_PUBLIC_INVITE_ORIGIN): string | null {
  const safeOrigin = normalizeHttpsOrigin(origin);
  if (!safeOrigin) return null;
  return `${safeOrigin}/invite/?token=${encodeURIComponent(normalizeInviteCode(token))}`;
}

/**
 * 系统分享只传 HTTPS 网页链接。微信等分享扩展会把 `url` 当作网页地址校验，
 * 直接传 `bloom://` 自定义协议会报“参数错误”。未配置落地页时返回 null，
 * 调用方退化为分享 8 位邀请码。
 */
export function inviteShareUrl(token: string): string | null {
  return invitePublicUrl(token);
}

export function inviteStoreUrls() {
  return {
    ios: normalizeHttpsUrl(process.env.EXPO_PUBLIC_IOS_STORE_URL) ?? DEFAULT_IOS_STORE_URL,
    android: normalizeHttpsUrl(process.env.EXPO_PUBLIC_ANDROID_STORE_URL) ?? DEFAULT_ANDROID_STORE_URL,
  };
}
