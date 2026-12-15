import type { RecoveryOverviewData } from '@/domain/dazi/recoveryContract';
import {
  AccountSecureStoreUnavailableError,
  normalizeAccountOrigin,
  type AccountCredentialStore,
} from '@/platform/accountSecureStore';
import { createAccountClient } from '@/services/dazi/accountClient';
import { resolveAccountConfig } from '@/services/dazi/accountConfig';
import type { AccountConfig, AccountSession } from '@/services/dazi/accountTypes';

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

jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => globalThis.crypto.getRandomValues(bytes),
}));

jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const TEST_CONFIG: AccountConfig = {
  configured: true,
  baseUrl: 'http://127.0.0.1:8787',
  accountEndpoint: 'http://127.0.0.1:8787/v3/account',
  daziEndpoint: 'http://127.0.0.1:8787/v3/dazi',
};

function createMemoryCredentialStore(initialEntries: Record<string, string> = {}): AccountCredentialStore & {
  tokens: Map<string, string>;
  getToken: (origin?: string) => string | null;
  readSpy: jest.Mock;
  writeSpy: jest.Mock;
  clearSpy: jest.Mock;
} {
  const tokens = new Map<string, string>(
    Object.entries(initialEntries).map(([origin, token]) => [normalizeAccountOrigin(origin), token]),
  );
  const store = {
    tokens,
    getToken: (origin = TEST_CONFIG.baseUrl!) => tokens.get(normalizeAccountOrigin(origin)) ?? null,
    readSpy: jest.fn(async (origin: string) => tokens.get(normalizeAccountOrigin(origin)) ?? null),
    writeSpy: jest.fn(async (origin: string, rt: string) => {
      tokens.set(normalizeAccountOrigin(origin), rt);
    }),
    clearSpy: jest.fn(async (origin: string) => {
      tokens.delete(normalizeAccountOrigin(origin));
    }),
    async isAvailable() {
      return true;
    },
    async readRefreshToken(origin: string) {
      return store.readSpy(origin);
    },
    async writeRefreshToken(origin: string, rt: string) {
      await store.writeSpy(origin, rt);
    },
    async clearRefreshToken(origin: string) {
      await store.clearSpy(origin);
    },
  };
  return store;
}

function makeOverview(
  deviceId: string,
  nestName: string,
  devices = [{ deviceId, label: 'iPhone 16', platform: 'ios' as const, role: 'read_only' as const, lastSeenAt: 1000 }],
): RecoveryOverviewData {
  return {
    deviceRole: 'read_only',
    currentDeviceId: deviceId,
    syncOwnerDevice: null,
    devices,
    entitlement: {
      tier: 'free',
      crossNestShareAllowed: false,
      maxJoinedNests: 10,
      maxNestCapacity: 8,
      resolvedAt: 1000,
    },
    nests: [
      {
        id: `nest-${nestName}`,
        name: nestName,
        pet: 'cat',
        petName: '饭团',
        me: 'm1',
        createdAt: 1000,
        members: [{ id: 'm1', alias: '小满', owner: true }],
        rows: [
          {
            id: 'row-1',
            participants: [{ visibility: 'private', memberId: 'm1', revision: 1 }],
          },
        ],
        footprints: 2,
        messages: [],
      },
    ],
    grants: [
      {
        visibility: 'private',
        nestId: `nest-${nestName}`,
        nestName,
        memberCount: 1,
        rowId: 'row-1',
        projectKey: `pk-${nestName}`,
        grantId: `grant-${nestName}`,
        grantVersion: 1,
        syncState: 'active',
        revision: 1,
        acceptedEpoch: 0,
        updatedAt: 1000,
      },
    ],
  };
}

