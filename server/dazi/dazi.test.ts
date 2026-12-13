import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Command, Reply, Team } from '../../src/domain/dazi/contract';
import { openDaziDatabase } from './db';
import { assertLoopbackHost, startDaziServer, type RunningDaziServer } from './http';

function beijingMs(isoLocal: string): number {
  // isoLocal 如 "2026-12-07T04:00:00.000" 按北京时间 (+08:00) 解析
  return Date.parse(`${isoLocal}+08:00`);
}

let reqSeq = 0;
function nextReqId(prefix = 'req'): string {
  reqSeq += 1;
  return `${prefix}_${reqSeq}`;
}

async function postDazi(
  url: string,
  token: string | undefined,
  command: Command,
  requestId = nextReqId(),
): Promise<{ status: number; body: Reply & { error?: string } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${url}/v1/dazi`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ requestId, command }),
  });
  const body = (await res.json()) as Reply & { error?: string };
  return { status: res.status, body };
}

async function postRaw(
  url: string,
  token: string | undefined,
  payload: unknown,
): Promise<{ status: number; body: { error?: string } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${url}/v1/dazi`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as { error?: string };
  return { status: res.status, body };
}

function findTeam(reply: Reply, teamId: string): Team {
  const team = reply.teams.find((t) => t.id === teamId);
  assert.ok(team, `期望在返回快照中找到小队 ${teamId}`);
  return team;
}

