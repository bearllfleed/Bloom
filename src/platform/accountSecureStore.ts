/**
 * 搭子正式账号安全凭据存储（基于 expo-secure-store）：
 * - 仅保存必需的刷新凭据（refreshToken）、规范化服务 origin 和 iOS 安装标记，绝不保存 accessToken、邮箱、概览或个人数据；
 * - 按规范化账户服务 origin 分键隔离并串行化同源变更（SHA-256 前缀 + payload origin 校验），防止跨服务发送或并发写删乱序；
 * - iOS 使用 WHEN_UNLOCKED_THIS_DEVICE_ONLY，禁止迁移进设备或 iCloud 备份；
 * - 删除失败时不吞异常：先尝试写入无效占位覆盖旧凭据防离线重启恢复，再明确抛出错误反馈；
 * - 惰性加载 expo-secure-store：若当前构建缺失原生模块或平台不支持，绝不阻塞个人/V2 启动，且绝不降级到明文存储。
 */
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { kv } from './kv';
import { sha256Hex } from '@/data/backup/sha256';

export interface SecureStoreModuleLike {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY?: number;
  isAvailableAsync?: () => Promise<boolean>;
  getItemAsync: (key: string, options?: Record<string, unknown>) => Promise<string | null>;
  setItemAsync: (key: string, value: string, options?: Record<string, unknown>) => Promise<void>;
  deleteItemAsync: (key: string, options?: Record<string, unknown>) => Promise<void>;
}

export interface AccountCredentialStore {
  isAvailable(): Promise<boolean>;
  readRefreshToken(serviceOrigin: string): Promise<string | null>;
  writeRefreshToken(serviceOrigin: string, refreshToken: string): Promise<void>;
  clearRefreshToken(serviceOrigin: string): Promise<void>;
}

export class AccountSecureStoreUnavailableError extends Error {
  constructor(message = '当前设备环境不支持安全凭据存储，无法保存登录状态') {
    super(message);
    this.name = 'AccountSecureStoreUnavailableError';
  }
}

export class AccountSecureStoreClearError extends Error {
  constructor(message = '清除本机安全凭据失败，请稍后重试') {
    super(message);
    this.name = 'AccountSecureStoreClearError';
  }
}

export const ACCOUNT_KEYCHAIN_SERVICE = 'bloom.dazi.account';
const KEY_PREFIX = 'bloom.dazi.account.rt.v1.';
const textEncoder = new TextEncoder();

export function normalizeAccountOrigin(serviceOrigin: string): string {
  const trimmed = typeof serviceOrigin === 'string' ? serviceOrigin.trim() : '';
  if (!trimmed) {
    throw new Error('账户服务 origin 不能为空');
  }
  const parsed = new URL(trimmed);
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    throw new Error('账户服务 origin 无效');
  }
  return parsed.origin;
}

export function accountRefreshTokenKey(serviceOrigin: string): string {
  const normalized = normalizeAccountOrigin(serviceOrigin);
  const hash = sha256Hex(textEncoder.encode(normalized)).slice(0, 24);
  return `${KEY_PREFIX}${hash}`;
}

function defaultLoadSecureStore(): SecureStoreModuleLike | null {
  try {
    // 延迟加载：expo-secure-store 在模块顶层执行 requireNativeModule('ExpoSecureStore')，
    // 静态 import 会在缺失原生模块（如旧 dev-client 构建）时直接阻断应用启动。
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-secure-store') as Partial<SecureStoreModuleLike> | null;
    if (
      !mod ||
      typeof mod.getItemAsync !== 'function' ||
      typeof mod.setItemAsync !== 'function' ||
      typeof mod.deleteItemAsync !== 'function'
    ) {
      return null;
    }
    return mod as SecureStoreModuleLike;
  } catch {
    return null;
  }
}

function buildOptions(mod: SecureStoreModuleLike): Record<string, unknown> {
  const options: Record<string, unknown> = {
    keychainService: ACCOUNT_KEYCHAIN_SERVICE,
  };
  if (typeof mod.WHEN_UNLOCKED_THIS_DEVICE_ONLY === 'number') {
    options.keychainAccessible = mod.WHEN_UNLOCKED_THIS_DEVICE_ONLY;
  }
  return options;
}

