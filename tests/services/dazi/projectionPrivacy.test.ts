import type { Command, Reply, Team } from '@/domain/dazi/contract';
import { validateProgress } from '@/domain/dazi/rules';
import type { CheckinRecord } from '@/domain/types';
import { createDaziClient } from '@/services/dazi/client';
import type { DataEvent } from '@/services/events';

import { createInMemoryStorage, createPersonalCheckinsDb, makeProject } from './helpers';

const mockProjects = new Map<string, ReturnType<typeof makeProject>>();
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
  waterBinding: () => (mockWaterProjectId ? { projectId: mockWaterProjectId } : null),
}));

describe('搭子投影隐私、基线隔离与健康关联禁入', () => {
  let now = Date.UTC(2026, 11, 14, 2, 0, 0); // 2026-12-14 10:00 北京时间 (周一)
  let today = '2026-12-14';
  let eventHandlers: ((e: DataEvent) => void)[] = [];
  let storageCtx: ReturnType<typeof createInMemoryStorage>;
  let sentRequests: { requestId: string; command: Command }[];

  beforeEach(() => {
    now = Date.UTC(2026, 11, 14, 2, 0, 0);
    today = '2026-12-14';
    eventHandlers = [];
    mockProjects.clear();
    mockCheckins.clear();
    mockWaterProjectId = undefined;
    sentRequests = [];
    storageCtx = createInMemoryStorage();
  });

  afterEach(() => {
    storageCtx.closeAll();
  });

  afterAll(() => {
    mockCheckins.close();
  });

  function makeTeam(patch: Partial<Team> = {}): Team {
    return {
      id: 'team1',
      rule: { mode: 'private' },
      pet: 'cat',
      capacity: 2,
      version: 1,
      me: 'm1',
      phase: 'forming',
      members: [
        { id: 'm1', alias: '小满', owner: true, status: 'approved' },
        { id: 'm2', alias: '小雨', owner: false, status: 'confirmed' },
      ],
      footprints: 0,
      todayCount: 0,
      weekTogether: false,
      received: [],
      sent: [],
      ...patch,
    };
  }

  it('禁止健康关联项目、错单位项目、非法目标并能在绑定后切健康时立即停发且保留停止原因', async () => {
    mockProjects.set('p-water', makeProject({ id: 'p-water', name: '喝水' }));
    mockProjects.set('p-walk', makeProject({ id: 'p-walk', name: '散步' }));
    mockProjects.set(
      'p-read',
      makeProject({
        id: 'p-read',
        name: '阅读',
        ruleVersions: [
          {
            effectiveFrom: '2026-12-01',
            rule: { kind: 'daily', timesPerDay: 1, measure: { mode: 'duration', precision: 0 } },
          },
        ],
      }),
    );
    mockWaterProjectId = 'p-water';

    const teamChallengeSeconds = makeTeam({
      id: 'team-sec',
      rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36000 },
    });

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: (l) => {
        eventHandlers.push(l);
        return () => {};
      },
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        sentRequests.push(body);
        const reply: Reply = {
          subject: 'subj-1',
          teams: [makeTeam(), teamChallengeSeconds],
        };
        if (body.command.type === 'confirm') {
          const confirmedId = body.command.teamId;
          reply.teams = reply.teams.map((t) =>
            t.id === confirmedId
              ? {
                  ...t,
                  phase: 'active',
                  start: today,
                  members: [
                    { id: 'm1', alias: '小满', owner: true, status: 'confirmed' },
                    { id: 'm2', alias: '小雨', owner: false, status: 'confirmed' },
                  ],
                }
              : t,
          );
        }
        return { ok: true, status: 200, json: async () => reply } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-1');

    const choices = client.projects();
    expect(choices.find((c) => c.id === 'p-water')?.unavailable).toContain('健康');
    expect(choices.find((c) => c.id === 'p-walk')?.unavailable).toBeUndefined();

    await expect(client.confirm('team1', 1, { projectId: 'p-water', weeklyDays: 3 })).rejects.toThrow('健康');
    await expect(client.confirm('team1', 1, { projectId: 'p-walk', weeklyDays: 0 })).rejects.toThrow('1 到 7');
    await expect(client.confirm('team1', 1, { projectId: 'p-walk', weeklyDays: 8 })).rejects.toThrow('1 到 7');
    await expect(client.confirm('team-sec', 1, { projectId: 'p-walk' })).rejects.toThrow('不匹配');

    await client.confirm('team1', 1, { projectId: 'p-walk', weeklyDays: 3 });
    expect(client.getState().local.team1?.binding).toEqual({ projectId: 'p-walk', weeklyDays: 3 });

    // 之后该个人项目突然开启了健康关联 -> waterChanged 立即停发且错误不被清空
    mockWaterProjectId = 'p-walk';
    for (const h of eventHandlers) h({ type: 'waterChanged' });
    await new Promise((r) => setTimeout(r, 20));
    expect(client.getState().local.team1?.stopped).toBe(true);
    expect(client.getState().local.team1?.binding).toBeUndefined();
    expect(client.getState().error).toContain('健康');
  });

  it('只同步收到开局快照建立基线后的新记录，编辑或恢复旧记录绝不倒灌，private 严格通过 validateProgress', async () => {
    const project = makeProject({ id: 'p-walk', name: '散步每天30分' });
    mockProjects.set('p-walk', project);
    const oldRecord: CheckinRecord = {
      id: 'c-old',
      projectId: 'p-walk',
      date: '2026-12-14',
      checkedAt: now - 10_000,
      createdAt: now - 10_000,
      valueMinor: 1,
      note: '旧备注',
      source: 'app',
    };
    mockCheckins.set('p-walk', [oldRecord]);

    let serverPhase: Team['phase'] = 'forming';
    let serverStart: string | undefined;

    const client = createDaziClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v1/dazi' }),
      storage: storageCtx.storage,
      getNow: () => now,
      getToday: () => today,
      kickReminders: jest.fn(),
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      subscribeEvents: (l) => {
        eventHandlers.push(l);
        return () => {};
      },
      subscribeAppState: () => () => {},
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { requestId: string; command: Command };
        sentRequests.push(body);
        const team = makeTeam({
          phase: serverPhase,
          start: serverStart,
          members: [
            { id: 'm1', alias: '小满', owner: true, status: 'confirmed' },
            { id: 'm2', alias: '小雨', owner: false, status: serverPhase === 'forming' ? 'approved' : 'confirmed' },
          ],
        });
        return { ok: true, status: 200, json: async () => ({ subject: 'subj-1', teams: [team] }) } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-1');
    await client.confirm('team1', 1, { projectId: 'p-walk', weeklyDays: 3 });

    now += 1000;
    mockCheckins.get('p-walk')!.push({
      id: 'c-forming',
      projectId: 'p-walk',
      date: '2026-12-14',
      checkedAt: now,
      createdAt: now,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p-walk', date: '2026-12-14' });
    await new Promise((r) => setTimeout(r, 20));
    expect(sentRequests.filter((r) => r.command.type === 'sync')).toHaveLength(0);

    now += 1000;
    serverPhase = 'active';
    serverStart = '2026-12-14';
    await client.refresh();
    expect(sentRequests.filter((r) => r.command.type === 'sync')).toHaveLength(0);

    oldRecord.valueMinor = 5;
    oldRecord.note = '改了旧备注';
    mockCheckins.flush('p-walk');
    mockCheckins.get('p-walk').push({
      id: 'c-restored-old',
      projectId: 'p-walk',
      date: '2026-12-14',
      checkedAt: now - 50_000,
      createdAt: now - 50_000,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p-walk', date: '2026-12-14' });
    await new Promise((r) => setTimeout(r, 20));
    expect(sentRequests.filter((r) => r.command.type === 'sync')).toHaveLength(0);

    now += 1000;
    mockCheckins.get('p-walk')!.push(
      {
        id: 'c-new-1',
        projectId: 'p-walk',
        date: '2026-12-14',
        checkedAt: now,
        createdAt: now,
        valueMinor: 1,
        note: '秘密日记',
        source: 'app',
      },
      {
        id: 'c-new-2',
        projectId: 'p-walk',
        date: '2026-12-14',
        checkedAt: now + 10,
        createdAt: now + 10,
        valueMinor: 1,
        note: null,
        source: 'app',
      },
    );
    for (const h of eventHandlers) h({ type: 'checkinChanged', projectId: 'p-walk', date: '2026-12-14' });
    await new Promise((r) => setTimeout(r, 20));

    let syncs = sentRequests.filter((r) => r.command.type === 'sync');
    expect(syncs).toHaveLength(1);
    const firstSync = syncs[0].command as Extract<Command, { type: 'sync' }>;
    expect(firstSync.progress).toEqual({
      revision: 1,
      days: [{ date: '2026-12-14', value: 1 }],
      percentages: [{ monday: '2026-12-14', value: 33 }],
    });
    expect(validateProgress({ mode: 'private' }, serverStart, firstSync.progress, now)).toBeNull();
    const rawJson = JSON.stringify(firstSync);
    expect(rawJson).not.toContain('散步');
    expect(rawJson).not.toContain('秘密日记');
    expect(rawJson).not.toContain('weeklyDays');
    expect(rawJson).not.toContain('p-walk');

    now += 86_400_000;
    today = '2026-12-15';
    mockCheckins.get('p-walk')!.push({
      id: 'c-tue',
      projectId: 'p-walk',
      date: '2026-12-15',
      checkedAt: now,
      createdAt: now,
      valueMinor: 1,
      note: null,
      source: 'app',
    });
    await client.refresh();
    syncs = sentRequests.filter((r) => r.command.type === 'sync');
    expect(syncs).toHaveLength(2);
    const secondProgress = (syncs[1].command as Extract<Command, { type: 'sync' }>).progress;
    expect(secondProgress).toEqual({
      revision: 2,
      days: [{ date: '2026-12-15', value: 1 }],
      percentages: [{ monday: '2026-12-14', value: 67 }],
    });
    expect(validateProgress({ mode: 'private' }, serverStart, secondProgress, now)).toBeNull();

    mockCheckins.set(
      'p-walk',
      mockCheckins.get('p-walk')!.filter((c) => c.id !== 'c-tue'),
    );
    await client.refresh();
    syncs = sentRequests.filter((r) => r.command.type === 'sync');
    expect(syncs).toHaveLength(3);
    const thirdProgress = (syncs[2].command as Extract<Command, { type: 'sync' }>).progress;
    expect(thirdProgress).toEqual({
      revision: 3,
      days: [{ date: '2026-12-15', value: 0 }],
      percentages: [{ monday: '2026-12-14', value: 33 }],
    });
    expect(validateProgress({ mode: 'private' }, serverStart, thirdProgress, now)).toBeNull();

    await client.refresh();
    expect(sentRequests.filter((r) => r.command.type === 'sync')).toHaveLength(3);
  });

  it('挑战秒数模式按实际专注秒数合计并支持跨日与撤销回落', async () => {
    mockProjects.set(
      'p-read',
      makeProject({
        id: 'p-read',
        name: '专注阅读',
        ruleVersions: [
          {
            effectiveFrom: '2026-12-01',
            rule: { kind: 'daily', timesPerDay: 1, measure: { mode: 'duration', precision: 0 } },
          },
        ],
      }),
    );
    mockCheckins.set('p-read', []);

    const rule = { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36000 } as const;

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
        sentRequests.push(body);
        const team = makeTeam({
          id: 'team-read',
          rule,
          phase: 'active',
          start: '2026-12-14',
          members: [
            { id: 'm1', alias: '小满', owner: true, status: 'confirmed' },
            { id: 'm2', alias: '小雨', owner: false, status: 'confirmed' },
          ],
        });
        return { ok: true, status: 200, json: async () => ({ subject: 'subj-1', teams: [team] }) } as Response;
      }) as typeof fetch,
    });

    await client.connect('code-1');
    await client.confirm('team-read', 1, { projectId: 'p-read' });

    now += 86_400_000;
    today = '2026-12-15';
    mockCheckins.set('p-read', [
      {
        id: 'focus1:2026-12-14',
        projectId: 'p-read',
        date: '2026-12-14',
        checkedAt: now,
        createdAt: now,
        valueMinor: 615,
        sessionId: 'focus1',
        note: null,
        source: 'app',
      },
      {
        id: 'focus1:2026-12-15',
        projectId: 'p-read',
        date: '2026-12-15',
        checkedAt: now,
        createdAt: now,
        valueMinor: 925,
        sessionId: 'focus1',
        note: null,
        source: 'app',
      },
    ]);
    await client.refresh();

    const syncs = sentRequests.filter((r) => r.command.type === 'sync');
    expect(syncs).toHaveLength(1);
    const p = (syncs[0].command as Extract<Command, { type: 'sync' }>).progress;
    expect(p.percentages).toBeUndefined();
    expect(p.days).toEqual([
      { date: '2026-12-14', value: 615 },
      { date: '2026-12-15', value: 925 },
    ]);
    expect(validateProgress(rule, '2026-12-14', p, now)).toBeNull();

    mockCheckins.set(
      'p-read',
      mockCheckins.get('p-read')!.filter((c) => c.date !== '2026-12-14'),
    );
    await client.refresh();
    const syncs2 = sentRequests.filter((r) => r.command.type === 'sync');
    expect(syncs2).toHaveLength(2);
    const p2 = (syncs2[1].command as Extract<Command, { type: 'sync' }>).progress;
    expect(p2.days).toEqual([{ date: '2026-12-14', value: 0 }]);
    expect(validateProgress(rule, '2026-12-14', p2, now)).toBeNull();
  });
});
