import { createAccountNestClient } from '@/services/dazi/accountNest';
import { dispatchPush } from '../../../server/dazi/nestPush';
import { createManualRecovery, emptyJournal } from '@/services/dazi/manualRecovery';
/**
 * 搭子正式账号与 M1 只读找回端到端集成测试：
 * 真实 createAccountClient + 真实 accountTransport + 真实 startAccountServer + 真实 AccountService
 * + 回环 HTTP + 临时磁盘 SQLite（仅对平台原生安全存储与设备信息使用可注入内存替身）。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { NestChoice, SharedProjectTemplate } from '@/domain/dazi/nest';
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
  const installationId = globalThis.crypto.randomUUID();
  const store = createAccountSecureStore(
    () => nativeModule,
    () => installationId,
  );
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
      disablePushWorker: true,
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

  async function loginM2(label: string, email = fixture.aliceEmail, platform: 'ios' | 'android' = 'ios') {
    now += CODE_COOLDOWN_MS + 1000;
    const { client } = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform, deviceLabel: label },
    });
    const challenge = await client.requestCode(email, 'login');
    await client.verifyCode(challenge.challengeId, readCapturedCode(email));
    return client;
  }
  async function plan(client: AccountClient, requestId: string, expectedEpoch = 0) {
    const res = await client.recovery({
      requestId: requestId + 'p',
      command: { type: 'prepareTakeover', lostOldDevice: false, expectedEpoch },
    });
    if (res.commandType !== 'prepareTakeover') throw Error();
    const {
      planId,
      impactSummary: { membershipVersion, affectedNestsCount, pausedRowsCount },
    } = res.data;
    return {
      requestId,
      command: {
        type: 'takeover',
        planId,
        expectedEpoch,
        confirmedImpact: { membershipVersion, affectedNestsCount, pausedRowsCount, acknowledgedOldDeviceStop: true },
      },
    } as const;
  }
  it('M2 同代接管互斥、回执重放、授权原位接续、旧机与迟到撤回拒绝、朋友投影', async () => {
    const b = await loginM2('新手机'),
      d = await loginM2('另一台'),
      peer = await loginM2('朋友', fixture.bobEmail);
    const requests = [await plan(b, 'switch-b'), await plan(d, 'switch-d')];
    const results = await Promise.allSettled([b.recovery(requests[0]!), d.recovery(requests[1]!)]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const win = results[0]!.status === 'fulfilled' ? 0 : 1;
    const owner = win ? d : b,
      other = win ? b : d;
    expect(results[1 - win]).toMatchObject({ reason: { code: 'OWNER_CHANGED' } });
    const request = requests[win]!;
    expect(await owner.recovery(request)).toMatchObject({ epoch: 1 });
    expect(
      await owner.recovery({
        requestId: 'check_switch',
        command: { type: 'operationStatus', requestId: request.requestId },
      }),
    ).toMatchObject({ data: { status: 'committed' } });
    await expect(
      owner.recovery({ ...request, command: { ...request.command, expectedEpoch: 1 } }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    await owner.refreshOverview();
    const view = owner.getState().overview!;
    expect(view.deviceRole).toBe('sync_owner');
    expect(view.grants.every((g) => g.syncState === 'paused')).toBe(true);
    const g = view.grants.find((x) => x.visibility === 'detail')!;
    const { nestId, rowId, grantId, grantVersion, projectKey, revision } = g;
    const row = {
      nestId,
      rowId,
      grantId,
      expectedGrantVersion: grantVersion,
      visibility: 'detail',
      name: '喝水',
      kind: 'amount',
    } as const;
    const resume = { type: 'resumeShares', epoch: 1, projectKey, matchMode: 'manual', rows: [row] } as const;
    await owner.recovery({ requestId: 'resume-water', command: { ...resume, rows: [row] } });
    const progress = { date: '2026-12-15', percent: 50, detail: { value: 1000, target: 2000, unit: '毫升' } };
    const sync = {
      type: 'sync',
      epoch: 1,
      nestId,
      rowId,
      grantId,
      grantVersion: grantVersion + 1,
      baseRevision: revision,
      progress,
    } as const;
    await expect(
      other.recovery({ requestId: 'stale-device', command: { ...sync, baseRevision: 999 } }),
    ).rejects.toMatchObject({ code: 'OWNER_CHANGED' });
    await expect(
      owner.recovery({
        requestId: 'late-remove',
        command: { type: 'unshare', nestId, rowId, grantId, expectedGrantVersion: grantVersion },
      }),
    ).rejects.toMatchObject({ code: 'GRANT_CHANGED' });
    await expect(
      owner.recovery({ requestId: 'bad-date', command: { ...sync, progress: { ...progress, date: '2026-12-14' } } }),
    ).rejects.toMatchObject({ code: 'DATE_MISMATCH' });
    await expect(
      owner.recovery({
        requestId: 'bad-unit',
        command: { ...sync, progress: { ...progress, detail: { ...progress.detail, unit: '杯' } } },
      }),
    ).rejects.toMatchObject({ code: 'PROJECT_INCOMPATIBLE' });
    await owner.recovery({ requestId: 'send-water', command: sync });
    await expect(owner.recovery({ requestId: 'stale-sync', command: sync })).rejects.toMatchObject({
      code: 'STALE_PROGRESS',
    });
    await peer.refreshOverview();
    const peerView = peer.getState().overview!;
    const water = peerView.nests.find((n) => n.id === nestId)!;
    expect(water.rows.find((r) => r.id === rowId)?.participants.find((p) => p.memberId !== water.me)).toMatchObject({
      progress,
    });
    const paused = peerView.nests
      .find((n) => n.name === '豆包')!
      .rows.flatMap((r) => r.participants)
      .find((p) => p.syncState === 'paused')!;
    expect(Object.keys(paused).sort()).toEqual(['memberId', 'revision', 'syncState', 'visibility']);
    expect(
      server.nestService.execute(fixture.aliceAccount, {
        requestId: 'old-v2',
        command: { type: 'preferences', allowReminders: false },
      }),
    ).toMatchObject({ status: 426 });
    const stalePlan = await plan(other, 'expire-test', 1);
    now += 301000;
    await expect(other.recovery(stalePlan)).rejects.toMatchObject({ code: 'PLAN_EXPIRED' });
    await other.recovery(await plan(other, 'switch-again', 1));
    await expect(
      owner.recovery({ requestId: 'too-late', command: { ...sync, baseRevision: 999 } }),
    ).rejects.toMatchObject({ code: 'OWNER_CHANGED' });
  });
  function recoveryHarness(client: AccountClient, prefix = 'm2') {
    let seq = 0,
      stored = JSON.stringify(emptyJournal());
    const project = {
      id: 'local-water-never-send',
      periodEnd: undefined as string | undefined,
      name: '喝水',
      kind: 'amount' as const,
      progress: { date: '2026-12-15', percent: 25, detail: { unit: '毫升', value: 500, target: 2000 } },
      unavailable: undefined as string | undefined,
    };
    const fresh = () =>
      createManualRecovery({
        client,
        id: () => prefix + '-request-' + ++seq,
        choices: () => [project],
        load: () => JSON.parse(stored),
        save: (_, j) => {
          stored = JSON.stringify(j);
        },
        scope: () => 'dataset-a',
      });
    return {
      project,
      fresh,
      flow: fresh(),
      grant: (visibility: string) => client.getState().overview!.grants.find((g) => g.visibility === visibility)!,
    };
  }
  it('M2 接管提交后丢包重启，回执续跑不重复接管；跳过未选项，撤销设备暂停上传', async () => {
    const b = await loginM2('新机');
    const { flow, fresh, project, grant } = recoveryHarness(b);
    const detail = grant('detail');
    const other = await loginM2('备用机');
    flow.choose('dataset-a', detail, project.id);
    const call = b.recovery.bind(b);
    let lost = true;
    b.recovery = async (req, guard) => {
      expect(JSON.stringify(req)).not.toContain(project.id);
      const result = await call(req, guard);
      if (lost && req.command.type === 'takeover') {
        lost = false;
        throw Error('断网');
      }
      return result;
    };
    await expect(flow.confirm('dataset-a', async () => true)).rejects.toThrow('断网');
    expect(flow.read().queue[0]?.sent).toBe(true);
    const restored = fresh();
    await restored.retry('dataset-a');
    expect(b.getState().overview?.epoch).toBe(1);
    expect(grant('detail').lastProgress?.detail?.value).toBe(500);
    expect(grant('private').syncState).toBe('paused');
    project.progress.detail.value = 750;
    project.progress.percent = 38;
    await restored.retry('dataset-a');
    const rev = grant('detail').revision;
    await fresh().retry('dataset-a');
    expect(grant('detail').revision).toBe(rev);
    expect(grant('detail').lastProgress?.detail?.value).toBe(750);
    await expect(restored.retry('dataset-b')).rejects.toThrow('已变化');
    now += CODE_COOLDOWN_MS + 1000;
    const r = await other.requestCode(fixture.aliceEmail, 'revoke');
    await other.revokeDevice(b.getState().identity!.deviceId, r.challengeId, readCapturedCode(fixture.aliceEmail));
    expect(other.getState().overview?.epoch).toBe(2);
    expect(other.getState().overview?.grants.every((g) => g.syncState === 'paused')).toBe(true);
    await expect(b.refreshOverview()).rejects.toThrow();
  });
  it('M2 无个人备份的零进度、私密范围、暂停全部、健康排除与跨窝权益', async () => {
    const b = await loginM2('新机');
    const { flow, project, grant } = recoveryHarness(b);
    const approve = async () => true;
    const key = 'dataset-a';
    const detail = grant('detail');
    flow.choose(key, detail, project.id);
    flow.choose(key, grant('private'), project.id);
    project.unavailable = '已绑定健康';
    await expect(flow.confirm(key, approve)).rejects.toThrow('项目已变化');
    project.unavailable = undefined;
    project.progress.detail.value = 0;
    project.progress.percent = 0;
    await flow.confirm(key, approve);
    expect(grant('detail').lastProgress).toBeUndefined();
    expect(grant('private').lastProgress).toBeUndefined();
    const calls = jest.spyOn(b, 'recovery');
    project.progress.detail.value = 500;
    project.progress.percent = 25;
    await flow.retry(key);
    expect(grant('private').lastProgress).toEqual({ date: '2026-12-15', percent: 25 });
    expect(grant('detail').lastProgress?.detail?.value).toBe(500);
    expect(
      calls.mock.calls.map(([x]) => x.command).find((c) => c.type === 'sync' && c.grantId === grant('private').grantId),
    ).toMatchObject({ progress: { percent: 25 } });
    await flow.confirm(key, approve, true);
    expect(b.getState().overview!.grants.every((g) => g.syncState === 'paused')).toBe(true);
    server.db.prepare("UPDATE accounts SET tier='free' WHERE id=?").run(fixture.aliceAccount.id);
    flow.choose(key, grant('detail'), project.id);
    flow.choose(key, grant('private'), project.id);
    await expect(flow.confirm(key, approve)).rejects.toThrow('Pro');
    flow.clear(key);
    flow.choose(key, grant('detail'), project.id, false, true);
    await expect(flow.confirm(key, approve)).rejects.toThrow('Pro');
    server.db.prepare("UPDATE accounts SET tier='pro' WHERE id=?").run(fixture.aliceAccount.id);
    await b.refreshOverview();
    await flow.confirm(key, approve);
    const narrowed = b.getState().overview!.grants.find((g) => g.grantId === detail.grantId)!;
    expect(narrowed.visibility).toBe('private');
    expect(narrowed.lastProgress).not.toHaveProperty('detail');
    expect(narrowed).not.toHaveProperty('name');
    await flow.unshare(key, narrowed);
    expect(b.getState().overview!.grants.some((g) => g.grantId === detail.grantId)).toBe(false);
  });
  it('M2 取消、计划失效、同组部分授权失效时不提交其余行', async () => {
    const b = await loginM2('新机');
    const { flow, project, grant } = recoveryHarness(b);
    const key = 'dataset-a';
    const original = grant('detail');
    flow.choose(key, original, project.id);
    await flow.confirm(key, async () => false);
    expect(server.db.prepare('SELECT count(*) AS n FROM sync_owners').get()?.n).toBe(0);
    const stale = await plan(b, 'old-preview');
    server.db.prepare('UPDATE nest_participants SET revision=revision+1 WHERE grant_id=?').run(original.grantId);
    await expect(b.recovery(stale)).rejects.toMatchObject({ code: 'GRANT_CHANGED' });
    await b.refreshOverview();
    await b.recovery(await plan(b, 'preview-again'));
    await b.refreshOverview();
    const row = (g: typeof original) => ({
      grantId: g.grantId,
      expectedGrantVersion: g.grantVersion,
      nestId: g.nestId,
      rowId: g.rowId,
      visibility: 'private' as const,
    });
    const rows = [row(grant('detail')), { ...row(grant('private')), expectedGrantVersion: 999 }];
    await expect(
      b.recovery({
        requestId: 'partial-resume',
        command: { type: 'resumeShares', epoch: 1, projectKey: original.projectKey, matchMode: 'manual', rows },
      }),
    ).rejects.toMatchObject({ code: 'GRANT_CHANGED' });
    expect(
      await b.recovery({
        requestId: 'status-partial',
        command: { type: 'operationStatus', requestId: 'partial-resume' },
      }),
    ).toMatchObject({ data: { status: 'rejected', errorCode: 'GRANT_CHANGED' } });
    await b.refreshOverview();
    expect(grant('detail').syncState).toBe('paused');
  });
  it('M2 周期边界、断网停发优先及过期回执不恢复授权', async () => {
    const b = await loginM2('新机');
    const { flow, fresh, project, grant } = recoveryHarness(b);
    const key = 'dataset-a';
    const end = '2026-12-20';
    const calls = jest.spyOn(b, 'recovery');
    project.periodEnd = end;
    flow.choose(key, grant('detail'), project.id, false, false, end);
    await flow.confirm(key, async () => true);
    expect(grant('detail').lastProgress).toBeUndefined();
    project.progress.detail.value = 1000;
    project.progress.percent = 50;
    await flow.retry(key);
    expect(grant('detail').lastProgress).toBeUndefined();
    now = bjMs('2026-12-21T10:00:00.000');
    project.progress.date = '2026-12-21';
    await b.refreshOverview();
    await fresh().retry(key);
    expect(grant('detail').lastProgress?.percent).toBe(50);
    const oldResume = calls.mock.calls.find(([r]) => r.command.type === 'resumeShares')![0].requestId;
    const original = grant('detail');
    const send = b.recovery.bind(b);
    b.recovery = async () => {
      throw Error('offline');
    };
    await expect(flow.unshare(key, original)).rejects.toThrow('offline');
    expect(flow.read().bindings[original.grantId]).toBeUndefined();
    expect(flow.read().queue[0]?.request.command.type).toBe('unshare');
    b.recovery = send;
    await fresh().retry(key);
    expect(b.getState().overview!.grants.some((g) => g.grantId === original.grantId)).toBe(false);
    expect(
      await b.recovery({
        requestId: 'status-after-removal',
        command: { type: 'operationStatus', requestId: oldResume },
      }),
    ).toMatchObject({ data: { status: 'recheck_required' } });
  });
  const uuid = '018f2468-abcd-7eef-aabb-1234567890ef';
  function handoff(client: AccountClient, prefix: string) {
    const h = recoveryHarness(client, prefix);
    h.project.id = uuid;
    return h;
  }
  async function pair() {
    async function register(prefix: string, platform: 'ios' | 'android') {
      const { client, setOnline } = createClientHarness({
        getBaseUrl: () => server.url,
        getNow: () => now,
        deviceInfo: { platform, deviceLabel: prefix },
      });
      const email = prefix + '@example.test';
      const challenge = await client.requestCode(email, 'register');
      await client.verifyCode(challenge.challengeId, readCapturedCode(email));
      server.db.prepare("UPDATE accounts SET tier='pro' WHERE subject=?").run(client.getState().identity!.subject);
      await client.refreshOverview();
      const h = handoff(client, prefix);
      let i = 0;
      const nest = createAccountNestClient(
        client,
        h.flow,
        () => 'dataset-a',
        () => [h.project],
        () => prefix + '-action-' + ++i,
        () => () => {},
      );
      return { ...h, client, nest, email, setOnline };
    }
    const a = await register('first', 'ios'),
      b = await register('second', 'android');
    const { nestId } = await a.nest.send({ type: 'create', name: '花园', pet: 'cat', petName: '饭团', alias: '小满' });
    const { token } = await a.nest.send({ type: 'invite', nestId: nestId! });
    expect((await b.nest.send({ type: 'preview', token: token! })).preview?.name).toBe('花园');
    await b.nest.send({ type: 'join', token: token!, alias: '小雨' });
    await expect(
      a.nest.publish(nestId!, [{ projectId: uuid, visibility: 'detail', audienceScope: 'confirmed' }]),
    ).rejects.toThrow();
    await a.nest.refresh();
    await a.nest.publish(nestId!, [{ projectId: uuid, visibility: 'detail', audienceScope: 'confirmed' }]);
    const rowId = a.grant('detail').rowId;
    const memberId = a.nest.getState().nests[0]!.me;
    await b.nest.refresh();
    return { a, b, nestId: nestId!, rowId, memberId };
  }
  it('V3 免费账号可预览邀请但不能占位，双方重新核验后才可加入', async () => {
    const { a, nestId } = await pair();
    const { token } = await a.nest.send({ type: 'invite', nestId });
    const c = await loginM2('受邀者');
    const tier = server.db.prepare('UPDATE accounts SET tier=? WHERE subject=?');
    tier.run('free', fixture.aliceAccount.subject);
    const request = {
      requestId: 'join-with-pro',
      epoch: 0,
      command: { type: 'join' as const, token: token!, alias: '小鹿' },
    };
    await expect(c.nest({ ...request, command: { type: 'preview', token: token! } })).resolves.toMatchObject({
      preview: { name: '花园' },
    });
    await expect(c.nest(request)).rejects.toMatchObject({ status: 403, code: 'ENTITLEMENT_REQUIRED' });
    await expect(
      c.nest({ ...request, command: { type: 'create', name: '花园', pet: 'cat', petName: '饭团', alias: '小满' } }),
    ).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    tier.run('pro', fixture.aliceAccount.subject);
    tier.run('free', a.client.getState().identity!.subject);
    await expect(c.nest(request)).rejects.toMatchObject({ status: 410 });
    tier.run('pro', a.client.getState().identity!.subject);
    await expect(c.nest(request)).resolves.toMatchObject({ nestId });
  });
  it('V3 到期后屏蔽业务数据和重放，仍可撤回、退出、删除账号', async () => {
    const { a, nestId, rowId } = await pair();
    await a.nest.send({ type: 'invite', nestId }, 'invite-replay');
    server.db.prepare("UPDATE accounts SET tier='free' WHERE subject=?").run(a.client.getState().identity!.subject);
    await expect(a.nest.send({ type: 'invite', nestId }, 'invite-replay')).rejects.toMatchObject({
      code: 'ENTITLEMENT_REQUIRED',
    });
    expect(a.nest.getState()).toMatchObject({
      pro: false,
      nests: [],
      bindings: [],
      privacyNests: [{ id: nestId, shares: [{ rowId }] }],
    });
    const grant = a.client.getState().overview!.grants[0]!;
    expect(grant.lastProgress).toBeUndefined();
    await expect(
      a.client.recovery({
        requestId: 'blocked-sync',
        command: {
          type: 'sync',
          epoch: 1,
          nestId,
          rowId,
          grantId: grant.grantId,
          grantVersion: grant.grantVersion,
          baseRevision: grant.revision,
          progress: { date: '2026-12-15', percent: 50 },
        },
      }),
    ).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    const info = a.client.getState().overview!.nests[0]!;
    expect(info.members).toHaveLength(1);
    expect(info).toMatchObject({ messages: [], rows: [], footprints: 0 });
    await expect(
      a.client.recovery({ requestId: 'no-catalog', command: { type: 'matchCatalog' } }),
    ).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await a.nest.unshare(nestId, rowId);
    expect(a.client.getState().overview!.grants).toHaveLength(0);
    await a.nest.send({ type: 'leave', nestId });
    expect(a.nest.getState().privacyNests).toHaveLength(0);
    await a.nest.send({ type: 'deleteAccount' });
    expect(a.client.getState().identity).toBeFalsy();
  });
  it('V3 到期清除离线待发同步，续订不自动补传', async () => {
    const { a } = await pair();
    const tier = server.db.prepare('UPDATE accounts SET tier=? WHERE subject=?');
    const subject = a.client.getState().identity!.subject;
    a.project.progress.percent = 75;
    a.setOnline(false);
    await expect(a.flow.retry('dataset-a')).rejects.toThrow();
    expect(a.flow.read().queue[0]?.request.command.type).toBe('sync');
    a.setOnline(true);
    tier.run('free', subject);
    await a.client.refreshOverview();
    await a.flow.retry('dataset-a');
    expect(a.flow.read().queue).toEqual([]);
    expect(a.flow.read().bindings).toEqual({});
    tier.run('pro', subject);
    await a.client.refreshOverview();
    await a.flow.autoSync('dataset-a');
    await a.flow.retry('dataset-a');
    expect(a.grant('detail').lastProgress?.percent).not.toBe(75);
  });
  it('M5–M6 两个新邮箱建窝、加入、分享、打卡、隐私降级、换机、退出、解散', async () => {
    const { a, b, nestId, rowId } = await pair();
    expect(b.nest.getState().nests[0]!.rows[0]!.participants[0]!.progress?.detail?.value).toBe(500);
    await b.nest.publish(nestId, [{ projectId: uuid, rowId, visibility: 'percent' }]);
    for (const p of [a, b]) {
      p.project.progress.percent = 100;
      p.project.progress.detail.value = 2000;
      await p.flow.retry('dataset-a');
    }
    await a.nest.refresh();
    expect(a.nest.getState().nests[0]?.pawDate).toBe('2026-12-15');
    await a.nest.setVisibility(nestId, rowId, 'private');
    await b.nest.refresh();
    expect(JSON.stringify(b.nest.getState().nests)).not.toContain('毫升');
    const other = await loginM2('新手机', a.email);
    await other.recovery(await plan(other, 'transfer', 1));
    await expect(a.nest.setVisibility(nestId, rowId, 'detail')).rejects.toThrow();
    await b.nest.unshare(nestId, rowId);
    expect(b.client.getState().overview?.grants).toHaveLength(0);
    await b.nest.send({ type: 'leave', nestId });
    await a.nest.refresh();
    await a.nest.send({ type: 'disband', nestId });
    expect(a.nest.getState().nests).toHaveLength(0);
    await b.nest.send({ type: 'deleteAccount' });
    expect(b.client.getState().identity).toBeFalsy();
  });
  it('M6 断网撤回会先解除本机绑定，重启后联网补发，个人项目仍在', async () => {
    const { a, b, nestId, rowId } = await pair();
    a.setOnline(false);
    await expect(a.nest.unshare(nestId, rowId)).rejects.toThrow();
    expect(a.nest.getState().bindings).toHaveLength(0);
    expect(a.flow.read().queue[0]?.request.command.type).toBe('unshare');
    a.setOnline(true);
    await a.fresh().retry('dataset-a');
    await b.nest.refresh();
    expect(b.nest.getState().nests[0]!.rows).toHaveLength(0);
    expect(a.project.progress.detail.value).toBe(500);
  });
  it('M6 成员离开后授权暂停，关停期间禁止新互动，仍可撤回和删除账号', async () => {
    const { a, b, nestId, rowId } = await pair();
    await b.nest.send({ type: 'leave', nestId });
    await a.nest.refresh();
    expect(a.nest.getState().bindings).toHaveLength(0);
    expect(a.nest.getState().nests[0]!.rows[0]!.participants[0]).toMatchObject({
      syncState: 'paused',
      visibility: 'private',
    });
    const old = process.env.BLOOM_DISABLE_TAKEOVER;
    try {
      process.env.BLOOM_DISABLE_TAKEOVER = '1';
      await expect(a.nest.send({ type: 'invite', nestId })).rejects.toThrow();
      await a.nest.unshare(nestId, rowId);
      await a.nest.send({ type: 'deleteAccount' });
      expect(a.client.getState().identity).toBeFalsy();
    } finally {
      if (old === undefined) delete process.env.BLOOM_DISABLE_TAKEOVER;
      else process.env.BLOOM_DISABLE_TAKEOVER = old;
    }
  });
  it('M7 已读按收件账号同步，推送回执、夜间免打扰和注销清理', async () => {
    const { a, b, nestId, rowId, memberId } = await pair();
    const env = process.env.BLOOM_EXPO_PUSH_ENABLED;
    try {
      process.env.BLOOM_EXPO_PUSH_ENABLED = '1';
      const token = 'ExpoPushToken[synthetic_device]';
      await a.client.nest({ requestId: 'push-test', epoch: 1, command: { type: 'push', token } });
      const react = (reaction: 'flower' | 'highFive' | 'encourage') =>
        b.nest.send({
          type: 'react',
          nestId,
          rowId,
          memberId,
          reaction,
          ...(reaction === 'encourage' ? { phrase: 0 } : {}),
        });
      await react('flower');
      const deliver = jest.fn(async (_token: string, ticket: string | null, _locale?: string) =>
        ticket ? { status: 'ok' } : { status: 'ok', id: 'ticket' },
      );
      await dispatchPush(server.db, now, deliver);
      expect(deliver).toHaveBeenCalledWith(token, null, 'zh-Hans');
      now += 900001;
      await dispatchPush(server.db, now, deliver);
      expect(deliver).toHaveBeenCalledWith(token, 'ticket', 'zh-Hans');
      await react('highFive');
      await a.nest.refresh();
      const ids = a.nest.getState().nests[0]!.messages.map((m) => m.id);
      expect(ids).toHaveLength(2);
      await b.client.nest({ requestId: 'wrong-read', epoch: 0, command: { type: 'readMessages', ids } });
      await a.nest.refresh();
      expect(a.nest.getState().nests[0]!.messages.some((m) => m.read)).toBe(false);
      await a.nest.readMessages!(ids);
      const second = await loginM2('新机', a.email);
      expect(second.getState().overview!.nests[0]!.messages.every((m) => m.read)).toBe(true);
      now = bjMs('2026-12-15T22:01:00.000');
      deliver.mockClear();
      await react('encourage');
      await dispatchPush(server.db, now, deliver);
      expect(deliver).not.toHaveBeenCalled();
      expect(server.db.prepare('SELECT * FROM nest_push_queue').all()).toHaveLength(0);
      await a.client.logout();
      expect(server.db.prepare('SELECT * FROM nest_push_devices').all()).toHaveLength(0);
    } finally {
      if (env === undefined) delete process.env.BLOOM_EXPO_PUSH_ENABLED;
      else process.env.BLOOM_EXPO_PUSH_ENABLED = env;
    }
  });
  async function enrollBoth() {
    const a = await loginM2('旧手机');
    const old = handoff(a, 'old');
    for (const visibility of ['detail', 'private']) old.flow.choose('dataset-a', old.grant(visibility), uuid);
    await old.flow.confirm('dataset-a', async () => true);
    return old;
  }
  const enabled = { readRecovery: true, takeover: true, resumeShares: true, autoMatch: true, stopWrites: false };
  const previousPolicy = process.env.BLOOM_RECOVERY_POLICY;
  afterEach(() => {
    if (previousPolicy === undefined) delete process.env.BLOOM_RECOVERY_POLICY;
    else process.env.BLOOM_RECOVERY_POLICY = previousPolicy;
  });
  function rollout(defaults: typeof enabled, subjects: Record<string, typeof enabled> = {}) {
    const file = join(tempDir, 'policy.json');
    writeFileSync(file, JSON.stringify({ defaults, subjects }));
    process.env.BLOOM_RECOVERY_POLICY = file;
    return file;
  }

  it('M4 同账号同策略，独立关停、配置损坏和旧请求重放均无法越过停写', async () => {
    const a = await loginM2('旧机'),
      b = await loginM2('新机', fixture.aliceEmail, 'android'),
      peer = await loginM2('朋友', fixture.bobEmail);
    const pending = await plan(b, 'pending');
    const pause = { code: 'RECOVERY_PAUSED' };
    const group = { [fixture.aliceAccount.subject]: { ...enabled, takeover: false, autoMatch: false } };
    const file = rollout(enabled, group);
    await expect(plan(a, 'old')).rejects.toMatchObject(pause);
    await expect(b.recovery(pending)).rejects.toMatchObject(pause);
    await plan(peer, 'peer');
    expect(await handoff(a, 'scan').flow.scan('dataset-a')).toEqual({ enabled: false, hints: {} });
    rollout({ ...enabled, stopWrites: true }, { [fixture.aliceAccount.subject]: enabled });
    await expect(b.recovery(pending)).rejects.toMatchObject(pause);
    writeFileSync(file, '{');
    await expect(b.recovery(pending)).rejects.toMatchObject(pause);
    rmSync(file);
    await expect(b.recovery(pending)).rejects.toMatchObject(pause);
    await b.refreshOverview();
    expect(b.getState().overview?.epoch).toBe(0);
    rollout({ ...enabled, readRecovery: false });
    await expect(b.refreshOverview()).rejects.toThrow();
    rollout({ ...enabled, autoMatch: false });
    const h = handoff(b, 'manual');
    h.flow.choose('dataset-a', h.grant('detail'), uuid);
    await h.flow.confirm('dataset-a', async () => true);
    expect(h.grant('detail').lastProgress?.percent).toBe(25);
    rollout({ ...enabled, resumeShares: false });
    h.project.progress.detail.value = 750;
    h.project.progress.percent = 38;
    await expect(h.flow.retry('dataset-a')).rejects.toThrow('暂时停用');
    expect(h.grant('detail').lastProgress?.percent).toBe(25);
    rollout({ ...enabled, stopWrites: true });
    await h.flow.unshare('dataset-a', h.grant('detail'));
    expect(h.grant('detail')).toBeUndefined();
    rollout(enabled);
    await expect(b.recovery(pending)).rejects.toMatchObject({ code: 'OWNER_CHANGED' });
  });

  it('M4 预览后停写，拒绝原接续，监控只含命令、结果和耗时', async () => {
    const client = await loginM2('测试手机');
    const h = handoff(client, 'metrics');
    h.flow.choose('dataset-a', h.grant('detail'), uuid);
    const previous = process.env.BLOOM_RECOVERY_METRICS;
    const log = jest.spyOn(console, 'info').mockImplementation(() => {});
    const send = client.recovery.bind(client);
    client.recovery = async (request, guard) => {
      if (request.command.type === 'resumeShares') rollout({ ...enabled, resumeShares: false });
      return send(request, guard);
    };
    try {
      process.env.BLOOM_RECOVERY_METRICS = '1';
      await expect(h.flow.confirm('dataset-a', async () => true)).rejects.toThrow('暂时停用');
      expect(h.flow.read().queue).toHaveLength(0);
      expect(h.grant('detail').syncState).toBe('paused');
      expect(h.flow.read().bindings).toEqual({});
      const events = log.mock.calls.map(([line]) => JSON.parse(line));
      expect(events).toContainEqual({
        event: 'recovery',
        command: 'resumeShares',
        outcome: 'RECOVERY_PAUSED',
        ms: expect.any(Number),
      });
      for (const e of events) expect(Object.keys(e)).toEqual(['event', 'command', 'outcome', 'ms']);
    } finally {
      log.mockRestore();
      if (previous === undefined) delete process.env.BLOOM_RECOVERY_METRICS;
      else process.env.BLOOM_RECOVERY_METRICS = previous;
    }
  });

  it('M4 隔离快照恢复：撤回、设备代次、回执和匹配目录保持一致，停写下核对', async () => {
    const { flow, grant } = await enrollBoth();
    await flow.unshare('dataset-a', grant('private'));
    const source = snapshotNestDatabaseState(server);
    const path = join(tempDir, 'isolated.sqlite');
    server.db.prepare('VACUUM INTO ?').run(path);
    const restored = await startAccountServer({ dbPath: path, secret: TEST_SECRET, clock: () => now, deliverCode });
    try {
      rollout({ ...enabled, stopWrites: true });
      expect(restored.db.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' });
      expect(restored.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(snapshotNestDatabaseState(restored)).toBe(source);
      for (const table of ['recovery_operations', 'matched_grants', 'match_keys']) {
        const rows = server.db.prepare('SELECT * FROM ' + table).all();
        expect(rows.length).toBeGreaterThan(0);
        expect(restored.db.prepare('SELECT * FROM ' + table).all()).toEqual(rows);
      }
      now += CODE_COOLDOWN_MS + 1000;
      const { client } = createClientHarness({
        getBaseUrl: () => restored.url,
        getNow: () => now,
        deviceInfo: { platform: 'android', deviceLabel: '隔离验证' },
      });
      const challenge = await client.requestCode(fixture.aliceEmail, 'login');
      await client.verifyCode(challenge.challengeId, readCapturedCode(fixture.aliceEmail));
      const h = handoff(client, 'restore');
      expect(client.getState().overview?.epoch).toBe(1);
      expect(h.grant('private')).toBeUndefined();
      expect(h.grant('detail').lastProgress?.percent).toBe(25);
      await expect(plan(client, 'blocked', 1)).rejects.toMatchObject({ code: 'RECOVERY_PAUSED' });
      rollout(enabled);
      expect((await h.flow.scan('dataset-a')).hints[h.grant('detail').grantId]?.local).toBe(uuid);
      expect(snapshotNestDatabaseState(server)).toBe(source);
    } finally {
      await restored.close();
    }
  });
  it('M3 Pro 换机识别同一项目，取消不写，原来的两窝可精确接续', async () => {
    await enrollBoth();
    const b = await loginM2('新手机', fixture.aliceEmail, 'android');
    const { flow, project, grant } = handoff(b, 'new');
    const calls = jest.spyOn(b, 'recovery');
    const detail = grant('detail'),
      priv = grant('private');
    project.name = '喝温水';
    const hints = await flow.suggestions('dataset-a');
    expect(hints[detail.grantId]?.local).toBe(uuid);
    expect(hints[priv.grantId]?.local).toBe(uuid);
    expect(flow.read().draft).toEqual({});
    expect(flow.read().bindings).toEqual({});
    expect(calls.mock.calls.map(([r]) => r.command)).toEqual([{ type: 'matchCatalog' }]);
    for (const g of [detail, priv]) flow.choose('dataset-a', g, uuid);
    await flow.confirm('dataset-a', async () => false);
    expect(b.getState().overview?.epoch).toBe(1);
    expect(grant('detail')).toMatchObject({ name: '喝水' });
    await flow.confirm('dataset-a', async () => true);
    expect(b.getState().overview?.epoch).toBe(2);
    expect(grant('detail')).toMatchObject({ name: '喝温水', syncState: 'active' });
    expect(grant('private')).toMatchObject({
      visibility: 'private',
      syncState: 'active',
      lastProgress: { percent: 25 },
    });
    const sent = calls.mock.calls.map(([req]) => req.command);
    const resume = sent.find((c) => c.type === 'resumeShares')!;
    expect(resume.matchMode).toBe('exact');
    expect(resume.rows.find((r) => r.visibility === 'private')).not.toHaveProperty('name');
    expect(JSON.stringify(sent)).not.toContain(uuid);
    expect(JSON.stringify(grant('private'))).not.toContain('喝温水');
    expect(JSON.stringify(server.db.prepare('SELECT result FROM recovery_operations').all())).not.toContain(
      resume.match!.current.tag,
    );
    const peer = await loginM2('朋友', fixture.bobEmail);
    expect(await handoff(peer, 'peer').flow.suggestions('dataset-a')).toEqual({});
    expect(JSON.stringify(peer.getState())).not.toContain(resume.match!.current.tag);
  });
  it('M3 同名、健康、单位变化、账号隔离，伪造 exact 或回传索引均不能继续', async () => {
    await enrollBoth();
    const b = await loginM2('新手机');
    const { flow, project, grant } = handoff(b, 'new');
    const g = grant('detail');
    project.id = uuid.slice(0, -1) + '0';
    expect((await flow.suggestions('dataset-a'))[g.grantId]?.local).toBeUndefined();
    project.id = uuid;
    project.unavailable = '关联健康';
    expect((await flow.suggestions('dataset-a'))[g.grantId]?.local).toBeUndefined();
    project.unavailable = undefined;
    project.progress.detail.unit = '杯';
    expect((await flow.suggestions('dataset-a'))[g.grantId]?.local).toBeUndefined();
    const before = await b.recovery({ requestId: 'catalog-b', command: { type: 'matchCatalog' } });
    if (before.commandType !== 'matchCatalog') throw Error();
    const peer = await loginM2('乙', fixture.bobEmail);
    const other = await peer.recovery({ requestId: 'catalog-other', command: { type: 'matchCatalog' } });
    if (other.commandType !== 'matchCatalog') throw Error();
    expect(other.data.keys[0]!.key).not.toBe(before.data.keys[0]!.key);
    expect(other.data.entries).toHaveLength(0);
    const secret = before.data.keys[0]!.key;
    expect(JSON.stringify(server.db.prepare('SELECT * FROM match_keys').all())).not.toContain(secret);
    expect(JSON.stringify(server.db.prepare('SELECT * FROM recovery_operations').all())).not.toContain(secret);
    expect(JSON.stringify(b.getState())).not.toContain(secret);
    await b.recovery(await plan(b, 'new-owner-b', 1));
    await b.refreshOverview();
    const row = grant('detail');
    const command = {
      type: 'resumeShares',
      epoch: 2,
      projectKey: g.projectKey,
      matchMode: 'exact',
      rows: [
        {
          nestId: g.nestId,
          rowId: g.rowId,
          grantId: g.grantId,
          expectedGrantVersion: row.grantVersion,
          visibility: 'private' as const,
        },
      ],
    } as const;
    await expect(
      b.recovery({ requestId: 'forged', command: { ...command, rows: [...command.rows] } }),
    ).rejects.toMatchObject({ code: 'PROJECT_INCOMPATIBLE' });
    const fake = Buffer.from(before.data.entries[0]!.lookup, 'hex').toString('base64url');
    await expect(
      b.recovery({
        requestId: 'copy',
        command: { ...command, rows: [...command.rows], match: { current: { version: 1, tag: fake, shape: fake } } },
      }),
    ).rejects.toMatchObject({ code: 'PROJECT_INCOMPATIBLE' });
    await b.refreshOverview();
    expect(grant('detail').syncState).toBe('paused');
  });
  it('M3 仅接续所选小窝，目录失败不降级提交或清除映射', async () => {
    await enrollBoth();
    const b = await loginM2('只选一个');
    const { flow, grant } = handoff(b, 'only-one');
    const key = 'dataset-a';
    flow.choose(key, grant('detail'), uuid);
    const approve = jest.fn(async () => true);
    jest.spyOn(b, 'recovery').mockRejectedValueOnce(Error('offline'));
    await expect(flow.confirm(key, approve)).rejects.toThrow('offline');
    expect(approve).not.toHaveBeenCalled();
    expect(flow.read().queue).toEqual([]);
    expect(Object.keys(await flow.suggestions(key))).toHaveLength(2);
    await flow.confirm(key, approve);
    expect(grant('detail').syncState).toBe('active');
    expect(grant('private').syncState).toBe('paused');
    expect(Object.keys(flow.read().bindings)).toEqual([grant('detail').grantId]);
  });
  it('M3 关闭接管同时停发匹配密钥，仍能读原窝和撤回', async () => {
    const { flow, grant } = await enrollBoth();
    const env = process.env,
      previous = env.BLOOM_DISABLE_TAKEOVER;
    try {
      env.BLOOM_DISABLE_TAKEOVER = '1';
      const key = 'dataset-a';
      expect(await flow.scan(key)).toEqual({ enabled: false, hints: {} });
      expect(grant('detail').syncState).toBe('active');
      await expect(flow.register(key, grant('detail'))).rejects.toThrow();
      await flow.unshare(key, grant('detail'));
      expect(grant('detail')).toBeUndefined();
      expect(grant('private').syncState).toBe('active');
    } finally {
      if (previous === undefined) delete env.BLOOM_DISABLE_TAKEOVER;
      else env.BLOOM_DISABLE_TAKEOVER = previous;
    }
  });
  it('M3 老绑定显式补登记，密钥轮换、过期、关闭和撤回清理', async () => {
    const a = await loginM2('原手机');
    const { flow, project, grant } = handoff(a, 'original');
    const key = 'dataset-a';
    const env = process.env;
    const oldVersion = env.BLOOM_MATCH_KEY_VERSION,
      oldGate = env.BLOOM_DISABLE_MATCHING;
    try {
      env.BLOOM_DISABLE_MATCHING = '1';
      flow.choose(key, grant('detail'), project.id);
      await flow.confirm(key, async () => true);
      delete env.BLOOM_DISABLE_MATCHING;
      expect(await flow.suggestions(key)).toEqual({});
      const g = grant('detail');
      await flow.register(key, g);
      expect((await flow.suggestions(key))[g.grantId]?.local).toBe(uuid);
      env.BLOOM_MATCH_KEY_VERSION = '2';
      expect((await flow.suggestions(key))[g.grantId]?.rotate).toBe(true);
      await flow.register(key, g);
      expect((await flow.suggestions(key))[g.grantId]?.rotate).toBe(false);
      env.BLOOM_MATCH_KEY_VERSION = '3';
      expect((await flow.suggestions(key))[g.grantId]?.rotate).toBe(true);
      now += 31 * 86400000;
      const b = await loginM2('轮换后新机');
      expect(await handoff(b, 'other').flow.suggestions(key)).toEqual({});
      expect(server.db.prepare('SELECT count(*) n FROM project_matches').get()?.n).toBe(0);
    } finally {
      if (oldVersion === undefined) delete env.BLOOM_MATCH_KEY_VERSION;
      else env.BLOOM_MATCH_KEY_VERSION = oldVersion;
      if (oldGate === undefined) delete env.BLOOM_DISABLE_MATCHING;
      else env.BLOOM_DISABLE_MATCHING = oldGate;
    }
  });
  it('M3 一窝撤回后另一窝仍可匹配，最后撤回删除映射', async () => {
    const { flow, grant } = await enrollBoth();
    await flow.unshare('dataset-a', grant('detail'));
    const only = await flow.suggestions('dataset-a');
    expect(Object.keys(only)).toEqual([grant('private').grantId]);
    await flow.unshare('dataset-a', grant('private'));
    expect(server.db.prepare('SELECT count(*) n FROM project_matches').get()?.n).toBe(0);
    expect(server.db.prepare('SELECT count(*) n FROM matched_grants').get()?.n).toBe(0);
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
      disablePushWorker: true,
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

  it('搭子简化方案三人全链路验收：统一登录、仅创建者邀请、成员变动不暂停、一键克隆5种规则、自定义留言与旧版受限隔离', async () => {
    const templateToChoice = (id: string, template: SharedProjectTemplate, pct = 0): NestChoice => {
      const rule = template.rule;
      const mode = rule.measure?.mode;
      const kind: NestChoice['kind'] = mode === 'amount' ? 'amount' : mode === 'duration' ? 'seconds' : 'count';
      const target =
        rule.kind === 'weeklyDays' || rule.kind === 'monthlyDays'
          ? rule.days
          : rule.kind === 'weeklyTimes' || rule.kind === 'monthlyTimes'
            ? rule.times
            : rule.timesPerDay;
      const detail =
        mode === 'duration'
          ? {
              value: Math.round(((target / 60) * pct) / 100),
              target: Math.round(target / 60),
              unit: template.unit,
            }
          : {
              value: Math.round((target * pct) / 100),
              target,
              unit: rule.kind === 'weeklyDays' || rule.kind === 'monthlyDays' ? '天' : template.unit,
            };
      return {
        id,
        name: template.name,
        iconId: template.iconId,
        kind,
        progress: { date: '2026-12-15', percent: pct, detail },
        template,
      };
    };

    const makeMember = async (prefix: string, platform: 'ios' | 'android', initialChoices: NestChoice[]) => {
      const { client, setOnline } = createClientHarness({
        getBaseUrl: () => server.url,
        getNow: () => now,
        deviceInfo: { platform, deviceLabel: prefix },
      });
      const email = `${prefix}@example.test`;
      // 1. 统一 purpose: 'auth' 自动注册新邮箱
      const authChal = await client.requestCode(email, 'auth');
      await client.verifyCode(authChal.challengeId, readCapturedCode(email));

      server.db.prepare("UPDATE accounts SET tier='pro' WHERE subject=?").run(client.getState().identity!.subject);
      await client.refreshOverview();
      const choices = [...initialChoices];
      const createdDrafts: { id: string; draft: unknown }[] = [];
      let createdSeq = 0;
      let journal = emptyJournal();
      let reqSeq = 0;

      const flow = createManualRecovery({
        client,
        choices: () => choices,
        scope: () => `dataset-${prefix}`,
        getToday: () => '2026-12-15',
        createProject: (draft) => {
          const id = `${prefix}-cloned-${++createdSeq}`;
          createdDrafts.push({ id, draft });
          const template: SharedProjectTemplate = {
            name: draft.name,
            iconId: draft.iconId,
            colorId: draft.colorId,
            unit: draft.unit,
            rule: draft.rule,
          };
          choices.push(templateToChoice(id, template, 0));
          return { ok: true, id };
        },
        load: () => journal,
        save: (_key, next) => {
          journal = next;
        },
        now: () => now,
        id: () => `${prefix}-req-${++reqSeq}`,
      });

      const nest = createAccountNestClient(
        client,
        flow,
        () => `dataset-${prefix}`,
        () => choices,
        () => `${prefix}-act-${++reqSeq}`,
        () => () => {},
      );
      return { client, setOnline, email, choices, createdDrafts, flow, nest };
    };

    const fiveTemplates: SharedProjectTemplate[] = [
      { name: '早睡', iconId: 'rest/sleep', colorId: 'sage', unit: '次', rule: { kind: 'daily', timesPerDay: 1 } },
      {
        name: '喝水',
        iconId: 'diet/water',
        colorId: 'sky',
        unit: '毫升',
        rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
      },
      { name: '拉伸', iconId: 'sport/yoga', colorId: 'amber', unit: '次', rule: { kind: 'daily', timesPerDay: 3 } },
      {
        name: '专注阅读',
        iconId: 'study/book',
        colorId: 'coral',
        unit: '分钟',
        rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'duration', precision: 0 } },
      },
      {
        name: '每周运动',
        iconId: 'sport/run',
        colorId: 'mint',
        unit: '天',
        rule: { kind: 'weeklyDays', days: 3, timesPerDay: 1 },
      },
    ];

    const aChoices = fiveTemplates.map((tpl, i) => templateToChoice(`a-proj-${i}`, tpl, i === 1 ? 60 : 50));
    const bSameNameWater = templateToChoice('b-existing-water', fiveTemplates[1], 25);
    const a = await makeMember('simp-a', 'ios', aChoices);
    const b = await makeMember('simp-b', 'android', [bSameNameWater]);
    const c = await makeMember('simp-c', 'ios', []);

    // 验证已有邮箱再用 purpose: 'auth' 登录第二台设备，不踢掉原设备
    now += CODE_COOLDOWN_MS + 1000;
    const aSecondHarness = createClientHarness({
      getBaseUrl: () => server.url,
      getNow: () => now,
      deviceInfo: { platform: 'android', deviceLabel: 'a-second' },
    });
    const secondChal = await aSecondHarness.client.requestCode(a.email, 'auth');
    await aSecondHarness.client.verifyCode(secondChal.challengeId, readCapturedCode(a.email));
    expect(aSecondHarness.client.getState().identity?.subject).toBe(a.client.getState().identity?.subject);
    await a.client.refreshOverview();
    expect(a.client.getState().identity).toBeTruthy();

    // 2. 零代称建窝（仅带个人昵称），创建者 A 分享全部 5 种类型项目（默认 detail + audienceScope='nest'）
    const created = await a.nest.send({
      type: 'create',
      name: '一起变好',
      pet: 'cat',
      petName: '饭团',
      nickname: '小满',
    });
    const nestId = created.nestId!;
    await a.nest.publish(
      nestId,
      aChoices.map((ch) => ({ projectId: ch.id, visibility: 'detail', audienceScope: 'nest' })),
    );

    // 额外插入一条旧版受限分享（confirmed + percent），用于验证不会在新成员加入时被静默扩大公开
    const legacyProj = templateToChoice('a-legacy-proj', {
      name: '旧版私密项',
      iconId: 'collect/star',
      colorId: 'lavender',
      unit: '次',
      rule: { kind: 'daily', timesPerDay: 1 },
    });
    a.choices.push(legacyProj);
    await a.nest.publish(nestId, [{ projectId: legacyProj.id, visibility: 'percent', audienceScope: 'confirmed' }]);

    // 3. 仅创建者可邀请与撤回；预览仅返回基础信息与 memberCount，绝不泄露项目和进度
    const inv1 = await a.nest.send({ type: 'invite', nestId });
    expect(inv1.token).toMatch(/^[A-Z0-9]{8}$/);
    expect(inv1.token).toBeTruthy();
    const preview1 = await b.nest.send({ type: 'preview', token: inv1.token! });
    expect(preview1.preview?.name).toBe('一起变好');
    expect(preview1.preview?.memberCount).toBe(1);
    expect(JSON.stringify(preview1)).not.toContain('喝水');
    expect(JSON.stringify(preview1)).not.toContain('2000');

    // B 零代称加入（仅带个人昵称）
    await b.nest.send({ type: 'join', token: inv1.token!, nickname: '小雨' });
    await b.nest.refresh();
    // 一次性码已消耗，重复预览提示明确错误
    await expect(c.nest.send({ type: 'preview', token: inv1.token! })).rejects.toThrow(/已被使用|失效/);

    // 普通成员 B 无权邀请或撤回邀请（服务端 403 拒绝）
    await expect(b.nest.send({ type: 'invite', nestId })).rejects.toThrow(/创建者/);
    await expect(b.nest.send({ type: 'revokeInvite', nestId })).rejects.toThrow(/创建者/);

    // 4. 新成员 B 立即看到 A 分享的所有 5 个新版项目的名称和详细进度，且 A 的新版分享未被暂停
    const bNest = b.nest.getState().nests[0]!;
    expect(bNest.members.find((m) => m.owner)?.nickname).toBe('小满');
    const waterRow = bNest.rows.find((r) => r.template?.name === '喝水')!;
    expect(waterRow.participants[0]!.progress?.detail).toEqual({ value: 1200, target: 2000, unit: '毫升' });
    // 旧版 confirmed 分享在成员变动后必须保持暂停保护，不得静默扩大给 B
    await a.nest.refresh();
    const aLegacyGrant = a.client.getState().overview!.grants.find((g) => g.audienceScope !== 'nest')!;
    expect(aLegacyGrant.syncState).toBe('paused');
    const aOpenGrants = a.client.getState().overview!.grants.filter((g) => g.audienceScope === 'nest');
    expect(aOpenGrants).toHaveLength(5);
    expect(aOpenGrants.every((g) => g.syncState === 'active')).toBe(true);

    // 5. B 对 5 种类型项目一键「加入」：直接克隆同配置个人项目（含已有同名「喝水」时也不冲突）
    // 5a. 先模拟网络失败 + 幂等重试：本地只创建一个项目且复用同一 requestId
    b.setOnline(false);
    await expect(b.nest.joinRow!(nestId, waterRow.id)).rejects.toThrow();
    expect(b.createdDrafts).toHaveLength(1);
    expect(b.nest.pendingJoinFor?.(nestId, waterRow.id)).toBeTruthy();
    const clonedWaterId = b.createdDrafts[0]!.id;
    b.setOnline(true);
    const retryJoined = await b.nest.joinRow!(nestId, waterRow.id);
    expect(retryJoined.projectId).toBe(clonedWaterId);
    expect(b.createdDrafts).toHaveLength(1); // 绝不重复创建第二个本地项目
    expect(b.nest.pendingJoinFor?.(nestId, waterRow.id)).toBe(false);
    // 原有同名项目完全保留
    expect(b.choices.some((ch) => ch.id === 'b-existing-water')).toBe(true);
    expect(b.choices.some((ch) => ch.id === clonedWaterId)).toBe(true);

    // 5b. 一键加入其余 4 种类型项目
    for (const row of bNest.rows) {
      if (!row.template || row.id === waterRow.id) continue;
      await b.nest.joinRow!(nestId, row.id);
    }
    expect(b.createdDrafts).toHaveLength(5);
    expect(b.createdDrafts.map((d) => (d.draft as { rule: { kind: string } }).rule.kind).sort()).toEqual([
      'daily',
      'daily',
      'daily',
      'daily',
      'weeklyDays',
    ]);
    expect(
      b.createdDrafts
        .map((d) => (d.draft as { rule: { measure?: { mode?: string } } }).rule.measure?.mode ?? 'count')
        .sort(),
    ).toEqual(['amount', 'count', 'count', 'count', 'duration']);

    // 6. C 后续加入：成员变动不暂停 A 与 B 的分享；C 立即看到 A 和 B 的所有项目，且 A/B 继续正常同步
    const inv2 = await a.nest.send({ type: 'invite', nestId });
    const preview2 = await c.nest.send({ type: 'preview', token: inv2.token! });
    expect(preview2.preview?.memberCount).toBe(2);
    await c.nest.send({ type: 'join', token: inv2.token!, nickname: '阿杰' });
    await c.nest.refresh();
    const cWaterRow = c.nest.getState().nests[0]!.rows.find((r) => r.id === waterRow.id)!;
    expect(cWaterRow.participants).toHaveLength(2);

    // C 加入后，A 更新饮水进度，无需恢复确认直接同步成功，C 立刻看到最新进度
    const aMemberId = a.nest.getState().nests[0]!.me;
    aChoices[1]!.progress!.percent = 80;
    aChoices[1]!.progress!.detail!.value = 1600;
    await a.flow.retry('dataset-simp-a');
    await c.nest.refresh();
    expect(
      c.nest
        .getState()
        .nests[0]!.rows.find((r) => r.id === waterRow.id)!
        .participants.find((p) => p.memberId === aMemberId)!.progress?.detail?.value,
    ).toBe(1600);

    // 7. 自定义文字互动：80字以内支持中英文与表情、拒绝空白与超长、同 requestId 幂等不重复、推送不带正文、提醒偏好生效
    const customMsg = '喝水进度好棒 💧 今天也一起早睡呀！';
    await b.nest.send(
      {
        type: 'react',
        nestId,
        rowId: waterRow.id,
        memberId: aMemberId,
        reaction: 'encourage',
        text: customMsg,
      },
      'custom-msg-idemp-1',
    );
    // 同 requestId 重试幂等
    await b.nest.send(
      {
        type: 'react',
        nestId,
        rowId: waterRow.id,
        memberId: aMemberId,
        reaction: 'encourage',
        text: customMsg,
      },
      'custom-msg-idemp-1',
    );
    await expect(
      b.nest.send({
        type: 'react',
        nestId,
        rowId: waterRow.id,
        memberId: aMemberId,
        reaction: 'encourage',
        text: '   ',
      }),
    ).rejects.toThrow();
    await expect(
      b.nest.send({
        type: 'react',
        nestId,
        rowId: waterRow.id,
        memberId: aMemberId,
        reaction: 'encourage',
        text: '字'.repeat(81),
      }),
    ).rejects.toThrow();

    await a.nest.refresh();
    const aMsgs = a.nest.getState().nests[0]!.messages;
    expect(aMsgs.filter((m) => m.text === customMsg)).toHaveLength(1);

    // 推送队列与通知负载绝不包含自定义正文
    const pushRows = server.db.prepare('SELECT * FROM nest_push_queue').all();
    expect(JSON.stringify(pushRows)).not.toContain(customMsg);

    // 关闭提醒后 remind 仍被拒绝
    await a.nest.send({ type: 'preferences', allowReminders: false });
    await expect(
      b.nest.send({
        type: 'react',
        nestId,
        rowId: waterRow.id,
        memberId: aMemberId,
        reaction: 'remind',
      }),
    ).rejects.toThrow(/提醒/);

    // 8. 移除 C 后：C 立即失去读取与互动权限，A 与 B 的分享仍不暂停且正常同步
    const cMemberId = c.nest.getState().nests[0]!.me;
    await a.nest.send({ type: 'removeMember', nestId, memberId: cMemberId });
    await c.nest.refresh();
    expect(c.nest.getState().nests).toHaveLength(0);
    await expect(
      c.nest.send({
        type: 'react',
        nestId,
        rowId: waterRow.id,
        memberId: aMemberId,
        reaction: 'flower',
      }),
    ).rejects.toThrow();

    aChoices[1]!.progress!.percent = 100;
    aChoices[1]!.progress!.detail!.value = 2000;
    await a.flow.retry('dataset-simp-a');
    await b.nest.refresh();
    expect(
      b.nest
        .getState()
        .nests[0]!.rows.find((r) => r.id === waterRow.id)!
        .participants.find((p) => p.memberId === aMemberId)!.progress?.detail?.value,
    ).toBe(2000);

    // 9. 同账号换机分享体验：新手机登录后自动接管、创建本地项目副本并继续同步，无恢复中心或确认框。
    const makeSameAccountDevice = async (prefix: string, label: string, localChoice: NestChoice) => {
      now += CODE_COOLDOWN_MS + 1000;
      const { client } = createClientHarness({
        getBaseUrl: () => server.url,
        getNow: () => now,
        deviceInfo: { platform: 'ios', deviceLabel: label },
      });
      const chal = await client.requestCode('simp-a@example.test', 'auth');
      await client.verifyCode(chal.challengeId, readCapturedCode('simp-a@example.test'));
      const localChoices = [localChoice];
      let journal = emptyJournal();
      let seq = 0;
      const flow = createManualRecovery({
        client,
        choices: () => localChoices,
        scope: () => `dataset-${prefix}`,
        getToday: () => '2026-12-15',
        createProject: (draft) => {
          const id = `${prefix}-auto-${++seq}`;
          const template: SharedProjectTemplate = {
            name: draft.name,
            iconId: draft.iconId,
            colorId: draft.colorId,
            unit: draft.unit,
            rule: draft.rule,
          };
          localChoices.push(templateToChoice(id, template, 0));
          return { ok: true, id };
        },
        load: () => journal,
        save: (_k, next) => {
          journal = next;
        },
        id: () => `${prefix}-req-${++seq}`,
      });
      const nest = createAccountNestClient(
        client,
        flow,
        () => `dataset-${prefix}`,
        () => localChoices,
        () => `${prefix}-n-${++seq}`,
        () => () => {},
      );
      return { client, flow, nest, localChoices };
    };

    const dev2Choice: NestChoice = {
      id: 'dev2-run',
      name: '晨跑',
      iconId: 'sport/sneaker',
      kind: 'count',
      progress: { date: '2026-12-15', percent: 100, detail: { value: 1, target: 1, unit: '次' } },
    };
    const dev2 = await makeSameAccountDevice('dev2', 'iPhone-14-新机', dev2Choice);
    expect(dev2.client.getState().overview?.deviceRole).toBe('read_only');
    const automatic = await dev2.flow.autoSync('dataset-dev2');
    expect(automatic).toMatchObject({ selected: 5, created: 5, unresolved: 0 });
    expect(dev2.client.getState().overview?.deviceRole).toBe('sync_owner');
    expect(dev2.nest.getState().bindings).toHaveLength(5);
    expect(dev2.localChoices).toHaveLength(6);

    // 自动创建的副本保留服务端当期进度作为同步基线，新手机追加记录时不会把朋友看到的进度降回零。
    const autoStretch = dev2.localChoices.find((choice) => choice.name === '拉伸')!;
    autoStretch.progress = {
      date: '2026-12-15',
      percent: 33,
      detail: { value: 1, target: 3, unit: '次' },
    };
    await dev2.flow.retry('dataset-dev2');
    await b.nest.refresh();
    const continuedStretch = b.nest
      .getState()
      .nests[0]!.rows.find((row) => row.template?.name === '拉伸')!
      .participants.find((participant) => participant.memberId === aMemberId)!;
    expect(continuedStretch.progress).toMatchObject({
      percent: 100,
      detail: { value: 3, target: 3, unit: '次' },
    });

    // 接管完成后可以直接分享新项目，不再出现换机确认分支。
    await dev2.nest.publish(nestId, [{ projectId: dev2Choice.id, visibility: 'detail', audienceScope: 'nest' }]);
    const dev2Binding = dev2.nest.getState().bindings.find((b) => b.projectId === dev2Choice.id);
    expect(dev2Binding).toBeDefined();

    // 停止 dev2 的所有活跃分享后，第三台设备（无活跃分享，但 epoch > 0）可直接一键分享，无需确认
    for (const grant of dev2.client.getState().overview?.grants ?? []) {
      await dev2.nest.unshare(grant.nestId, grant.rowId);
    }
    const dev3Choice: NestChoice = {
      id: 'dev3-tea',
      name: '喝茶',
      iconId: 'hobby/tea',
      kind: 'count',
      progress: { date: '2026-12-15', percent: 100, detail: { value: 1, target: 1, unit: '杯' } },
    };
    const dev3 = await makeSameAccountDevice('dev3', 'iPhone-14-重装', dev3Choice);
    expect(dev3.client.getState().overview?.deviceRole).toBe('read_only');
    expect(dev3.client.getState().overview?.grants).toHaveLength(0);
    await dev3.nest.publish(nestId, [{ projectId: dev3Choice.id, visibility: 'detail', audienceScope: 'nest' }]);
    expect(dev3.client.getState().overview?.deviceRole).toBe('sync_owner');
    expect(dev3.nest.getState().bindings.some((b) => b.projectId === dev3Choice.id)).toBe(true);
  });
});
