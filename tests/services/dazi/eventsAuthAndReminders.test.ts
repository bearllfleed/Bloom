import type { Command, Reply, Team } from '@/domain/dazi/contract';
import type { PlannedNotice } from '@/domain/reminder';
import { createDaziClient } from '@/services/dazi/client';
import { daziReminderTransform } from '@/services/dazi/reminderTransform';
import type { DataEvent } from '@/services/events';
import { resetProjectData } from '@/services/projectData';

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

describe('搭子事件监听、前后台、授权变更与偏好/提醒替换', () => {
  let now = Date.UTC(2026, 11, 14, 2, 0, 0);
  let today = '2026-12-14';
  let eventListener: ((e: DataEvent) => void) | null = null;
  let appStateListener: ((s: string) => void) | null = null;
  let storageCtx: ReturnType<typeof createInMemoryStorage>;

  beforeEach(() => {
    now = Date.UTC(2026, 11, 14, 2, 0, 0);
    today = '2026-12-14';
    eventListener = null;
    appStateListener = null;
    mockProjects.clear();
    mockCheckins.clear();
    resetProjectData();
    daziReminderTransform.set(null);
    storageCtx = createInMemoryStorage();
  });

  afterEach(() => {
    daziReminderTransform.set(null);
    storageCtx.closeAll();
  });

  afterAll(() => {
    mockCheckins.close();
  });

  function makeTeam(patch: Partial<Team> = {}): Team {
    return {
      id: 't1',
      rule: { mode: 'common', theme: '运动', target: 3 },
      pet: 'cat',
      capacity: 2,
      version: 1,
      me: 'm1',
      phase: 'active',
      start: '2026-12-14',
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 0 },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: 0 },
      ],
      footprints: 0,
      todayCount: 0,
      weekTogether: false,
      received: [],
      sent: [],
      ...patch,
    };
  }

  it('仅消费 checkinChanged，不响应 moodChanged/achievementChanged，前台切回自动补扫，断开后彻底清理监听', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '跑步' }));
    mockCheckins.set('p1', []);

    const commands: Command[] = [];
    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {
          eventListener = null;
        };
      },
      subscribeAppState: (l) => {
        appStateListener = l;
        return () => {
          appStateListener = null;
        };
      },
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        commands.push(body.command);
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 's1', teams: [makeTeam()] }) as Reply,
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-1');
    await client.confirm('t1', 1, { projectId: 'p1' });
    commands.length = 0;

    eventListener!({ type: 'moodChanged', date: '2026-12-14', moodId: 'mood1' });
    eventListener!({ type: 'achievementChanged' });
    await new Promise((r) => setTimeout(r, 20));
    expect(commands).toHaveLength(0);

    now += 1000;
    mockCheckins.get('p1')!.push({
      id: 'c1',
      projectId: 'p1',
      date: '2026-12-14',
      checkedAt: now,
      createdAt: now,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    eventListener!({ type: 'checkinChanged', projectId: 'p1', date: '2026-12-14', insertedAt: now });
    await new Promise((r) => setTimeout(r, 20));
    expect(commands.map((c) => c.type)).toEqual(['sync']);

    commands.length = 0;
    appStateListener!('background');
    appStateListener!('active');
    await new Promise((r) => setTimeout(r, 20));
    expect(commands.map((c) => c.type)).toContain('list');

    // 断开清理
    await client.disconnect();
    expect(eventListener).toBeNull();
    expect(appStateListener).toBeNull();
  });

  it('非关联项目的 checkinChanged 不会触发无意义的记录读取或网络扫描', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '跑步' }));
    mockProjects.set('p-other', makeProject({ id: 'p-other', name: '未关联日记' }));
    mockCheckins.set('p1', []);
    mockCheckins.set('p-other', []);

    const dbSpy = jest.spyOn(mockCheckins.db, 'getAllSync');
    const commands: Command[] = [];
    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: (l) => {
        eventListener = l;
        return () => {
          eventListener = null;
        };
      },
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        commands.push(body.command);
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 's1', teams: [makeTeam()] }) as Reply,
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-1');
    await client.confirm('t1', 1, { projectId: 'p1' });
    dbSpy.mockClear();
    commands.length = 0;

    // 未关联项目 p-other 打卡 -> 绝不能触发 SQLite 扫描，也不触发网络
    mockCheckins.get('p-other').push({
      id: 'c-other',
      projectId: 'p-other',
      date: '2026-12-14',
      checkedAt: now + 1000,
      createdAt: now + 1000,
      valueMinor: 1,
      note: '私密',
      source: 'app',
    });
    eventListener!({ type: 'checkinChanged', projectId: 'p-other', date: '2026-12-14', insertedAt: now + 1000 });
    await new Promise((r) => setTimeout(r, 20));
    expect(dbSpy).not.toHaveBeenCalled();
    expect(commands).toHaveLength(0);
    dbSpy.mockRestore();
  });

  it('授权版本扩大或新轮开始时停止旧关联，仅允许本人重确认后从新基线同步', async () => {
    mockProjects.set('p1', makeProject({ id: 'p1', name: '跑步' }));
    mockCheckins.set('p1', []);

    let serverTeam = makeTeam({ phase: 'forming', start: undefined, version: 1 });
    const commands: Command[] = [];

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        commands.push(body.command);
        return {
          ok: true,
          status: 200,
          json: async () => ({ subject: 's1', teams: [serverTeam] }),
        } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-1');
    await client.confirm('t1', 1, { projectId: 'p1' });
    expect(client.getState().local.t1?.binding?.projectId).toBe('p1');

    serverTeam = makeTeam({
      phase: 'forming',
      start: undefined,
      version: 2,
      capacity: 3,
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'approved' },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed' },
        { id: 'm3', alias: '小熊', owner: false, status: 'approved' },
      ],
    });
    await client.refresh();
    expect(client.getState().local.t1?.binding).toBeUndefined();
    expect(commands.filter((c) => c.type === 'sync')).toHaveLength(0);
  });

  it('preferences 实现休息、折叠与本人现有提醒替换，安静时段/休息/达标/无原提醒均不增发且未支持时报错', async () => {
    mockProjects.set(
      'p1',
      makeProject({
        id: 'p1',
        name: '跑步',
        reminders: [
          { id: 'r-quiet', time: '23:00', enabled: true },
          { id: 'r-day', time: '09:30', enabled: true },
          { id: 'r-eve', time: '20:00', enabled: true },
        ],
      }),
    );
    mockProjects.set('p-norem', makeProject({ id: 'p-norem', name: '无提醒项目', reminders: [] }));
    mockProjects.set(
      'p2',
      makeProject({
        id: 'p2',
        name: '早睡',
        reminders: [{ id: 'r2', time: '21:00', enabled: true }],
      }),
    );

    const kickReminders = jest.fn();
    const t1 = makeTeam({ id: 't1' });
    const t2 = makeTeam({ id: 't2', rule: { mode: 'private' } });

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders,
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({ subject: 's1', teams: [t1, t2] }),
      })) as typeof fetch,
    });

    await client.connect('code-1');

    await expect(client.preferences('t1', { reminder: true })).rejects.toThrow('关联');
    await expect(client.preferences('t1', { unknown: true } as never)).rejects.toThrow('不支持');

    await client.confirm('t2', 1, { projectId: 'p-norem', weeklyDays: 3 });
    await expect(client.preferences('t2', { reminder: true })).rejects.toThrow('提醒时间');

    await client.confirm('t1', 1, { projectId: 'p1' });
    await client.confirm('t2', 1, { projectId: 'p2', weeklyDays: 3 });
    await client.preferences('t1', { reminder: true, collapsed: true });
    await client.preferences('t2', { reminder: true });

    expect(client.getState().local.t1?.collapsed).toBe(true);
    expect(client.getState().local.t1?.reminder).toBe(true);

    const baseNotices: PlannedNotice[] = [
      {
        id: 'n1',
        projectId: 'p1',
        focusId: 'p1',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '07:30',
        title: '跑步',
        body: '该去跑步啦',
      },
      {
        id: 'n2',
        projectId: 'p1',
        focusId: 'p1',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '09:30',
        title: '跑步',
        body: '该去跑步啦',
      },
      {
        id: 'n3',
        projectId: 'p1',
        focusId: 'p1',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '09:30',
        repeat: true,
        title: '跑步',
        body: '重复',
      },
      {
        id: 'n4',
        projectId: 'p2',
        focusId: 'p2',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '21:00',
        title: '早睡',
        body: '该去早睡啦',
      },
      {
        id: 'n5',
        projectId: null,
        focusId: 'p1',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '21:30',
        title: '晚间汇总',
        body: '汇总',
      },
    ];

    const transformed = daziReminderTransform.apply(baseNotices);
    expect(transformed).toHaveLength(baseNotices.length);
    expect(transformed[0].title).toBe('跑步');
    expect(transformed[1].title).toBe('Bloom');
    expect(transformed[1].body).toBe('有空的话，给自己留几分钟。');
    expect(transformed[2].title).toBe('跑步');
    expect(transformed[3].title).toBe('早睡');
    expect(transformed[4].title).toBe('晚间汇总');

    await client.preferences('t1', { resting: true });
    expect(client.getState().local.t1?.resting).toBe(true);
    const rested = daziReminderTransform.apply(baseNotices);
    expect(rested[1].title).toBe('跑步');
    expect(rested[3].title).toBe('Bloom');
  });

  it('各自 100%、共同目标达标、挑战未开始/超结束日/已过期状态均保留原个人提醒', async () => {
    mockProjects.set(
      'p-priv',
      makeProject({ id: 'p-priv', name: '散步', reminders: [{ id: 'r1', time: '10:00', enabled: true }] }),
    );
    mockProjects.set(
      'p-comm',
      makeProject({ id: 'p-comm', name: '游泳', reminders: [{ id: 'r2', time: '11:00', enabled: true }] }),
    );
    mockProjects.set(
      'p-chal',
      makeProject({ id: 'p-chal', name: '阅读挑战', reminders: [{ id: 'r3', time: '12:00', enabled: true }] }),
    );

    const tPriv = makeTeam({
      id: 't-priv',
      rule: { mode: 'private' },
      start: '2026-12-14',
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 100 },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: 50 },
      ],
    });
    const tComm = makeTeam({
      id: 't-comm',
      rule: { mode: 'common', theme: '运动', target: 3 },
      start: '2026-12-14',
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 3 },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: 1 },
      ],
    });
    const tChal = makeTeam({
      id: 't-chal',
      rule: { mode: 'challenge', theme: '阅读', length: 7, unit: 'days', target: 5 },
      start: '2026-12-15', // 挑战明天才开始
      end: '2026-12-21',
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'confirmed', value: 0 },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed', value: 0 },
      ],
    });

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: () => () => {},
      subscribeAppState: () => () => {},
      fetchImpl: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({ subject: 's1', teams: [tPriv, tComm, tChal] }),
      })) as typeof fetch,
    });

    await client.connect('code-1');
    await client.confirm('t-priv', 1, { projectId: 'p-priv', weeklyDays: 3 });
    await client.confirm('t-comm', 1, { projectId: 'p-comm' });
    await client.confirm('t-chal', 1, { projectId: 'p-chal' });
    await client.preferences('t-priv', { reminder: true });
    await client.preferences('t-comm', { reminder: true });
    await client.preferences('t-chal', { reminder: true });

    const notices: PlannedNotice[] = [
      // 本周各自100%已达标 -> 保留原提醒；下周(12-21)未达标 -> 替换
      {
        id: 'a1',
        projectId: 'p-priv',
        focusId: 'p-priv',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '10:00',
        title: '散步',
        body: '原散步',
      },
      {
        id: 'a2',
        projectId: 'p-priv',
        focusId: 'p-priv',
        date: '2026-12-21',
        wallDate: '2026-12-21',
        time: '10:00',
        title: '散步',
        body: '下周散步',
      },
      // 本周共同目标 3/3 已达标 -> 保留原提醒
      {
        id: 'b1',
        projectId: 'p-comm',
        focusId: 'p-comm',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '11:00',
        title: '游泳',
        body: '原游泳',
      },
      // 挑战未到开始日(12-14 < 12-15) -> 保留；挑战期内(12-15) -> 替换；超结束日(12-22 > 12-21) -> 保留
      {
        id: 'c1',
        projectId: 'p-chal',
        focusId: 'p-chal',
        date: '2026-12-14',
        wallDate: '2026-12-14',
        time: '12:00',
        title: '阅读挑战',
        body: '未开始',
      },
      {
        id: 'c2',
        projectId: 'p-chal',
        focusId: 'p-chal',
        date: '2026-12-15',
        wallDate: '2026-12-15',
        time: '12:00',
        title: '阅读挑战',
        body: '进行中',
      },
      {
        id: 'c3',
        projectId: 'p-chal',
        focusId: 'p-chal',
        date: '2026-12-22',
        wallDate: '2026-12-22',
        time: '12:00',
        title: '阅读挑战',
        body: '已结束',
      },
    ];

    const out = daziReminderTransform.apply(notices);
    expect(out[0].title).toBe('散步');
    expect(out[1].title).toBe('Bloom');
    expect(out[2].title).toBe('游泳');
    expect(out[3].title).toBe('阅读挑战');
    expect(out[4].title).toBe('Bloom');
    expect(out[5].title).toBe('阅读挑战');

    // 时间推进到挑战已结束后（即使服务端快照仍缓存为 phase='active'），过期挑战也不得换文案
    now = Date.UTC(2026, 11, 25, 2, 0, 0);
    const expiredOut = daziReminderTransform.apply([
      {
        id: 'c4',
        projectId: 'p-chal',
        focusId: 'p-chal',
        date: '2026-12-25',
        wallDate: '2026-12-25',
        time: '12:00',
        title: '阅读挑战',
        body: '过期后',
      },
    ]);
    expect(expiredOut[0].title).toBe('阅读挑战');
  });
});
