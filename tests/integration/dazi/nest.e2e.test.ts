/**
 * 搭子小窝 V2 多客户端 HTTP 端到端集成测试
 * （多真实 createNestClient + 真实 node:sqlite + 真实 server/dazi/http.ts POST /v2/dazi loopback）。
 */
import http from 'node:http';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { NestClient, NestRequest } from '@/domain/dazi/nest';
import type { CheckinRecord, LocalDate, ProjectEntity } from '@/domain/types';
import { createNestClient } from '@/services/dazi/nestClient';
import type { FetchLike } from '@/services/dazi/transport';
import type { DataEvent } from '@/services/events';
import { startDaziServer, type RunningDaziServer } from '../../../server/dazi/http';

import { makeProject } from '../../services/dazi/helpers';
import { createInMemoryNestStorage } from '../../services/dazi/nestHelpers';

const mockProjects = new Map<string, ProjectEntity>();
const mockPersonalDb = new DatabaseSync(':memory:');
mockPersonalDb.exec(`
  CREATE TABLE checkins (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    date TEXT NOT NULL,
    checked_at INTEGER NOT NULL,
    value_minor INTEGER NOT NULL DEFAULT 1,
    note TEXT,
    source TEXT NOT NULL DEFAULT 'app',
    created_at INTEGER NOT NULL,
    session_id TEXT
  );
  CREATE INDEX idx_checkins_project_date ON checkins (project_id, date);
`);

const mockCheckins = {
  clear() {
    mockPersonalDb.exec('DELETE FROM checkins');
  },
  set(projectId: string, rows: readonly CheckinRecord[]) {
    mockPersonalDb.exec('BEGIN');
    try {
      mockPersonalDb.prepare('DELETE FROM checkins WHERE project_id = ?').run(projectId);
      const stmt = mockPersonalDb.prepare(
        'INSERT INTO checkins (id, project_id, date, checked_at, value_minor, note, source, created_at, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const r of rows) {
        stmt.run(
          r.id,
          r.projectId,
          r.date,
          r.checkedAt ?? r.createdAt,
          r.valueMinor ?? 1,
          r.note ?? null,
          r.source ?? 'app',
          r.createdAt,
          r.sessionId ?? null,
        );
      }
      mockPersonalDb.exec('COMMIT');
    } catch (err) {
      mockPersonalDb.exec('ROLLBACK');
      throw err;
    }
  },
};

jest.mock('@/platform/kv', () => {
  const store = new Map<string, string>();
  return {
    kv: {
      getString: (key: string) => store.get(key) ?? null,
      setString: (key: string, value: string) => {
        store.set(key, value);
      },
      getJSON: () => null,
      setJSON: jest.fn(),
      remove: (key: string) => {
        store.delete(key);
      },
    },
  };
});

jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const mockPersonalDbClient = {
  getAllSync: <T>(sql: string, params: (string | number | null)[] = []) =>
    mockPersonalDb.prepare(sql).all(...(params as SQLInputValue[])) as T[],
};

jest.mock('@/data/db/client', () => ({
  getDatabase: () => mockPersonalDbClient,
}));

jest.mock('@/data/repositories/projectRepo', () => ({
  projectRepo: {
    listEntities: () => [...mockProjects.values()],
    getEntity: (id: string) => mockProjects.get(id) ?? null,
  },
}));

jest.mock('@/services/healthWaterService', () => ({
  waterBinding: () => null,
}));

function bjMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+08:00`);
}

function makeCheckin(
  patch: Partial<CheckinRecord> & { id: string; projectId: string; date: LocalDate },
): CheckinRecord {
  return {
    checkedAt: 1000,
    createdAt: 1000,
    note: null,
    source: 'app',
    valueMinor: 1,
    ...patch,
  };
}

type CapturedExchange = {
  requestBody: NestRequest;
  rawRequestText: string;
  status: number;
  rawResponseText: string;
};

function createLoopbackFetch(opts: { isOnline: () => boolean; exchanges: CapturedExchange[] }): FetchLike {
  return async (input, init) => {
    if (!opts.isOnline()) {
      throw new TypeError('Network request failed');
    }
    const urlStr = typeof input === 'string' ? input : input.toString();
    const parsedUrl = new URL(urlStr);
    const rawRequestText = typeof init?.body === 'string' ? init.body : '';
    const headers: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((v, k) => {
          headers[k] = v;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) headers[k] = v;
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
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 500,
              text: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );
      req.on('error', reject);
      if (rawRequestText) req.write(rawRequestText);
      req.end();
    });

    if (rawRequestText) {
      try {
        const parsedReq = JSON.parse(rawRequestText) as NestRequest;
        opts.exchanges.push({
          requestBody: parsedReq,
          rawRequestText,
          status: resData.status,
          rawResponseText: resData.text,
        });
      } catch {
        // ignore non-json
      }
    }

    return {
      ok: resData.status >= 200 && resData.status < 300,
      status: resData.status,
      json: async () => JSON.parse(resData.text) as unknown,
      text: async () => resData.text,
    } as Response;
  };
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('等待异步状态超时');
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

type DeviceHarness = {
  client: NestClient;
  exchanges: CapturedExchange[];
  setOnline: (online: boolean) => void;
  emitEvent: (event: DataEvent) => void;
  close: () => void;
};

function createDeviceHarness(params: {
  serverUrl: string;
  getNow: () => number;
  getToday: () => LocalDate;
  datasetKey: string;
}): DeviceHarness {
  const storageCtx = createInMemoryNestStorage();
  const exchanges: CapturedExchange[] = [];
  let online = true;
  const eventListeners = new Set<(e: DataEvent) => void>();
  let seq = 0;

  const client = createNestClient({
    resolveConfig: () => ({ configured: true, endpoint: `${params.serverUrl}/v2/dazi` }),
    storage: storageCtx.storage,
    fetchImpl: createLoopbackFetch({ isOnline: () => online, exchanges }),
    getNow: params.getNow,
    getToday: params.getToday,
    getWeekStart: () => 1,
    subscribeEvents: (listener) => {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },
    subscribeClock: () => () => {},
    subscribeAppState: () => () => {},
    readDatasetKey: () => params.datasetKey,
    ensureDatasetKey: () => params.datasetKey,
    getProjectEntity: (pid) => mockProjects.get(pid) ?? null,
    listProjectEntities: () => [...mockProjects.values()],
    makeId: () => `nreq_${params.datasetKey}_${++seq}`,
  });

  return {
    client,
    exchanges,
    setOnline: (v) => {
      online = v;
    },
    emitEvent: (e) => {
      for (const l of eventListeners) l(e);
    },
    close: () => {
      storageCtx.closeAll();
    },
  };
}

describe('搭子小窝 V2 多客户端 HTTP 集成测试（真实 POST /v2/dazi + SQLite）', () => {
  let server: RunningDaziServer;
  let now = bjMs('2026-12-13T09:41:00.000');
  let today: LocalDate = '2026-12-13';
  let devA: DeviceHarness;
  let devB: DeviceHarness;
  let devC: DeviceHarness;
  let tokenA: string;
  let tokenB: string;
  let tokenC: string;
  let subjectA: string;

  beforeEach(async () => {
    mockProjects.clear();
    mockCheckins.clear();
    now = bjMs('2026-12-13T09:41:00.000');
    today = '2026-12-13';

    server = await startDaziServer({
      host: '127.0.0.1',
      port: 0,
      dbPath: ':memory:',
      clock: () => now,
    });

    const idA = server.service.issueIdentity('free');
    tokenA = idA.token;
    subjectA = idA.subject;
    tokenB = server.service.issueIdentity('free').token;
    tokenC = server.service.issueIdentity('free').token;

    devA = createDeviceHarness({ serverUrl: server.url, getNow: () => now, getToday: () => today, datasetKey: 'ds_a' });
    devB = createDeviceHarness({ serverUrl: server.url, getNow: () => now, getToday: () => today, datasetKey: 'ds_b' });
    devC = createDeviceHarness({ serverUrl: server.url, getNow: () => now, getToday: () => today, datasetKey: 'ds_c' });

    await devA.client.connect(tokenA);
    await devB.client.connect(tokenB);
    await devC.client.connect(tokenC);
  });

  afterEach(async () => {
    await devA.client.disconnect();
    await devB.client.disconnect();
    await devC.client.disconnect();
    devA.close();
    devB.close();
    devC.close();
    await server.close();
  });

  afterAll(() => {
    mockPersonalDb.close();
  });

  it('完整搭子小窝闭环：0项目建窝 -> 邀请预览直接加入 -> 分级分享与参加校验 -> 99%封顶 -> 碰爪脚印 -> 跨组Pro联动 -> 互动与离线撤权', async () => {
    // 1. 准备个人项目（小满：喝水 detail 1500/2000 + 私密跑步 private 1999/2000；小雨：喝水 1500/1500 + 睡前阅读 0/15分钟）
    const pWaterA = makeProject({
      id: 'proj_water_a',
      name: '喝水',
      unit: '毫升',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
        },
      ],
    });
    const pSecretWalkA = makeProject({
      id: 'proj_walk_a',
      name: '绝密夜间康复散步',
      unit: '步',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0 } },
        },
      ],
    });
    const pWaterB = makeProject({
      id: 'proj_water_b',
      name: '每日饮水',
      unit: '毫升',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'amount', precision: 0, quick: 250 } },
        },
      ],
    });
    const pReadB = makeProject({
      id: 'proj_read_b',
      name: '睡前阅读',
      unit: '分钟',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 900, measure: { mode: 'duration', precision: 0 } },
        },
      ],
    });

    mockProjects.set(pWaterA.id, pWaterA);
    mockProjects.set(pSecretWalkA.id, pSecretWalkA);
    mockProjects.set(pWaterB.id, pWaterB);
    mockProjects.set(pReadB.id, pReadB);

    mockCheckins.set(pWaterA.id, [
      makeCheckin({
        id: 'chk_wa_1',
        projectId: pWaterA.id,
        date: today,
        valueMinor: 1500,
        note: '私人喝水备注',
        createdAt: now - 1000,
      }),
    ]);
    mockCheckins.set(pSecretWalkA.id, [
      makeCheckin({
        id: 'chk_sw_1',
        projectId: pSecretWalkA.id,
        date: today,
        valueMinor: 1999,
        note: '绝对私密备注',
        createdAt: now - 1000,
      }),
    ]);
    mockCheckins.set(pWaterB.id, [
      makeCheckin({ id: 'chk_wb_1', projectId: pWaterB.id, date: today, valueMinor: 1500, createdAt: now - 1000 }),
    ]);
    mockCheckins.set(pReadB.id, []);

    // 2. 成立小窝（0 项目）-> 邀请 -> 预览 -> 直接加入（不自动参加任何项目）
    const createReply = await devA.client.send({
      type: 'create',
      alias: '小满',
      name: '两个小懒蛋',
      pet: 'cat',
      petName: '饭团',
    });
    const nest1Id = createReply.nestId!;
    expect(devA.client.getState().nests[0].rows).toEqual([]);

    const inviteReply = await devA.client.send({ type: 'invite', nestId: nest1Id });
    const inviteToken = inviteReply.token!;
    const previewReply = await devB.client.send({ type: 'preview', token: inviteToken });
    expect(previewReply.preview?.name).toBe('两个小懒蛋');
    expect(previewReply.preview?.ownerAlias).toBe('小满');

    await devB.client.send({ type: 'join', token: inviteToken, alias: '小雨' });
    expect(devB.client.getState().nests).toHaveLength(1);
    expect(devB.client.getState().bindings).toHaveLength(0);

    // 3. 小满分享 2 个项目（一个 detail 喝水，一个 private 绝密散步 1999/2000 -> 99%）
    await devA.client.publish(nest1Id, [
      { projectId: pWaterA.id, visibility: 'detail' },
      { projectId: pSecretWalkA.id, visibility: 'private' },
    ]);

    await devB.client.refresh();
    const nestViewB = devB.client.getState().nests.find((n) => n.id === nest1Id)!;
    expect(nestViewB.rows).toHaveLength(2);
    const waterRowB = nestViewB.rows.find((r) =>
      r.participants.some((p) => p.visibility === 'detail' && p.name === '喝水'),
    )!;
    const privRowB = nestViewB.rows.find((r) => r.participants.every((p) => p.visibility === 'private'))!;

    expect(waterRowB.participants[0].progress).toEqual({
      date: today,
      percent: 75,
      detail: { value: 1500, target: 2000, unit: '毫升' },
    });
    expect(privRowB.participants[0]).toMatchObject({
      visibility: 'private',
      progress: { date: today, percent: 99 },
    });
    expect('name' in privRowB.participants[0]).toBe(false);
    expect('kind' in privRowB.participants[0]).toBe(false);

    // 4. 全 private 行不开放加入；kind 不匹配不可加入；同 kind 各自目标可加入
    await expect(
      devB.client.publish(nest1Id, [{ projectId: pWaterB.id, rowId: privRowB.id, visibility: 'percent' }]),
    ).rejects.toThrow('私人项目不开放加入');
    await expect(
      devB.client.publish(nest1Id, [{ projectId: pReadB.id, rowId: waterRowB.id, visibility: 'detail' }]),
    ).rejects.toThrow('同类型');

    await devB.client.publish(nest1Id, [
      { projectId: pWaterB.id, rowId: waterRowB.id, visibility: 'detail' },
      { projectId: pReadB.id, visibility: 'detail' },
    ]);

    // 5. 小满再喝 500 毫升达标 -> 两人同一项目均 100% -> 产生 1 枚脚印与 pawDate
    now = bjMs('2026-12-13T10:15:00.000');
    mockCheckins.set(pWaterA.id, [
      makeCheckin({ id: 'chk_wa_1', projectId: pWaterA.id, date: today, valueMinor: 1500, createdAt: now - 1000 }),
      makeCheckin({ id: 'chk_wa_2', projectId: pWaterA.id, date: today, valueMinor: 500, createdAt: now }),
    ]);
    devA.emitEvent({ type: 'checkinChanged', projectId: pWaterA.id, date: today });
    await waitFor(() => (devA.client.getState().nests.find((n) => n.id === nest1Id)?.footprints ?? 0) === 1);
    const syncedNestA = devA.client.getState().nests.find((n) => n.id === nest1Id)!;
    expect(syncedNestA.pawDate).toBe(today);

    // 6. 互动与提醒偏好校验
    const memberAId = syncedNestA.me;
    await devB.client.refresh();
    await devB.client.send({
      type: 'react',
      nestId: nest1Id,
      rowId: waterRowB.id,
      memberId: memberAId,
      reaction: 'flower',
    });
    await devB.client.send({
      type: 'react',
      nestId: nest1Id,
      rowId: waterRowB.id,
      memberId: memberAId,
      reaction: 'encourage',
      phrase: 0,
    });
    await devA.client.refresh();
    expect(devA.client.getState().nests[0].messages).toHaveLength(2);

    // 小雨专注阅读 10 分钟 (600 秒) -> detail 10 / 15 分钟 (67%)
    const readRowB = devB.client
      .getState()
      .nests[0].rows.find((r) => r.participants.some((p) => p.visibility === 'detail' && p.name === '睡前阅读'))!;
    mockCheckins.set(pReadB.id, [
      makeCheckin({
        id: 'focus_rb_1',
        projectId: pReadB.id,
        date: today,
        valueMinor: 600,
        sessionId: 's1',
        createdAt: now,
      }),
    ]);
    devB.emitEvent({ type: 'checkinChanged', projectId: pReadB.id, date: today });
    await waitFor(() => {
      const n = devB.client.getState().nests.find((x) => x.id === nest1Id);
      const r = n?.rows.find((x) => x.id === readRowB.id);
      return r?.participants[0]?.progress?.percent === 67;
    });

    // 7. 跨组复用同一个项目：免费版拦截，升级 Pro 后允许，一次打卡同时同步两组的授权视图
    const nest2Res = await devA.client.send({
      type: 'create',
      alias: '小满',
      name: '早起喝水团',
      pet: 'dog',
      petName: '栗子',
    });
    const nest2Id = nest2Res.nestId!;
    await expect(devA.client.publish(nest2Id, [{ projectId: pWaterA.id, visibility: 'percent' }])).rejects.toThrow(
      'Pro',
    );

    server.db.prepare("UPDATE accounts SET tier = 'pro' WHERE subject = ?").run(subjectA);
    await devA.client.refresh();
    expect(devA.client.getState().pro).toBe(true);
    await devA.client.publish(nest2Id, [{ projectId: pWaterA.id, visibility: 'percent' }]);

    // 撤销一次喝水（回到 1500/2000 = 75%）-> 两个小窝同时更新（小窝1含detail，小窝2仅percent）
    mockCheckins.set(pWaterA.id, [
      makeCheckin({ id: 'chk_wa_1', projectId: pWaterA.id, date: today, valueMinor: 1500, createdAt: now - 1000 }),
    ]);
    devA.emitEvent({ type: 'checkinChanged', projectId: pWaterA.id, date: today });
    await waitFor(() => {
      const n1 = devA.client.getState().nests.find((x) => x.id === nest1Id);
      const n2 = devA.client.getState().nests.find((x) => x.id === nest2Id);
      const p1 = n1?.rows.find((r) => r.id === waterRowB.id)?.participants.find((p) => p.memberId === n1.me);
      const p2 = n2?.rows[0]?.participants[0];
      return p1?.progress?.percent === 75 && p2?.progress?.percent === 75;
    });
    const n2Row = devA.client.getState().nests.find((x) => x.id === nest2Id)!.rows[0];
    expect(n2Row.participants[0].progress?.detail).toBeUndefined();

    // 8. 断网打卡 -> 断网 unshare -> 联网优先撤权且不发 sync
    devB.setOnline(false);
    mockCheckins.set(pReadB.id, [
      makeCheckin({ id: 'focus_rb_1', projectId: pReadB.id, date: today, valueMinor: 600, createdAt: now }),
      makeCheckin({ id: 'focus_rb_2', projectId: pReadB.id, date: today, valueMinor: 300, createdAt: now + 1000 }),
    ]);
    devB.emitEvent({ type: 'checkinChanged', projectId: pReadB.id, date: today });
    await waitFor(() => devB.client.getState().offline === true);
    const bExchangesBefore = devB.exchanges.length;
    await expect(devB.client.unshare(nest1Id, readRowB.id)).rejects.toThrow('待联网撤回');

    devB.setOnline(true);
    await devB.client.refresh();
    const afterReconnectTypes = devB.exchanges.slice(bExchangesBefore).map((e) => e.requestBody.command.type);
    expect(afterReconnectTypes[0]).toBe('unshare');
    expect(afterReconnectTypes).not.toContain('sync');

    // 9. 隐私全网抓包检查：任何请求与响应中绝不泄露本机项目 ID、私密项目名、打卡 ID 或备注
    const allWireTexts = [...devA.exchanges, ...devB.exchanges].flatMap((ex) => [
      ex.rawRequestText,
      ex.rawResponseText,
    ]);
    for (const wire of allWireTexts) {
      expect(wire).not.toContain('绝密夜间康复散步');
      expect(wire).not.toContain('私人喝水备注');
      expect(wire).not.toContain('绝对私密备注');
      expect(wire).not.toContain('proj_water_a');
      expect(wire).not.toContain('proj_walk_a');
      expect(wire).not.toContain('chk_wa_1');
      expect(wire).not.toContain('chk_sw_1');
    }

    // 10. 局外人 C 不可读取或操作小窝1；deleteAccount 注销后旧 token 失效
    await devC.client.refresh();
    expect(devC.client.getState().nests.find((n) => n.id === nest1Id)).toBeUndefined();
    await devC.client.send({ type: 'deleteAccount' });
    expect(devC.client.getState().connected).toBe(false);
    await expect(devC.client.connect(tokenC)).rejects.toThrow('身份码无效');
  });

  it('同一会话解除分享后再重加同一 rowId、退窝后再受邀加入同一窝：打卡与撤销正常同步且不复活已停止旧项目、不破坏个人记录与对方进度', async () => {
    const pWaterA = makeProject({
      id: 'proj_readd_a',
      name: '每日喝水',
      unit: '毫升',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
        },
      ],
    });
    const pWaterB = makeProject({
      id: 'proj_readd_b',
      name: '小雨喝水',
      unit: '毫升',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'amount', precision: 0, quick: 250 } },
        },
      ],
    });
    const pPausedB = makeProject({
      id: 'proj_paused_b',
      name: '小雨旧习惯',
      unit: '次',
    });

    mockProjects.set(pWaterA.id, pWaterA);
    mockProjects.set(pWaterB.id, pWaterB);
    mockProjects.set(pPausedB.id, pPausedB);

    mockCheckins.set(pWaterA.id, [
      makeCheckin({ id: 'chk_ra_1', projectId: pWaterA.id, date: today, valueMinor: 1500, createdAt: now - 1000 }),
    ]);
    mockCheckins.set(pWaterB.id, [
      makeCheckin({ id: 'chk_rb_1', projectId: pWaterB.id, date: today, valueMinor: 500, createdAt: now - 1000 }),
    ]);
    mockCheckins.set(pPausedB.id, []);

    const { nestId } = await devA.client.send({
      type: 'create',
      alias: '小满',
      name: '复加测试窝',
      pet: 'cat',
      petName: '饭团',
    });
    const { token: inv1 } = await devA.client.send({ type: 'invite', nestId: nestId! });
    await devB.client.send({ type: 'join', token: inv1!, alias: '小雨' });

    await devA.client.publish(nestId!, [{ projectId: pWaterA.id, visibility: 'detail' }]);
    await devB.client.refresh();
    const sharedRowId = devB.client.getState().nests.find((n) => n.id === nestId)!.rows[0].id;

    // 乙加入甲的 sharedRowId，同时分享另一个项目 pPausedB；随后将 pPausedB 暂停使其处于 stopped=true
    await devB.client.publish(nestId!, [
      { projectId: pWaterB.id, rowId: sharedRowId, visibility: 'detail' },
      { projectId: pPausedB.id, visibility: 'percent' },
    ]);
    mockProjects.set(pPausedB.id, { ...pPausedB, status: 'paused' });
    devB.emitEvent({ type: 'projectChanged', projectId: pPausedB.id });
    await waitFor(() => devB.client.getState().bindings.find((b) => b.projectId === pPausedB.id)?.stopped === true);

    // 1. 乙解除 sharedRowId，甲仍保留在 sharedRowId 且进度为 75%（1500/2000）
    await devB.client.unshare(nestId!, sharedRowId);
    await devA.client.refresh();
    const rowAfterUnshareA = devA.client
      .getState()
      .nests.find((n) => n.id === nestId)!
      .rows.find((r) => r.id === sharedRowId)!;
    expect(rowAfterUnshareA.participants).toHaveLength(1);
    expect(rowAfterUnshareA.participants[0].progress).toEqual({
      date: today,
      percent: 75,
      detail: { value: 1500, target: 2000, unit: '毫升' },
    });
    // 乙本机个人记录未受影响
    const personalRowsAfterUnshare = mockPersonalDb
      .prepare('SELECT value_minor FROM checkins WHERE project_id = ?')
      .all(pWaterB.id) as { value_minor: number }[];
    expect(personalRowsAfterUnshare).toEqual([{ value_minor: 500 }]);

    // 2. 同一会话内乙重新加入同一 sharedRowId -> 此后打卡和撤销都必须正常 sync（不能被 urgentStoppedRows 拦截）
    await devB.client.publish(nestId!, [{ projectId: pWaterB.id, rowId: sharedRowId, visibility: 'detail' }]);
    // 确认已暂停的旧项目仍然保持 stopped: true，未被顺带复活
    expect(devB.client.getState().bindings.find((b) => b.projectId === pPausedB.id)?.stopped).toBe(true);
    mockProjects.set(pPausedB.id, pPausedB);
    mockCheckins.set(pPausedB.id, [
      makeCheckin({ id: 'chk_pb_after', projectId: pPausedB.id, date: today, valueMinor: 1, createdAt: now + 500 }),
    ]);
    devB.emitEvent({ type: 'checkinChanged', projectId: pPausedB.id, date: today });

    now = bjMs('2026-12-13T10:30:00.000');
    mockCheckins.set(pWaterB.id, [
      makeCheckin({ id: 'chk_rb_1', projectId: pWaterB.id, date: today, valueMinor: 500, createdAt: now - 1000 }),
      makeCheckin({ id: 'chk_rb_2', projectId: pWaterB.id, date: today, valueMinor: 500, createdAt: now }),
    ]);
    devB.emitEvent({ type: 'checkinChanged', projectId: pWaterB.id, date: today });

    const meB = devB.client.getState().nests.find((n) => n.id === nestId)!.me;
    await waitFor(() => {
      const r = devB.client
        .getState()
        .nests.find((n) => n.id === nestId)
        ?.rows.find((x) => x.id === sharedRowId);
      return r?.participants.find((p) => p.memberId === meB)?.progress?.percent === 67;
    });

    // 甲刷新可看到乙同步后的 67%（1000/1500），且甲自己的 75% 未受影响；已停止旧项目没有发出任何 sync
    await devA.client.refresh();
    const rowAfterCheckinA = devA.client
      .getState()
      .nests.find((n) => n.id === nestId)!
      .rows.find((r) => r.id === sharedRowId)!;
    const pausedRowA = devA.client
      .getState()
      .nests.find((n) => n.id === nestId)!
      .rows.find((r) => r.id !== sharedRowId)!;
    expect(rowAfterCheckinA.participants.find((p) => p.memberId === meB)?.progress).toEqual({
      date: today,
      percent: 67,
      detail: { value: 1000, target: 1500, unit: '毫升' },
    });
    expect(rowAfterCheckinA.participants.find((p) => p.memberId !== meB)?.progress?.percent).toBe(75);
    expect(pausedRowA.participants[0].progress?.percent ?? 0).toBe(0);

    // 乙撤销第二次打卡回到 500/1500 (33%) -> 同样正常同步
    mockCheckins.set(pWaterB.id, [
      makeCheckin({ id: 'chk_rb_1', projectId: pWaterB.id, date: today, valueMinor: 500, createdAt: now - 1000 }),
    ]);
    devB.emitEvent({ type: 'checkinChanged', projectId: pWaterB.id, date: today });
    await waitFor(() => {
      const r = devB.client
        .getState()
        .nests.find((n) => n.id === nestId)
        ?.rows.find((x) => x.id === sharedRowId);
      return r?.participants.find((p) => p.memberId === meB)?.progress?.percent === 33;
    });

    // 3. 乙退出同一小窝，同一会话内再次受邀加入同一小窝并重新分享 -> urgentStoppedNests 释放，打卡正常同步
    await devB.client.send({ type: 'leave', nestId: nestId! });
    expect(devB.client.getState().nests.find((n) => n.id === nestId)).toBeUndefined();

    const { token: inv2 } = await devA.client.send({ type: 'invite', nestId: nestId! });
    await devB.client.send({ type: 'join', token: inv2!, alias: '小雨' });
    await devB.client.publish(nestId!, [{ projectId: pWaterB.id, rowId: sharedRowId, visibility: 'detail' }]);

    const meBRejoined = devB.client.getState().nests.find((n) => n.id === nestId)!.me;
    now = bjMs('2026-12-13T11:00:00.000');
    mockCheckins.set(pWaterB.id, [
      makeCheckin({ id: 'chk_rb_1', projectId: pWaterB.id, date: today, valueMinor: 500, createdAt: now - 1000 }),
      makeCheckin({ id: 'chk_rb_3', projectId: pWaterB.id, date: today, valueMinor: 1000, createdAt: now }),
    ]);
    devB.emitEvent({ type: 'checkinChanged', projectId: pWaterB.id, date: today });
    await waitFor(() => {
      const r = devB.client
        .getState()
        .nests.find((n) => n.id === nestId)
        ?.rows.find((x) => x.id === sharedRowId);
      return r?.participants.find((p) => p.memberId === meBRejoined)?.progress?.percent === 100;
    });

    await devA.client.refresh();
    const finalRowA = devA.client
      .getState()
      .nests.find((n) => n.id === nestId)!
      .rows.find((r) => r.id === sharedRowId)!;
    expect(finalRowA.participants.find((p) => p.memberId === meBRejoined)?.progress).toEqual({
      date: today,
      percent: 100,
      detail: { value: 1500, target: 1500, unit: '毫升' },
    });
    expect(finalRowA.participants.find((p) => p.memberId !== meBRejoined)?.progress?.percent).toBe(75);
  });
});
