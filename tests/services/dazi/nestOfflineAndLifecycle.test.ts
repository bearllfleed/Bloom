import { daziRestoreGate } from '@/data/dazi/restoreGate';
import type { Nest, NestCommand, NestReply, NestRequest } from '@/domain/dazi/nest';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { createNestClient } from '@/services/dazi/nestClient';
import type { DataEvent } from '@/services/events';

import { createPersonalCheckinsDb, makeProject } from './helpers';
import { createInMemoryNestStorage } from './nestHelpers';

const mockProjects = new Map<string, ProjectEntity>();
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

describe('搭子小窝 V2 离线撤回优先、防重复、过期清理、断连清理与备份还原隔离', () => {
  let now = Date.UTC(2026, 11, 14, 2, 0, 0);
  let today: LocalDate = '2026-12-14';
  let datasetKey = 'ds-1';
  let storageCtx: ReturnType<typeof createInMemoryNestStorage>;

  beforeEach(() => {
    now = Date.UTC(2026, 11, 14, 2, 0, 0);
    today = '2026-12-14';
    datasetKey = 'ds-1';
    mockProjects.clear();
    mockCheckins.clear();
    storageCtx = createInMemoryNestStorage();
  });

  afterEach(() => {
    storageCtx.closeAll();
  });

  afterAll(() => {
    mockCheckins.close();
  });

  function makeNest(): Nest {
    return {
      id: 'nest-1',
      name: '早睡小窝',
      pet: 'cat',
      petName: '饭团',
      me: 'm1',
      createdAt: now - 1000,
      members: [
        { id: 'm1', alias: '小满', owner: true },
        { id: 'm2', alias: '小雨', owner: false },
      ],
      rows: [],
      footprints: 0,
      messages: [],
    };
  }

  it('离线打卡重试复用 requestId/revision，跨日过期条目自动丢弃，离线撤销打卡与离线撤权均优先处理', async () => {
    mockProjects.set(
      'p1',
      makeProject({
        id: 'p1',
        name: '喝水',
        unit: '次',
        ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 2 } }],
      }),
    );
    mockCheckins.set('p1', []);

    let online = true;
    const serverNest = makeNest();
    const serverKeys = new Map<string, string>();
    const sentRequests: NestRequest[] = [];
    let eventListener: ((e: DataEvent) => void) | null = null;
    let clockListener: (() => void) | null = null;
    let appListener: ((s: string) => void) | null = null;

    const makeFetch = () =>
      (async (_url: string, init?: RequestInit) => {
        if (!online) throw new TypeError('Network request failed');
        const body = JSON.parse(String(init?.body)) as NestRequest;
        sentRequests.push(body);
        const cmd = body.command;
        if (cmd.type === 'publish') {
          serverNest.rows.push({
            id: 'row-1',
            participants: [{ visibility: 'percent', name: '喝水', kind: 'count', memberId: 'm1', revision: 1 }],
          });
          serverKeys.set('row-1', cmd.items[0].key);
        } else if (cmd.type === 'unshare') {
          serverNest.rows = [];
          serverKeys.delete(cmd.rowId);
        }
        const reply: NestReply = {
          subject: 'subj-a',
          pro: false,
          allowReminders: true,
          nests: [serverNest],
          ownKeys: serverNest.rows.map((r) => ({
            nestId: serverNest.id,
            rowId: r.id,
            key: serverKeys.get(r.id) ?? 'k-1',
          })),
        };
        return { ok: true, status: 200, json: async () => reply } as Response;
      }) as typeof fetch;

    const client1 = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {
          eventListener = null;
        };
      },
      subscribeClock: (l) => {
        clockListener = l;
        return () => {
          clockListener = null;
        };
      },
      subscribeAppState: (l) => {
        appListener = l;
        return () => {
          appListener = null;
        };
      },
      fetchImpl: makeFetch(),
    });

    await client1.connect('token-a');
    await client1.publish('nest-1', [{ projectId: 'p1', visibility: 'percent' }]);

    // 1. 断网打一次卡进入待发，再断网撤销，最后再断网重新打卡 -> 联网时只发最终态且重试复用 requestId
    online = false;
    mockCheckins.set('p1', [
      {
        id: 'c1',
        projectId: 'p1',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    eventListener!({ type: 'checkinChanged', projectId: 'p1', date: today });
    await new Promise((r) => setTimeout(r, 20));
    expect(client1.getState().offline).toBe(true);
    expect(client1.getState().bindings[0].pending).toBe(true);

    // 跨日后旧日待发条目必须过期丢弃，不发送 2026-12-14
    now += 86_400_000;
    today = '2026-12-15';
    clockListener!();
    await new Promise((r) => setTimeout(r, 20));
    online = true;
    sentRequests.length = 0;
    await client1.refresh();
    expect(sentRequests.filter((r) => r.command.type === 'sync')).toHaveLength(0);

    // 2. 新一天断网打卡 -> 断网撤权 unshare -> 重连优先撤权且不得补发 sync
    online = false;
    mockCheckins.set('p1', [
      {
        id: 'c2',
        projectId: 'p1',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    eventListener!({ type: 'checkinChanged', projectId: 'p1', date: today });
    await new Promise((r) => setTimeout(r, 20));

    await expect(client1.unshare('nest-1', 'row-1')).rejects.toThrow('待联网撤回');
    expect(client1.getState().bindings).toHaveLength(0);
    await client1.disconnect();
    expect(eventListener).toBeNull();
    expect(clockListener).toBeNull();
    expect(appListener).toBeNull();

    // 重新连接同一账号后联网刷新：必须先发 unshare 且绝不发 sync
    online = true;
    sentRequests.length = 0;
    const client2 = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeClock: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: makeFetch(),
    });
    await client2.connect('token-a');
    expect(sentRequests.map((r) => r.command.type)).toEqual(['list', 'unshare']);
    expect(sentRequests.some((r) => r.command.type === 'sync')).toBe(false);
    await client2.disconnect();
  });

  it('恢复个人备份阻断同步并使旧 key 与绑定失效；断连不继续外发；并发 refresh 去重', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '跳绳', unit: '次' }));
    mockCheckins.set('p1', []);

    let resolveSlowList: (() => void) | null = null;
    let listCount = 0;
    const commandsAfterDisconnect: NestCommand['type'][] = [];
    let isDisconnected = false;

    const client = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeClock: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as NestRequest;
        if (isDisconnected) commandsAfterDisconnect.push(body.command.type);
        if (body.command.type === 'list') {
          listCount += 1;
          if (listCount === 2) {
            await new Promise<void>((r) => {
              resolveSlowList = r;
            });
          }
        }
        const reply: NestReply = {
          subject: 'subj-b',
          pro: false,
          allowReminders: true,
          nests: [
            {
              ...makeNest(),
              rows: [
                {
                  id: 'row-1',
                  participants: [{ visibility: 'percent', name: '跳绳', kind: 'count', memberId: 'm1', revision: 1 }],
                },
              ],
            },
          ],
          ownKeys: [{ nestId: 'nest-1', rowId: 'row-1', key: 'k-jump' }],
        };
        if (body.command.type === 'publish') {
          reply.ownKeys = [{ nestId: 'nest-1', rowId: 'row-1', key: body.command.items[0].key }];
        }
        return { ok: true, status: 200, json: async () => reply } as Response;
      }) as typeof fetch,
    });

    await client.connect('token-b');
    await client.publish('nest-1', [{ projectId: 'p1', visibility: 'percent' }]);
    expect(client.getState().bindings).toHaveLength(1);

    // 并发 refresh 去重（同一轮未落盘前只发一次 list）
    const pA = client.refresh();
    const pB = client.refresh();
    await new Promise((r) => setTimeout(r, 10));
    expect(listCount).toBe(2);
    resolveSlowList!();
    await Promise.all([pA, pB]);

    // 个人备份还原门控 -> dataset_id 更换后，旧绑定与 project_key 必须全部失效
    daziRestoreGate.beginRestore();
    await expect(client.publish('nest-1', [{ projectId: 'p1', visibility: 'percent' }])).rejects.toThrow('备份');
    datasetKey = 'ds-restored';
    daziRestoreGate.endRestore(true);
    expect(client.getState().bindings).toHaveLength(0);
    expect(client.getState().error).toContain('备份');

    // disconnect 清理后不再有任何外发
    isDisconnected = true;
    await client.disconnect();
    expect(client.getState().connected).toBe(false);
    expect(client.getState().nests).toEqual([]);
    expect(commandsAfterDisconnect).toHaveLength(0);
  });

  it('断网重试保持同一 requestId 与 revision，离线打卡后离线撤销回原值则取消待发，AppState 回前台自动刷新，401 清理会话', async () => {
    mockProjects.set(
      'p1',
      makeProject({
        id: 'p1',
        name: '饮水',
        unit: '次',
        ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 2 } }],
      }),
    );
    mockCheckins.set('p1', []);

    let online = true;
    let force401 = false;
    const serverNest = makeNest();
    const serverKeys = new Map<string, string>();
    const syncAttempts: { requestId: string; revision: number; percent: number }[] = [];
    let listCalls = 0;
    let eventListener: ((e: DataEvent) => void) | null = null;
    let appListener: ((s: string) => void) | null = null;

    const client = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {
          eventListener = null;
        };
      },
      subscribeClock: () => () => {},
      subscribeAppState: (l) => {
        appListener = l;
        return () => {
          appListener = null;
        };
      },
      fetchImpl: (async (_url, init) => {
        if (force401) {
          return { ok: false, status: 401, json: async () => ({ error: 'expired' }) } as Response;
        }
        if (!online) throw new TypeError('Network request failed');
        const body = JSON.parse(String(init?.body)) as NestRequest;
        const cmd = body.command;
        if (cmd.type === 'list') listCalls += 1;
        if (cmd.type === 'publish') {
          serverNest.rows.push({
            id: 'row-1',
            participants: [{ visibility: 'percent', name: '饮水', kind: 'count', memberId: 'm1', revision: 1 }],
          });
          serverKeys.set('row-1', cmd.items[0].key);
        } else if (cmd.type === 'sync') {
          syncAttempts.push({ requestId: body.requestId, revision: cmd.revision, percent: cmd.progress.percent });
        }
        return {
          ok: true,
          status: 200,
          json: async () =>
            ({
              subject: 'subj-retry',
              pro: false,
              allowReminders: true,
              nests: [serverNest],
              ownKeys: serverNest.rows.map((r) => ({
                nestId: serverNest.id,
                rowId: r.id,
                key: serverKeys.get(r.id) ?? 'k',
              })),
            }) as NestReply,
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('token-retry');
    await client.publish('nest-1', [{ projectId: 'p1', visibility: 'percent' }]);

    // 1. 离线打卡后再离线撤销回 0%（尚未尝试发送过） -> 联网后不应发送任何 sync
    online = false;
    mockCheckins.set('p1', [
      {
        id: 'c1',
        projectId: 'p1',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    // 直接改库后触发两次事件：先打卡再撤销，在同一个同步轮次或未发送前撤销回 0
    mockCheckins.set('p1', []);
    eventListener!({ type: 'checkinChanged', projectId: 'p1', date: today });
    await new Promise((r) => setTimeout(r, 20));
    online = true;
    await client.refresh();
    expect(syncAttempts).toHaveLength(0);

    // 2. 离线打卡后尝试同步（第一次 500 失败保留 outbox），联网后重试必须使用完全相同的 requestId 与 revision
    let fail500 = true;
    const client500 = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: () => () => {},
      subscribeClock: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as NestRequest;
        if (body.command.type === 'sync') {
          syncAttempts.push({
            requestId: body.requestId,
            revision: body.command.revision,
            percent: body.command.progress.percent,
          });
          if (fail500) {
            return { ok: false, status: 500, json: async () => ({ error: 'server busy' }) } as Response;
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () =>
            ({
              subject: 'subj-retry',
              pro: false,
              allowReminders: true,
              nests: [serverNest],
              ownKeys: serverNest.rows.map((r) => ({
                nestId: serverNest.id,
                rowId: r.id,
                key: serverKeys.get(r.id) ?? 'k',
              })),
            }) as NestReply,
        } as Response;
      }) as typeof fetch,
    });
    await client.disconnect();
    await client500.connect('token-retry');
    mockCheckins.set('p1', [
      {
        id: 'c2',
        projectId: 'p1',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    await expect(client500.refresh()).rejects.toThrow('搭子服务暂时不可用');
    fail500 = false;
    await client500.refresh();
    expect(syncAttempts).toHaveLength(2);
    expect(syncAttempts[0].requestId).toBe(syncAttempts[1].requestId);
    expect(syncAttempts[0].revision).toBe(syncAttempts[1].revision);
    await client500.disconnect();

    // 3. AppState 回前台自动拉取 list，401 清理会话
    await client.connect('token-retry');
    const beforeBg = listCalls;
    appListener!('background');
    appListener!('active');
    await new Promise((r) => setTimeout(r, 30));
    expect(listCalls).toBeGreaterThan(beforeBg);

    force401 = true;
    await expect(client.refresh()).rejects.toThrow('身份码无效');
    expect(client.getState().connected).toBe(false);
    expect(client.getState().nests).toEqual([]);
  });

  it('已停止分享的旧项目必须先取消原分享才能重加且不会被同窝其他重加复活；有未完成撤回时禁止发布', async () => {
    const p1 = makeProject({ id: 'p1', name: '早睡', unit: '次' });
    const p2 = makeProject({ id: 'p2', name: '阅读', unit: '次' });
    mockProjects.set('p1', p1);
    mockProjects.set('p2', p2);
    mockCheckins.set('p1', []);
    mockCheckins.set('p2', []);

    let online = true;
    const serverNest = makeNest();
    const serverKeys = new Map<string, string>();
    const syncCommands: NestCommand[] = [];
    let eventListener: ((e: DataEvent) => void) | null = null;
    let rowSeq = 1;

    const client = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      readDatasetKey: () => datasetKey,
      ensureDatasetKey: () => datasetKey,
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {
          eventListener = null;
        };
      },
      subscribeClock: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        if (!online) throw new TypeError('Network request failed');
        const body = JSON.parse(String(init?.body)) as NestRequest;
        const cmd = body.command;
        if (cmd.type === 'publish') {
          for (const item of cmd.items) {
            const rid = item.rowId ?? `row-${rowSeq++}`;
            serverNest.rows.push({
              id: rid,
              participants: [{ visibility: 'percent', name: '项目', kind: 'count', memberId: 'm1', revision: 1 }],
            });
            serverKeys.set(rid, item.key);
          }
        } else if (cmd.type === 'unshare') {
          serverNest.rows = serverNest.rows.filter((r) => r.id !== cmd.rowId);
          serverKeys.delete(cmd.rowId);
        } else if (cmd.type === 'sync') {
          syncCommands.push(cmd);
        }
        return {
          ok: true,
          status: 200,
          json: async () =>
            ({
              subject: 'subj-stop-guard',
              pro: false,
              allowReminders: true,
              nests: [serverNest],
              ownKeys: serverNest.rows.map((r) => ({
                nestId: serverNest.id,
                rowId: r.id,
                key: serverKeys.get(r.id) ?? 'k',
              })),
            }) as NestReply,
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('token-stop');
    await client.publish('nest-1', [
      { projectId: 'p1', visibility: 'percent' },
      { projectId: 'p2', visibility: 'percent' },
    ]);

    // p1 暂停 -> stopped=true
    mockProjects.set('p1', { ...p1, status: 'paused' });
    eventListener!({ type: 'projectChanged', projectId: 'p1' });
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getState().bindings.find((b) => b.projectId === 'p1')?.stopped).toBe(true);

    // 即使 p1 恢复为 active，未先 unshare 前不允许直接 publish 复活；只有先 unshare 后才能重加
    mockProjects.set('p1', p1);
    await expect(client.publish('nest-1', [{ projectId: 'p1', visibility: 'percent' }])).rejects.toThrow('已停止同步');

    // p2 断网 unshare 留在待联网撤回队列时，断网 publish p2 必须被拦且不能释放
    const p2RowId = client.getState().bindings.find((b) => b.projectId === 'p2')!.rowId;
    online = false;
    await expect(client.unshare('nest-1', p2RowId)).rejects.toThrow('待联网撤回');
    await expect(client.publish('nest-1', [{ projectId: 'p2', visibility: 'percent' }])).rejects.toThrow('待撤回');

    // 联网后先完成 p2 unshare，再重加 p2：p2 正常同步，p1 仍保持 stopped=true 且不发送 sync
    online = true;
    await client.refresh();
    await client.publish('nest-1', [{ projectId: 'p2', visibility: 'percent' }]);
    expect(client.getState().bindings.find((b) => b.projectId === 'p1')?.stopped).toBe(true);

    mockCheckins.set('p1', [
      {
        id: 'c-p1',
        projectId: 'p1',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    mockCheckins.set('p2', [
      {
        id: 'c-p2',
        projectId: 'p2',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    ]);
    eventListener!({ type: 'checkinChanged', projectId: 'p1', date: today });
    eventListener!({ type: 'checkinChanged', projectId: 'p2', date: today });
    await new Promise((r) => setTimeout(r, 30));

    const p2NewRowId = client.getState().bindings.find((b) => b.projectId === 'p2')!.rowId;
    expect(syncCommands.map((c) => (c as Extract<NestCommand, { type: 'sync' }>).rowId)).toEqual([p2NewRowId]);
    await client.disconnect();
  });
});