// iOS 卸载后钥匙串可能仍在。安装标记随应用容器清除，不含账号或令牌，不写入 .bloom。
function iosInstallationId(): string {
  const key = 'dazi.installation.v1';
  const existing = kv.getString(key);
  if (existing) return existing;
  const id = randomUUID();
  kv.setString(key, id);
  return id;
}

export function createAccountSecureStore(
  loadModule: () => SecureStoreModuleLike | null = defaultLoadSecureStore,
  installationId: (() => string) | null = Platform.OS === 'ios' ? iosInstallationId : null,
): AccountCredentialStore {
  const originQueues = new Map<string, Promise<unknown>>();

  function serializeOrigin<T>(normalizedOrigin: string, task: () => Promise<T>): Promise<T> {
    const prev = originQueues.get(normalizedOrigin) ?? Promise.resolve();
    const run = prev.then(task, task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    originQueues.set(normalizedOrigin, settled);
    void settled.then(() => {
      if (originQueues.get(normalizedOrigin) === settled) {
        originQueues.delete(normalizedOrigin);
      }
    });
    return run;
  }

  async function resolveAvailableModule(): Promise<SecureStoreModuleLike | null> {
    const mod = loadModule();
    if (!mod) return null;
    if (typeof mod.isAvailableAsync === 'function') {
      try {
        const available = await mod.isAvailableAsync();
        if (!available) return null;
      } catch {
        return null;
      }
    }
    return mod;
  }

  return {
    async isAvailable(): Promise<boolean> {
      const mod = await resolveAvailableModule();
      return mod !== null;
    },

    async readRefreshToken(serviceOrigin: string): Promise<string | null> {
      const normalizedOrigin = normalizeAccountOrigin(serviceOrigin);
      const key = accountRefreshTokenKey(normalizedOrigin);
      return serializeOrigin(normalizedOrigin, async () => {
        const mod = await resolveAvailableModule();
        if (!mod) return null;
        try {
          const raw = await mod.getItemAsync(key, buildOptions(mod));
          if (typeof raw !== 'string' || !raw.trim()) return null;
          const parsed = JSON.parse(raw) as {
            v?: unknown;
            origin?: unknown;
            refreshToken?: unknown;
            installation?: unknown;
          } | null;
          if (
            !parsed ||
            typeof parsed !== 'object' ||
            parsed.v !== (installationId ? 2 : 1) ||
            (installationId && parsed.installation !== installationId()) ||
            parsed.origin !== normalizedOrigin ||
            typeof parsed.refreshToken !== 'string'
          ) {
            return null;
          }
          const token = parsed.refreshToken.trim();
          return token.length > 0 ? token : null;
        } catch {
          return null;
        }
      });
    },

    async writeRefreshToken(serviceOrigin: string, refreshToken: string): Promise<void> {
      const normalizedOrigin = normalizeAccountOrigin(serviceOrigin);
      const key = accountRefreshTokenKey(normalizedOrigin);
      const cleaned = typeof refreshToken === 'string' ? refreshToken.trim() : '';
      if (!cleaned) {
        throw new Error('刷新凭据无效，无法保存');
      }
      return serializeOrigin(normalizedOrigin, async () => {
        const mod = await resolveAvailableModule();
        if (!mod) {
          throw new AccountSecureStoreUnavailableError();
        }
        const payload = JSON.stringify({
          v: installationId ? 2 : 1,
          origin: normalizedOrigin,
          refreshToken: cleaned,
          installation: installationId?.(),
        });
        await mod.setItemAsync(key, payload, buildOptions(mod));
      });
    },

    async clearRefreshToken(serviceOrigin: string): Promise<void> {
      const normalizedOrigin = normalizeAccountOrigin(serviceOrigin);
      const key = accountRefreshTokenKey(normalizedOrigin);
      return serializeOrigin(normalizedOrigin, async () => {
        const mod = await resolveAvailableModule();
        if (!mod) return;
        const options = buildOptions(mod);
        try {
          await mod.deleteItemAsync(key, options);
        } catch {
          // 删除失败时尝试写入无效占位覆盖旧令牌，防止离线重启后仍恢复旧会话
          try {
            await mod.setItemAsync(key, JSON.stringify({ v: 0, revoked: true }), options);
          } catch {
            // 覆盖失败也需向上抛出明确错误，绝不吞掉删除失败
          }
          throw new AccountSecureStoreClearError();
        }
      });
    },
  };
}

export const accountSecureStore: AccountCredentialStore = createAccountSecureStore();