function makeOverviewEnvelope(data: RecoveryOverviewData) {
  return {
    ok: true,
    protocolVersion: 'v3',
    serverDate: '2026-12-15',
    serverTime: 1765766400000,
    epoch: 0,
    commandType: 'recoveryOverview',
    data,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('搭子正式账号与 M1 只读恢复客户端', () => {
  it('模块创建与 subscribe 零副作用，状态不可变且兼容 useSyncExternalStore', async () => {
    const store = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-initial' });
    const fetchSpy = jest.fn();
    const subscribeAppSpy = jest.fn(() => jest.fn());

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      fetchImpl: fetchSpy,
      subscribeAppState: subscribeAppSpy,
    });

    expect(store.readSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(subscribeAppSpy).not.toHaveBeenCalled();

    const listener = jest.fn();
    const unsub = client.subscribe(listener);
    expect(store.readSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const s1 = client.getState();
    const s2 = client.getState();
    expect(s1).toBe(s2);
    expect(s1).toEqual({
      configured: true,
      busy: false,
      restoring: false,
      identity: null,
      overview: null,
      error: null,
    });
    expect(Object.isFrozen(s1)).toBe(true);
    (s1 as { busy: boolean }).busy = true;
    expect(s1.busy).toBe(false);

    unsub();
    expect(listener).not.toHaveBeenCalled();
  });

  it('缺失安全存储模块时 restore 静默安全返回，verifyCode 拒绝明文降级并抛可读错误', async () => {
    const missingStore: AccountCredentialStore = {
      isAvailable: async () => false,
      readRefreshToken: async () => null,
      writeRefreshToken: async () => {
        throw new AccountSecureStoreUnavailableError();
      },
      clearRefreshToken: async () => {},
    };

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: missingStore,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (body.type === 'verifyCode') {
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-1',
                refreshToken: 'rt-1',
                expiresAt: 2_000_000,
                subject: 'sub-1',
                deviceId: 'dev-1',
                maskedEmail: 'a***@example.com',
              } satisfies AccountSession,
            },
            200,
          );
        }
        return jsonResponse({ ok: false, code: 'BAD', error: 'bad' }, 400);
      },
      getDeviceInfo: () => ({ platform: 'ios', deviceLabel: 'iPhone 测试机' }),
    });

    await expect(client.restore()).resolves.toBeUndefined();
    expect(client.getState().identity).toBeNull();
    expect(client.getState().error).toBeNull();

    await expect(client.verifyCode('ch-1', '123456')).rejects.toThrow('安全凭据存储');
    expect(client.getState().identity).toBeNull();
  });

  it('完整 M1 流程（可注入工厂示例）：requestCode -> verifyCode 自动拉概览 -> revokeDevice -> logout', async () => {
    const store = createMemoryCredentialStore();
    const now = 1_000_000;
    let devices = [
      {
        deviceId: 'dev-new',
        label: 'iPhone 16',
        platform: 'ios' as const,
        role: 'read_only' as const,
        lastSeenAt: 1000,
      },
      {
        deviceId: 'dev-old',
        label: '旧安卓机',
        platform: 'android' as const,
        role: 'read_only' as const,
        lastSeenAt: 500,
      },
    ];
    const accountCalls: { type: string; auth?: string }[] = [];

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      getNow: () => now,
      getDeviceInfo: () => ({ platform: 'ios', deviceLabel: 'iPhone 16' }),
      makeId: () => 'req-fixed-1',
      fetchImpl: async (url, init) => {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account')) {
          accountCalls.push({ type: body.type, auth });
          if (body.type === 'requestCode') {
            return jsonResponse(
              {
                ok: true,
                data: { challengeId: `ch-${body.purpose}`, expiresAt: now + 60_000, retryAfterSeconds: 60 },
              },
              200,
            );
          }
          if (body.type === 'verifyCode') {
            return jsonResponse(
              {
                ok: true,
                data: {
                  accessToken: 'at-1',
                  refreshToken: 'rt-1',
                  expiresAt: now + 60_000,
                  subject: 'sub-alice',
                  deviceId: 'dev-new',
                  maskedEmail: 'al***@example.com',
                },
              },
              200,
            );
          }
          if (body.type === 'revokeDevice') {
            expect(auth).toBe('Bearer at-1');
            expect(body.targetDeviceId).toBe('dev-old');
            devices = devices.map((d) =>
              d.deviceId === 'dev-old' ? { ...d, role: 'revoked' as unknown as 'read_only', revokedAt: now } : d,
            );
            return jsonResponse({ ok: true, data: { done: true } }, 200);
          }
          if (body.type === 'logout') {
            expect(auth).toBe('Bearer at-1');
            return jsonResponse({ ok: true, data: { done: true } }, 200);
          }
        }
        if (url.endsWith('/v3/dazi')) {
          expect(auth).toBe('Bearer at-1');
          expect(body).toEqual({ requestId: 'req-fixed-1', command: { type: 'recoveryOverview' } });
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-new', '饭团窝', devices)), 200);
        }
        return jsonResponse({}, 404);
      },
    });

    const chLogin = await client.requestCode('alice@example.com', 'login');
    expect(chLogin.challengeId).toBe('ch-login');

    await client.verifyCode(chLogin.challengeId, '888888');
    expect(store.getToken()).toBe('rt-1');
    expect(client.getState().identity).toEqual({
      subject: 'sub-alice',
      deviceId: 'dev-new',
      maskedEmail: 'al***@example.com',
    });
    expect(client.getState().overview?.nests[0].name).toBe('饭团窝');
    expect(JSON.stringify(client.getState())).not.toContain('at-1');
    expect(JSON.stringify(client.getState())).not.toContain('rt-1');

    // 不允许撤销当前设备自身
    await expect(client.revokeDevice('dev-new', 'ch-revoke', '111111')).rejects.toThrow('当前正在使用的设备');

    const chRevoke = await client.requestCode('alice@example.com', 'revoke');
    expect(chRevoke.challengeId).toBe('ch-revoke');
    await client.revokeDevice('dev-old', chRevoke.challengeId, '666666');
    expect(client.getState().overview?.devices.find((d) => d.deviceId === 'dev-old')?.role).toBe('revoked');

    await client.logout();
    expect(store.getToken()).toBeNull();
    expect(client.getState().identity).toBeNull();
    expect(client.getState().overview).toBeNull();
    expect(accountCalls.map((c) => `${c.type}:${c.auth ? 'auth' : 'anon'}`)).toEqual([
      'requestCode:anon',
      'verifyCode:anon',
      'requestCode:auth',
      'revokeDevice:auth',
      'logout:auth',
    ]);
  });

  it('防止跨服务发送刷新凭据：切换规范化 origin 时不发送测试服 refreshToken 或 accessToken', async () => {
    const testOrigin = 'http://127.0.0.1:8787';
    const otherOrigin = 'https://staging.bloom.test';
    const store = createMemoryCredentialStore({
      [testOrigin]: 'rt-local-test-only',
    });

    let activeUrl = testOrigin;
    const sentRequests: { url: string; refreshToken?: string; auth?: string }[] = [];

    const client = createAccountClient({
      resolveConfig: () => resolveAccountConfig(activeUrl),
      credentialStore: store,
      makeId: () => 'req-origin',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        sentRequests.push({ url, refreshToken: body.refreshToken, auth });
        if (url === `${testOrigin}/v3/account` && body.type === 'refresh') {
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-local-only',
                refreshToken: 'rt-local-rotated',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-local',
                deviceId: 'dev-local',
                maskedEmail: 'l***@test.com',
              },
            },
            200,
          );
        }
        if (url === `${testOrigin}/v3/dazi`) {
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-local', '测试服小窝')), 200);
        }
        throw new Error(`unexpected request to ${url}`);
      },
    });

    // 1. 先切到另一个 origin 启动 restore：绝不能把测试服 refreshToken 发给 otherOrigin
    activeUrl = otherOrigin;
    await expect(client.restore()).resolves.toBeUndefined();
    expect(sentRequests).toHaveLength(0);
    expect(client.getState().identity).toBeNull();
    expect(store.getToken(testOrigin)).toBe('rt-local-test-only');

    // 2. 切回测试服 origin 并恢复登录
    activeUrl = testOrigin;
    await client.restore();
    expect(client.getState().identity?.subject).toBe('sub-local');
    expect(client.getState().overview?.nests[0].name).toBe('测试服小窝');
    expect(store.getToken(testOrigin)).toBe('rt-local-rotated');

    // 3. 已登录测试服期间如果配置切到了另一个 origin：立即失效内存会话，绝不把测试服 token 发给 otherOrigin
    activeUrl = otherOrigin;
    await expect(client.refreshOverview()).rejects.toThrow('请先登录');
    expect(sentRequests.some((r) => r.url.startsWith(otherOrigin))).toBe(false);
    expect(client.getState().identity).toBeNull();
    expect(client.getState().overview).toBeNull();
  });

  it('refresh 轮换严格互斥：并发 401/过期请求仅触发一次 refresh，不重放已轮换旧令牌', async () => {
    const store = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-0' });
    const now = 1_000;
    let refreshCount = 0;
    let validRefreshToken = 'rt-0';
    let validAccessToken = 'at-expired';
    const refreshDeferred = deferred<Response>();
    const secondRefreshStarted = deferred<void>();

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      getNow: () => now,
      makeId: () => 'req-1',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          refreshCount += 1;
          if (body.refreshToken !== validRefreshToken) {
            return jsonResponse({ ok: false, code: 'TOKEN_REUSED', error: '刷新凭据已失效' }, 401);
          }
          if (refreshCount === 1) {
            validRefreshToken = 'rt-1';
            validAccessToken = 'at-1';
            return jsonResponse(
              {
                ok: true,
                data: {
                  accessToken: 'at-1',
                  refreshToken: 'rt-1',
                  expiresAt: now + 60_000,
                  subject: 'sub-1',
                  deviceId: 'dev-1',
                  maskedEmail: 'a***@test.com',
                },
              },
              200,
            );
          }
          secondRefreshStarted.resolve();
          return refreshDeferred.promise;
        }
        if (url.endsWith('/v3/account') && body.type === 'requestCode' && body.purpose === 'revoke') {
          if (auth !== `Bearer ${validAccessToken}`) {
            return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: '过期' }, 401);
          }
          return jsonResponse(
            { ok: true, data: { challengeId: 'ch-r', expiresAt: now + 10_000, retryAfterSeconds: 60 } },
            200,
          );
        }
        if (url.endsWith('/v3/dazi')) {
          if (auth !== `Bearer ${validAccessToken}`) {
            return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: '过期' }, 401);
          }
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-1', '测试窝')), 200);
        }
        return jsonResponse({}, 404);
      },
    });

    // 并发调用两次 restore：幂等复用同一次 refresh 轮换
    await Promise.all([client.restore(), client.restore()]);
    expect(refreshCount).toBe(1);
    expect(store.getToken()).toBe('rt-1');

    // 模拟服务端提前让 at-1 失效，同时发出 3 个并发需鉴权请求 -> 必须合并到同一次 refresh 轮换！
    validAccessToken = 'at-2';
    const pOverview = client.refreshOverview();
    const pRevokeCode = client.requestCode('a@test.com', 'revoke');
    const pOverview2 = client.refreshOverview();

    await secondRefreshStarted.promise;
    validRefreshToken = 'rt-2';
    refreshDeferred.resolve(
      jsonResponse(
        {
          ok: true,
          data: {
            accessToken: 'at-2',
            refreshToken: 'rt-2',
            expiresAt: now + 120_000,
            subject: 'sub-1',
            deviceId: 'dev-1',
            maskedEmail: 'a***@test.com',
          },
        },
        200,
      ),
    );

    const [, challenge] = await Promise.all([pOverview, pRevokeCode, pOverview2]);
    expect(challenge.challengeId).toBe('ch-r');
    expect(refreshCount).toBe(2);
    expect(store.getToken()).toBe('rt-2');
  });

  it('恢复或刷新时会话被服务端撤销（401 / deviceRole=revoked），必须清除已缓存概览、身份及本地凭据', async () => {
    const store = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-0' });
    let revoked = false;

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      makeId: () => 'req-rev',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          if (revoked) {
            return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: '会话已撤销' }, 401);
          }
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-1',
                refreshToken: 'rt-1',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-1',
                deviceId: 'dev-1',
                maskedEmail: 'a***@test.com',
              },
            },
            200,
          );
        }
        if (url.endsWith('/v3/dazi')) {
          if (revoked) {
            return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: '会话已撤销' }, 401);
          }
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-1', '已缓存小窝')), 200);
        }
        return jsonResponse({}, 404);
      },
    });

    await client.restore();
    expect(client.getState().identity?.subject).toBe('sub-1');
    expect(client.getState().overview?.nests[0].name).toBe('已缓存小窝');

    // 刷新时服务端返回 401 撤销 -> 必须同时清除 identity、overview 和安全存储
    revoked = true;
    await expect(client.refreshOverview()).rejects.toThrow();
    expect(client.getState().identity).toBeNull();
    expect(client.getState().overview).toBeNull();
    expect(store.getToken()).toBeNull();

    // 恢复时若 refresh 成功但 overview 返回 deviceRole='revoked' -> 同样清除概览与凭据
    const store2 = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-2' });
    const client2 = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store2,
      makeId: () => 'req-rev-2',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-2',
                refreshToken: 'rt-2-new',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-2',
                deviceId: 'dev-2',
                maskedEmail: 'b***@test.com',
              },
            },
            200,
          );
        }
        if (url.endsWith('/v3/dazi')) {
          return jsonResponse(
            makeOverviewEnvelope({ ...makeOverview('dev-2', '禁见小窝'), deviceRole: 'revoked' }),
            200,
          );
        }
        return jsonResponse({}, 404);
      },
    });

    await client2.restore();
    expect(client2.getState().identity).toBeNull();
    expect(client2.getState().overview).toBeNull();
    expect(store2.getToken()).toBeNull();
  });

  it('并发切号、登出与迟到回包隔离：旧账号或已登出回包绝不污染当前状态或重新写入安全存储', async () => {
    const store = createMemoryCredentialStore();
    const slowOverviewA = deferred<Response>();
    const overviewAStarted = deferred<void>();

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      getDeviceInfo: () => ({ platform: 'android', deviceLabel: 'Pixel' }),
      makeId: () => 'req-1',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        if (url.endsWith('/v3/account') && body.type === 'verifyCode') {
          if (body.challengeId === 'ch-A') {
            return jsonResponse(
              {
                ok: true,
                data: {
                  accessToken: 'at-A',
                  refreshToken: 'rt-A',
                  expiresAt: 9_999_999_999_999,
                  subject: 'sub-A',
                  deviceId: 'dev-A',
                  maskedEmail: 'a***@test.com',
                },
              },
              200,
            );
          }
          if (body.challengeId === 'ch-B') {
            return jsonResponse(
              {
                ok: true,
                data: {
                  accessToken: 'at-B',
                  refreshToken: 'rt-B',
                  expiresAt: 9_999_999_999_999,
                  subject: 'sub-B',
                  deviceId: 'dev-B',
                  maskedEmail: 'b***@test.com',
                },
              },
              200,
            );
          }
        }
        if (url.endsWith('/v3/account') && body.type === 'logout') {
          return jsonResponse({ ok: true, data: { done: true } }, 200);
        }
        if (url.endsWith('/v3/dazi')) {
          if (auth === 'Bearer at-A') {
            overviewAStarted.resolve();
            // 故意忽略 AbortSignal 以模拟极端迟到回包
            return slowOverviewA.promise;
          }
          if (auth === 'Bearer at-B') {
            return jsonResponse(makeOverviewEnvelope(makeOverview('dev-B', '乙的小窝')), 200);
          }
        }
        return jsonResponse({}, 404);
      },
    });

    // 先登录 A（等其概览请求真正发出后再切号）
    const loginAPromise = client.verifyCode('ch-A', '111111');
    await overviewAStarted.promise;
    expect(client.getState().identity?.subject).toBe('sub-A');

    // 在 A 的概览尚未返回时，切换到 B
    await client.verifyCode('ch-B', '222222');
    expect(client.getState().identity?.subject).toBe('sub-B');
    expect(client.getState().overview?.nests[0].name).toBe('乙的小窝');
    expect(store.getToken()).toBe('rt-B');

    // 此时 A 的迟到概览回包到达：绝不能覆盖 B 的概览
    slowOverviewA.resolve(jsonResponse(makeOverviewEnvelope(makeOverview('dev-A', '甲的小窝')), 200));
    await expect(loginAPromise).rejects.toThrow();
    expect(client.getState().identity?.subject).toBe('sub-B');
    expect(client.getState().overview?.nests[0].name).toBe('乙的小窝');

    // 场景二：verifyCode 正在等待服务端回包期间用户点击 logout -> 迟到回包不得写入 SecureStore
    const slowVerify = deferred<Response>();
    const slowVerifyStarted = deferred<void>();
    const storeLate = createMemoryCredentialStore();
    const client2 = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: storeLate,
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account') && body.type === 'verifyCode') {
          slowVerifyStarted.resolve();
          return slowVerify.promise;
        }
        return jsonResponse({}, 404);
      },
    });
    const pendingVerify = client2.verifyCode('ch-late', '333333');
    await slowVerifyStarted.promise;
    await client2.logout();
    slowVerify.resolve(
      jsonResponse(
        {
          ok: true,
          data: {
            accessToken: 'at-late',
            refreshToken: 'rt-late',
            expiresAt: 9_999_999_999_999,
            subject: 'sub-late',
            deviceId: 'dev-late',
            maskedEmail: 'l***@test.com',
          },
        },
        200,
      ),
    );
    await expect(pendingVerify).rejects.toThrow('取消');
    expect(client2.getState().identity).toBeNull();
    expect(storeLate.getToken()).toBeNull();
  });

  it('离线启动保留刷新凭据并静默降级，回前台自动重验并在远端撤销时清理本机会话', async () => {
    const store = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-saved' });
    let online = false;
    let revokedRemotely = false;
    let appStateListener: ((next: string) => void) | null = null;

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      subscribeAppState: (listener) => {
        appStateListener = listener;
        return () => {
          appStateListener = null;
        };
      },
      makeId: () => 'req-fg',
      fetchImpl: async (url, init) => {
        if (!online) {
          throw new TypeError('Network request failed');
        }
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          if (revokedRemotely) {
            return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: '已在其他设备找回并撤销' }, 401);
          }
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-fg',
                refreshToken: 'rt-fg',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-fg',
                deviceId: 'dev-fg',
                maskedEmail: 'f***@test.com',
              },
            },
            200,
          );
        }
        if (url.endsWith('/v3/dazi')) {
          if (revokedRemotely) {
            return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: '已撤销' }, 401);
          }
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-fg', '回前台小窝')), 200);
        }
        return jsonResponse({}, 404);
      },
    });

    // 1. 离线启动 restore 不抛异常，且保留安全存储中的 rt-saved
    await expect(client.restore()).resolves.toBeUndefined();
    expect(client.getState().identity).toBeNull();
    expect(client.getState().restoring).toBe(false);
    expect(client.getState().error).toContain('网络');
    expect(store.getToken()).toBe('rt-saved');

    // 2. 网络恢复并从后台回到前台 -> 自动重试恢复成功
    online = true;
    appStateListener?.('background');
    appStateListener?.('active');
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getState().identity?.subject).toBe('sub-fg');
    expect(client.getState().overview?.nests[0].name).toBe('回前台小窝');
    expect(store.getToken()).toBe('rt-fg');

    // 3. 另一台设备执行了 recover/revokeDevice，当前手机再次回前台 -> 自动重验并清除本地凭证与状态
    revokedRemotely = true;
    appStateListener?.('background');
    appStateListener?.('active');
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getState().identity).toBeNull();
    expect(client.getState().overview).toBeNull();
    expect(store.getToken()).toBeNull();
  });

  it('refresh 成功后若安全存储写入失败，立即清理残留旧凭据防止下次重放触发家族撤销', async () => {
    const store = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-old' });
    store.writeSpy.mockRejectedValueOnce(new Error('Keychain write failed'));

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-new',
                refreshToken: 'rt-new',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-1',
                deviceId: 'dev-1',
                maskedEmail: 'a***@test.com',
              },
            },
            200,
          );
        }
        return jsonResponse({}, 404);
      },
    });

    await client.restore();
    expect(store.clearSpy).toHaveBeenCalled();
    expect(store.getToken()).toBeNull();
    expect(client.getState().identity).toBeNull();
    expect(client.getState().error).toBeTruthy();
  });

  it('clearRefreshToken 失败时 logout 不得吞错或误报成功，且仍尝试服务端注销', async () => {
    const store = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-logout-fail' });
    store.clearSpy.mockRejectedValueOnce(new Error('清除本机安全凭据失败，请稍后重试'));
    let serverLogoutCalled = false;

    const client = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store,
      makeId: () => 'req-lf',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-lf',
                refreshToken: 'rt-lf-1',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-lf',
                deviceId: 'dev-lf',
                maskedEmail: 'lf@test.com',
              },
            },
            200,
          );
        }
        if (url.endsWith('/v3/account') && body.type === 'logout') {
          serverLogoutCalled = true;
          return jsonResponse({ ok: true, data: { done: true } }, 200);
        }
        if (url.endsWith('/v3/dazi')) {
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-lf', '测试窝')), 200);
        }
        return jsonResponse({}, 404);
      },
    });

    await client.restore();
    expect(client.getState().identity?.subject).toBe('sub-lf');

    await expect(client.logout()).rejects.toThrow('清除本机安全凭据失败');
    expect(serverLogoutCalled).toBe(true);
    expect(client.getState().identity).toBeNull();
    expect(client.getState().overview).toBeNull();
    expect(client.getState().error).toContain('清除本机安全凭据失败');
  });

  it('旧代 refresh 迟到 401 清理与迟到写盘均按同源串行与代次隔离，绝不删改新账号 token', async () => {
    // 场景 1：旧账号 A 的 refreshOverview 触发 refresh，卡在服务端等待回包；此时用户切号登录 B。
    // 随后 A 的 refresh 返回 401：绝不能删除 B 的 rt-B1 或污染 B 的状态。
    const store1 = createMemoryCredentialStore({ 'http://127.0.0.1:8787': 'rt-A0' });
    const oldRefresh401Deferred = deferred<Response>();
    const oldRefreshStarted = deferred<void>();
    let refreshAttempt = 0;
    let rejectOverviewA = false;

    const client1 = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store1,
      makeId: () => 'req-race-1',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        if (url.endsWith('/v3/account') && body.type === 'refresh') {
          refreshAttempt += 1;
          if (refreshAttempt === 1) {
            return jsonResponse(
              {
                ok: true,
                data: {
                  accessToken: 'at-A1',
                  refreshToken: 'rt-A1',
                  expiresAt: 9_999_999_999_999,
                  subject: 'sub-A',
                  deviceId: 'dev-A',
                  maskedEmail: 'a***@test.com',
                },
              },
              200,
            );
          }
          oldRefreshStarted.resolve();
          return oldRefresh401Deferred.promise;
        }
        if (url.endsWith('/v3/account') && body.type === 'verifyCode') {
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-B1',
                refreshToken: 'rt-B1',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-B',
                deviceId: 'dev-B',
                maskedEmail: 'b***@test.com',
              },
            },
            200,
          );
        }
        if (url.endsWith('/v3/dazi')) {
          if (auth === 'Bearer at-A1') {
            if (rejectOverviewA) {
              return jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: 'A 已过期' }, 401);
            }
            return jsonResponse(makeOverviewEnvelope(makeOverview('dev-A', 'A 小窝')), 200);
          }
          if (auth === 'Bearer at-B1') {
            return jsonResponse(makeOverviewEnvelope(makeOverview('dev-B', 'B 小窝')), 200);
          }
        }
        return jsonResponse({}, 404);
      },
    });

    await client1.restore();
    expect(client1.getState().identity?.subject).toBe('sub-A');

    // A 发起 refreshOverview 遇到 401 -> 触发第二轮 refresh 并卡住
    rejectOverviewA = true;
    const overviewAPromise = client1.refreshOverview();
    await oldRefreshStarted.promise;

    // 切号登录 B
    await client1.verifyCode('ch-B', '222222');
    expect(client1.getState().identity?.subject).toBe('sub-B');
    expect(store1.getToken()).toBe('rt-B1');
    const clearsAfterSwitch = store1.clearSpy.mock.calls.length;

    // 此时 A 的旧 refresh 迟到返回 401：绝不能调用 clearRefreshToken 删除 B 的 rt-B1，也不能改动 B 的状态
    oldRefresh401Deferred.resolve(jsonResponse({ ok: false, code: 'SESSION_EXPIRED', error: 'A 已撤销' }, 401));
    await expect(overviewAPromise).rejects.toThrow();
    expect(store1.clearSpy.mock.calls.length).toBe(clearsAfterSwitch);
    expect(store1.getToken()).toBe('rt-B1');
    expect(client1.getState().identity?.subject).toBe('sub-B');
    expect(client1.getState().overview?.nests[0].name).toBe('B 小窝');

    // 场景 2：旧代 verifyCode 已经进入慢速写盘时用户切号登录 B -> 串行队列确保最终落盘为 rt-B2，绝不被 rt-A-late 覆盖或清除
    const store2 = createMemoryCredentialStore();
    const writeAStarted = deferred<void>();
    const writeAGate = deferred<void>();
    const writeOrder: string[] = [];
    const baseWrite = store2.writeSpy.getMockImplementation()!;
    store2.writeSpy.mockImplementation(async (origin: string, rt: string) => {
      if (rt === 'rt-A-late') {
        writeAStarted.resolve();
        await writeAGate.promise;
      }
      writeOrder.push(rt);
      return baseWrite(origin, rt);
    });

    const client2 = createAccountClient({
      resolveConfig: () => TEST_CONFIG,
      credentialStore: store2,
      makeId: () => 'req-race-2',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
        if (url.endsWith('/v3/account') && body.type === 'verifyCode') {
          if (body.challengeId === 'ch-A-late') {
            return jsonResponse(
              {
                ok: true,
                data: {
                  accessToken: 'at-A-late',
                  refreshToken: 'rt-A-late',
                  expiresAt: 9_999_999_999_999,
                  subject: 'sub-A',
                  deviceId: 'dev-A',
                  maskedEmail: 'a***@test.com',
                },
              },
              200,
            );
          }
          return jsonResponse(
            {
              ok: true,
              data: {
                accessToken: 'at-B2',
                refreshToken: 'rt-B2',
                expiresAt: 9_999_999_999_999,
                subject: 'sub-B',
                deviceId: 'dev-B',
                maskedEmail: 'b***@test.com',
              },
            },
            200,
          );
        }
        if (url.endsWith('/v3/dazi') && auth === 'Bearer at-B2') {
          return jsonResponse(makeOverviewEnvelope(makeOverview('dev-B', 'B2 小窝')), 200);
        }
        return jsonResponse({}, 404);
      },
    });

    const loginAP = client2.verifyCode('ch-A-late', '111111');
    await writeAStarted.promise;

    // A 卡在写盘时，B 开始登录（其写盘排队等待 A 的写盘完成）
    const loginBP = client2.verifyCode('ch-B2', '222222');
    writeAGate.resolve();

    await Promise.all([expect(loginAP).rejects.toThrow('取消'), loginBP]);
    expect(writeOrder).toEqual(['rt-A-late', 'rt-B2']);
    expect(store2.getToken()).toBe('rt-B2');
    expect(store2.clearSpy).not.toHaveBeenCalled();
    expect(client2.getState().identity?.subject).toBe('sub-B');
    expect(client2.getState().overview?.nests[0].name).toBe('B2 小窝');
  });
});
