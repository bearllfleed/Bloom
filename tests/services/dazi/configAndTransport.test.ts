import { createDaziClient } from '@/services/dazi/client';
import { resolveDaziConfig } from '@/services/dazi/config';
import { DaziTransportError, postDaziCommand } from '@/services/dazi/transport';

jest.mock('@/platform/appVariant', () => ({
  appVariant: 'development',
  isDevToolsEnabled: true,
}));

jest.mock('@/platform/kv', () => ({
  kv: {
    getString: jest.fn(() => null),
    setString: jest.fn(),
    getJSON: jest.fn(() => null),
    setJSON: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('@/platform/notifications', () => ({
  notifications: { replace: jest.fn(), prepare: jest.fn(), focusEnd: jest.fn(), scheduleIn: jest.fn() },
}));

jest.mock('expo-sqlite', () => ({ openDatabaseSync: jest.fn(), deleteDatabaseSync: jest.fn() }));
jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => globalThis.crypto.getRandomValues(bytes),
}));

jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

describe('搭子连接门控与传输层安全', () => {
  const originalUrl = process.env.EXPO_PUBLIC_DAZI_URL;
  const originalAllowLan = process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP;
  const appVariantMock = jest.requireMock('@/platform/appVariant');

  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP;
  });

  afterEach(() => {
    process.env.EXPO_PUBLIC_DAZI_URL = originalUrl;
    process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP = originalAllowLan;
    appVariantMock.appVariant = 'development';
  });

  it('未配置或非安全协议或非开发构建均不允许连接', () => {
    delete process.env.EXPO_PUBLIC_DAZI_URL;
    expect(resolveDaziConfig().configured).toBe(false);

    expect(resolveDaziConfig('https://dazi.bloom.test///')).toEqual({
      configured: true,
      endpoint: 'https://dazi.bloom.test/v1/dazi',
    });

    expect(resolveDaziConfig('http://localhost:8787/')).toEqual({
      configured: true,
      endpoint: 'http://localhost:8787/v1/dazi',
    });
    expect(resolveDaziConfig('http://127.0.0.1:8080')).toEqual({
      configured: true,
      endpoint: 'http://127.0.0.1:8080/v1/dazi',
    });
    expect(resolveDaziConfig('http://10.0.2.2:8080')).toEqual({
      configured: true,
      endpoint: 'http://10.0.2.2:8080/v1/dazi',
    });

    // 非回环 HTTP、带凭据 URL、非开发 variant 必须拒绝
    expect(resolveDaziConfig('http://192.168.1.5:8080').configured).toBe(false);
    process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP = '1';
    expect(resolveDaziConfig('http://192.168.1.5:8080')).toEqual({
      configured: true,
      endpoint: 'http://192.168.1.5:8080/v1/dazi',
    });
    expect(resolveDaziConfig('http://10.20.30.40:8080').configured).toBe(true);
    expect(resolveDaziConfig('http://172.32.0.1:8080').configured).toBe(false);
    expect(resolveDaziConfig('http://example.com').configured).toBe(false);
    expect(resolveDaziConfig('https://user:pass@dazi.bloom.test').configured).toBe(false);

    appVariantMock.appVariant = 'preview';
    expect(resolveDaziConfig('https://dazi.bloom.test').configured).toBe(false);
    appVariantMock.appVariant = 'production';
    expect(resolveDaziConfig('https://dazi.bloom.test').configured).toBe(false);
  });

  it('模块导入与未连接时不触发数据库或网络副作用，subscribe 兼容 useSyncExternalStore', async () => {
    const openSpy = jest.fn();
    const fetchSpy = jest.fn();
    const subscribeEventsSpy = jest.fn(() => jest.fn());
    const subscribeAppSpy = jest.fn(() => jest.fn());

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: { open: openSpy, remove: jest.fn() },
      fetchImpl: fetchSpy,
      subscribeEvents: subscribeEventsSpy,
      subscribeAppState: subscribeAppSpy,
    });

    expect(openSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(subscribeEventsSpy).not.toHaveBeenCalled();
    expect(subscribeAppSpy).not.toHaveBeenCalled();

    const s1 = client.getState();
    const s2 = client.getState();
    expect(s1).toBe(s2);
    expect(s1.connected).toBe(false);

    const listener = jest.fn();
    const unsub = client.subscribe(listener);
    await expect(client.connect('   ')).rejects.toThrow('请输入身份码');
    expect(listener).not.toHaveBeenCalled();
    unsub();
  });

  it('传输层不反射身份码/邀请码，401 为 auth 而 403 为 forbidden 保留业务错误', async () => {
    const secretCode = 'dev-secret-token-xyz';
    const inviteToken = 'invite-secret-999';
    const fakeFetch = jest.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: `Bad request token=${secretCode} invite=${inviteToken}` }),
    })) as unknown as typeof fetch;

    await expect(
      postDaziCommand(
        'https://dazi.test/v1/dazi',
        secretCode,
        'r1',
        { type: 'preview', token: inviteToken },
        fakeFetch,
      ),
    ).rejects.toThrow(DaziTransportError);

    try {
      await postDaziCommand(
        'https://dazi.test/v1/dazi',
        secretCode,
        'r1',
        { type: 'preview', token: inviteToken },
        fakeFetch,
      );
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain(secretCode);
      expect(msg).not.toContain(inviteToken);
      expect(/[\u4e00-\u9fff]/.test(msg)).toBe(true);
    }

    const authFetch = jest.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Unauthorized' }),
    })) as unknown as typeof fetch;
    await expect(
      postDaziCommand('https://dazi.test/v1/dazi', secretCode, 'r2', { type: 'list' }, authFetch),
    ).rejects.toMatchObject({ kind: 'auth', status: 401 });

    const forbiddenFetch = jest.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: '最多同时创建 1 个小队' }),
    })) as unknown as typeof fetch;
    await expect(
      postDaziCommand('https://dazi.test/v1/dazi', secretCode, 'r3', { type: 'list' }, forbiddenFetch),
    ).rejects.toMatchObject({ kind: 'forbidden', status: 403, message: '最多同时创建 1 个小队' });
  });
});
