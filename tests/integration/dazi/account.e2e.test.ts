/**
 * 搭子正式账号与 M1 只读找回端到端集成测试：
 * 真实 createAccountClient + 真实 accountTransport + 真实 startAccountServer + 真实 AccountService
 * + 回环 HTTP + 临时磁盘 SQLite（仅对平台原生安全存储与设备信息使用可注入内存替身）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { RecoveryOverviewData } from '@/domain/dazi/recoveryContract';
import type { AccountDeviceInfo } from '@/platform/accountDevice';
import {
  createAccountSecureStore,
  type AccountCredentialStore,
  type SecureStoreModuleLike,
} from '@/platform/accountSecureStore';
import { createAccountClient } from '@/services/dazi/accountClient';
import type { AccountClient, AccountConfig } from '@/services/dazi/accountTypes';
import type { FetchLike } from '@/services/dazi/transport';
import { startAccountServer, type RunningAccountServer } from '../../../server/dazi/accountHttp';
import { seedSyntheticJiaYiFixture, type SyntheticFixtureResult } from '../../../server/dazi/accountOverviewFixtures';
import { CODE_COOLDOWN_MS, EMAIL_RATE_WINDOW_MS } from '../../../server/dazi/accountIdentity';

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

type CapturedHttpExchange = {
  pathname: string;
  requestText: string;
  status: number;
  responseText: string;
};

function bjMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+08:00`);
}

function createMemoryCredentialStore(): AccountCredentialStore & {
  rawEntries: () => [string, string][];
  readTokenForOrigin: (origin: string) => Promise<string | null>;
  seedTokenForOrigin: (origin: string, refreshToken: string) => Promise<void>;
} {
  const nativeKv = new Map<string, string>();
  const nativeModule: SecureStoreModuleLike = {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    isAvailableAsync: async () => true,
    getItemAsync: async (key) => nativeKv.get(key) ?? null,
    setItemAsync: async (key, value) => {
      nativeKv.set(key, value);
    },
    deleteItemAsync: async (key) => {
      nativeKv.delete(key);
    },
  };
  const store = createAccountSecureStore(() => nativeModule);
  return {
    ...store,
    rawEntries: () => [...nativeKv.entries()],
    readTokenForOrigin: (origin: string) => store.readRefreshToken(origin),
    seedTokenForOrigin: (origin: string, refreshToken: string) => store.writeRefreshToken(origin, refreshToken),
  };
}

function createLoopbackFetch(opts: { isOnline: () => boolean; exchanges: CapturedHttpExchange[] }): FetchLike {
  return async (input, init) => {
    if (!opts.isOnline()) {
      throw new TypeError('Network request failed');
    }
    if (init?.signal?.aborted) {
      throw new Error('Aborted');
    }

    const urlStr = typeof input === 'string' ? input : input.toString();
    const parsedUrl = new URL(urlStr);
    const requestText = typeof init?.body === 'string' ? init.body : '';
    const headers: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((value, key) => {
          headers[key] = value;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [key, value] of init.headers) {
          headers[key] = value;
        }
      } else {
        Object.assign(headers, init.headers as Record<string, string>);
      }
    }

    const resData = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: parsedUrl.hostname,
          port: parsedUrl.port,
          path: parsedUrl.pathname + parsedUrl.search,
          method: init?.method ?? 'POST',
          headers,
          agent: false,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 500,
              text: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );

      const onAbort = () => {
        req.destroy(new Error('Aborted'));
      };
      init?.signal?.addEventListener('abort', onAbort, { once: true });

      req.on('error', (err) => {
        init?.signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
      req.on('close', () => {
        init?.signal?.removeEventListener('abort', onAbort);
      });

      if (requestText) {
        req.write(requestText);
      }
      req.end();
    });

    opts.exchanges.push({
      pathname: parsedUrl.pathname,
      requestText,
      status: resData.status,
      responseText: resData.text,
    });

    return {
      ok: resData.status >= 200 && resData.status < 300,
      status: resData.status,
      json: async () => JSON.parse(resData.text) as unknown,
      text: async () => resData.text,
    } as Response;
  };
}

type ClientHarness = {
  client: AccountClient;
  credentialStore: ReturnType<typeof createMemoryCredentialStore>;
  exchanges: CapturedHttpExchange[];
  setOnline: (online: boolean) => void;
  setBaseUrl: (nextUrl: string) => void;
};

function createClientHarness(params: {
  getBaseUrl: () => string;
  getNow: () => number;
  deviceInfo: AccountDeviceInfo;
  credentialStore?: ReturnType<typeof createMemoryCredentialStore>;
}): ClientHarness {
  const credentialStore = params.credentialStore ?? createMemoryCredentialStore();
  const exchanges: CapturedHttpExchange[] = [];
  let online = true;
  let currentBaseUrl = params.getBaseUrl();
  let reqSeq = 0;

  const resolveConfig = (): AccountConfig => ({
    configured: true,
    baseUrl: currentBaseUrl,
    accountEndpoint: `${currentBaseUrl}/v3/account`,
    daziEndpoint: `${currentBaseUrl}/v3/dazi`,
  });

  const client = createAccountClient({
    resolveConfig,
    credentialStore,
    fetchImpl: createLoopbackFetch({ isOnline: () => online, exchanges }),
    getNow: params.getNow,
    getDeviceInfo: () => params.deviceInfo,
    subscribeAppState: () => () => {},
    makeId: () => `e2e_req_${++reqSeq}`,
  });

  return {
    client,
    credentialStore,
    exchanges,
    setOnline: (next) => {
      online = next;
    },
    setBaseUrl: (nextUrl) => {
      currentBaseUrl = nextUrl;
    },
  };
}

function snapshotNestDatabaseState(srv: RunningAccountServer): string {
  const tables = [
    'nests',
    'nest_members',
    'nest_rows',
    'nest_participants',
    'nest_footprints',
    'nest_messages',
    'nest_invites',
    'nest_idempotency',
    'nest_preferences',
  ];
  const dump: Record<string, unknown[]> = {};
  for (const table of tables) {
    dump[table] = srv.db.prepare(`SELECT * FROM ${table}`).all();
  }
  return JSON.stringify(dump);
}

describe('搭子 M1 正式账号与只读找回端到端集成测试（createAccountClient + startAccountServer + 磁盘 SQLite）', () => {
  const TEST_SECRET = 'bloom-e2e-m1-secret-0123456789abcdef';
  let tempDir: string;
  let dbPath: string;
  let now: number;
  let capturedCodes: Map<string, string>;
  let server: RunningAccountServer;
  let fixture: SyntheticFixtureResult;

  const readCapturedCode = (email: string): string => {
    const code = capturedCodes.get(email.trim().toLowerCase());
    if (!code) {
      throw new Error(`未捕获到邮箱 ${email} 的验证码`);
    }
    return code;
  };

  const deliverCode = async (email: string, code: string) => {
    capturedCodes.set(email.trim().toLowerCase(), code);
  };

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'bloom-account-e2e-'));
    dbPath = join(tempDir, 'dazi-m1.sqlite');
    now = bjMs('2026-12-15T10:00:00.000');
    capturedCodes = new Map<string, string>();

    server = await startAccountServer({
      dbPath,
      host: '127.0.0.1',
      port: 0,
      clock: () => now,
      secret: TEST_SECRET,
      deliverCode,
    });

    fixture = await seedSyntheticJiaYiFixture({
      db: server.db,
      accountService: server.accountService,
      readCapturedCode,
      clock: () => now,
      aliceEmail: 'alice-e2e@bloom.test',
      bobEmail: 'bob-e2e@bloom.test',
      aliceTier: 'pro',
      keepOldSessions: true,
    });
  });

  afterEach(async () => {
    await server.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('登录找回原窝、陌生账号隔离、重复只读不改库、磁盘重启恢复、设备撤销与 recover 淘汰旧客户端', async () => {
    // 1. 陌生账号：登录不自动注册，独立注册后完全隔离，看不到甲/乙任何记录
    const strangerHarness = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'android', deviceLabel: '陌生人 Pixel' },
    });

    const strangerLoginChallenge = await strangerHarness.client.requestCode('stranger@bloom.test', 'login');
    expect(strangerLoginChallenge.challengeId).toBeTruthy();
    expect(capturedCodes.has('stranger@bloom.test')).toBe(false);
    await expect(strangerHarness.client.verifyCode(strangerLoginChallenge.challengeId, '123456')).rejects.toThrow();
    expect(strangerHarness.client.getState().identity).toBeNull();
    expect(strangerHarness.credentialStore.rawEntries()).toEqual([]);

    const strangerRegChallenge = await strangerHarness.client.requestCode('stranger@bloom.test', 'register');
    await strangerHarness.client.verifyCode(strangerRegChallenge.challengeId, readCapturedCode('stranger@bloom.test'));
    const strangerState = strangerHarness.client.getState();
    expect(strangerState.identity).not.toBeNull();
    expect(strangerState.identity?.subject).not.toBe(fixture.aliceAccount.subject);
    expect(strangerState.identity?.subject).not.toBe(fixture.bobAccount.subject);
    expect(strangerState.overview?.nests).toEqual([]);
    expect(strangerState.overview?.grants).toEqual([]);

    // 2. 甲的新机 B 通过真实客户端登录原账号，自动只读找回「饭团」和「豆包」全部原窝与权限投影
    const clientBHarness = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'ios', deviceLabel: '甲的新机 B' },
    });

    const loginBChallenge = await clientBHarness.client.requestCode(fixture.aliceEmail, 'login');
    await clientBHarness.client.verifyCode(loginBChallenge.challengeId, readCapturedCode(fixture.aliceEmail));

    const stateB = clientBHarness.client.getState();
    expect(stateB.error).toBeNull();
    expect(stateB.identity?.subject).toBe(fixture.aliceAccount.subject);
    expect(stateB.identity?.maskedEmail).toBe(fixture.aliceOldSession?.maskedEmail);
    expect(stateB.overview).not.toBeNull();

    const overviewB = stateB.overview as RecoveryOverviewData;
    expect(overviewB.deviceRole).toBe('read_only');
    expect(overviewB.syncOwnerDevice).toBeNull();
    expect(overviewB.currentDeviceId).toBe(stateB.identity?.deviceId);
    expect(overviewB.nests.map((n) => n.id).sort()).toEqual([fixture.doubaoNestId, fixture.fantuanNestId].sort());
    expect(overviewB.grants).toHaveLength(3);

    const fantuanB = overviewB.nests.find((n) => n.id === fixture.fantuanNestId)!;
    expect(fantuanB.footprints).toBe(1);
    expect(fantuanB.messages.length).toBeGreaterThanOrEqual(1);
    expect(fantuanB.members.map((m) => m.alias).sort()).toEqual(['小满', '小雨']);

    const doubaoB = overviewB.nests.find((n) => n.id === fixture.doubaoNestId)!;
    const bobPrivateRow = doubaoB.rows.find(
      (row) => row.id !== fixture.doubaoWaterRowId && row.id !== fixture.doubaoSleepRowId,
    )!;
    expect(bobPrivateRow.participants[0]?.visibility).toBe('private');
    expect('name' in (bobPrivateRow.participants[0] ?? {})).toBe(false);
    expect('kind' in (bobPrivateRow.participants[0] ?? {})).toBe(false);

    // 客户端安全存储仅存按 origin 隔离的 refreshToken，不存 accessToken 或邮箱明文
    const storedRtBeforeRestart = await clientBHarness.credentialStore.readTokenForOrigin(server.url);
    expect(storedRtBeforeRestart).toBeTruthy();
    expect(storedRtBeforeRestart?.startsWith('ba_rt_')).toBe(true);
    const rawStoreDump = JSON.stringify(clientBHarness.credentialStore.rawEntries());
    expect(rawStoreDump.includes('ba_at_')).toBe(false);
    expect(rawStoreDump.includes(fixture.aliceEmail)).toBe(false);

    // 3. 重复读取 overview 不改变数据库任何业务表行
    const dbSnapshotBeforeReads = snapshotNestDatabaseState(server);
    await clientBHarness.client.refreshOverview();
    await clientBHarness.client.refreshOverview();
    const dbSnapshotAfterReads = snapshotNestDatabaseState(server);
    expect(dbSnapshotAfterReads).toBe(dbSnapshotBeforeReads);

    // 确保网络交换记录里确实走过 /v3/account 与 /v3/dazi，且不泄露敏感/禁止自报字段
    const accountExchanges = clientBHarness.exchanges.filter((e) => e.pathname === '/v3/account' && e.status === 200);
    const daziExchanges = clientBHarness.exchanges.filter((e) => e.pathname === '/v3/dazi' && e.status === 200);
    expect(accountExchanges.length).toBeGreaterThanOrEqual(2);
    expect(daziExchanges.length).toBeGreaterThanOrEqual(3);
    for (const ex of daziExchanges) {
      expect(ex.requestText.includes('accountId')).toBe(false);
      expect(ex.requestText.includes('projectId')).toBe(false);
      expect(ex.requestText.includes(storedRtBeforeRestart!)).toBe(false);
    }

    // 4. 关闭并重启服务端（同一磁盘 SQLite 与同 origin 端口），模拟客户端冷启动 restore()（含先离线再恢复联网）
    const boundPort = server.port;
    await server.close();
    server = await startAccountServer({
      dbPath,
      host: '127.0.0.1',
      port: boundPort,
      clock: () => now,
      secret: TEST_SECRET,
      deliverCode,
    });

    const restartedStore = createMemoryCredentialStore();
    await restartedStore.seedTokenForOrigin(server.url, storedRtBeforeRestart!);
    const restartedBHarness = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'ios', deviceLabel: '甲的新机 B' },
      // 保留本机安全存储中的 refreshToken，新建空内存客户端实例模拟杀进程重启
      credentialStore: restartedStore,
    });

    // 离线时 restore 保留安全存储凭据，联网后再次 restore 成功轮换并拉取只读概览
    restartedBHarness.setOnline(false);
    await restartedBHarness.client.restore();
    expect(restartedBHarness.client.getState().identity).toBeNull();
    expect(await restartedBHarness.credentialStore.readTokenForOrigin(server.url)).toBe(storedRtBeforeRestart);

    restartedBHarness.setOnline(true);
    await Promise.all([restartedBHarness.client.restore(), restartedBHarness.client.restore()]);
    const restoredBState = restartedBHarness.client.getState();
    expect(restoredBState.restoring).toBe(false);
    expect(restoredBState.error).toBeNull();
    expect(restoredBState.identity?.subject).toBe(fixture.aliceAccount.subject);
    expect(restoredBState.identity?.deviceId).toBe(stateB.identity?.deviceId);
    expect(restoredBState.overview?.nests.map((n) => n.id).sort()).toEqual(
      [fixture.doubaoNestId, fixture.fantuanNestId].sort(),
    );
    // restore 会执行 refresh 轮换：安全存储中的 refreshToken 已更新为新令牌
    const rotatedRtAfterRestart = await restartedBHarness.credentialStore.readTokenForOrigin(server.url);
    expect(rotatedRtAfterRestart).toBeTruthy();
    expect(rotatedRtAfterRestart).not.toBe(storedRtBeforeRestart);

    // 5. 甲的旧机客户端（持有旧会话 A）：被新机 B 通过 purpose:'revoke' 撤销后，刷新时自动清空本机状态
    const oldAStore = createMemoryCredentialStore();
    await oldAStore.seedTokenForOrigin(server.url, fixture.aliceOldSession!.refreshToken);
    const clientOldAHarness = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'ios', deviceLabel: '甲的旧手机 A' },
      credentialStore: oldAStore,
    });
    await clientOldAHarness.client.restore();
    expect(clientOldAHarness.client.getState().identity?.subject).toBe(fixture.aliceAccount.subject);
    const oldADeviceId = clientOldAHarness.client.getState().identity!.deviceId;

    now += CODE_COOLDOWN_MS + 1000;
    const revokeChal = await restartedBHarness.client.requestCode(fixture.aliceEmail, 'revoke');
    await restartedBHarness.client.revokeDevice(
      oldADeviceId,
      revokeChal.challengeId,
      readCapturedCode(fixture.aliceEmail),
    );

    const devicesAfterRevoke = restartedBHarness.client.getState().overview?.devices ?? [];
    const revokedOldEntry = devicesAfterRevoke.find((d) => d.deviceId === oldADeviceId);
    expect(revokedOldEntry?.role).toBe('revoked');
    expect(typeof revokedOldEntry?.revokedAt).toBe('number');
    // 撤销设备不改窝
    expect(restartedBHarness.client.getState().overview?.nests).toHaveLength(2);
    expect(snapshotNestDatabaseState(server)).toBe(dbSnapshotBeforeReads);

    // 旧机 A 刷新概览：服务端返回 401 且 refresh 也返回 401 -> 客户端立即清空身份、概览与安全凭据
    await expect(clientOldAHarness.client.refreshOverview()).rejects.toThrow();
    expect(clientOldAHarness.client.getState().identity).toBeNull();
    expect(clientOldAHarness.client.getState().overview).toBeNull();
    expect(await clientOldAHarness.credentialStore.readTokenForOrigin(server.url)).toBeNull();

    // 6. 新机 C 通过 recover 找回账号：撤销所有旧会话（包括重启后的新机 B）
    now += EMAIL_RATE_WINDOW_MS + 1000;
    const clientCHarness = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'android', deviceLabel: '甲的新机 C' },
    });

    const recoverChal = await clientCHarness.client.requestCode(fixture.aliceEmail, 'recover');
    await clientCHarness.client.verifyCode(recoverChal.challengeId, readCapturedCode(fixture.aliceEmail));

    const stateC = clientCHarness.client.getState();
    expect(stateC.identity?.subject).toBe(fixture.aliceAccount.subject);
    expect(stateC.overview?.nests).toHaveLength(2);
    expect(
      stateC.overview?.devices.find((d) => d.deviceId === restartedBHarness.client.getState().identity?.deviceId)?.role,
    ).toBe('revoked');
    expect(stateC.overview?.devices.find((d) => d.deviceId === stateC.identity?.deviceId)?.role).toBe('read_only');

    // 旧客户端 B 在 recover 后刷新，立刻感知失效并清空状态与凭据
    await expect(restartedBHarness.client.refreshOverview()).rejects.toThrow();
    expect(restartedBHarness.client.getState().identity).toBeNull();
    expect(restartedBHarness.client.getState().overview).toBeNull();
    expect(await restartedBHarness.credentialStore.readTokenForOrigin(server.url)).toBeNull();

    // 离线期间已因 recover 失效的旧机凭据，在冷启动 restore() 时也必须被清理且不报错抛异常
    const staleAfterRecoverStore = createMemoryCredentialStore();
    await staleAfterRecoverStore.seedTokenForOrigin(server.url, rotatedRtAfterRestart!);
    const staleAfterRecoverClient = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'ios', deviceLabel: '甲的旧机 B' },
      credentialStore: staleAfterRecoverStore,
    });
    await staleAfterRecoverClient.client.restore();
    expect(staleAfterRecoverClient.client.getState().identity).toBeNull();
    expect(staleAfterRecoverClient.client.getState().overview).toBeNull();
    expect(await staleAfterRecoverStore.readTokenForOrigin(server.url)).toBeNull();

    // 7. 新机 C 主动 logout 后，服务端撤销会话且本地凭据清空
    await clientCHarness.client.logout();
    expect(clientCHarness.client.getState().identity).toBeNull();
    expect(clientCHarness.client.getState().overview).toBeNull();
    expect(await clientCHarness.credentialStore.readTokenForOrigin(server.url)).toBeNull();
  });
});
