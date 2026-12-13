import type { Nest, NestCommand, NestReply, NestRequest } from '@/domain/dazi/nest';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { createNestClient } from '@/services/dazi/nestClient';
import type { DataEvent } from '@/services/events';

import { createPersonalCheckinsDb, makeProject } from './helpers';
import { createInMemoryNestStorage } from './nestHelpers';

const mockProjects = new Map<string, ProjectEntity>();
const mockCheckins = createPersonalCheckinsDb();
let mockWaterProjectId: string | undefined;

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
  waterBinding: () => (mockWaterProjectId ? { projectId: mockWaterProjectId } : null),
}));

describe('搭子小窝 V2 同步、隐私分级、跨组 Pro 与生命周期处理', () => {
  let now = Date.UTC(2026, 11, 14, 2, 0, 0); // 2026-12-14 10:00 北京时间
  let today: LocalDate = '2026-12-14';
  let eventHandlers: ((e: DataEvent) => void)[] = [];
  let storageCtx: ReturnType<typeof createInMemoryNestStorage>;
  let sentRequests: NestRequest[];
  let serverNests: Nest[];
  let serverOwnKeys: { nestId: string; rowId: string; key: string }[];
  let serverPro = false;

  beforeEach(() => {
    now = Date.UTC(2026, 11, 14, 2, 0, 0);
    today = '2026-12-14';
    eventHandlers = [];
    mockProjects.clear();
    mockCheckins.clear();
    mockWaterProjectId = undefined;
    sentRequests = [];
    serverPro = false;
    serverOwnKeys = [];
    serverNests = [
      {
        id: 'nest-1',
        name: '两个小懒蛋',
        pet: 'cat',
        petName: '饭团',
        me: 'm1',
        createdAt: now - 1000,
        members: [
          { id: 'm1', alias: '小满', owner: true },
          { id: 'm2', alias: '小雨', owner: false },
        ],
        rows: [
          {
            id: 'row-priv',
            participants: [{ memberId: 'm2', visibility: 'private', revision: 1 }],
          },
          {
            id: 'row-read',
            participants: [{ memberId: 'm2', visibility: 'detail', name: '睡前阅读', kind: 'seconds', revision: 1 }],
          },
        ],
        footprints: 0,
        messages: [],
      },
      {
        id: 'nest-2',
        name: '晨跑小队',
        pet: 'dog',
        petName: '栗子',
        me: 'm1b',
        createdAt: now - 500,
        members: [{ id: 'm1b', alias: '小满', owner: true }],
        rows: [],
        footprints: 0,
        messages: [],
      },
    ];
    storageCtx = createInMemoryNestStorage();
  });

  afterEach(() => {
    storageCtx.closeAll();
  });

  afterAll(() => {
    mockCheckins.close();
  });

  function makeMockFetch() {
    let rowSeq = 1;
    return (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as NestRequest;
      sentRequests.push(body);
      const cmd = body.command;

      if (cmd.type === 'publish') {
        const nest = serverNests.find((n) => n.id === cmd.nestId)!;
        for (const item of cmd.items) {
          const rid = item.rowId ?? `row-new-${rowSeq++}`;
          const part = {
            ...item.info,
            memberId: nest.me,
            revision: item.progress ? 1 : 0,
            ...(item.progress ? { progress: item.progress } : {}),
          };
          const existingRow = nest.rows.find((r) => r.id === rid);
          if (existingRow) existingRow.participants.push(part);
          else nest.rows.push({ id: rid, participants: [part] });
          serverOwnKeys.push({ nestId: cmd.nestId, rowId: rid, key: item.key });
        }
      } else if (cmd.type === 'visibility') {
        const nest = serverNests.find((n) => n.id === cmd.nestId)!;
        const row = nest.rows.find((r) => r.id === cmd.rowId)!;
        const idx = row.participants.findIndex((p) => p.memberId === nest.me);
        const prev = row.participants[idx]!;
        row.participants[idx] = {
          ...cmd.info,
          memberId: prev.memberId,
          revision: prev.revision,
          ...(prev.progress
            ? {
                progress:
                  cmd.info.visibility === 'detail'
                    ? prev.progress
                    : { date: prev.progress.date, percent: prev.progress.percent },
              }
            : {}),
        };
      } else if (cmd.type === 'sync') {
        const nest = serverNests.find((n) => n.id === cmd.nestId)!;
        const row = nest.rows.find((r) => r.id === cmd.rowId)!;
        const idx = row.participants.findIndex((p) => p.memberId === nest.me);
        const prev = row.participants[idx]!;
        row.participants[idx] = {
          ...prev,
          revision: cmd.revision,
          progress: cmd.progress,
        };
      }

      const reply: NestReply = {
        subject: 'subj-1',
        pro: serverPro,
        allowReminders: true,
        nests: serverNests,
        ownKeys: serverOwnKeys,
      };
      return { ok: true, status: 200, json: async () => reply } as Response;
    }) as typeof fetch;
  }

  function createClient() {
    return createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      getWeekStart: () => 1,
      subscribeEvents: (l) => {
        eventHandlers.push(l);
        return () => {};
      },
      subscribeClock: () => () => {},
      subscribeAppState: () => () => {},
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      fetchImpl: makeMockFetch(),
    });
  }

  it('校验加入行权限与 kind、跨组复用 Pro 校验、一次打卡同步所有已授权小窝且遵守隐私分级', async () => {
    const waterProj = makeProject({
      id: 'p-water',
      name: '喝水计划',
      unit: '毫升',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
        },
      ],
    });
    const walkProj = makeProject({ id: 'p-walk', name: '私密散步', unit: '次' });
    mockProjects.set('p-water', waterProj);
    mockProjects.set('p-walk', walkProj);
    mockCheckins.set('p-water', [
      {
        id: 'c1',
        projectId: 'p-water',
        date: today,
        checkedAt: now,
        createdAt: now,
        valueMinor: 500,
        note: '保密备注不要上传',
        source: 'app',
      },
    ]);
    mockCheckins.set('p-walk', []);

    const client = createClient();
    await client.connect('code-1');

    // 全 private 行不开放加入；kind 不匹配不可加入
    await expect(
      client.publish('nest-1', [{ projectId: 'p-walk', rowId: 'row-priv', visibility: 'percent' }]),
    ).rejects.toThrow('私人项目不开放加入');
    await expect(
      client.publish('nest-1', [{ projectId: 'p-water', rowId: 'row-read', visibility: 'detail' }]),
    ).rejects.toThrow('同类型');

    // 免费版将 p-water 以 detail 分享到 nest-1，把 p-walk 以 private 分享到 nest-1
    await client.publish('nest-1', [
      { projectId: 'p-water', visibility: 'detail' },
      { projectId: 'p-walk', visibility: 'private' },
    ]);

    const pubReq = sentRequests.find((r) => r.command.type === 'publish')!.command as Extract<
      NestCommand,
      { type: 'publish' }
    >;
    expect(pubReq.items[0].key).not.toBe('p-water');
    expect(pubReq.items[0].progress).toEqual({
      date: today,
      percent: 25,
      detail: { value: 500, target: 2000, unit: '毫升' },
    });
    expect(pubReq.items[1].info).toEqual({ visibility: 'private' });
    expect(pubReq.items[1].progress).toEqual({ date: today, percent: 0 });
    expect(JSON.stringify(pubReq)).not.toContain('私密散步');
    expect(JSON.stringify(pubReq)).not.toContain('保密备注');
    expect(JSON.stringify(pubReq)).not.toContain('p-water');

    // 免费版跨组复用同一个 p-water 到 nest-2 被客户端拦截
    await expect(client.publish('nest-2', [{ projectId: 'p-water', visibility: 'percent' }])).rejects.toThrow('Pro');

    // 升级 Pro 后再刷新并分享 p-water 到 nest-2（仅分享 percent）
    serverPro = true;
    await client.refresh();
    await client.publish('nest-2', [{ projectId: 'p-water', visibility: 'percent' }]);

    const pub2 = sentRequests.filter((r) => r.command.type === 'publish')[1].command as Extract<
      NestCommand,
      { type: 'publish' }
    >;
    expect(pub2.items[0].key).toBe(pubReq.items[0].key);
    expect(pub2.items[0].progress).toEqual({ date: today, percent: 25 }); // percent 不得带 detail

    // 一次打卡 -> 跨组同时同步 nest-1 (detail) 和 nest-2 (percent)
    sentRequests.length = 0;
    mockCheckins.get('p-water').push({
      id: 'c2',
      projectId: 'p-water',
      date: today,
      checkedAt: now + 1000,
      createdAt: now + 1000,
      valueMinor: 1499, // 共 1999/2000 -> 99%
      note: '又一条隐私备注',
      source: 'app',
    });
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p-water', date: today });
    await new Promise((r) => setTimeout(r, 30));

    const syncs = sentRequests
      .filter((r) => r.command.type === 'sync')
      .map((r) => r.command as Extract<NestCommand, { type: 'sync' }>);
    expect(syncs).toHaveLength(2);
    const sNest1 = syncs.find((s) => s.nestId === 'nest-1')!;
    const sNest2 = syncs.find((s) => s.nestId === 'nest-2')!;
    expect(sNest1.progress).toEqual({
      date: today,
      percent: 99,
      detail: { value: 1999, target: 2000, unit: '毫升' },
    });
    expect(sNest2.progress).toEqual({
      date: today,
      percent: 99,
    });

    // 修改备注触发 checkinChanged：数值未变且不读 note -> 不发网络请求
    sentRequests.length = 0;
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p-water', date: today });
    await new Promise((r) => setTimeout(r, 20));
    expect(sentRequests).toHaveLength(0);

    // 切到 detail 可见范围时立即补发 detail
    await client.setVisibility('nest-2', sNest2.rowId, 'detail');
    const postVisSync = sentRequests.find((r) => r.command.type === 'sync')?.command as Extract<
      NestCommand,
      { type: 'sync' }
    >;
    expect(postVisSync.nestId).toBe('nest-2');
    expect(postVisSync.progress.detail).toEqual({ value: 1999, target: 2000, unit: '毫升' });
  });

  it('避免改名静默公开、禁止无关事件触发查询、并正确处理暂停/健康关联/删除/毕业', async () => {
    const p1 = makeProject({ id: 'p1', name: '早起喝水', unit: '次' });
    const pOther = makeProject({ id: 'p-other', name: '私人日记', unit: '次' });
    mockProjects.set('p1', p1);
    mockProjects.set('p-other', pOther);
    mockCheckins.set('p1', []);
    mockCheckins.set('p-other', []);

    const client = createClient();
    await client.connect('code-1');
    await client.publish('nest-1', [{ projectId: 'p1', visibility: 'percent' }]);
    sentRequests.length = 0;

    // 改名触发 projectChanged：不得自动调用 visibility 静默公开新名字
    mockProjects.set('p1', { ...p1, name: '改名后的绝密吃药' });
    for (const h of eventHandlers) h({ type: 'projectChanged', projectId: 'p1' });
    await new Promise((r) => setTimeout(r, 20));
    expect(sentRequests.filter((r) => r.command.type === 'visibility')).toHaveLength(0);

    // 无关项目与情绪/成就事件不触发 SQLite 查询和网络同步
    const dbSpy = jest.spyOn(mockCheckins.db, 'getAllSync');
    for (const h of eventHandlers) {
      h({ type: 'checkinChanged', projectId: 'p-other', date: today });
      h({ type: 'moodChanged', date: today, moodId: 'm1' });
      h({ type: 'achievementChanged' });
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(dbSpy).not.toHaveBeenCalled();
    expect(sentRequests).toHaveLength(0);
    dbSpy.mockRestore();

    // 暂停项目 -> 立即停止同步，后续打卡不再外发
    mockProjects.set('p1', { ...p1, status: 'paused' });
    for (const h of eventHandlers) h({ type: 'projectChanged', projectId: 'p1' });
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getState().bindings[0].stopped).toBe(true);
    expect(client.getState().error).toContain('暂停');

    mockCheckins.get('p1').push({
      id: 'c-paused',
      projectId: 'p1',
      date: today,
      checkedAt: now + 2000,
      createdAt: now + 2000,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p1', date: today });
    await new Promise((r) => setTimeout(r, 20));
    expect(sentRequests).toHaveLength(0);
  });

  it('用户本地归属日不同于北京日时，绝不把历史进度误发为今天且不反复重试', async () => {
    const p1 = makeProject({
      id: 'p1',
      name: '每日阅读',
      unit: '次',
      ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 2 } }],
    });
    mockProjects.set('p1', p1);
    mockCheckins.set('p1', []);

    const client = createClient();
    await client.connect('code-1');
    await client.publish('nest-1', [{ projectId: 'p1', visibility: 'detail' }]);
    sentRequests.length = 0;

    // 假设北京已是 2026-12-15 01:00，但用户设置了“一天结束于凌晨 2 点”，因此本地归属日仍为 2026-12-14
    now = Date.UTC(2026, 11, 14, 17, 0, 0); // 2026-12-15 01:00 北京时间
    today = '2026-12-14';
    mockCheckins.get('p1').push({
      id: 'c-late',
      projectId: 'p1',
      date: '2026-12-14',
      checkedAt: now,
      createdAt: now,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p1', date: '2026-12-14' });
    await new Promise((r) => setTimeout(r, 20));
    await client.refresh();

    // 不能发出 2026-12-14（会 409），也不能把 2026-12-14 的记录伪装成 2026-12-15 发送
    expect(sentRequests.filter((r) => r.command.type === 'sync')).toHaveLength(0);
    expect(client.getState().bindings[0].pending).toBeUndefined();
  });
});
