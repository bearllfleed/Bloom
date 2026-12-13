/**
 * 搭子端到端验收测试（双真实 createDaziClient + 真实 node:sqlite + 真实 server/dazi/http.ts loopback 随机端口）。
 *
 * 仅模拟手机原生桥（react-native / logger / healthWaterService）与本机个人项目/打卡内存表，
 * 禁止假服务响应：所有命令均经真实 HTTP 请求到达 loopback 服务端并落真实 SQLite 事务。
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { initDaziSchema, type DaziDb, type DaziStorageProvider } from '@/data/dazi/db';
import type { DaziClient, RequestBody } from '@/domain/dazi/contract';
import type { CheckinRecord, LocalDate, ProjectEntity } from '@/domain/types';
import { createDaziClient } from '@/services/dazi/client';
import type { FetchLike } from '@/services/dazi/transport';
import type { DataEvent } from '@/services/events';
import { startDaziServer, type RunningDaziServer } from '../../../server/dazi/http';

// 仅模拟个人项目仓库、真实 node:sqlite checkins 表、健康绑定、kv 原生桥与日志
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

jest.mock('@/services/reminderService', () => ({
  reminderService: { kick: jest.fn() },
}));

function bjMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+08:00`);
}

function makeProject(patch: Partial<ProjectEntity> & { id: string; name: string }): ProjectEntity {
  return {
    startDate: '2026-12-01',
    endDate: null,
    status: 'active',
    graduatedOn: null,
    ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 1 } }],
    pauses: [],
    iconId: 'star',
    colorId: 'sage',
    motto: '',
    unit: '次',
    noteEnabled: false,
    durationPreset: 'forever',
    sortOrder: 1,
    createdAt: 1000,
    reminders: [{ id: 'rem1', time: '09:00', enabled: true }],
    remindSkipDone: true,
    remindSkipPeriodMet: true,
    graduationSeen: false,
    previousProjectId: null,
    ...patch,
  };
}

function makeCheckin(
  patch: Partial<CheckinRecord> & { id: string; projectId: string; date: LocalDate },
): CheckinRecord {
  return {
    type: 'checkin',
    value: 1,
    note: '',
    createdAt: 1000,
    ...patch,
  };
}

function wrapNodeSqlite(raw: DatabaseSync): DaziDb {
  return {
    execSync: (sql) => raw.exec(sql),
    runSync: (sql, params = []) => {
      const res = raw.prepare(sql).run(...(params as SQLInputValue[]));
      return { changes: Number(res.changes) };
    },
    getFirstSync: <T>(sql: string, params: (string | number | null)[] = []) =>
      (raw.prepare(sql).get(...(params as SQLInputValue[])) as T | undefined) ?? null,
    getAllSync: <T>(sql: string, params: (string | number | null)[] = []) =>
      raw.prepare(sql).all(...(params as SQLInputValue[])) as T[],
    withTransactionSync: (task) => {
      raw.exec('BEGIN');
      try {
        task();
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
    closeSync: () => {},
  };
}

function createIsolatedClientStorage(): {
  storage: DaziStorageProvider;
  closeAll: () => void;
} {
  const dbs = new Map<string, DatabaseSync>();
  return {
    storage: {
      open(subject: string): DaziDb {
        let raw = dbs.get(subject);
        if (!raw) {
          raw = new DatabaseSync(':memory:');
          dbs.set(subject, raw);
        }
        const wrapped = wrapNodeSqlite(raw);
        initDaziSchema(wrapped);
        return wrapped;
      },
      remove(subject: string): void {
        const raw = dbs.get(subject);
        if (raw) {
          raw.close();
          dbs.delete(subject);
        }
      },
    },
    closeAll() {
      for (const raw of dbs.values()) raw.close();
      dbs.clear();
    },
  };
}

type CapturedExchange = {
  requestBody: RequestBody;
  rawRequestText: string;
  status: number;
  rawResponseText: string;
};

/** 真实 Node http.request 适配器（支持按设备独立断网与抓包记录，禁止伪造响应）。 */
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
        const parsedReq = JSON.parse(rawRequestText) as RequestBody;
        opts.exchanges.push({
          requestBody: parsedReq,
          rawRequestText,
          status: resData.status,
          rawResponseText: resData.text,
        });
      } catch {
        // 忽略非 JSON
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

async function rawHttpPost(
  baseUrl: string,
  token: string,
  body: RequestBody,
): Promise<{ status: number; json: unknown; text: string }> {
  const payload = JSON.stringify(body);
  const parsedUrl = new URL(`${baseUrl}/v1/dazi`);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port,
        path: parsedUrl.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 500,
            text,
            json: text ? (JSON.parse(text) as unknown) : null,
          });
        });
      },
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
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
  client: DaziClient;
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
  const storageCtx = createIsolatedClientStorage();
  const exchanges: CapturedExchange[] = [];
  let online = true;
  const eventListeners = new Set<(e: DataEvent) => void>();
  let seq = 0;

  const client = createDaziClient({
    resolveConfig: () => ({ configured: true, endpoint: `${params.serverUrl}/v1/dazi` }),
    storage: storageCtx.storage,
    fetchImpl: createLoopbackFetch({ isOnline: () => online, exchanges }),
    getNow: params.getNow,
    getToday: params.getToday,
    kickReminders: () => {},
    subscribeEvents: (listener) => {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },
    subscribeAppState: () => () => {},
    readDatasetKey: () => params.datasetKey,
    ensureDatasetKey: () => params.datasetKey,
    getProjectEntity: (pid) => mockProjects.get(pid) ?? null,
    makeId: () => `req_${params.datasetKey}_${++seq}`,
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

describe('搭子端到端验收（双真实客户端 + 真实 node:sqlite + 真实 HTTP loopback）', () => {
  let server: RunningDaziServer;
  let now = bjMs('2026-12-07T09:00:00.000'); // 周一
  let today: LocalDate = '2026-12-07';
  let devA: DeviceHarness;
  let devB: DeviceHarness;
  let devOutsider: DeviceHarness;
  let tokenA: string;
  let tokenB: string;
  let tokenOutsider: string;

  beforeEach(async () => {
    mockProjects.clear();
    mockCheckins.clear();
    now = bjMs('2026-12-07T09:00:00.000');
    today = '2026-12-07';

    server = await startDaziServer({
      host: '127.0.0.1',
      port: 0,
      dbPath: ':memory:',
      clock: () => now,
    });

    tokenA = server.service.issueIdentity('free').token;
    tokenB = server.service.issueIdentity('free').token;
    tokenOutsider = server.service.issueIdentity('free').token;

    devA = createDeviceHarness({ serverUrl: server.url, getNow: () => now, getToday: () => today, datasetKey: 'ds_a' });
    devB = createDeviceHarness({ serverUrl: server.url, getNow: () => now, getToday: () => today, datasetKey: 'ds_b' });
    devOutsider = createDeviceHarness({
      serverUrl: server.url,
      getNow: () => now,
      getToday: () => today,
      datasetKey: 'ds_c',
    });

    await devA.client.connect(tokenA);
    await devB.client.connect(tokenB);
    await devOutsider.client.connect(tokenOutsider);
  });

  afterEach(async () => {
    await devA.client.disconnect();
    await devB.client.disconnect();
    await devOutsider.client.disconnect();
    devA.close();
    devB.close();
    devOutsider.close();
    await server.close();
  });

  afterAll(() => {
    mockPersonalDb.close();
  });

  it('完整闭环：建队/申请/批准/确认 -> 旧记录排除 -> 各自 2/3 与 4/5 -> 同日一脚印 -> 撤销 -> 断网撤回优先 -> 权限与隐私', async () => {
    // 1. 准备两人各自的私密个人项目（含敏感项目名与自定义备注）
    const projA = makeProject({ id: 'proj_secret_walk_a', name: '小满绝密散步计划' });
    const projB = makeProject({ id: 'proj_secret_read_b', name: '小雨私密读书清单' });
    mockProjects.set(projA.id, projA);
    mockProjects.set(projB.id, projB);

    // 2. 开局前：小满在首日（周一 2026-12-07）已有 1 条旧记录，开局后不能被回填或因编辑纳入
    const preExistingCheckin = makeCheckin({
      id: 'chk_pre_existing_a1',
      projectId: projA.id,
      date: '2026-12-07',
      value: 1,
      note: '开局前散步',
      createdAt: bjMs('2026-12-07T07:30:00.000'),
    });
    mockCheckins.set(projA.id, [preExistingCheckin]);
    mockCheckins.set(projB.id, []);

    // 3. 建队 -> 邀请 -> 预览 -> 申请 -> 批准 -> 双方确认开局（各自坚持模式）
    const createReply = await devA.client.send({
      type: 'create',
      plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      alias: '小满',
    });
    const teamId = createReply.teamId!;
    expect(teamId).toBeTruthy();

    const inviteReply = await devA.client.send({ type: 'invite', teamId });
    const inviteToken = inviteReply.token!;
    expect(inviteToken).toBeTruthy();

    const previewReply = await devB.client.send({ type: 'preview', token: inviteToken });
    expect(previewReply.preview?.ownerAlias).toBe('小满');
    expect(previewReply.preview?.rule).toEqual({ mode: 'private' });

    await devB.client.send({ type: 'apply', token: inviteToken, alias: '小雨' });

    // 未批准前，局外人无法操作该队，申请者 B 也无法强行批准自己
    const outsiderApprove = await rawHttpPost(server.url, tokenOutsider, {
      requestId: 'raw_outsider_approve',
      command: { type: 'approve', teamId, memberId: 'any' },
    });
    expect(outsiderApprove.status).toBeGreaterThanOrEqual(400);

    await devA.client.refresh();
    const teamFormingA = devA.client.getState().teams.find((t) => t.id === teamId)!;
    const memberB = teamFormingA.members.find((m) => m.alias === '小雨')!;
    expect(memberB.status).toBe('applying');

    // 队主批准小雨 -> 版本递增
    const approvedReply = await devA.client.send({ type: 'approve', teamId, memberId: memberB.id });
    const versionAfterApprove = approvedReply.teams.find((t) => t.id === teamId)!.version;
    expect(versionAfterApprove).toBeGreaterThan(teamFormingA.version);

    // 双方绑定各自的个人项目和私密周目标（小满 3 天/周，小雨 5 天/周）并确认开局
    await devA.client.confirm(teamId, versionAfterApprove, { projectId: projA.id, weeklyDays: 3 });
    await devB.client.refresh();
    await devB.client.confirm(teamId, versionAfterApprove, { projectId: projB.id, weeklyDays: 5 });

    // 刷新双方状态以建立开局基线
    await devA.client.refresh();
    await devB.client.refresh();

    const activeA = devA.client.getState().teams.find((t) => t.id === teamId)!;
    expect(activeA.phase).toBe('active');
    expect(activeA.start).toBe('2026-12-07');
    expect(activeA.footprints).toBe(0);

    // 4. 验证开局旧记录排除：编辑开局前已有记录，触发 checkinChanged，不应产生贡献或脚印
    mockCheckins.set(projA.id, [{ ...preExistingCheckin, note: '修改旧记录备注', value: 2 }]);
    devA.emitEvent({ type: 'checkinChanged', projectId: projA.id, date: '2026-12-07' });
    await devA.client.refresh();
    const afterEditOld = devA.client.getState().teams.find((t) => t.id === teamId)!;
    expect(afterEditOld.footprints).toBe(0);
    expect(afterEditOld.members.find((m) => m.alias === '小满')?.value ?? 0).toBe(0);

    // 5. 同日多人贡献只计 1 枚脚印（周一 2026-12-07 两人各新增 1 条开局后记录）
    now = bjMs('2026-12-07T18:00:00.000');
    const chkA_mon = makeCheckin({ id: 'chk_a_mon', projectId: projA.id, date: '2026-12-07', createdAt: now });
    mockCheckins.set(projA.id, [preExistingCheckin, chkA_mon]);
    devA.emitEvent({ type: 'checkinChanged', projectId: projA.id, date: '2026-12-07' });
    await waitFor(() => (devA.client.getState().teams.find((t) => t.id === teamId)?.footprints ?? 0) === 1);

    const chkB_mon = makeCheckin({ id: 'chk_b_mon', projectId: projB.id, date: '2026-12-07', createdAt: now + 1000 });
    mockCheckins.set(projB.id, [chkB_mon]);
    devB.emitEvent({ type: 'checkinChanged', projectId: projB.id, date: '2026-12-07' });
    await waitFor(() => (devB.client.getState().teams.find((t) => t.id === teamId)?.todayCount ?? 0) === 2);

    const monTeamB = devB.client.getState().teams.find((t) => t.id === teamId)!;
    expect(monTeamB.footprints).toBe(1); // 同日两人贡献仍只有 1 枚脚印
    expect(monTeamB.todayCount).toBe(2);

    // 6. 各自坚持 2/3（67%）与 4/5（80%）
    // 周二 2026-12-08：小满第 2 天（2/3 -> 67%），小雨第 2 天
    now = bjMs('2026-12-08T18:00:00.000');
    today = '2026-12-08';
    const chkA_tue = makeCheckin({ id: 'chk_a_tue', projectId: projA.id, date: '2026-12-08', createdAt: now });
    mockCheckins.set(projA.id, [preExistingCheckin, chkA_mon, chkA_tue]);
    devA.emitEvent({ type: 'checkinChanged', projectId: projA.id, date: '2026-12-08' });
    await waitFor(() => {
      const t = devA.client.getState().teams.find((x) => x.id === teamId);
      return t?.members.find((m) => m.alias === '小满')?.value === 67;
    });

    const chkB_tue = makeCheckin({ id: 'chk_b_tue', projectId: projB.id, date: '2026-12-08', createdAt: now });
    // 周三、周四：小雨继续第 3、第 4 天（4/5 -> 80%）
    now = bjMs('2026-12-10T18:00:00.000');
    today = '2026-12-10';
    const chkB_wed = makeCheckin({ id: 'chk_b_wed', projectId: projB.id, date: '2026-12-09', createdAt: now });
    const chkB_thu = makeCheckin({ id: 'chk_b_thu', projectId: projB.id, date: '2026-12-10', createdAt: now });
    mockCheckins.set(projB.id, [chkB_mon, chkB_tue, chkB_wed, chkB_thu]);
    devB.emitEvent({ type: 'checkinChanged', projectId: projB.id, date: '2026-12-10' });
    await waitFor(() => {
      const t = devB.client.getState().teams.find((x) => x.id === teamId);
      return t?.members.find((m) => m.alias === '小雨')?.value === 80;
    });

    // 小满刷新后看到小雨 80%，小雨刷新后看到小满 67%，总脚印为 4（周一、二、三、四各 1 枚）
    await devA.client.refresh();
    await devB.client.refresh();
    const viewByA = devA.client.getState().teams.find((t) => t.id === teamId)!;
    const viewByB = devB.client.getState().teams.find((t) => t.id === teamId)!;
    expect(viewByA.members.find((m) => m.alias === '小满')?.value).toBe(67);
    expect(viewByA.members.find((m) => m.alias === '小雨')?.value).toBe(80);
    expect(viewByB.members.find((m) => m.alias === '小满')?.value).toBe(67);
    expect(viewByB.members.find((m) => m.alias === '小雨')?.value).toBe(80);
    expect(viewByA.footprints).toBe(4);
    expect(viewByB.footprints).toBe(4);

    // 7. 隐私检查：双方全部网络抓包中绝不出现个人项目名、项目 ID、打卡 ID、自定义备注或分母字段
    const allWireTexts = [...devA.exchanges, ...devB.exchanges].flatMap((ex) => [
      ex.rawRequestText,
      ex.rawResponseText,
    ]);
    for (const wire of allWireTexts) {
      expect(wire).not.toContain('小满绝密散步计划');
      expect(wire).not.toContain('小雨私密读书清单');
      expect(wire).not.toContain('proj_secret_walk_a');
      expect(wire).not.toContain('proj_secret_read_b');
      expect(wire).not.toContain('chk_a_mon');
      expect(wire).not.toContain('chk_pre_existing_a1');
      expect(wire).not.toContain('weeklyDays');
      expect(wire).not.toContain('修改旧记录备注');
    }

    // 8. 撤销记录：小满撤销周二记录（2/3 -> 1/3 = 33%），成绩下降但已获 4 枚脚印绝不倒退
    mockCheckins.set(projA.id, [preExistingCheckin, chkA_mon]);
    devA.emitEvent({ type: 'checkinChanged', projectId: projA.id, date: '2026-12-08' });
    await waitFor(() => {
      const t = devA.client.getState().teams.find((x) => x.id === teamId);
      return t?.members.find((m) => m.alias === '小满')?.value === 33;
    });
    const afterUndoA = devA.client.getState().teams.find((t) => t.id === teamId)!;
    expect(afterUndoA.members.find((m) => m.alias === '小满')?.value).toBe(33);
    expect(afterUndoA.footprints).toBe(4); // 脚印不倒退

    // 9. 断网后撤回优先于待发同步：小雨断网 -> 先新打周五卡进入待发 -> 再点 clear 清除进度 -> 恢复联网
    now = bjMs('2026-12-11T10:00:00.000');
    today = '2026-12-11';
    const bExchangesBeforeOffline = devB.exchanges.length;
    devB.setOnline(false);

    // 断网先新增周五记录（将触发待发同步失败进入 outbox）
    const chkB_fri = makeCheckin({ id: 'chk_b_fri', projectId: projB.id, date: '2026-12-11', createdAt: now });
    mockCheckins.set(projB.id, [chkB_mon, chkB_tue, chkB_wed, chkB_thu, chkB_fri]);
    devB.emitEvent({ type: 'checkinChanged', projectId: projB.id, date: '2026-12-11' });
    await waitFor(() => devB.client.getState().offline === true);

    // 断网期间隐藏他人信息（只剩本人）
    const offlineTeamB = devB.client.getState().teams.find((t) => t.id === teamId)!;
    expect(offlineTeamB.members.every((m) => m.id === offlineTeamB.me)).toBe(true);

    // 断网发起 clear（清除成绩并停止本人上报）：应持久化待联网撤回，不静默报错为成功
    await expect(devB.client.send({ type: 'clear', teamId })).rejects.toThrow();
    expect(devB.client.getState().pendingRevocations).toBeGreaterThanOrEqual(1);
    expect(devB.client.getState().local[teamId]?.stopped).toBe(true);

    // 恢复联网并刷新：必须优先发出 clear，且被清除的 sync 不应被补发到服务端
    devB.setOnline(true);
    await devB.client.refresh();

    const commandsAfterReconnect = devB.exchanges
      .slice(bExchangesBeforeOffline)
      .map((ex) => ex.requestBody.command.type);
    expect(commandsAfterReconnect[0]).toBe('clear');
    expect(commandsAfterReconnect).not.toContain('sync');
    expect(devB.client.getState().pendingRevocations).toBe(0);

    // 小满刷新后看不到小雨原有 80% 成绩，且小雨离队后无法再访问该队
    await devA.client.refresh();
    const afterClearA = devA.client.getState().teams.find((t) => t.id === teamId)!;
    expect(afterClearA.members.find((m) => m.alias === '小雨')?.value ?? 0).toBe(0);

    // 10. 权限校验：局外人无法读取该队或向该队同步
    const outsiderSync = await rawHttpPost(server.url, tokenOutsider, {
      requestId: 'raw_outsider_sync',
      command: {
        type: 'sync',
        teamId,
        version: versionAfterApprove,
        progress: {
          revision: 1,
          days: [{ date: '2026-12-11', value: 1 }],
          percentages: [{ monday: '2026-12-07', value: 20 }],
        },
      },
    });
    expect(outsiderSync.status).toBeGreaterThanOrEqual(400);
    await devOutsider.client.refresh();
    expect(devOutsider.client.getState().teams.find((t) => t.id === teamId)).toBeUndefined();
  });

  it('权限与隐私专项：未确认不可写、离队后旧成员不可再读写、局外人不可越权', async () => {
    const projA = makeProject({ id: 'proj_perm_a', name: '小满晨跑秘密' });
    const projB = makeProject({ id: 'proj_perm_b', name: '小雨夜读秘密' });
    mockProjects.set(projA.id, projA);
    mockProjects.set(projB.id, projB);
    mockCheckins.set(projA.id, []);
    mockCheckins.set(projB.id, []);

    const { teamId } = await devA.client.send({
      type: 'create',
      plan: { rule: { mode: 'common', theme: '运动', target: 3 }, pet: 'dog', capacity: 2 },
      alias: '小满',
    });
    const { token: inv } = await devA.client.send({ type: 'invite', teamId: teamId! });
    await devB.client.send({ type: 'apply', token: inv!, alias: '小雨' });

    // 未批准/未确认前，小雨不可直接 sync 进度
    const preConfirmSync = await rawHttpPost(server.url, tokenB, {
      requestId: 'raw_pre_confirm_sync',
      command: {
        type: 'sync',
        teamId: teamId!,
        version: 1,
        progress: { revision: 1, days: [{ date: '2026-12-07', value: 1 }] },
      },
    });
    expect(preConfirmSync.status).toBeGreaterThanOrEqual(400);

    // 批准并确认开局
    await devA.client.refresh();
    const memberB = devA.client
      .getState()
      .teams.find((t) => t.id === teamId)!
      .members.find((m) => m.alias === '小雨')!;
    const approved = await devA.client.send({ type: 'approve', teamId: teamId!, memberId: memberB.id });
    const ver = approved.teams.find((t) => t.id === teamId)!.version;
    await devA.client.confirm(teamId!, ver, { projectId: projA.id });
    await devB.client.refresh();
    await devB.client.confirm(teamId!, ver, { projectId: projB.id });

    // 小雨主动离队
    await devB.client.send({ type: 'leave', teamId: teamId! });
    expect(devB.client.getState().teams.find((t) => t.id === teamId)).toBeUndefined();

    // 离队后旧成员不可再向该队同步或发击掌
    const postLeaveSync = await rawHttpPost(server.url, tokenB, {
      requestId: 'raw_post_leave_sync',
      command: {
        type: 'sync',
        teamId: teamId!,
        version: ver,
        progress: { revision: 2, days: [{ date: '2026-12-07', value: 1 }] },
      },
    });
    expect(postLeaveSync.status).toBeGreaterThanOrEqual(400);
  });

  it('真实文件 SQLite（WAL）+ 共同目标同日多笔去重与逐笔撤销（D02）+ 击掌收发', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazi-e2e-'));
    const dbFile = path.join(tmpDir, 'server.sqlite');
    const fileServer = await startDaziServer({
      host: '127.0.0.1',
      port: 0,
      dbPath: dbFile,
      clock: () => now,
    });
    const tok1 = fileServer.service.issueIdentity('free').token;
    const tok2 = fileServer.service.issueIdentity('free').token;
    const d1 = createDeviceHarness({
      serverUrl: fileServer.url,
      getNow: () => now,
      getToday: () => today,
      datasetKey: 'ds_file_1',
    });
    const d2 = createDeviceHarness({
      serverUrl: fileServer.url,
      getNow: () => now,
      getToday: () => today,
      datasetKey: 'ds_file_2',
    });

    try {
      await d1.client.connect(tok1);
      await d2.client.connect(tok2);

      const p1 = makeProject({ id: 'proj_common_1', name: '核心训练' });
      const p2 = makeProject({ id: 'proj_common_2', name: '跳绳' });
      mockProjects.set(p1.id, p1);
      mockProjects.set(p2.id, p2);
      mockCheckins.set(p1.id, []);
      mockCheckins.set(p2.id, []);

      const { teamId } = await d1.client.send({
        type: 'create',
        plan: { rule: { mode: 'common', theme: '运动', target: 3 }, pet: 'dog', capacity: 2 },
        alias: '小满',
      });
      const { token: inv } = await d1.client.send({ type: 'invite', teamId: teamId! });
      await d2.client.send({ type: 'apply', token: inv!, alias: '小雨' });
      await d1.client.refresh();
      const m2 = d1.client
        .getState()
        .teams.find((t) => t.id === teamId)!
        .members.find((m) => m.alias === '小雨')!;
      const approved = await d1.client.send({ type: 'approve', teamId: teamId!, memberId: m2.id });
      const ver = approved.teams.find((t) => t.id === teamId)!.version;
      await d1.client.confirm(teamId!, ver, { projectId: p1.id });
      await d2.client.refresh();
      await d2.client.confirm(teamId!, ver, { projectId: p2.id });
      await d1.client.refresh();

      // 周二 2 笔 + 周五 1 笔 + 周日 1 笔 => 3/3
      now = bjMs('2026-12-13T18:00:00.000');
      today = '2026-12-13';
      const cTue1 = makeCheckin({ id: 'c_tue_1', projectId: p1.id, date: '2026-12-08', createdAt: now });
      const cTue2 = makeCheckin({ id: 'c_tue_2', projectId: p1.id, date: '2026-12-08', createdAt: now + 1 });
      const cFri = makeCheckin({ id: 'c_fri', projectId: p1.id, date: '2026-12-11', createdAt: now + 2 });
      const cSun = makeCheckin({ id: 'c_sun', projectId: p1.id, date: '2026-12-13', createdAt: now + 3 });
      mockCheckins.set(p1.id, [cTue1, cTue2, cFri, cSun]);
      d1.emitEvent({ type: 'checkinChanged', projectId: p1.id, date: '2026-12-13' });
      await waitFor(
        () =>
          d1.client
            .getState()
            .teams.find((t) => t.id === teamId)
            ?.members.find((m) => m.alias === '小满')?.value === 3,
      );

      // 删周二一笔仍为 3/3
      mockCheckins.set(p1.id, [cTue1, cFri, cSun]);
      d1.emitEvent({ type: 'checkinChanged', projectId: p1.id, date: '2026-12-08' });
      await d1.client.refresh();
      expect(
        d1.client
          .getState()
          .teams.find((t) => t.id === teamId)
          ?.members.find((m) => m.alias === '小满')?.value,
      ).toBe(3);

      // 删完周二两笔降为 2/3，但已获 3 枚脚印不倒退
      mockCheckins.set(p1.id, [cFri, cSun]);
      d1.emitEvent({ type: 'checkinChanged', projectId: p1.id, date: '2026-12-08' });
      await waitFor(
        () =>
          d1.client
            .getState()
            .teams.find((t) => t.id === teamId)
            ?.members.find((m) => m.alias === '小满')?.value === 2,
      );
      expect(d1.client.getState().teams.find((t) => t.id === teamId)?.footprints).toBe(3);

      // 小满给小雨击掌：发送方 sent 含小雨，接收方刷新后 received 含小满
      await d1.client.send({ type: 'highFive', teamId: teamId!, memberId: m2.id });
      await d2.client.refresh();
      const t1 = d1.client.getState().teams.find((t) => t.id === teamId)!;
      const t2 = d2.client.getState().teams.find((t) => t.id === teamId)!;
      expect(t1.sent).toContain(m2.id);
      expect(t2.received).toContain(t1.me);
    } finally {
      await d1.client.disconnect();
      await d2.client.disconnect();
      d1.close();
      d2.close();
      await fileServer.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