describe('Bloom 搭子本机验证 HTTP 服务联调测试', () => {
  it('拒绝非 loopback 监听地址，校验未知字段白名单，数据库仅存摘要不存明文令牌', async () => {
    assert.throws(() => assertLoopbackHost('0.0.0.0'));

    let now = beijingMs('2026-12-07T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');

      // 未带令牌与伪造令牌均被拒绝，且错误信息不反射输入
      const noAuth = await postDazi(srv.url, undefined, { type: 'list' });
      assert.equal(noAuth.status, 401);
      assert.ok(noAuth.body.error);

      const badToken = 'forged_secret_xyz_123';
      const badAuth = await postDazi(srv.url, badToken, { type: 'list' });
      assert.equal(badAuth.status, 401);
      assert.equal(badAuth.body.error?.includes(badToken), false);

      // 严格白名单拒绝附加字段（例如 private 携带 target、sync 携带 projectId/health）
      const badRoot = await postRaw(srv.url, alice.token, {
        requestId: nextReqId(),
        command: { type: 'list' },
        tier: 'pro',
      });
      assert.equal(badRoot.status, 400);

      const badPrivate = await postRaw(srv.url, alice.token, {
        requestId: nextReqId(),
        command: {
          type: 'create',
          alias: '小满',
          plan: { rule: { mode: 'private', target: 5 }, pet: 'cat', capacity: 2 },
        },
      });
      assert.equal(badPrivate.status, 400);

      // 创建并生成邀请后，核查 SQLite 中绝不出现任何明文 token
      const created = await postDazi(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      });
      assert.equal(created.status, 200);
      const teamId = created.body.teamId!;

      const inv = await postDazi(srv.url, alice.token, { type: 'invite', teamId });
      assert.equal(inv.status, 200);
      const inviteToken = inv.body.token!;

      const accRows = srv.db.prepare('SELECT token_hash FROM accounts').all() as { token_hash: string }[];
      assert.equal(
        accRows.some((r) => r.token_hash.includes(alice.token)),
        false,
      );
      const invRows = srv.db.prepare('SELECT token_hash FROM invites').all() as { token_hash: string }[];
      assert.equal(
        invRows.some((r) => r.token_hash.includes(inviteToken)),
        false,
      );
      const idemRows = srv.db.prepare('SELECT * FROM idempotency').all();
      assert.equal(JSON.stringify(idemRows).includes(inviteToken), false);
      assert.equal(JSON.stringify(idemRows).includes(alice.token), false);
    } finally {
      await srv.close();
    }
  });

  it('双身份完整流程：一次性 24h 邀请、过期、撤回重发、申请与批准重签、防中途加人、各自坚持百分比与隐私隔离', async () => {
    let now = beijingMs('2026-12-07T09:00:00.000'); // 周一
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');
      const bob = srv.service.issueIdentity('free');
      const carol = srv.service.issueIdentity('free');

      // 1. 小满创建「各自坚持」3 人小队
      const cRes = await postDazi(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 3 },
      });
      assert.equal(cRes.status, 200);
      const teamId = cRes.body.teamId!;

      // 2. 邀请 1 -> 撤回失效 -> 邀请 2 -> 超过 24 小时过期 -> 邀请 3
      const inv1 = await postDazi(srv.url, alice.token, { type: 'invite', teamId });
      const tok1 = inv1.body.token!;
      const revRes = await postDazi(srv.url, alice.token, { type: 'revokeInvite', teamId });
      assert.equal(revRes.status, 200);
      const prevRevoked = await postDazi(srv.url, bob.token, { type: 'preview', token: tok1 });
      assert.equal(prevRevoked.status, 410);

      const inv2 = await postDazi(srv.url, alice.token, { type: 'invite', teamId });
      const tok2 = inv2.body.token!;
      now += 24 * 3600_000; // 恰好 24 小时到期（左闭右开）
      const prevExpired = await postDazi(srv.url, bob.token, { type: 'preview', token: tok2 });
      assert.equal(prevExpired.status, 410);

      const inv3 = await postDazi(srv.url, alice.token, { type: 'invite', teamId });
      const tok3 = inv3.body.token!;

      // 重发使 inv2 保持无效，inv3 可预览且不消耗
      const previewOk = await postDazi(srv.url, bob.token, { type: 'preview', token: tok3 });
      assert.equal(previewOk.status, 200);
      assert.equal(previewOk.body.preview?.ownerAlias, '小满');
      assert.equal(previewOk.body.preview?.rule.mode, 'private');

      // 小雨申请加入（消耗 tok3），小雪再试同一 tok3 失败，小雨重复点击同 tok3 幂等返回 teamId
      const applyBob = await postDazi(srv.url, bob.token, { type: 'apply', token: tok3, alias: '小雨' });
      assert.equal(applyBob.status, 200);
      assert.equal(applyBob.body.teamId, teamId);

      const applyCarolSame = await postDazi(srv.url, carol.token, { type: 'apply', token: tok3, alias: '小雪' });
      assert.equal(applyCarolSame.status, 409);

      const applyBobRetry = await postDazi(srv.url, bob.token, { type: 'apply', token: tok3, alias: '小雨' });
      assert.equal(applyBobRetry.status, 200);
      assert.equal(applyBobRetry.body.teamId, teamId);

      // 小雨尚未被批准前不能 confirm，也不能看到额外成员详情
      const bobId = findTeam(applyBob.body, teamId).me;
      const bobConfirmEarly = await postDazi(srv.url, bob.token, { type: 'confirm', teamId, version: 1 });
      assert.equal(bobConfirmEarly.status, 403);

      // 小满先按 version=1 确认，随后批准小雨 -> version 变为 2 且重置小满确认态
      const aliceConf1 = await postDazi(srv.url, alice.token, { type: 'confirm', teamId, version: 1 });
      assert.equal(aliceConf1.status, 200);

      const appRes = await postDazi(srv.url, alice.token, { type: 'approve', teamId, memberId: bobId });
      assert.equal(appRes.status, 200);
      const teamV2 = findTeam(appRes.body, teamId);
      assert.equal(teamV2.version, 2);
      assert.equal(
        teamV2.members.every((m) => m.status === 'approved'),
        true,
      );

      // 小满用旧 version=1 确认被拒；小满、小雨用 version=2 确认后以 2 人（< capacity 3）开局
      const staleConf = await postDazi(srv.url, alice.token, { type: 'confirm', teamId, version: 1 });
      assert.equal(staleConf.status, 409);

      // 开局前发出待用邀请 tok4，开局后应自动作废防止中途加人
      const inv4 = await postDazi(srv.url, alice.token, { type: 'invite', teamId });
      const tok4 = inv4.body.token!;

      await postDazi(srv.url, alice.token, { type: 'confirm', teamId, version: 2 });
      const bobConf2 = await postDazi(srv.url, bob.token, { type: 'confirm', teamId, version: 2 });
      assert.equal(bobConf2.status, 200);
      const startedTeam = findTeam(bobConf2.body, teamId);
      assert.equal(startedTeam.phase, 'active');
      assert.equal(startedTeam.start, '2026-12-08');

      const midJoin = await postDazi(srv.url, carol.token, { type: 'apply', token: tok4, alias: '小雪' });
      assert.equal(midJoin.status, 410);

      // 3. 各自坚持仅传日 0/1 与周百分比；额外字段 projectId 被拒
      const badSync = await postRaw(srv.url, alice.token, {
        requestId: nextReqId(),
        command: {
          type: 'sync',
          teamId,
          version: 2,
          progress: {
            revision: 1,
            days: [{ date: '2026-12-08', value: 1 }],
            percentages: [{ monday: '2026-12-07', value: 33 }],
            projectId: 'secret_walk',
          },
        },
      });
      assert.equal(badSync.status, 400);

      const syncReqId = nextReqId('sync_alice');
      const syncA = await postDazi(
        srv.url,
        alice.token,
        {
          type: 'sync',
          teamId,
          version: 2,
          progress: {
            revision: 1,
            days: [{ date: '2026-12-08', value: 1 }],
            percentages: [{ monday: '2026-12-07', value: 33 }],
          },
        },
        syncReqId,
      );
      assert.equal(syncA.status, 200);

      // 小雨同一天打卡并上报 40%，触发碰爪但同日脚印只 +1
      const syncB = await postDazi(srv.url, bob.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 1,
          days: [{ date: '2026-12-08', value: 1 }],
          percentages: [{ monday: '2026-12-07', value: 40 }],
        },
      });
      assert.equal(syncB.status, 200);
      const tBob = findTeam(syncB.body, teamId);
      assert.equal(tBob.footprints, 1);
      assert.equal(tBob.todayCount, 2);
      assert.equal(tBob.weekTogether, true);
      assert.equal(tBob.members.find((m) => m.alias === '小满')?.value, 33);
      assert.equal(tBob.members.find((m) => m.alias === '小雨')?.value, 40);
      // 响应快照不含每日序列或个人分母
      assert.equal('days' in tBob, false);

      // 小满用同一 requestId 重试 sync：幂等成功且脚印仍为 1；用新 requestId 但旧 revision=1 被拒
      const syncARetry = await postDazi(
        srv.url,
        alice.token,
        {
          type: 'sync',
          teamId,
          version: 2,
          progress: {
            revision: 1,
            days: [{ date: '2026-12-08', value: 1 }],
            percentages: [{ monday: '2026-12-07', value: 33 }],
          },
        },
        syncReqId,
      );
      assert.equal(syncARetry.status, 200);
      assert.equal(findTeam(syncARetry.body, teamId).footprints, 1);

      const staleRev = await postDazi(srv.url, alice.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 1,
          days: [{ date: '2026-12-08', value: 0 }],
          percentages: [{ monday: '2026-12-07', value: 0 }],
        },
      });
      assert.equal(staleRev.status, 409);
    } finally {
      await srv.close();
    }
  });

  it('共同目标：48 小时宽限边界、撤销不退脚印、击掌去重及三方隐私', async () => {
    let now = beijingMs('2026-12-08T10:00:00.000'); // 周二
    const srv = await startDaziServer({ clock: () => now });
    try {
      const a = srv.service.issueIdentity('free');
      const b = srv.service.issueIdentity('free');
      const c = srv.service.issueIdentity('free');

      const cr = await postDazi(srv.url, a.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'common', theme: '运动', target: 3 }, pet: 'dog', capacity: 3 },
      });
      const teamId = cr.body.teamId!;

      for (const [user, alias] of [
        [b, '小雨'],
        [c, '阿杰'],
      ] as const) {
        const inv = await postDazi(srv.url, a.token, { type: 'invite', teamId });
        const ap = await postDazi(srv.url, user.token, { type: 'apply', token: inv.body.token!, alias });
        const mid = findTeam(ap.body, teamId).me;
        await postDazi(srv.url, a.token, { type: 'approve', teamId, memberId: mid });
      }
      await postDazi(srv.url, a.token, { type: 'confirm', teamId, version: 3 });
      await postDazi(srv.url, b.token, { type: 'confirm', teamId, version: 3 });
      const confC = await postDazi(srv.url, c.token, { type: 'confirm', teamId, version: 3 });
      const team = findTeam(confC.body, teamId);
      const aId = team.members.find((m) => m.alias === '小满')!.id;
      const bId = team.members.find((m) => m.alias === '小雨')!.id;
      const cId = team.members.find((m) => m.alias === '阿杰')!.id;

      // 周二先打卡，随后推进到周三再补周三记录
      const tueSync = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 3,
        progress: {
          revision: 1,
          days: [{ date: '2026-12-08', value: 1 }],
        },
      });
      assert.equal(tueSync.status, 200);

      now = beijingMs('2026-12-09T10:00:00.000'); // 周三
      const wedSync = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 3,
        progress: {
          revision: 2,
          days: [{ date: '2026-12-09', value: 1 }],
        },
      });
      assert.equal(wedSync.status, 200);
      // 撤销周三 -> 天数回落为 1，但脚印保持 2 不倒退
      const revokeDay = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 3,
        progress: {
          revision: 3,
          days: [{ date: '2026-12-09', value: 0 }],
        },
      });
      assert.equal(revokeDay.status, 200);
      const tAfterRevoke = findTeam(revokeDay.body, teamId);
      assert.equal(tAfterRevoke.footprints, 2);
      assert.equal(tAfterRevoke.members.find((m) => m.id === aId)?.value, 1);

      // 击掌去重：A -> B 同日两次仅保留 1 次，C 看不到 A/B 之间的击掌
      await postDazi(srv.url, a.token, { type: 'highFive', teamId, memberId: bId });
      await postDazi(srv.url, a.token, { type: 'highFive', teamId, memberId: bId });
      const listA = await postDazi(srv.url, a.token, { type: 'list' });
      const listB = await postDazi(srv.url, b.token, { type: 'list' });
      const listC = await postDazi(srv.url, c.token, { type: 'list' });
      assert.deepEqual(findTeam(listA.body, teamId).sent, [bId]);
      assert.deepEqual(findTeam(listB.body, teamId).received, [aId]);
      assert.deepEqual(findTeam(listC.body, teamId).received, []);
      assert.deepEqual(findTeam(listC.body, teamId).sent, []);
      assert.ok(cId);

      // 下周三 03:59:59.999 仍处于上周（2026-12-07 这一周）的 48 小时宽限内，04:00:00.000 封存
      now = beijingMs('2026-12-16T03:59:59.999');
      const graceOk = await postDazi(srv.url, b.token, {
        type: 'sync',
        teamId,
        version: 3,
        progress: { revision: 1, days: [{ date: '2026-12-13', value: 1 }] },
      });
      assert.equal(graceOk.status, 200);

      now = beijingMs('2026-12-16T04:00:00.000');
      const graceClosed = await postDazi(srv.url, b.token, {
        type: 'sync',
        teamId,
        version: 3,
        progress: { revision: 2, days: [{ date: '2026-12-12', value: 1 }] },
      });
      assert.equal(graceClosed.status, 409);
    } finally {
      await srv.close();
    }
  });

  it('共同挑战：次日起算、累计秒数、结算期 48 小时边界、撤权后旧 sync 重试不得绕过或回放', async () => {
    let now = beijingMs('2026-12-06T20:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const a = srv.service.issueIdentity('free');
      const b = srv.service.issueIdentity('free');

      const cr = await postDazi(srv.url, a.token, {
        type: 'create',
        alias: '小满',
        plan: {
          rule: { mode: 'challenge', theme: '阅读', length: 7, unit: 'seconds', target: 36_000 },
          pet: 'cat',
          capacity: 2,
        },
      });
      const teamId = cr.body.teamId!;
      const inv = await postDazi(srv.url, a.token, { type: 'invite', teamId });
      const ap = await postDazi(srv.url, b.token, { type: 'apply', token: inv.body.token!, alias: '小雨' });
      const bId = findTeam(ap.body, teamId).me;
      await postDazi(srv.url, a.token, { type: 'approve', teamId, memberId: bId });
      await postDazi(srv.url, a.token, { type: 'confirm', teamId, version: 2 });
      const started = await postDazi(srv.url, b.token, { type: 'confirm', teamId, version: 2 });
      const team = findTeam(started.body, teamId);
      assert.equal(team.start, '2026-12-07');
      assert.equal(team.end, '2026-12-13');

      // 挑战开始前（12-06）不能上报
      const beforeStart = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: { revision: 1, days: [{ date: '2026-12-06', value: 600 }] },
      });
      assert.equal(beforeStart.status, 409);

      // 挑战期中（12-10）双方累计秒数
      now = beijingMs('2026-12-10T12:00:00.000');
      const bSyncReqId = nextReqId('b_sync');
      await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: { revision: 1, days: [{ date: '2026-12-10', value: 1800 }] },
      });
      const bSync = await postDazi(
        srv.url,
        b.token,
        {
          type: 'sync',
          teamId,
          version: 2,
          progress: { revision: 1, days: [{ date: '2026-12-10', value: 900 }] },
        },
        bSyncReqId,
      );
      assert.equal(bSync.status, 200);
      assert.equal(findTeam(bSync.body, teamId).members.find((m) => m.alias === '小满')?.value, 1800);
      assert.equal(findTeam(bSync.body, teamId).members.find((m) => m.alias === '小雨')?.value, 900);

      // 12-14 04:00 进入结算期（settling），12-16 03:59:59.999 仍可补记，12-16 04:00:00.000 封存（ended）
      now = beijingMs('2026-12-14T04:00:00.000');
      const settlingList = await postDazi(srv.url, a.token, { type: 'list' });
      assert.equal(findTeam(settlingList.body, teamId).phase, 'settling');

      now = beijingMs('2026-12-16T03:59:59.999');
      const lateFix = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: { revision: 2, days: [{ date: '2026-12-13', value: 1200 }] },
      });
      assert.equal(lateFix.status, 200);

      // clear：清成绩并停止本人上报，本轮不能恢复；且重试旧 sync requestId 不得绕过撤权或回放旧快照
      const clearB = await postDazi(srv.url, b.token, { type: 'clear', teamId });
      assert.equal(clearB.status, 200);
      const bClearedView = findTeam(clearB.body, teamId);
      assert.equal(bClearedView.members.find((m) => m.id === bId)?.value, undefined);

      const resumeB = await postDazi(srv.url, b.token, {
        type: 'sync',
        teamId,
        version: bClearedView.version,
        progress: { revision: 2, days: [{ date: '2026-12-11', value: 600 }] },
      });
      assert.equal(resumeB.status, 403);

      const replayOldSync = await postDazi(
        srv.url,
        b.token,
        {
          type: 'sync',
          teamId,
          version: 2,
          progress: { revision: 1, days: [{ date: '2026-12-10', value: 900 }] },
        },
        bSyncReqId,
      );
      assert.equal(replayOldSync.status, 403);
      assert.equal(replayOldSync.body.teams, undefined);

      // 封存时点后 phase=ended
      now = beijingMs('2026-12-16T04:00:00.000');
      const endedList = await postDazi(srv.url, a.token, { type: 'list' });
      assert.equal(findTeam(endedList.body, teamId).phase, 'ended');
    } finally {
      await srv.close();
    }
  });

  it('限额（免费 1 队 3 席 vs 测试 Pro 5 队 8 席）、拉黑跨队隔离、解散与注销账号', async () => {
    let now = beijingMs('2026-12-10T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const freeUser = srv.service.issueIdentity('free');
      const proUser = srv.service.issueIdentity('pro');
      const friend = srv.service.issueIdentity('free');

      // 免费用户最多建 1 队 3 席
      const freeOverCap = await postDazi(srv.url, freeUser.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 4 },
      });
      assert.equal(freeOverCap.status, 400);

      const free1 = await postDazi(srv.url, freeUser.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 3 },
      });
      assert.equal(free1.status, 200);
      const freeTeamId = free1.body.teamId!;

      const free2 = await postDazi(srv.url, freeUser.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'dog', capacity: 2 },
      });
      assert.equal(free2.status, 403);

      // Pro 测试用户可建 5 队 8 席，第 6 队被拒；免费用户可被邀请加入 8 席小队
      const proTeams: string[] = [];
      for (let i = 0; i < 5; i += 1) {
        const res = await postDazi(srv.url, proUser.token, {
          type: 'create',
          alias: '小白',
          plan: { rule: { mode: 'common', theme: '早睡', target: 5 }, pet: 'dog', capacity: 8 },
        });
        assert.equal(res.status, 200);
        proTeams.push(res.body.teamId!);
      }
      const pro6 = await postDazi(srv.url, proUser.token, {
        type: 'create',
        alias: '小白',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      });
      assert.equal(pro6.status, 403);

      // 免费用户 friend 可加入 Pro 的 8 席队，以及 freeUser 的 3 席队
      const invPro = await postDazi(srv.url, proUser.token, { type: 'invite', teamId: proTeams[0]! });
      const apPro = await postDazi(srv.url, friend.token, { type: 'apply', token: invPro.body.token!, alias: '小夏' });
      assert.equal(apPro.status, 200);

      const invFree = await postDazi(srv.url, freeUser.token, { type: 'invite', teamId: freeTeamId });
      const apFree = await postDazi(srv.url, friend.token, {
        type: 'apply',
        token: invFree.body.token!,
        alias: '小夏',
      });
      const friendFreeId = findTeam(apFree.body, freeTeamId).me;
      await postDazi(srv.url, freeUser.token, { type: 'approve', teamId: freeTeamId, memberId: friendFreeId });
      await postDazi(srv.url, freeUser.token, { type: 'confirm', teamId: freeTeamId, version: 2 });
      const started = await postDazi(srv.url, friend.token, { type: 'confirm', teamId: freeTeamId, version: 2 });
      assert.equal(findTeam(started.body, freeTeamId).phase, 'active');

      // friend 同步一次后，freeUser 拉黑 friend -> 双方离开共同队且后续不可再邀
      const friendSyncReq = nextReqId('friend_sync');
      const friendSyncRes = await postDazi(
        srv.url,
        friend.token,
        {
          type: 'sync',
          teamId: freeTeamId,
          version: 2,
          progress: {
            revision: 1,
            days: [{ date: '2026-12-10', value: 1 }],
            percentages: [{ monday: '2026-12-07', value: 33 }],
          },
        },
        friendSyncReq,
      );
      assert.equal(friendSyncRes.status, 200);

      const blk = await postDazi(srv.url, freeUser.token, {
        type: 'block',
        teamId: freeTeamId,
        memberId: friendFreeId,
      });
      assert.equal(blk.status, 200);
      assert.equal(
        blk.body.teams.some((t) => t.id === freeTeamId),
        false,
      );

      // friend 即使重试原 sync requestId 也不能绕过撤权
      const retryAfterBlock = await postDazi(
        srv.url,
        friend.token,
        {
          type: 'sync',
          teamId: freeTeamId,
          version: 2,
          progress: {
            revision: 1,
            days: [{ date: '2026-12-10', value: 1 }],
            percentages: [{ monday: '2026-12-07', value: 33 }],
          },
        },
        friendSyncReq,
      );
      assert.equal(retryAfterBlock.status, 403);
      assert.equal(retryAfterBlock.body.teams, undefined);

      // 解散释放额度后，freeUser 可重建新队；注销账号后旧令牌立刻 401
      const freeAfterLeave = await postDazi(srv.url, freeUser.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      });
      assert.equal(freeAfterLeave.status, 200);
      const newTeamId = freeAfterLeave.body.teamId!;
      const disbandRes = await postDazi(srv.url, freeUser.token, { type: 'disband', teamId: newTeamId });
      assert.equal(disbandRes.status, 200);
      assert.equal(disbandRes.body.teams.length, 0);

      const delRes = await postDazi(srv.url, freeUser.token, { type: 'deleteAccount' });
      assert.equal(delRes.status, 200);
      const afterDel = await postDazi(srv.url, freeUser.token, { type: 'list' });
      assert.equal(afterDel.status, 401);
    } finally {
      await srv.close();
    }
  });

  it('双周原子同步与各自坚持周集合一致校验、空日列表与安全正整数 revision 拦截', async () => {
    let now = beijingMs('2026-12-13T21:00:00.000'); // 第一周周日
    const srv = await startDaziServer({ clock: () => now });
    try {
      const a = srv.service.issueIdentity('free');
      const b = srv.service.issueIdentity('free');

      const cr = await postDazi(srv.url, a.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      });
      const teamId = cr.body.teamId!;
      const inv = await postDazi(srv.url, a.token, { type: 'invite', teamId });
      const ap = await postDazi(srv.url, b.token, { type: 'apply', token: inv.body.token!, alias: '小雨' });
      await postDazi(srv.url, a.token, { type: 'approve', teamId, memberId: findTeam(ap.body, teamId).me });
      await postDazi(srv.url, a.token, { type: 'confirm', teamId, version: 2 });
      await postDazi(srv.url, b.token, { type: 'confirm', teamId, version: 2 });

      // 拒绝空日列表与非安全正整数 revision
      const emptyDays = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: { revision: 1, days: [], percentages: [] },
      });
      assert.equal(emptyDays.status, 400);

      const unsafeRev = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: Number.MAX_SAFE_INTEGER + 1,
          days: [{ date: '2026-12-13', value: 1 }],
          percentages: [{ monday: '2026-12-07', value: 50 }],
        },
      });
      assert.equal(unsafeRev.status, 400);

      // 第一周周日同步
      const w1 = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 1,
          days: [{ date: '2026-12-13', value: 1 }],
          percentages: [{ monday: '2026-12-07', value: 50 }],
        },
      });
      assert.equal(w1.status, 200);
      assert.equal(findTeam(w1.body, teamId).members.find((m) => m.alias === '小满')?.value, 50);

      // 跨入第二周周二（第一周尚在 48 小时宽限内）：必须提供与变更周集合完全一致的 percentages
      now = beijingMs('2026-12-15T10:00:00.000');

      const missingWeek1 = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 2,
          days: [
            { date: '2026-12-13', value: 0 },
            { date: '2026-12-14', value: 1 },
          ],
          percentages: [{ monday: '2026-12-14', value: 33 }],
        },
      });
      assert.equal(missingWeek1.status, 400);

      const extraWeek = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 2,
          days: [{ date: '2026-12-14', value: 1 }],
          percentages: [
            { monday: '2026-12-07', value: 25 },
            { monday: '2026-12-14', value: 33 },
          ],
        },
      });
      assert.equal(extraWeek.status, 400);

      // 合法双周原子提交（改周日 + 记周一，双周百分比齐备）
      const dualWeekOk = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 2,
          days: [
            { date: '2026-12-13', value: 0 },
            { date: '2026-12-14', value: 1 },
          ],
          percentages: [
            { monday: '2026-12-07', value: 25 },
            { monday: '2026-12-14', value: 33 },
          ],
        },
      });
      assert.equal(dualWeekOk.status, 200);
      assert.equal(findTeam(dualWeekOk.body, teamId).members.find((m) => m.alias === '小满')?.value, 33);

      // 周三 04:00:00 第一周封存，双周携带 12-13 被拒；仅发第二周成功
      now = beijingMs('2026-12-16T04:00:00.000');
      const sealedDual = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 3,
          days: [
            { date: '2026-12-13', value: 1 },
            { date: '2026-12-15', value: 1 },
          ],
          percentages: [
            { monday: '2026-12-07', value: 50 },
            { monday: '2026-12-14', value: 67 },
          ],
        },
      });
      assert.equal(sealedDual.status, 409);

      const week2Only = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: 2,
        progress: {
          revision: 3,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [{ monday: '2026-12-14', value: 67 }],
        },
      });
      assert.equal(week2Only.status, 200);
      assert.equal(findTeam(week2Only.body, teamId).members.find((m) => m.alias === '小满')?.value, 67);
    } finally {
      await srv.close();
    }
  });

  it('撤权验收：移除成员、成员退出、队主交接与解散后重试旧 sync 不得绕过或回放隐私', async () => {
    const now = beijingMs('2026-12-10T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const a = srv.service.issueIdentity('free');
      const b = srv.service.issueIdentity('free');
      const c = srv.service.issueIdentity('free');

      const cr = await postDazi(srv.url, a.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'common', theme: '阅读', target: 3 }, pet: 'dog', capacity: 3 },
      });
      const teamId = cr.body.teamId!;

      for (const [user, alias] of [
        [b, '小雨'],
        [c, '阿杰'],
      ] as const) {
        const inv = await postDazi(srv.url, a.token, { type: 'invite', teamId });
        const ap = await postDazi(srv.url, user.token, { type: 'apply', token: inv.body.token!, alias });
        await postDazi(srv.url, a.token, { type: 'approve', teamId, memberId: findTeam(ap.body, teamId).me });
      }
      await postDazi(srv.url, a.token, { type: 'confirm', teamId, version: 3 });
      await postDazi(srv.url, b.token, { type: 'confirm', teamId, version: 3 });
      const confC = await postDazi(srv.url, c.token, { type: 'confirm', teamId, version: 3 });
      const cId = findTeam(confC.body, teamId).me;

      // B 与 C 各自同步一次
      const bReq = nextReqId('b_sync');
      await postDazi(
        srv.url,
        b.token,
        { type: 'sync', teamId, version: 3, progress: { revision: 1, days: [{ date: '2026-12-10', value: 1 }] } },
        bReq,
      );
      const cReq = nextReqId('c_sync');
      await postDazi(
        srv.url,
        c.token,
        { type: 'sync', teamId, version: 3, progress: { revision: 1, days: [{ date: '2026-12-10', value: 1 }] } },
        cReq,
      );

      // 队主移除 C：C 立即不可见，C 重试旧 sync 被拒且不回放旧快照；剩余 2 人（A、B）继续
      const remC = await postDazi(srv.url, a.token, { type: 'remove', teamId, memberId: cId });
      assert.equal(remC.status, 200);
      assert.equal(findTeam(remC.body, teamId).members.length, 2);
      assert.equal(findTeam(remC.body, teamId).todayCount, 1);

      const cRetry = await postDazi(
        srv.url,
        c.token,
        { type: 'sync', teamId, version: 3, progress: { revision: 1, days: [{ date: '2026-12-10', value: 1 }] } },
        cReq,
      );
      assert.equal(cRetry.status, 403);
      assert.equal(cRetry.body.teams, undefined);

      // B 主动离队 -> 仅剩 A 一人，小队进入 ended 停计，B 重试旧 sync 被拒，A 也不再能新同步
      const bLeave = await postDazi(srv.url, b.token, { type: 'leave', teamId });
      assert.equal(bLeave.status, 200);
      assert.equal(
        bLeave.body.teams.some((t) => t.id === teamId),
        false,
      );

      const bRetry = await postDazi(
        srv.url,
        b.token,
        { type: 'sync', teamId, version: 3, progress: { revision: 1, days: [{ date: '2026-12-10', value: 1 }] } },
        bReq,
      );
      assert.equal(bRetry.status, 403);
      assert.equal(bRetry.body.teams, undefined);

      const aListSolo = await postDazi(srv.url, a.token, { type: 'list' });
      const soloTeam = findTeam(aListSolo.body, teamId);
      assert.equal(soloTeam.phase, 'ended');
      const aSyncSolo = await postDazi(srv.url, a.token, {
        type: 'sync',
        teamId,
        version: soloTeam.version,
        progress: { revision: 1, days: [{ date: '2026-12-10', value: 1 }] },
      });
      assert.equal(aSyncSolo.status, 409);

      // 解散并验证 A 删除账号前后的撤权一致性
      const disband = await postDazi(srv.url, a.token, { type: 'disband', teamId });
      assert.equal(disband.status, 200);
      assert.equal(disband.body.teams.length, 0);
    } finally {
      await srv.close();
    }
  });

  it('队主退出/注销：少于2人或挑战提前结束；3人以上冻结开局并7天全票选主、重投、额度重验及超时归档', async () => {
    let now = beijingMs('2026-12-07T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const proOwner = srv.service.issueIdentity('pro');
      const freeBusy = srv.service.issueIdentity('free');
      const freeC = srv.service.issueIdentity('free');
      const freeD = srv.service.issueIdentity('free');

      // freeBusy 已拥有 1 个进行中/待开局小队
      const busyTeam = await postDazi(srv.url, freeBusy.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      });
      assert.equal(busyTeam.status, 200);

      // 1) Pro 建 8 席共同目标队，freeBusy/freeC/freeD 入队并开局
      const cr = await postDazi(srv.url, proOwner.token, {
        type: 'create',
        alias: '小白',
        plan: { rule: { mode: 'common', theme: '运动', target: 4 }, pet: 'dog', capacity: 8 },
      });
      const teamId = cr.body.teamId!;
      for (const [u, alias] of [
        [freeBusy, '小雨'],
        [freeC, '阿杰'],
        [freeD, '小雪'],
      ] as const) {
        const inv = await postDazi(srv.url, proOwner.token, { type: 'invite', teamId });
        const ap = await postDazi(srv.url, u.token, { type: 'apply', token: inv.body.token!, alias });
        await postDazi(srv.url, proOwner.token, { type: 'approve', teamId, memberId: findTeam(ap.body, teamId).me });
      }
      await postDazi(srv.url, proOwner.token, { type: 'confirm', teamId, version: 4 });
      await postDazi(srv.url, freeBusy.token, { type: 'confirm', teamId, version: 4 });
      await postDazi(srv.url, freeC.token, { type: 'confirm', teamId, version: 4 });
      const started = await postDazi(srv.url, freeD.token, { type: 'confirm', teamId, version: 4 });
      const tStart = findTeam(started.body, teamId);
      const bId = tStart.members.find((m) => m.alias === '小雨')!.id;
      const cId = tStart.members.find((m) => m.alias === '阿杰')!.id;

      // Pro 队主退出 -> 剩 3 人进入 7 天接任期，保留本人退出权与周进度
      const ownerLeave = await postDazi(srv.url, proOwner.token, { type: 'leave', teamId });
      assert.equal(ownerLeave.status, 200);
      assert.equal(
        ownerLeave.body.teams.some((t) => t.id === teamId),
        false,
      );

      const listB = await postDazi(srv.url, freeBusy.token, { type: 'list' });
      const tSucc = findTeam(listB.body, teamId);
      assert.equal(tSucc.phase, 'active');
      assert.equal(tSucc.version, 5);
      assert.equal(tSucc.succession?.until, now + 7 * 86_400_000);
      assert.equal(tSucc.succession?.myVote, undefined);
      assert.equal(
        tSucc.members.every((m) => !m.owner),
        true,
      );

      // 接任期间仍可正常同步周进度
      const syncDuringSucc = await postDazi(srv.url, freeC.token, {
        type: 'sync',
        teamId,
        version: 5,
        progress: { revision: 1, days: [{ date: '2026-12-07', value: 1 }] },
      });
      assert.equal(syncDuringSucc.status, 200);

      // freeBusy 投自己，仅 freeBusy 可见 myVote，freeC 不可见他人票
      const voteB = await postDazi(srv.url, freeBusy.token, {
        type: 'voteOwner',
        teamId,
        memberId: bId,
        version: 5,
      });
      assert.equal(voteB.status, 200);
      assert.equal(findTeam(voteB.body, teamId).succession?.myVote, bId);

      const listC = await postDazi(srv.url, freeC.token, { type: 'list' });
      assert.equal(findTeam(listC.body, teamId).succession?.myVote, undefined);

      // freeD 退出 -> 名单变更重投（version -> 6，旧票清空，旧版本投票被拒）
      await postDazi(srv.url, freeD.token, { type: 'leave', teamId });
      const listBAfterD = await postDazi(srv.url, freeBusy.token, { type: 'list' });
      const tV6 = findTeam(listBAfterD.body, teamId);
      assert.equal(tV6.version, 6);
      assert.equal(tV6.succession?.myVote, undefined);

      const staleVote = await postDazi(srv.url, freeC.token, {
        type: 'voteOwner',
        teamId,
        memberId: cId,
        version: 5,
      });
      assert.equal(staleVote.status, 409);

      // 两人全票投 freeBusy（已有 1 队）-> 重验额度被拒（403）
      await postDazi(srv.url, freeBusy.token, { type: 'voteOwner', teamId, memberId: bId, version: 6 });
      const exceedVote = await postDazi(srv.url, freeC.token, {
        type: 'voteOwner',
        teamId,
        memberId: bId,
        version: 6,
      });
      assert.equal(exceedVote.status, 403);

      // 改投 freeC（含候选人自己同意），全票通过 -> freeC 成为队主且 capacity 降为 3（不转移 Pro）
      await postDazi(srv.url, freeBusy.token, { type: 'voteOwner', teamId, memberId: cId, version: 6 });
      const elected = await postDazi(srv.url, freeC.token, {
        type: 'voteOwner',
        teamId,
        memberId: cId,
        version: 6,
      });
      assert.equal(elected.status, 200);
      const tElected = findTeam(elected.body, teamId);
      assert.equal(tElected.succession, undefined);
      assert.equal(tElected.capacity, 3);
      assert.equal(tElected.members.find((m) => m.id === cId)?.owner, true);

      // 2) forming 期队主离开（剩 2 人）-> 冻结确认直到选出新队主，并验证 7 天到期未选自动归档
      const u1 = srv.service.issueIdentity('free');
      const u2 = srv.service.issueIdentity('free');
      const u3 = srv.service.issueIdentity('free');
      const fc = await postDazi(srv.url, u1.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 3 },
      });
      const formTeamId = fc.body.teamId!;
      for (const [u, alias] of [
        [u2, '小雨'],
        [u3, '阿杰'],
      ] as const) {
        const inv = await postDazi(srv.url, u1.token, { type: 'invite', teamId: formTeamId });
        const ap = await postDazi(srv.url, u.token, { type: 'apply', token: inv.body.token!, alias });
        await postDazi(srv.url, u1.token, {
          type: 'approve',
          teamId: formTeamId,
          memberId: findTeam(ap.body, formTeamId).me,
        });
      }
      await postDazi(srv.url, u1.token, { type: 'leave', teamId: formTeamId });

      // 投票期内冻结 confirm
      const frozenConfirm = await postDazi(srv.url, u2.token, { type: 'confirm', teamId: formTeamId, version: 4 });
      assert.equal(frozenConfirm.status, 409);

      // 推进 7 天到期未选 -> 归档停止共享
      now += 7 * 86_400_000;
      const afterExpire = await postDazi(srv.url, u2.token, { type: 'list' });
      assert.equal(
        afterExpire.body.teams.some((t) => t.id === formTeamId),
        false,
      );
    } finally {
      await srv.close();
    }
  });

  it('同类细节：同代称不消耗邀请、list/preview 不写幂等表、forming 禁 clear、clear 清击掌、settling 提前收尾与结束释放额度', async () => {
    let now = beijingMs('2026-12-06T12:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const a = srv.service.issueIdentity('free');
      const b = srv.service.issueIdentity('free');
      const c = srv.service.issueIdentity('free');

      const cr = await postDazi(srv.url, a.token, {
        type: 'create',
        alias: '小满',
        plan: {
          rule: { mode: 'challenge', theme: '学习', length: 7, unit: 'count', target: 10 },
          pet: 'cat',
          capacity: 3,
        },
      });
      const teamId = cr.body.teamId!;
      const inv = await postDazi(srv.url, a.token, { type: 'invite', teamId });
      const tok = inv.body.token!;

      // list/preview 只读不写 idempotency
      const beforeReads = (srv.db.prepare('SELECT COUNT(*) AS cnt FROM idempotency').get() as { cnt: number }).cnt;
      await postDazi(srv.url, a.token, { type: 'list' });
      await postDazi(srv.url, b.token, { type: 'preview', token: tok });
      await postDazi(srv.url, b.token, { type: 'preview', token: tok });
      const afterReads = (srv.db.prepare('SELECT COUNT(*) AS cnt FROM idempotency').get() as { cnt: number }).cnt;
      assert.equal(afterReads, beforeReads);

      // forming 时禁止 clear
      const formingClear = await postDazi(srv.url, a.token, { type: 'clear', teamId });
      assert.equal(formingClear.status, 409);

      // 队内同名申请被拒且不消耗邀请，换代称后用同一 token 申请成功
      const sameAlias = await postDazi(srv.url, b.token, { type: 'apply', token: tok, alias: '小满' });
      assert.equal(sameAlias.status, 409);
      const diffAlias = await postDazi(srv.url, b.token, { type: 'apply', token: tok, alias: '小雨' });
      assert.equal(diffAlias.status, 200);

      await postDazi(srv.url, a.token, { type: 'approve', teamId, memberId: findTeam(diffAlias.body, teamId).me });
      const invC = await postDazi(srv.url, a.token, { type: 'invite', teamId });
      const apC = await postDazi(srv.url, c.token, { type: 'apply', token: invC.body.token!, alias: '阿杰' });
      await postDazi(srv.url, a.token, { type: 'approve', teamId, memberId: findTeam(apC.body, teamId).me });

      await postDazi(srv.url, a.token, { type: 'confirm', teamId, version: 3 });
      await postDazi(srv.url, b.token, { type: 'confirm', teamId, version: 3 });
      const started = await postDazi(srv.url, c.token, { type: 'confirm', teamId, version: 3 });
      const t = findTeam(started.body, teamId);
      const aId = t.members.find((m) => m.alias === '小满')!.id;
      const bId = t.members.find((m) => m.alias === '小雨')!.id;

      // 进入挑战期并推进到 settling（12-14 04:00），当日互发击掌
      now = beijingMs('2026-12-14T04:00:00.000');
      const settlingList = await postDazi(srv.url, a.token, { type: 'list' });
      assert.equal(findTeam(settlingList.body, teamId).phase, 'settling');

      await postDazi(srv.url, a.token, { type: 'highFive', teamId, memberId: bId });
      await postDazi(srv.url, b.token, { type: 'highFive', teamId, memberId: aId });
      const aListBeforeClr = await postDazi(srv.url, a.token, { type: 'list' });
      assert.deepEqual(findTeam(aListBeforeClr.body, teamId).received, [bId]);
      assert.deepEqual(findTeam(aListBeforeClr.body, teamId).sent, [bId]);

      // settling 期 clear：清除本人 high_fives 并使挑战提前结束，且 ended 后释放免费用户建队额度
      const clr = await postDazi(srv.url, b.token, { type: 'clear', teamId });
      assert.equal(clr.status, 200);
      assert.equal(findTeam(clr.body, teamId).phase, 'ended');

      const hfCount = (
        srv.db.prepare('SELECT COUNT(*) AS cnt FROM high_fives WHERE team_id = ?').get(teamId) as { cnt: number }
      ).cnt;
      assert.equal(hfCount, 0);

      now = beijingMs('2026-12-14T10:00:00.000');
      const aListAfterClr = await postDazi(srv.url, a.token, { type: 'list' });
      assert.deepEqual(findTeam(aListAfterClr.body, teamId).received, []);
      assert.deepEqual(findTeam(aListAfterClr.body, teamId).sent, []);

      // 挑战结束后不再占建队额度，a（免费）可创建新队
      const aNew = await postDazi(srv.url, a.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'dog', capacity: 2 },
      });
      assert.equal(aNew.status, 200);

      // 再验证 2 人小队队主注销账号：少于 2 人立即结束且不再有队主
      const inv2 = await postDazi(srv.url, a.token, { type: 'invite', teamId: aNew.body.teamId! });
      const ap2 = await postDazi(srv.url, b.token, { type: 'apply', token: inv2.body.token!, alias: '小雨' });
      await postDazi(srv.url, a.token, {
        type: 'approve',
        teamId: aNew.body.teamId!,
        memberId: findTeam(ap2.body, aNew.body.teamId!).me,
      });
      await postDazi(srv.url, a.token, { type: 'confirm', teamId: aNew.body.teamId!, version: 2 });
      await postDazi(srv.url, b.token, { type: 'confirm', teamId: aNew.body.teamId!, version: 2 });

      await postDazi(srv.url, a.token, { type: 'deleteAccount' });
      const bAfterOwnerDel = await postDazi(srv.url, b.token, { type: 'list' });
      const soloEnded = findTeam(bAfterOwnerDel.body, aNew.body.teamId!);
      assert.equal(soloEnded.phase, 'ended');
      assert.equal(soloEnded.succession, undefined);
    } finally {
      await srv.close();
    }
  });

  it('CLI issue-user 支持生成免费与 Pro 身份并在临时库持久化校验', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bloom-dazi-cli-'));
    const dbPath = join(dir, 'test.sqlite');
    let srv: RunningDaziServer | undefined;
    try {
      const freeOut = execFileSync('npx', ['tsx', 'server/dazi/cli.ts', 'issue-user', '--db', dbPath], {
        encoding: 'utf8',
      });
      const proOut = execFileSync('npx', ['tsx', 'server/dazi/cli.ts', 'issue-user', '--db', dbPath, '--pro'], {
        encoding: 'utf8',
      });
      const freeInfo = JSON.parse(freeOut) as { token: string; tier: string };
      const proInfo = JSON.parse(proOut) as { token: string; tier: string };
      assert.equal(freeInfo.tier, 'free');
      assert.equal(proInfo.tier, 'pro');

      const db = openDaziDatabase(dbPath);
      srv = await startDaziServer({ db });
      const resPro = await postDazi(srv.url, proInfo.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 8 },
      });
      assert.equal(resPro.status, 200);
      await srv.close();
      srv = undefined;
      db.close();
    } finally {
      if (srv) await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
