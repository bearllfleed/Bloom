import {
  ACCOUNT_KEYCHAIN_SERVICE,
  accountRefreshTokenKey,
  AccountSecureStoreClearError,
  AccountSecureStoreUnavailableError,
  createAccountSecureStore,
  normalizeAccountOrigin,
} from '@/platform/accountSecureStore';
import { resolveAccountConfig } from '@/services/dazi/accountConfig';
import { AccountTransportError, postAccountCommand, postRecoveryOverview } from '@/services/dazi/accountTransport';

const mockKv = {
  getString: jest.fn(() => null),
  setString: jest.fn(),
  getJSON: jest.fn(() => null),
  setJSON: jest.fn(),
  remove: jest.fn(),
};

jest.mock('@/platform/appVariant', () => ({
  appVariant: 'development',
  isDevToolsEnabled: true,
}));

jest.mock('@/platform/kv', () => ({
  kv: mockKv,
}));

jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('搭子正式账号配置门控、平台安全存储与传输层校验', () => {
  const originalUrl = process.env.EXPO_PUBLIC_BLOOM_ACCOUNT_URL;
  const originalAllowLan = process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP;
  const appVariantMock = jest.requireMock('@/platform/appVariant');

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP;
  });

  afterEach(() => {
    process.env.EXPO_PUBLIC_BLOOM_ACCOUNT_URL = originalUrl;
    process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP = originalAllowLan;
    appVariantMock.appVariant = 'development';
  });

  it('EXPO_PUBLIC_BLOOM_ACCOUNT_URL 严格执行开发门控、独立 base 无末尾路径及回环 HTTP/HTTPS 校验', () => {
    delete process.env.EXPO_PUBLIC_BLOOM_ACCOUNT_URL;
    expect(resolveAccountConfig().configured).toBe(false);

    expect(resolveAccountConfig('https://account.bloom.test/')).toEqual({
      configured: true,
      baseUrl: 'https://account.bloom.test',
      accountEndpoint: 'https://account.bloom.test/v3/account',
      daziEndpoint: 'https://account.bloom.test/v3/dazi',
    });
    expect(resolveAccountConfig('http://127.0.0.1:8787')).toEqual({
      configured: true,
      baseUrl: 'http://127.0.0.1:8787',
      accountEndpoint: 'http://127.0.0.1:8787/v3/account',
      daziEndpoint: 'http://127.0.0.1:8787/v3/dazi',
    });
    expect(resolveAccountConfig('http://localhost:8787///')).toEqual({
      configured: true,
      baseUrl: 'http://localhost:8787',
      accountEndpoint: 'http://localhost:8787/v3/account',
      daziEndpoint: 'http://localhost:8787/v3/dazi',
    });
    expect(resolveAccountConfig('http://10.0.2.2:8787')).toEqual({
      configured: true,
      baseUrl: 'http://10.0.2.2:8787',
      accountEndpoint: 'http://10.0.2.2:8787/v3/account',
      daziEndpoint: 'http://10.0.2.2:8787/v3/dazi',
    });

    // 拒绝带末尾路径、查询串、片段、凭据或非回环 HTTP
    expect(resolveAccountConfig('http://127.0.0.1:8787/v3/account').configured).toBe(false);
    expect(resolveAccountConfig('https://account.bloom.test/api').configured).toBe(false);
    expect(resolveAccountConfig('https://account.bloom.test?foo=1').configured).toBe(false);
    expect(resolveAccountConfig('https://account.bloom.test#hash').configured).toBe(false);
    expect(resolveAccountConfig('https://user:pass@account.bloom.test').configured).toBe(false);
    expect(resolveAccountConfig('http://192.168.1.20:8787').configured).toBe(false);
    process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP = '1';
    expect(resolveAccountConfig('http://192.168.1.20:8787')).toEqual({
      configured: true,
      baseUrl: 'http://192.168.1.20:8787',
      accountEndpoint: 'http://192.168.1.20:8787/v3/account',
      daziEndpoint: 'http://192.168.1.20:8787/v3/dazi',
    });
    expect(resolveAccountConfig('http://172.31.4.2:8787').configured).toBe(true);
    expect(resolveAccountConfig('http://172.32.4.2:8787').configured).toBe(false);
    expect(resolveAccountConfig('http://8.8.8.8:8787').configured).toBe(false);

    // 生产与内测构建即使显式开启私网联调也关闭开发配置
    appVariantMock.appVariant = 'production';
    expect(resolveAccountConfig('http://127.0.0.1:8787').configured).toBe(false);
    appVariantMock.appVariant = 'preview';
    expect(resolveAccountConfig('https://account.bloom.test').configured).toBe(false);
  });

  it('iOS 仅同一次安装可恢复会话，卸载后即使钥匙串残留也必须重新验证', async () => {
    const origin = 'https://account.bloom.test';
    let raw: string | null = null;
    const load = () => ({
      getItemAsync: async () => raw,
      setItemAsync: async (_key: string, value: string) => {
        raw = value;
      },
      deleteItemAsync: async () => {
        raw = null;
      },
    });
    await createAccountSecureStore(load, null).writeRefreshToken(origin, 'legacy');
    const first = createAccountSecureStore(load, () => 'first');
    expect(await first.readRefreshToken(origin)).toBeNull();
    await first.writeRefreshToken(origin, 'before');
    expect(await createAccountSecureStore(load, () => 'first').readRefreshToken(origin)).toBe('before');
    const next = createAccountSecureStore(load, () => 'second');
    expect(await next.readRefreshToken(origin)).toBeNull();
    await next.writeRefreshToken(origin, 'after');
    expect(await first.readRefreshToken(origin)).toBeNull();
    expect(await next.readRefreshToken(origin)).toBe('after');
    expect(await createAccountSecureStore(load, null).readRefreshToken(origin)).toBeNull();
  });

  it('真实安全存储按规范化 origin 分键隔离并绑定 origin，模块缺失时不崩溃且绝不降级明文', async () => {
    const backing = new Map<string, string>();
    const setSpy = jest.fn(async (key: string, value: string) => {
      backing.set(key, value);
    });
    const getSpy = jest.fn(async (key: string) => backing.get(key) ?? null);
    const delSpy = jest.fn(async (key: string) => {
      backing.delete(key);
    });

    const store = createAccountSecureStore(
      () => ({
        WHEN_UNLOCKED_THIS_DEVICE_ONLY: 5,
        isAvailableAsync: async () => true,
        getItemAsync: getSpy,
        setItemAsync: setSpy,
        deleteItemAsync: delSpy,
      }),
      null,
    );

    const originA = 'http://127.0.0.1:8787';
    const originB = 'https://staging.bloom.test';
    expect(normalizeAccountOrigin('https://staging.bloom.test:443/')).toBe(originB);
    expect(accountRefreshTokenKey(originA)).not.toBe(accountRefreshTokenKey(originB));
    expect(accountRefreshTokenKey(originA)).toMatch(/^[\w.-]+$/);

    expect(await store.isAvailable()).toBe(true);
    await store.writeRefreshToken(originA, 'rt_secret_A');
    expect(setSpy).toHaveBeenCalledWith(
      accountRefreshTokenKey(originA),
      JSON.stringify({ v: 1, origin: originA, refreshToken: 'rt_secret_A' }),
      {
        keychainService: ACCOUNT_KEYCHAIN_SERVICE,
        keychainAccessible: 5,
      },
    );
    expect(await store.readRefreshToken('http://127.0.0.1:8787/')).toBe('rt_secret_A');
    // 其他服务 origin 读取为空，绝不返回测试服 A 的凭据
    expect(await store.readRefreshToken(originB)).toBeNull();
    // 即使发生底层键值篡改或冲突，origin 不匹配也拒绝返回
    backing.set(
      accountRefreshTokenKey(originB),
      JSON.stringify({ v: 1, origin: originA, refreshToken: 'rt_secret_A' }),
    );
    expect(await store.readRefreshToken(originB)).toBeNull();

    expect(mockKv.setString).not.toHaveBeenCalled();

    // 删除失败时：先尽力覆盖为无效占位防离线重启恢复，且必须抛出明确错误而非吞掉异常
    await store.writeRefreshToken(originA, 'rt_secret_before_delete_fail');
    delSpy.mockRejectedValueOnce(new Error('Keychain delete failed'));
    await expect(store.clearRefreshToken(originA)).rejects.toThrow(AccountSecureStoreClearError);
    expect(await store.readRefreshToken(originA)).toBeNull();

    // 删除与覆盖同时失败时同样明确抛错
    delSpy.mockRejectedValueOnce(new Error('Keychain delete failed'));
    setSpy.mockRejectedValueOnce(new Error('Keychain overwrite failed'));
    await expect(store.clearRefreshToken(originA)).rejects.toThrow(AccountSecureStoreClearError);
    expect(mockKv.setJSON).not.toHaveBeenCalled();

    await store.clearRefreshToken(originA);
    expect(delSpy).toHaveBeenCalledWith(accountRefreshTokenKey(originA), {
      keychainService: ACCOUNT_KEYCHAIN_SERVICE,
      keychainAccessible: 5,
    });
    expect(await store.readRefreshToken(originA)).toBeNull();

    // 模拟缺失原生模块或平台不支持
    const missingStore = createAccountSecureStore(() => null);
    expect(await missingStore.isAvailable()).toBe(false);
    expect(await missingStore.readRefreshToken(originA)).toBeNull();
    await expect(missingStore.clearRefreshToken(originA)).resolves.toBeUndefined();
    await expect(missingStore.writeRefreshToken(originA, 'rt_secret_456')).rejects.toThrow(
      AccountSecureStoreUnavailableError,
    );
    expect(mockKv.setString).not.toHaveBeenCalled();

    // 删除失败时：先尽力覆盖为无效占位防离线重启恢复，且必须抛出明确错误而非吞掉异常
    await store.writeRefreshToken(originA, 'rt_secret_before_delete_fail');
    delSpy.mockRejectedValueOnce(new Error('Keychain delete failed'));
    await expect(store.clearRefreshToken(originA)).rejects.toThrow(AccountSecureStoreClearError);
    expect(await store.readRefreshToken(originA)).toBeNull();

    // 删除与覆盖同时失败时同样明确抛错
    delSpy.mockRejectedValueOnce(new Error('Keychain delete failed'));
    setSpy.mockRejectedValueOnce(new Error('Keychain overwrite failed'));
    await expect(store.clearRefreshToken(originA)).rejects.toThrow(AccountSecureStoreClearError);
    expect(mockKv.setJSON).not.toHaveBeenCalled();

    const unavailableStore = createAccountSecureStore(
      () => ({
        isAvailableAsync: async () => false,
        getItemAsync: getSpy,
        setItemAsync: setSpy,
        deleteItemAsync: delSpy,
      }),
      null,
    );
    expect(await unavailableStore.isAvailable()).toBe(false);
    expect(await unavailableStore.readRefreshToken(originA)).toBeNull();
    await expect(unavailableStore.writeRefreshToken(originA, 'rt_secret_789')).rejects.toThrow(
      AccountSecureStoreUnavailableError,
    );
    expect(mockKv.setString).not.toHaveBeenCalled();

    // 删除失败时：先尽力覆盖为无效占位防离线重启恢复，且必须抛出明确错误而非吞掉异常
    await store.writeRefreshToken(originA, 'rt_secret_before_delete_fail');
    delSpy.mockRejectedValueOnce(new Error('Keychain delete failed'));
    await expect(store.clearRefreshToken(originA)).rejects.toThrow(AccountSecureStoreClearError);
    expect(await store.readRefreshToken(originA)).toBeNull();

    // 删除与覆盖同时失败时同样明确抛错
    delSpy.mockRejectedValueOnce(new Error('Keychain delete failed'));
    setSpy.mockRejectedValueOnce(new Error('Keychain overwrite failed'));
    await expect(store.clearRefreshToken(originA)).rejects.toThrow(AccountSecureStoreClearError);
  });

  it('HTTP 传输层支持真实超时中止、直接命令体格式与敏感错误脱敏', async () => {
    const hangingFetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            reject(new Error('Aborted'));
          },
          { once: true },
        );
      });

    await expect(
      postAccountCommand(
        'http://127.0.0.1:8787/v3/account',
        { type: 'requestCode', email: 'alice@example.com', purpose: 'login' },
        { fetchImpl: hangingFetch, timeoutMs: 25 },
      ),
    ).rejects.toMatchObject({ kind: 'timeout' });

    const seen: { headers?: HeadersInit; body?: string } = {};
    const leakFetch = async (_url: string, init?: RequestInit) => {
      seen.headers = init?.headers;
      seen.body = String(init?.body ?? '');
      return jsonResponse(
        {
          ok: false,
          code: 'RATE_LIMITED',
          error: 'secret_access_tok leaked Bearer abc https://internal.local',
        },
        429,
      );
    };

    try {
      await postAccountCommand(
        'http://127.0.0.1:8787/v3/account',
        { type: 'requestCode', email: 'alice@example.com', purpose: 'revoke' },
        { accessToken: 'secret_access_tok', fetchImpl: leakFetch },
      );
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(AccountTransportError);
      const tErr = err as AccountTransportError;
      expect(tErr.kind).toBe('rate_limit');
      expect(tErr.status).toBe(429);
      expect(tErr.message).not.toContain('secret_access_tok');
      expect(tErr.message).not.toContain('https://');
      expect(seen.body).toBe(JSON.stringify({ type: 'requestCode', email: 'alice@example.com', purpose: 'revoke' }));
      expect((seen.headers as Record<string, string>).Authorization).toBe('Bearer secret_access_tok');
    }
  });

  it('恢复概览严格校验非负 epoch、设备角色、设备匹配及隐私防泄密字段', async () => {
    const baseOverview = {
      ok: true,
      protocolVersion: 'v3',
      serverDate: '2026-12-15',
      serverTime: 1765766400000,
      epoch: 0,
      commandType: 'recoveryOverview',
      data: {
        deviceRole: 'read_only',
        currentDeviceId: 'dev-B',
        syncOwnerDevice: null,
        devices: [{ deviceId: 'dev-B', label: 'iPhone', platform: 'ios', role: 'read_only', lastSeenAt: 1000 }],
        entitlement: {
          tier: 'free',
          crossNestShareAllowed: false,
          maxJoinedNests: 10,
          maxNestCapacity: 8,
          resolvedAt: 1000,
        },
        nests: [
          {
            id: 'nest-1',
            name: '饭团小窝',
            pet: 'cat',
            petName: '饭团',
            me: 'm1',
            createdAt: 1000,
            members: [{ id: 'm1', alias: '小满', owner: true }],
            rows: [
              {
                id: 'row-1',
                participants: [{ visibility: 'private', memberId: 'm1', revision: 2 }],
              },
            ],
            footprints: 3,
            messages: [],
          },
        ],
        grants: [
          {
            visibility: 'private',
            nestId: 'nest-1',
            nestName: '饭团小窝',
            memberCount: 1,
            rowId: 'row-1',
            projectKey: 'pk-1',
            grantId: 'g-1',
            grantVersion: 1,
            syncState: 'active',
            revision: 2,
            acceptedEpoch: 0,
            updatedAt: 1000,
          },
        ],
      },
    };

    const okReply = await postRecoveryOverview(
      'http://127.0.0.1:8787/v3/dazi',
      'at-1',
      'req-1',
      'dev-B',
      { type: 'recoveryOverview' },
      { fetchImpl: async () => jsonResponse(baseOverview, 200) },
    );
    expect(okReply.epoch).toBe(0);
    expect(okReply.data.deviceRole).toBe('read_only');

    // 非法 epoch / sync_owner / 设备不匹配 / revoked
    const nonZeroEpoch = { ...baseOverview, epoch: 1 };
    await expect(
      postRecoveryOverview('http://127.0.0.1:8787/v3/dazi', 'at-1', 'req-valid', 'dev-B', undefined, {
        fetchImpl: async () => jsonResponse(nonZeroEpoch, 200),
      }),
    ).resolves.toMatchObject({ epoch: 1, data: { deviceRole: 'read_only' } });
    const invalidEpoch = { ...baseOverview, epoch: -1 };
    await expect(
      postRecoveryOverview('http://127.0.0.1:8787/v3/dazi', 'at-1', 'req-2', 'dev-B', undefined, {
        fetchImpl: async () => jsonResponse(invalidEpoch, 200),
      }),
    ).rejects.toMatchObject({ kind: 'invalid' });

    const wrongDevice = {
      ...baseOverview,
      data: { ...baseOverview.data, currentDeviceId: 'dev-OTHER' },
    };
    await expect(
      postRecoveryOverview('http://127.0.0.1:8787/v3/dazi', 'at-1', 'req-3', 'dev-B', undefined, {
        fetchImpl: async () => jsonResponse(wrongDevice, 200),
      }),
    ).rejects.toMatchObject({ kind: 'invalid' });

    const revokedDevice = {
      ...baseOverview,
      data: { ...baseOverview.data, deviceRole: 'revoked' },
    };
    await expect(
      postRecoveryOverview('http://127.0.0.1:8787/v3/dazi', 'at-1', 'req-4', 'dev-B', undefined, {
        fetchImpl: async () => jsonResponse(revokedDevice, 200),
      }),
    ).rejects.toMatchObject({ kind: 'auth', status: 401 });

    // 隐私泄密检测：private 行夹带 name，或 grants 夹带本机 projectId
    const leakedPrivateName = {
      ...baseOverview,
      data: {
        ...baseOverview.data,
        grants: [{ ...baseOverview.data.grants[0], name: '秘密项目' }],
      },
    };
    await expect(
      postRecoveryOverview('http://127.0.0.1:8787/v3/dazi', 'at-1', 'req-5', 'dev-B', undefined, {
        fetchImpl: async () => jsonResponse(leakedPrivateName, 200),
      }),
    ).rejects.toMatchObject({ kind: 'invalid' });

    const leakedProjectId = {
      ...baseOverview,
      data: {
        ...baseOverview.data,
        grants: [{ ...baseOverview.data.grants[0], projectId: 'local-uuid-1' }],
      },
    };
    await expect(
      postRecoveryOverview('http://127.0.0.1:8787/v3/dazi', 'at-1', 'req-6', 'dev-B', undefined, {
        fetchImpl: async () => jsonResponse(leakedProjectId, 200),
      }),
    ).rejects.toMatchObject({ kind: 'invalid' });
  });
});
