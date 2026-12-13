import { daziRestoreGate } from '@/data/dazi/restoreGate';
import type { Command, Reply, Team } from '@/domain/dazi/contract';
import { validateProgress } from '@/domain/dazi/rules';
import { createDaziClient } from '@/services/dazi/client';
import type { DataEvent } from '@/services/events';

import { createInMemoryStorage, createPersonalCheckinsDb, makeProject } from './helpers';

const mockProjects = new Map<string, ReturnType<typeof makeProject>>();
const mockCheckins = createPersonalCheckinsDb();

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

jest.mock('@/data/repositories/projectRepo', () => ({
  projectRepo: {
    listEntities: () => [...mockProjects.values()],
    getEntity: (id: string) => mockProjects.get(id) ?? null,
  },
}));

jest.mock('@/data/db/client', () => ({
  getDatabase: () => mockCheckins.db,
}));

jest.mock('@/services/healthWaterService', () => ({
  waterBinding: () => null,
}));

describe('搭子离线撤权、断网隐藏、丢回执跨日归零、403 降级与备份恢复隔离', () => {
  let now = Date.UTC(2026, 11, 13, 2, 0, 0); // 2026-12-13 10:00 北京时间 (周日)
  let today = '2026-12-13';
  let datasetKey = 'ds-1';
  let storageCtx: ReturnType<typeof createInMemoryStorage>;

  beforeEach(() => {
    now = Date.UTC(2026, 11, 13, 2, 0, 0);
    today = '2026-12-13';
    datasetKey = 'ds-1';
    mockProjects.clear();
    mockCheckins.clear();
    storageCtx = createInMemoryStorage();
  });

  afterEach(() => {
    storageCtx.closeAll();
  });

  afterAll(() => {
    mockCheckins.close();
  });

  function teamActive(id = 'team1', patch: Partial<Team> = {}): Team {
    return {
      id,
      rule: { mode: 'common', theme: '运动', target: 3 },
      pet: 'dog',
      capacity: 2,
      version: 1,
      me: 'm1',
      phase: 'active',
      start: '2026-12-07',
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 1 },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: 2 },
      ],
      footprints: 2,
      todayCount: 2,
      weekTogether: true,
      received: ['小雨'],
      sent: ['小雨'],
      ...patch,
    };
  }

  it('离线撤权先停发并持久化待办，离线隐藏他人；无成功请求时不解封 offline', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '运动' }));
    mockCheckins.set('p1', []);
    let online = true;
    const kickReminders = jest.fn();
    const sentCommands: { requestId: string; command: Command }[] = [];
    let eventListener: ((e: DataEvent) => void) | null = null;

    const makeFetch = () =>
      (async (_url: string, init?: RequestInit) => {
        if (!online) throw new TypeError('Network request failed');
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        sentCommands.push(body);
        const reply: Reply = { subject: 'subj-a', teams: [teamActive()] };
        return { ok: true, status: 200, json: async () => reply } as Response;
      }) as typeof fetch;

    const client1 = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {};
      },
      subscribeAppState: () => () => {},
      fetchImpl: makeFetch(),
    });

    await client1.connect('code-a');
    await client1.confirm('team1', 1, { projectId: 'p1' });

    // 断网后触发 clear -> 必须抛中文异常、立即停本机、持久化待联网撤回、隐藏他人
    online = false;
    await expect(client1.send({ type: 'clear', teamId: 'team1' })).rejects.toThrow('待联网撤回');

    const offlineState = client1.getState();
    expect(offlineState.connected).toBe(true);
    expect(offlineState.offline).toBe(true);
    expect(offlineState.pendingRevocations).toBe(1);
    expect(offlineState.local.team1?.stopped).toBe(true);
    expect(offlineState.local.team1?.binding).toBeUndefined();
    expect(offlineState.teams[0].members).toEqual([
      { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 1 },
    ]);
    expect(offlineState.teams[0].received).toEqual([]);
    expect(offlineState.teams[0].todayCount).toBe(0);

    // 离线状态下又触发事件补扫且没有任何成功请求：不能清除 offline 或泄露他人缓存
    now += 1000;
    mockCheckins.get('p1')!.push({
      id: 'c-after-clear',
      projectId: 'p1',
      date: '2026-12-13',
      checkedAt: now,
      createdAt: now,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    eventListener!({ type: 'checkinChanged', projectId: 'p1', date: '2026-12-13' });
    await new Promise((r) => setTimeout(r, 20));
    expect(client1.getState().offline).toBe(true);
    expect(client1.getState().teams[0].members).toHaveLength(1);

    // 模拟重启应用后重新输入身份码（此时恢复联网）
    await client1.disconnect();
    online = true;
    sentCommands.length = 0;

    const client2 = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: makeFetch(),
    });

    await client2.connect('code-a');
    expect(client2.getState().pendingRevocations).toBe(0);
    expect(sentCommands.map((c) => c.command.type)).toEqual(['list', 'clear']);
  });

  it('丢回执周日 1 后记录改到周一，重连必须原子补发周日 0 + 周一 1 且通过 validateProgress', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '独立坚持' }));
    mockCheckins.set('p1', []);
    let failSync = false;
    const syncLog: { requestId: string; progress: Extract<Command, { type: 'sync' }>['progress'] }[] = [];

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        if (body.command.type === 'sync') {
          syncLog.push({ requestId: body.requestId, progress: body.command.progress });
          if (failSync) throw new TypeError('timeout');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 'subj-a', teams: [teamActive('team1', { rule: { mode: 'private' } })] }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-a');
    await client.confirm('team1', 1, { projectId: 'p1', weeklyDays: 3 });

    // 周日 (2026-12-13) 记录 1，发送但服务端已落库而回执丢失
    now += 1000;
    mockCheckins.set('p1', [
      {
        id: 'c-sun',
        projectId: 'p1',
        date: '2026-12-13',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    failSync = true;
    await client.refresh();
    expect(client.getState().offline).toBe(true);
    expect(syncLog).toHaveLength(1);
    const req1 = syncLog[0];
    expect(req1.progress).toEqual({
      revision: 1,
      days: [{ date: '2026-12-13', value: 1 }],
      percentages: [{ monday: '2026-12-07', value: 33 }],
    });

    // 同批未改时重试保持相同 requestId 与 revision
    await client.refresh();
    expect(syncLog).toHaveLength(2);
    expect(syncLog[1]).toEqual(req1);

    // 到周一 (2026-12-14) 48h 宽限期内把记录从周日改到周一（周日 0 + 周一 1），恢复网络刷新
    now = Date.UTC(2026, 11, 14, 2, 0, 0);
    today = '2026-12-14';
    mockCheckins.set('p1', [
      {
        id: 'c-mon',
        projectId: 'p1',
        date: '2026-12-14',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    failSync = false;
    await client.refresh();

    expect(syncLog).toHaveLength(3);
    const atomic = syncLog[2].progress;
    expect(atomic.revision).toBe(2);
    expect(atomic.days).toEqual([
      { date: '2026-12-13', value: 0 },
      { date: '2026-12-14', value: 1 },
    ]);
    expect(atomic.percentages).toEqual([
      { monday: '2026-12-07', value: 0 },
      { monday: '2026-12-14', value: 33 },
    ]);
    expect(validateProgress({ mode: 'private' }, '2026-12-07', atomic, now)).toBeNull();
    expect(client.getState().offline).toBe(false);
  });

  it('403 不注销会话、仅按队停止违规待发并保留服务端安全错误；仅 401 注销会话', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '运动' }));
    mockProjects.set('p2', makeProject({ id: 'p2', name: '阅读' }));
    mockCheckins.set('p1', []);
    mockCheckins.set('p2', []);

    let syncStatus = 200;
    let createForbidden = false;
    let listUnauthorized = false;

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        if (body.command.type === 'create' && createForbidden) {
          return {
            ok: false,
            status: 403,
            json: async () => ({ error: '最多同时创建 1 个小队' }),
          } as Response;
        }
        if (body.command.type === 'sync' && syncStatus === 403) {
          return {
            ok: false,
            status: 403,
            json: async () => ({ error: '该小队写入权限已被收回' }),
          } as Response;
        }
        if (body.command.type === 'list' && listUnauthorized) {
          return {
            ok: false,
            status: 401,
            json: async () => ({ error: 'invalid token' }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            subject: 'subj-a',
            teams: [teamActive('team1'), teamActive('team2')],
          }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-a');
    await client.confirm('team1', 1, { projectId: 'p1' });
    await client.confirm('team2', 1, { projectId: 'p2' });

    // 业务 403：创建超限不能断开现有所有队
    createForbidden = true;
    await expect(
      client.send({
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      }),
    ).rejects.toThrow('最多同时创建 1 个小队');
    expect(client.getState().connected).toBe(true);
    expect(client.getState().teams).toHaveLength(2);

    // 同步遇到 403：只停掉 team1 待发并保留 403 安全错误，team2 与会话保持在线
    now += 1000;
    mockCheckins.set('p1', [
      {
        id: 'c1',
        projectId: 'p1',
        date: '2026-12-13',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    syncStatus = 403;
    await client.refresh();
    expect(client.getState().connected).toBe(true);
    expect(client.getState().local.team1?.stopped).toBe(true);
    expect(client.getState().local.team2?.stopped).toBeUndefined();
    expect(client.getState().error).toBe('该小队写入权限已被收回');

    // 仅 401 才注销会话
    listUnauthorized = true;
    await client.refresh();
    expect(client.getState().connected).toBe(false);
    expect(client.getState().teams).toEqual([]);
  });

  it('切号、voteOwner、进行中 sync 遇恢复门控阻断提交与保留待联网撤回', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '运动' }));
    mockCheckins.set('p1', []);
    let failDelete = false;
    let resolveInFlightSync: (() => void) | null = null;
    const sentTypes: Command['type'][] = [];

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        sentTypes.push(body.command.type);
        if (body.command.type === 'deleteAccount' && failDelete) {
          throw new TypeError('offline');
        }
        if (body.command.type === 'sync' && resolveInFlightSync === null) {
          await new Promise<void>((resolve) => {
            resolveInFlightSync = resolve;
          });
        }
        if (auth === 'Bearer code-a') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ subject: 'subj-a', teams: [teamActive('team-a')] }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            subject: 'subj-b',
            teams: [
              teamActive('team-b', {
                members: [
                  { id: 'm1', alias: '阿杰', owner: false, status: 'confirmed', value: 0 },
                  { id: 'm2', alias: '小雪', owner: false, status: 'confirmed', value: 1 },
                ],
                succession: { until: now + 86_400_000, myVote: 'm2' },
              }),
            ],
          }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-a');
    await client.confirm('team-a', 1, { projectId: 'p1' });

    // 切号到 B 不残余 A 数据，且支持 voteOwner 普通 send
    await client.connect('code-b');
    expect(client.getState().teams.map((t) => t.id)).toEqual(['team-b']);
    expect(client.getState().local['team-a']).toBeUndefined();

    const voteReply = await client.send({ type: 'voteOwner', teamId: 'team-b', memberId: 'm2', version: 1 });
    expect(voteReply.teams[0].succession?.myVote).toBe('m2');
    expect(sentTypes).toContain('voteOwner');

    // 触发一笔进行中的 sync，在返回前触发备份恢复门控 -> 必须阻断旧 sync 落地
    await client.confirm('team-b', 1, { projectId: 'p1' });
    now += 1000;
    mockCheckins.set('p1', [
      {
        id: 'c-inflight',
        projectId: 'p1',
        date: '2026-12-13',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    const refreshPromise = client.refresh();
    await new Promise((r) => setTimeout(r, 15));
    expect(resolveInFlightSync).not.toBeNull();

    daziRestoreGate.beginRestore();
    datasetKey = 'ds-2';
    resolveInFlightSync!();
    daziRestoreGate.endRestore(true);
    await refreshPromise;

    // 恢复后旧绑定已被销毁，绝不能被恢复前的在途回执写回
    expect(client.getState().local['team-b']?.binding).toBeUndefined();

    // 离线 deleteAccount 后再恢复，待联网撤回仍保留并最终清库断开
    failDelete = true;
    await expect(client.send({ type: 'deleteAccount' })).rejects.toThrow('待联网撤回');
    expect(client.getState().pendingRevocations).toBe(1);
    daziRestoreGate.beginRestore();
    datasetKey = 'ds-3';
    daziRestoreGate.endRestore(true);
    expect(client.getState().pendingRevocations).toBe(1);

    failDelete = false;
    await client.refresh();
    expect(client.getState().connected).toBe(false);
    expect(storageCtx.dbs.has('subj-b')).toBe(false);
  });

  it('项目暂停时安全停发并清空旧 outbox，绝不在恢复联网后补发旧待发批次', async () => {
    const project = makeProject({ id: 'p1', name: '运动' });
    mockProjects.set('p1', project);
    mockCheckins.set('p1', []);

    let eventListener: ((e: DataEvent) => void) | null = null;
    let online = true;
    const syncCalls: Command[] = [];

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {};
      },
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        if (body.command.type === 'sync') {
          syncCalls.push(body.command);
          if (!online) throw new TypeError('offline');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 'subj-p', teams: [teamActive()] }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-p');
    await client.confirm('team1', 1, { projectId: 'p1' });

    // 断网产生一条待发 outbox
    online = false;
    now += 1000;
    mockCheckins.set('p1', [
      {
        id: 'c1',
        projectId: 'p1',
        date: '2026-12-13',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    await client.refresh();
    expect(syncCalls).toHaveLength(1);
    expect(client.getState().local.team1?.pending).toBe(true);

    // 离线期间暂停个人项目 -> 必须立即停发且清掉旧 outbox
    mockProjects.set('p1', { ...project, status: 'paused' });
    eventListener!({ type: 'projectChanged', projectId: 'p1' });
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getState().local.team1?.stopped).toBe(true);
    expect(client.getState().local.team1?.pending).toBeUndefined();

    // 恢复联网刷新：绝对不能再发出旧 outbox 的 sync
    online = true;
    await client.refresh();
    expect(syncCalls).toHaveLength(1);
  });

  it('先发后撤回并发竞态：打卡在途或排队中调用 clear，绝不误传或写回旧确认', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '运动' }));
    mockCheckins.set('p1', []);

    let resolveInFlightSync: (() => void) | null = null;
    const commandOrder: Command['type'][] = [];

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        commandOrder.push(body.command.type);
        if (body.command.type === 'sync' && resolveInFlightSync === null) {
          await new Promise<void>((resolve) => {
            resolveInFlightSync = resolve;
          });
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 'subj-race', teams: [teamActive()] }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-race');
    await client.confirm('team1', 1, { projectId: 'p1' });

    // 发起一笔在途 sync
    now += 1000;
    mockCheckins.set('p1', [
      {
        id: 'c-race',
        projectId: 'p1',
        date: '2026-12-13',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    const refreshPromise = client.refresh();
    await new Promise((r) => setTimeout(r, 15));
    expect(resolveInFlightSync).not.toBeNull();

    // 在 sync 尚未返回时立刻调用 clear：必须同步停发并持久撤回，在途 sync 返回后不得重新写入绑定或覆盖
    const clearPromise = client.send({ type: 'clear', teamId: 'team1' });
    expect(client.getState().local.team1?.stopped).toBe(true);
    expect(client.getState().local.team1?.binding).toBeUndefined();
    expect(client.getState().pendingRevocations).toBe(1);

    resolveInFlightSync!();
    await refreshPromise;
    await clearPromise;

    expect(client.getState().local.team1?.stopped).toBe(true);
    expect(client.getState().local.team1?.binding).toBeUndefined();
    expect(client.getState().pendingRevocations).toBe(0);
    expect(commandOrder).toContain('clear');
  });

  it('数据库读取异常时保留既有待发队列，不把异常当空记录清零，也不建立空基线', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '运动' }));
    mockCheckins.set('p1', []);
    let online = true;
    const syncPayloads: Extract<Command, { type: 'sync' }>['progress'][] = [];

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        if (body.command.type === 'sync') {
          syncPayloads.push(body.command.progress);
          if (!online) throw new TypeError('offline');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 'subj-dberr', teams: [teamActive()] }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-dberr');
    await client.confirm('team1', 1, { projectId: 'p1' });

    // 先断网产生一条真实待发记录（13 日 value=1）
    online = false;
    now += 1000;
    mockCheckins.set('p1', [
      {
        id: 'c1',
        projectId: 'p1',
        date: '2026-12-13',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    await client.refresh();
    expect(syncPayloads).toHaveLength(1);
    expect(client.getState().local.team1?.pending).toBe(true);

    // 模拟 SQLite 读取抛出异常后再刷新：待发箱不得被删除或改写成 0
    mockCheckins.setFailNextQuery(true);
    online = true;
    await client.refresh();
    expect(client.getState().error).toContain('读取本机记录失败');
    // 仍原样把之前的 1 发出去（或保留待发），绝不发 0 清零
    expect(syncPayloads.every((p) => p.days.every((d) => d.value === 1))).toBe(true);
    mockCheckins.setFailNextQuery(false);
  });
});
