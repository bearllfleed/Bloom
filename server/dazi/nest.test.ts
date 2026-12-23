import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Nest, NestCommand, NestReply } from '../../src/domain/dazi/nest';
import { assertLoopbackHost, startDaziServer } from './http';

function beijingMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+08:00`);
}

let reqSeq = 0;
function nextReqId(prefix = 'nreq'): string {
  reqSeq += 1;
  return `${prefix}_${reqSeq}`;
}

async function postNest(
  url: string,
  token: string | undefined,
  command: NestCommand,
  requestId = nextReqId(),
): Promise<{ status: number; body: NestReply & { error?: string } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${url}/v2/dazi`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ requestId, command }),
  });
  const body = (await res.json()) as NestReply & { error?: string };
  return { status: res.status, body };
}

async function postNestRaw(
  url: string,
  token: string | undefined,
  payload: unknown,
): Promise<{ status: number; body: { error?: string } }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token !== undefined) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${url}/v2/dazi`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as { error?: string };
  return { status: res.status, body };
}

async function postV1(
  url: string,
  token: string,
  command: unknown,
  requestId = nextReqId('v1'),
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${url}/v1/dazi`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ requestId, command }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

function findNest(reply: NestReply, nestId: string): Nest {
  const nest = reply.nests.find((n) => n.id === nestId);
  assert.ok(nest, `期望找到小窝 ${nestId}`);
  return nest;
}

describe('Bloom 搭子小窝 V2 (/v2/dazi) HTTP + SQLite 联调测试', () => {
  it('鉴权、回环保护、严格字段白名单与摘要存储校验', async () => {
    assert.throws(() => assertLoopbackHost('0.0.0.0'));

    const now = beijingMs('2026-12-13T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');

      const noAuth = await postNest(srv.url, undefined, { type: 'list' });
      assert.equal(noAuth.status, 401);

      const forged = 'forged_v2_secret_999';
      const badAuth = await postNest(srv.url, forged, { type: 'list' });
      assert.equal(badAuth.status, 401);
      assert.equal(badAuth.body.error?.includes(forged), false);

      // 拒绝根对象/指令多余字段、超长名字、private 携带名称类型、percent 携带 detail
      const badRoot = await postNestRaw(srv.url, alice.token, {
        requestId: nextReqId(),
        command: { type: 'list' },
        pro: true,
      });
      assert.equal(badRoot.status, 400);

      const longName = await postNest(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        name: '一二三四五六七八九十十一二',
        pet: 'cat',
        petName: '饭团',
      });
      assert.equal(longName.status, 400);

      const longPet = await postNest(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        name: '两个小懒蛋',
        pet: 'cat',
        petName: '一二三四五六七八九',
      });
      assert.equal(longPet.status, 400);

      const created = await postNest(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        name: '两个小懒蛋',
        pet: 'cat',
        petName: '饭团',
      });
      assert.equal(created.status, 200);
      const nestId = created.body.nestId!;
      const nest = findNest(created.body, nestId);
      assert.equal(nest.rows.length, 0);
      assert.equal(nest.members.length, 1);
      assert.equal(nest.members[0]?.owner, true);

      // private 不可带 name/kind；percent 不可带 detail；unit > 20 被拒
      const badPrivateInfo = await postNestRaw(srv.url, alice.token, {
        requestId: nextReqId(),
        command: {
          type: 'publish',
          nestId,
          items: [{ key: 'k1', info: { visibility: 'private', name: '秘密', kind: 'count' } }],
        },
      });
      assert.equal(badPrivateInfo.status, 400);

      const badPercentDetail = await postNestRaw(srv.url, alice.token, {
        requestId: nextReqId(),
        command: {
          type: 'publish',
          nestId,
          items: [
            {
              key: 'k1',
              info: { visibility: 'percent', name: '喝水', kind: 'amount' },
              progress: {
                date: '2026-12-13',
                percent: 50,
                detail: { value: 1000, target: 2000, unit: 'ml' },
              },
            },
          ],
        },
      });
      assert.equal(badPercentDetail.status, 400);

      const badUnit = await postNest(srv.url, alice.token, {
        type: 'publish',
        nestId,
        items: [
          {
            key: 'k1',
            info: { visibility: 'detail', name: '喝水', kind: 'amount' },
            progress: {
              date: '2026-12-13',
              percent: 50,
              detail: { value: 1, target: 2, unit: '一二三四五六七八九十十一二三四五六七八九十' },
            },
          },
        ],
      });
      assert.equal(badUnit.status, 400);

      // 邀请后检查 DB 不保存明文令牌，list/preview 不写幂等表
      const invRes = await postNest(srv.url, alice.token, { type: 'invite', nestId });
      assert.equal(invRes.status, 200);
      const inviteToken = invRes.body.token!;
      assert.match(inviteToken, /^[A-Z0-9]{8}$/);

      await postNest(srv.url, alice.token, { type: 'list' });
      await postNest(srv.url, alice.token, { type: 'preview', token: inviteToken });

      const invRows = srv.db.prepare('SELECT token_hash FROM nest_invites').all() as { token_hash: string }[];
      assert.equal(
        invRows.some((r) => r.token_hash.includes(inviteToken)),
        false,
      );
      const idemRows = srv.db.prepare('SELECT * FROM nest_idempotency').all();
      assert.equal(JSON.stringify(idemRows).includes(inviteToken), false);
      assert.equal(JSON.stringify(idemRows).includes('list'), false);
      assert.equal(JSON.stringify(idemRows).includes('preview'), false);
    } finally {
      await srv.close();
    }
  });

  it('空小窝、团队资料权限、任意成员邀请、24h 过期/撤回、并发抢码与 preview→join 不自动参加项目', async () => {
    let now = beijingMs('2026-12-13T09:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');
      const bob = srv.service.issueIdentity('free');
      const carol = srv.service.issueIdentity('free');

      const cRes = await postNest(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        name: '两个小懒蛋',
        pet: 'cat',
        petName: '饭团',
      });
      const nestId = cRes.body.nestId!;

      // 仅队主可编辑团队资料
      const ownerEdit = await postNest(srv.url, alice.token, {
        type: 'edit',
        nestId,
        name: '懒蛋小窝',
        pet: 'dog',
        petName: '栗子',
      });
      assert.equal(ownerEdit.status, 200);
      assert.equal(findNest(ownerEdit.body, nestId).name, '懒蛋小窝');
      assert.equal(findNest(ownerEdit.body, nestId).pet, 'dog');

      // 邀请 1 -> 撤回 -> 邀请 2 -> 24h 过期 -> 邀请 3
      const inv1 = await postNest(srv.url, alice.token, { type: 'invite', nestId });
      const tok1 = inv1.body.token!;
      const rev1 = await postNest(srv.url, alice.token, { type: 'revokeInvite', nestId });
      assert.equal(rev1.status, 200);
      assert.equal((await postNest(srv.url, bob.token, { type: 'preview', token: tok1 })).status, 410);

      const inv2 = await postNest(srv.url, alice.token, { type: 'invite', nestId });
      const tok2 = inv2.body.token!;
      now += 24 * 3_600_000;
      assert.equal((await postNest(srv.url, bob.token, { type: 'preview', token: tok2 })).status, 410);

      // 小满先分享一个项目，再邀请小雨；小雨 preview 后 join 不会自动参加该项目
      await postNest(srv.url, alice.token, {
        type: 'publish',
        nestId,
        items: [{ key: 'k_water', info: { visibility: 'percent', name: '喝水', kind: 'amount' } }],
      });

      const inv3 = await postNest(srv.url, alice.token, { type: 'invite', nestId });
      const tok3 = inv3.body.token!;
      const preview = await postNest(srv.url, bob.token, { type: 'preview', token: tok3 });
      assert.equal(preview.status, 200);
      assert.equal(preview.body.preview?.ownerAlias, '小满');
      assert.equal(preview.body.preview?.petName, '栗子');

      // 同代称拒绝且不消耗邀请
      const dupAlias = await postNest(srv.url, bob.token, { type: 'join', token: tok3, alias: '小满' });
      assert.equal(dupAlias.status, 409);

      const joinBob = await postNest(srv.url, bob.token, { type: 'join', token: tok3, alias: '小雨' });
      assert.equal(joinBob.status, 200);
      assert.equal(joinBob.body.nestId, nestId);

      const bobNest = findNest(joinBob.body, nestId);
      assert.equal(bobNest.members.length, 2);
      assert.equal(bobNest.rows.length, 1);
      assert.equal(bobNest.rows[0]?.participants.length, 1); // 小雨未自动参加喝水

      // 非队主不能编辑资料，也不能生成或撤回邀请
      const bobEdit = await postNest(srv.url, bob.token, {
        type: 'edit',
        nestId,
        name: '篡改名',
        pet: 'cat',
        petName: '球球',
      });
      assert.equal(bobEdit.status, 403);

      const bobInv = await postNest(srv.url, bob.token, { type: 'invite', nestId });
      assert.equal(bobInv.status, 403);
      const bobRevoke = await postNest(srv.url, bob.token, { type: 'revokeInvite', nestId });
      assert.equal(bobRevoke.status, 403);

      const aliceInv4 = await postNest(srv.url, alice.token, { type: 'invite', nestId });
      assert.equal(aliceInv4.status, 200);
      const tok4 = aliceInv4.body.token!;

      // 并发抢同一个一次一码，仅一人成功
      const [r1, r2] = await Promise.all([
        postNest(srv.url, carol.token, { type: 'join', token: tok4, alias: '小熊' }),
        postNest(srv.url, alice.token, { type: 'join', token: tok4, alias: '小鹿' }),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409]);

      // 幂等重试同 requestId 与冲突校验
      const idemReq = nextReqId('idem_edit');
      const ok1 = await postNest(
        srv.url,
        alice.token,
        { type: 'edit', nestId, name: '小窝一号', pet: 'cat', petName: '饭团' },
        idemReq,
      );
      const ok2 = await postNest(
        srv.url,
        alice.token,
        { type: 'edit', nestId, name: '小窝一号', pet: 'cat', petName: '饭团' },
        idemReq,
      );
      const conflict = await postNest(
        srv.url,
        alice.token,
        { type: 'edit', nestId, name: '小窝二号', pet: 'cat', petName: '饭团' },
        idemReq,
      );
      assert.equal(ok1.status, 200);
      assert.equal(ok2.status, 200);
      assert.equal(conflict.status, 409);
    } finally {
      await srv.close();
    }
  });

  it('三人二组：批量原子 publish、自愿加入同 kind、private 不可加、跨组 Pro 权益与可见范围擦除、unshare 删空行', async () => {
    const now = beijingMs('2026-12-13T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');
      const bob = srv.service.issueIdentity('free');
      const carol = srv.service.issueIdentity('pro');

      // 两组小窝：小窝1（小满、小雨、小熊），小窝2（小满、小熊）
      const n1Res = await postNest(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        name: '两个小懒蛋',
        pet: 'cat',
        petName: '饭团',
      });
      const nest1 = n1Res.body.nestId!;
      const inv1Bob = (await postNest(srv.url, alice.token, { type: 'invite', nestId: nest1 })).body.token!;
      await postNest(srv.url, bob.token, { type: 'join', token: inv1Bob, alias: '小雨' });
      const inv1Carol = (await postNest(srv.url, alice.token, { type: 'invite', nestId: nest1 })).body.token!;
      await postNest(srv.url, carol.token, { type: 'join', token: inv1Carol, alias: '小熊' });

      const n2Res = await postNest(srv.url, carol.token, {
        type: 'create',
        alias: '小熊',
        name: '晨跑小队',
        pet: 'dog',
        petName: '栗子',
      });
      const nest2 = n2Res.body.nestId!;
      const inv2Alice = (await postNest(srv.url, carol.token, { type: 'invite', nestId: nest2 })).body.token!;
      await postNest(srv.url, alice.token, { type: 'join', token: inv2Alice, alias: '小满' });

      // 小满在小窝1批量分享 3 项：喝水(detail)、阅读(percent)、私人习惯(private)
      const pubA1 = await postNest(srv.url, alice.token, {
        type: 'publish',
        nestId: nest1,
        items: [
          {
            key: 'alice_water',
            info: { visibility: 'detail', name: '喝水', kind: 'amount' },
            progress: { date: '2026-12-13', percent: 75, detail: { value: 1500, target: 2000, unit: 'ml' } },
          },
          {
            key: 'alice_book',
            info: { visibility: 'percent', name: '专注阅读', kind: 'seconds' },
            progress: { date: '2026-12-13', percent: 40 },
          },
          {
            key: 'alice_secret',
            info: { visibility: 'private' },
            progress: { date: '2026-12-13', percent: 100 },
          },
        ],
      });
      assert.equal(pubA1.status, 200);
      const n1View = findNest(pubA1.body, nest1);
      assert.equal(n1View.rows.length, 3);
      assert.equal(pubA1.body.ownKeys.length, 3);

      const waterRow = n1View.rows[0]!;
      const bookRow = n1View.rows[1]!;
      const secretRow = n1View.rows[2]!;

      // 小雨收到的视图：不能看到小满的 key 或账号 id；private 行无 name/kind；detail 行有具体数值
      const bobList = await postNest(srv.url, bob.token, { type: 'list' });
      assert.equal(bobList.body.ownKeys.length, 0);
      const bobN1 = findNest(bobList.body, nest1);
      const bobSecretPart = bobN1.rows.find((r) => r.id === secretRow.id)!.participants[0]!;
      assert.equal(bobSecretPart.visibility, 'private');
      assert.equal('name' in bobSecretPart, false);
      assert.equal('kind' in bobSecretPart, false);
      assert.equal(JSON.stringify(bobList.body).includes('alice_water'), false);

      // 小雨尝试加入全 private 行 -> 403；尝试用不同 kind 加入阅读行 -> 400
      const joinPrivate = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId: nest1,
        items: [{ key: 'bob_x', rowId: secretRow.id, info: { visibility: 'percent', name: '冥想', kind: 'count' } }],
      });
      assert.equal(joinPrivate.status, 403);

      const wrongKind = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId: nest1,
        items: [{ key: 'bob_x', rowId: bookRow.id, info: { visibility: 'percent', name: '跳绳', kind: 'count' } }],
      });
      assert.equal(wrongKind.status, 400);

      // 小雨自愿加入阅读行（同 kind = seconds，各自目标）与喝水行
      const bobJoinRows = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId: nest1,
        items: [
          {
            key: 'bob_book',
            rowId: bookRow.id,
            info: { visibility: 'detail', name: '睡前阅读', kind: 'seconds' },
            progress: { date: '2026-12-13', percent: 100, detail: { value: 15, target: 15, unit: '分钟' } },
          },
          {
            key: 'bob_water',
            rowId: waterRow.id,
            info: { visibility: 'percent', name: '每天喝水', kind: 'amount' },
          },
        ],
      });
      assert.equal(bobJoinRows.status, 200);

      // 每人每行唯一，本人同 key 同组唯一
      const dupRow = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId: nest1,
        items: [{ key: 'bob_book_2', rowId: bookRow.id, info: { visibility: 'private' } }],
      });
      assert.equal(dupRow.status, 409);

      const dupKey = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId: nest1,
        items: [{ key: 'bob_book', info: { visibility: 'percent', name: '睡前阅读2', kind: 'seconds' } }],
      });
      assert.equal(dupKey.status, 409);

      // 免费用户小满在小窝2批量分享：新项目 alice_run + 已在小窝1分享的 alice_water -> 整体原子回滚！
      const atomicFail = await postNest(srv.url, alice.token, {
        type: 'publish',
        nestId: nest2,
        items: [
          { key: 'alice_run', info: { visibility: 'percent', name: '跑步', kind: 'amount' } },
          { key: 'alice_water', info: { visibility: 'percent', name: '喝水', kind: 'amount' } },
        ],
      });
      assert.equal(atomicFail.status, 403);
      const afterFail = await postNest(srv.url, alice.token, { type: 'list' });
      assert.equal(findNest(afterFail.body, nest2).rows.length, 0); // alice_run 也未写入

      // Pro 用户小熊把同一个 key 同时分享到小窝1和小窝2，且可见范围独立
      const pro1 = await postNest(srv.url, carol.token, {
        type: 'publish',
        nestId: nest1,
        items: [
          {
            key: 'carol_run',
            info: { visibility: 'detail', name: '慢跑', kind: 'amount' },
            progress: { date: '2026-12-13', percent: 50, detail: { value: 1.5, target: 3, unit: 'km' } },
          },
        ],
      });
      assert.equal(pro1.status, 200);
      const pro2 = await postNest(srv.url, carol.token, {
        type: 'publish',
        nestId: nest2,
        items: [{ key: 'carol_run', info: { visibility: 'private' } }],
      });
      assert.equal(pro2.status, 200);
      assert.equal(pro2.body.pro, true);
      assert.equal(pro2.body.ownKeys.filter((k) => k.key === 'carol_run').length, 2);

      // 更严格可见范围立即抹除不允许字段：小满把喝水从 detail 降为 percent 再降为 private
      const visPct = await postNest(srv.url, alice.token, {
        type: 'visibility',
        nestId: nest1,
        rowId: waterRow.id,
        info: { visibility: 'percent', name: '喝水', kind: 'amount' },
      });
      assert.equal(visPct.status, 200);
      const alicePartAfterPct = findNest(visPct.body, nest1)
        .rows.find((r) => r.id === waterRow.id)!
        .participants.find((p) => p.memberId === findNest(visPct.body, nest1).me)!;
      assert.equal(alicePartAfterPct.progress?.detail, undefined);

      const dbScrub = srv.db
        .prepare(
          'SELECT info_name, info_kind, detail_value, detail_target, detail_unit FROM nest_participants WHERE row_id = ? AND account_id = (SELECT owner_account_id FROM nests WHERE id = ?)',
        )
        .get(waterRow.id, nest1) as Record<string, unknown>;
      assert.equal(dbScrub.detail_value, null);

      const visPriv = await postNest(srv.url, alice.token, {
        type: 'visibility',
        nestId: nest1,
        rowId: waterRow.id,
        info: { visibility: 'private' },
      });
      assert.equal(visPriv.status, 200);
      const dbScrubPriv = srv.db
        .prepare(
          'SELECT info_name, info_kind FROM nest_participants WHERE row_id = ? AND account_id = (SELECT owner_account_id FROM nests WHERE id = ?)',
        )
        .get(waterRow.id, nest1) as Record<string, unknown>;
      assert.equal(dbScrubPriv.info_name, null);
      assert.equal(dbScrubPriv.info_kind, null);

      // 小满 unshare 小窝1的 alice_water：只移除小满自己，小雨保留在行中；随后小满（免费）即可在小窝2分享 alice_water
      const unshareA = await postNest(srv.url, alice.token, { type: 'unshare', nestId: nest1, rowId: waterRow.id });
      assert.equal(unshareA.status, 200);
      const n1AfterUnshare = findNest(unshareA.body, nest1);
      assert.equal(n1AfterUnshare.rows.find((r) => r.id === waterRow.id)?.participants.length, 1);

      // 小满退出后对原行 sync 失效
      const syncAfterUnshare = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId: nest1,
        rowId: waterRow.id,
        revision: 99,
        progress: { date: '2026-12-13', percent: 100 },
      });
      assert.equal(syncAfterUnshare.status, 403);

      const pubA2AfterFree = await postNest(srv.url, alice.token, {
        type: 'publish',
        nestId: nest2,
        items: [{ key: 'alice_water', info: { visibility: 'percent', name: '喝水', kind: 'amount' } }],
      });
      assert.equal(pubA2AfterFree.status, 200);

      // 小雨再 unshare 喝水行，成为空行 -> 整行删除
      const unshareB = await postNest(srv.url, bob.token, { type: 'unshare', nestId: nest1, rowId: waterRow.id });
      assert.equal(
        findNest(unshareB.body, nest1).rows.some((r) => r.id === waterRow.id),
        false,
      );
    } finally {
      await srv.close();
    }
  });

  it('sync 版本防倒灌、日期过期隐藏、足印同日一次、同项两人完成触发碰爪', async () => {
    let now = beijingMs('2026-12-13T10:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');
      const bob = srv.service.issueIdentity('free');

      const nestId = (
        await postNest(srv.url, alice.token, {
          type: 'create',
          alias: '小满',
          name: '每日打卡',
          pet: 'cat',
          petName: '饭团',
        })
      ).body.nestId!;
      const tok = (await postNest(srv.url, alice.token, { type: 'invite', nestId })).body.token!;
      await postNest(srv.url, bob.token, { type: 'join', token: tok, alias: '小雨' });

      const pubA = await postNest(srv.url, alice.token, {
        type: 'publish',
        nestId,
        items: [
          { key: 'a_book', info: { visibility: 'percent', name: '阅读', kind: 'seconds' } },
          { key: 'a_water', info: { visibility: 'percent', name: '喝水', kind: 'amount' } },
        ],
      });
      const rows = findNest(pubA.body, nestId).rows;
      const bookRowId = rows[0]!.id;
      const waterRowId = rows[1]!.id;

      // 小雨加入阅读行、另建跑步行
      const pubB = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId,
        items: [
          { key: 'b_book', rowId: bookRowId, info: { visibility: 'percent', name: '睡前阅读', kind: 'seconds' } },
          { key: 'b_run', info: { visibility: 'percent', name: '慢跑', kind: 'amount' } },
        ],
      });
      const runRowId = findNest(pubB.body, nestId).rows.find((r) =>
        r.participants.some((p) => p.visibility !== 'private' && p.name === '慢跑'),
      )!.id;

      // 小满完成喝水 (100%)，小雨完成慢跑 (100%) -> 不同项目，足印=1，不触发碰爪
      const syncA1 = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: waterRowId,
        revision: 1,
        progress: { date: '2026-12-13', percent: 100 },
      });
      assert.equal(syncA1.status, 200);
      assert.equal(findNest(syncA1.body, nestId).footprints, 1);

      const syncB1 = await postNest(srv.url, bob.token, {
        type: 'sync',
        nestId,
        rowId: runRowId,
        revision: 1,
        progress: { date: '2026-12-13', percent: 100 },
      });
      assert.equal(syncB1.status, 200);
      assert.equal(findNest(syncB1.body, nestId).footprints, 1);
      assert.equal(findNest(syncB1.body, nestId).pawDate, undefined);

      // 撤销再完成同一天不重复增长足印；旧 revision=1 被防倒灌拒绝 (409)
      const undoA = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: waterRowId,
        revision: 2,
        progress: { date: '2026-12-13', percent: 50 },
      });
      assert.equal(undoA.status, 200);
      assert.equal(findNest(undoA.body, nestId).footprints, 1);

      const staleSync = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: waterRowId,
        revision: 2,
        progress: { date: '2026-12-13', percent: 0 },
      });
      assert.equal(staleSync.status, 409);

      // 小满与小雨在同一阅读行都完成 100% -> 触发 pawDate = '2026-12-13'，足印仍为 1
      await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: bookRowId,
        revision: 1,
        progress: { date: '2026-12-13', percent: 100 },
      });
      const pawRes = await postNest(srv.url, bob.token, {
        type: 'sync',
        nestId,
        rowId: bookRowId,
        revision: 1,
        progress: { date: '2026-12-13', percent: 100 },
      });
      assert.equal(pawRes.status, 200);
      assert.equal(findNest(pawRes.body, nestId).footprints, 1);
      assert.equal(findNest(pawRes.body, nestId).pawDate, '2026-12-13');

      // 跨日到 2026-12-14：旧日进度不再显示；提交昨日或未来日期被拒绝；今日完成足印 +1
      now = beijingMs('2026-12-14T09:00:00.000');
      const nextDayList = await postNest(srv.url, alice.token, { type: 'list' });
      const nextBookRow = findNest(nextDayList.body, nestId).rows.find((r) => r.id === bookRowId)!;
      assert.equal(
        nextBookRow.participants.every((p) => p.progress === undefined),
        true,
      );

      const staleDateSync = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: bookRowId,
        revision: 2,
        progress: { date: '2026-12-13', percent: 100 },
      });
      assert.equal(staleDateSync.status, 409);

      const futureDateSync = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: bookRowId,
        revision: 2,
        progress: { date: '2026-12-15', percent: 100 },
      });
      assert.equal(futureDateSync.status, 400);

      const day2Complete = await postNest(srv.url, alice.token, {
        type: 'sync',
        nestId,
        rowId: bookRowId,
        revision: 2,
        progress: { date: '2026-12-14', percent: 100 },
      });
      assert.equal(day2Complete.status, 200);
      assert.equal(findNest(day2Complete.body, nestId).footprints, 2);
    } finally {
      await srv.close();
    }
  });

  it('互动按预设词索引、接收人开关、合并提醒每天同发同收同项一次、22-08 北京时间免打扰', async () => {
    let now = beijingMs('2026-12-13T21:59:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');
      const bob = srv.service.issueIdentity('free');
      const carol = srv.service.issueIdentity('free');

      const nestId = (
        await postNest(srv.url, alice.token, {
          type: 'create',
          alias: '小满',
          name: '互动小窝',
          pet: 'dog',
          petName: '栗子',
        })
      ).body.nestId!;
      const t1 = (await postNest(srv.url, alice.token, { type: 'invite', nestId })).body.token!;
      await postNest(srv.url, bob.token, { type: 'join', token: t1, alias: '小雨' });
      const t2 = (await postNest(srv.url, alice.token, { type: 'invite', nestId })).body.token!;
      const joinC = await postNest(srv.url, carol.token, { type: 'join', token: t2, alias: '小熊' });

      const nestC = findNest(joinC.body, nestId);
      const bobId = nestC.members.find((m) => m.alias === '小雨')!.id;
      const carolId = nestC.me;

      const pubB = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId,
        items: [
          { key: 'b1', info: { visibility: 'percent', name: '早睡', kind: 'count' } },
          { key: 'b2', info: { visibility: 'percent', name: '背单词', kind: 'count' } },
        ],
      });
      const row1 = findNest(pubB.body, nestId).rows[0]!.id;
      const row2 = findNest(pubB.body, nestId).rows[1]!.id;

      // 越界 phrase 或非 encourage 带 phrase 被拒
      const badPhrase = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'encourage',
        phrase: 9,
      });
      assert.equal(badPhrase.status, 400);

      const flowerWithPhrase = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'flower',
        phrase: 0,
      });
      assert.equal(flowerWithPhrase.status, 400);

      // 21:59 小满给小雨在 row1 发送 remind -> 成功；再发 petRemind -> 合并每日限一次 (409)
      const rem1 = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'remind',
      });
      assert.equal(rem1.status, 200);

      const remDup = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'petRemind',
      });
      assert.equal(remDup.status, 409);

      // 同一天不同项目 (row2) 或不同发送者 (小熊 -> 小雨 row1) 可发送
      const remRow2 = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row2,
        memberId: bobId,
        reaction: 'petRemind',
      });
      assert.equal(remRow2.status, 200);

      const remCarol = await postNest(srv.url, carol.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'remind',
      });
      assert.equal(remCarol.status, 200);

      // 小满给小雨送鼓励卡：仅小雨收到消息，小熊看不到发给小雨的消息
      const enc = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'encourage',
        phrase: 2,
      });
      assert.equal(enc.status, 200);

      const bobMsgs = findNest((await postNest(srv.url, bob.token, { type: 'list' })).body, nestId).messages;
      assert.equal(bobMsgs.length, 4);
      assert.equal(
        bobMsgs.some((m) => m.reaction === 'encourage' && m.phrase === 2),
        true,
      );

      const carolMsgs = findNest((await postNest(srv.url, carol.token, { type: 'list' })).body, nestId).messages;
      assert.equal(carolMsgs.length, 0);

      // 22:00 北京时间进入免打扰，提醒被拒；非提醒互动（送花/击掌）仍允许
      now = beijingMs('2026-12-13T22:00:00.000');
      const quietRemind = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'remind',
      });
      assert.equal(quietRemind.status, 409);

      const quietFlower = await postNest(srv.url, alice.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'flower',
      });
      assert.equal(quietFlower.status, 200);

      // 07:59 仍在免打扰；08:00 解除且新的一天可以再提醒
      now = beijingMs('2026-12-14T07:59:59.000');
      assert.equal(
        (
          await postNest(srv.url, alice.token, {
            type: 'react',
            nestId,
            rowId: row1,
            memberId: bobId,
            reaction: 'remind',
          })
        ).status,
        409,
      );

      now = beijingMs('2026-12-14T08:00:00.000');
      assert.equal(
        (
          await postNest(srv.url, alice.token, {
            type: 'react',
            nestId,
            rowId: row1,
            memberId: bobId,
            reaction: 'petRemind',
          })
        ).status,
        200,
      );

      // 小雨关闭 allowReminders 后，小熊次日提醒被拒，但击掌仍成功；非参与者不可被 react
      const prefOff = await postNest(srv.url, bob.token, { type: 'preferences', allowReminders: false });
      assert.equal(prefOff.status, 200);
      assert.equal(prefOff.body.allowReminders, false);

      const blockedByPref = await postNest(srv.url, carol.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'remind',
      });
      assert.equal(blockedByPref.status, 403);

      const highFiveWhileOff = await postNest(srv.url, carol.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'highFive',
      });
      assert.equal(highFiveWhileOff.status, 200);

      // 小雨重新开启提醒并完成 row1 (100%)：当天两类提醒均被拒绝，击掌/送花/鼓励不受影响；次日恢复可提醒
      await postNest(srv.url, bob.token, { type: 'preferences', allowReminders: true });
      await postNest(srv.url, bob.token, {
        type: 'sync',
        nestId,
        rowId: row1,
        revision: 1,
        progress: { date: '2026-12-14', percent: 100 },
      });

      assert.equal(
        (
          await postNest(srv.url, carol.token, {
            type: 'react',
            nestId,
            rowId: row1,
            memberId: bobId,
            reaction: 'remind',
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await postNest(srv.url, carol.token, {
            type: 'react',
            nestId,
            rowId: row1,
            memberId: bobId,
            reaction: 'petRemind',
          })
        ).status,
        409,
      );

      for (const reaction of ['highFive', 'flower'] as const) {
        const res = await postNest(srv.url, carol.token, {
          type: 'react',
          nestId,
          rowId: row1,
          memberId: bobId,
          reaction,
        });
        assert.equal(res.status, 200);
      }
      const encourageAfterDone = await postNest(srv.url, carol.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'encourage',
        phrase: 0,
      });
      assert.equal(encourageAfterDone.status, 200);

      // 次日（2026-12-15）昨日的 100% 不再阻塞今天提醒（且未消耗前一日额度）
      now = beijingMs('2026-12-15T09:00:00.000');
      const nextDayRemind = await postNest(srv.url, carol.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: bobId,
        reaction: 'remind',
      });
      assert.equal(nextDayRemind.status, 200);

      const reactNonParticipant = await postNest(srv.url, bob.token, {
        type: 'react',
        nestId,
        rowId: row1,
        memberId: carolId,
        reaction: 'flower',
      });
      assert.equal(reactNonParticipant.status, 404);

      // 直接给成员送花不占用项目，也不能绕过项目提醒规则。
      const direct = { type: 'react', nestId, rowId: 'member-inbox', memberId: carolId } as const;
      assert.equal((await postNest(srv.url, bob.token, { ...direct, reaction: 'remind' })).status, 400);
      assert.equal((await postNest(srv.url, bob.token, { ...direct, reaction: 'flower' })).status, 200);
      assert.equal((await postNest(srv.url, carol.token, { ...direct, reaction: 'highFive' })).status, 400);
      const received = findNest((await postNest(srv.url, carol.token, { type: 'list' })).body, nestId);
      assert.equal(received.rows.length, 2);
      assert.ok(received.messages.some((m) => m.rowId === direct.rowId && m.from === bobId && m.reaction === 'flower'));
      assert.equal((await postNest(srv.url, carol.token, { type: 'leave', nestId })).status, 200);
    } finally {
      await srv.close();
    }
  });

  it('退队/移除/解散/空小窝归档，以及 V1 删号与 V2 删号彻底清理 V2 可见信息', async () => {
    const now = beijingMs('2026-12-13T11:00:00.000');
    const srv = await startDaziServer({ clock: () => now });
    try {
      const alice = srv.service.issueIdentity('free');
      const bob = srv.service.issueIdentity('free');
      const carol = srv.service.issueIdentity('pro');

      const nestId = (
        await postNest(srv.url, alice.token, {
          type: 'create',
          alias: '小满',
          name: '清理验证窝',
          pet: 'cat',
          petName: '饭团',
        })
      ).body.nestId!;
      const t1 = (await postNest(srv.url, alice.token, { type: 'invite', nestId })).body.token!;
      await postNest(srv.url, bob.token, { type: 'join', token: t1, alias: '小雨' });
      const t2 = (await postNest(srv.url, alice.token, { type: 'invite', nestId })).body.token!;
      const joinC = await postNest(srv.url, carol.token, { type: 'join', token: t2, alias: '小熊' });

      const nestView = findNest(joinC.body, nestId);
      const carolId = nestView.me;

      // 三人各自发分享、互送消息
      const pubB = await postNest(srv.url, bob.token, {
        type: 'publish',
        nestId,
        items: [{ key: 'b_read', info: { visibility: 'percent', name: '读书', kind: 'seconds' } }],
      });
      const bRowId = findNest(pubB.body, nestId).rows[0]!.id;
      // 小熊也分享一条并与小雨互动
      const pubC = await postNest(srv.url, carol.token, {
        type: 'publish',
        nestId,
        items: [{ key: 'c_walk', info: { visibility: 'percent', name: '散步', kind: 'count' } }],
      });
      const cRowId = findNest(pubC.body, nestId).rows.find((r) =>
        r.participants.some((p) => p.memberId === carolId),
      )!.id;
      const reactRes = await postNest(srv.url, bob.token, {
        type: 'react',
        nestId,
        rowId: cRowId,
        memberId: carolId,
        reaction: 'flower',
      });
      assert.equal(reactRes.status, 200);
      assert.equal(findNest((await postNest(srv.url, carol.token, { type: 'list' })).body, nestId).messages.length, 1);

      // 关键：小雨在 V1 调用 deleteAccount -> 必须同步清理小雨在 V2 的成员、分享行与发给小熊的消息！
      const v1Del = await postV1(srv.url, bob.token, { type: 'deleteAccount' });
      assert.equal(v1Del.status, 200);
      assert.equal((await postNest(srv.url, bob.token, { type: 'list' })).status, 401);

      const carolAfterV1Del = await postNest(srv.url, carol.token, { type: 'list' });
      const nAfterBobDel = findNest(carolAfterV1Del.body, nestId);
      assert.equal(
        nAfterBobDel.members.some((m) => m.alias === '小雨'),
        false,
      );
      assert.equal(
        nAfterBobDel.rows.some((r) => r.id === bRowId),
        false,
      );
      assert.equal(nAfterBobDel.messages.length, 0);

      // 队主小满退队 -> 队主自动移交小熊
      const leaveA = await postNest(srv.url, alice.token, { type: 'leave', nestId });
      assert.equal(leaveA.status, 200);
      assert.equal(leaveA.body.nests.length, 0);

      const carolNowOwner = findNest((await postNest(srv.url, carol.token, { type: 'list' })).body, nestId);
      assert.equal(carolNowOwner.members.length, 1);
      assert.equal(carolNowOwner.members[0]?.owner, true);

      // 小熊邀请新成员小鹿，然后通过 removeMember 移除小鹿，小鹿失去读写权
      const dave = srv.service.issueIdentity('free');
      const t3 = (await postNest(srv.url, carol.token, { type: 'invite', nestId })).body.token!;
      const daveJoin = await postNest(srv.url, dave.token, { type: 'join', token: t3, alias: '小鹿' });
      assert.equal(daveJoin.status, 200);
      const daveId = findNest(daveJoin.body, nestId).me;

      const pubD = await postNest(srv.url, dave.token, {
        type: 'publish',
        nestId,
        items: [{ key: 'd_yoga', info: { visibility: 'percent', name: '瑜伽', kind: 'seconds' } }],
      });
      const dRowId = findNest(pubD.body, nestId).rows.find((r) =>
        r.participants.some((p) => p.memberId === daveId),
      )!.id;

      // 非队主不能移除；新队主小熊可移除小鹿
      const rmRes = await postNest(srv.url, carol.token, { type: 'removeMember', nestId, memberId: daveId });
      assert.equal(rmRes.status, 200);
      assert.equal(findNest(rmRes.body, nestId).members.length, 1);
      assert.equal(
        (
          await postNest(srv.url, dave.token, {
            type: 'sync',
            nestId,
            rowId: dRowId,
            revision: 1,
            progress: { date: '2026-12-13', percent: 50 },
          })
        ).status,
        403,
      );

      // 小熊最后一人退队 -> 空小窝自动归档
      const leaveLast = await postNest(srv.url, carol.token, { type: 'leave', nestId });
      assert.equal(leaveLast.status, 200);
      assert.equal(leaveLast.body.nests.length, 0);
      const archivedRow = srv.db.prepare('SELECT archived FROM nests WHERE id = ?').get(nestId) as { archived: number };
      assert.equal(archivedRow.archived, 1);

      // 再建一小窝测试 disband 与 V2 deleteAccount 同时清理 V1
      const n2 = (
        await postNest(srv.url, alice.token, {
          type: 'create',
          alias: '小满',
          name: '解散测试',
          pet: 'dog',
          petName: '栗子',
        })
      ).body.nestId!;
      const t4 = (await postNest(srv.url, alice.token, { type: 'invite', nestId: n2 })).body.token!;
      await postNest(srv.url, carol.token, { type: 'join', token: t4, alias: '小熊' });
      assert.equal((await postNest(srv.url, carol.token, { type: 'disband', nestId: n2 })).status, 403);
      assert.equal((await postNest(srv.url, alice.token, { type: 'disband', nestId: n2 })).status, 200);
      assert.equal((await postNest(srv.url, carol.token, { type: 'list' })).body.nests.length, 0);

      // V2 deleteAccount 同时清理 V1 队伍与账号鉴权
      const v1Create = await postV1(srv.url, alice.token, {
        type: 'create',
        alias: '小满',
        plan: { rule: { mode: 'private' }, pet: 'cat', capacity: 2 },
      });
      assert.equal(v1Create.status, 200);
      const v2Del = await postNest(srv.url, alice.token, { type: 'deleteAccount' });
      assert.equal(v2Del.status, 200);
      assert.equal((await postV1(srv.url, alice.token, { type: 'list' })).status, 401);
      assert.equal((await postNest(srv.url, alice.token, { type: 'list' })).status, 401);
    } finally {
      await srv.close();
    }
  });

  it('CLI --help 与 issue-user 区分 V2 搭子小窝与兼容 V1 额度且可直接接入 /v2/dazi', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bloom-dazi-v2-cli-'));
    const dbPath = join(dir, 'dazi.sqlite');
    try {
      const helpOut = execFileSync('npx', ['tsx', 'server/dazi/cli.ts', '--help'], {
        encoding: 'utf8',
      });
      assert.equal(helpOut.includes('/v2/dazi'), true);
      assert.equal(helpOut.includes('/v1/dazi'), true);

      const freeOut = execFileSync('npx', ['tsx', 'server/dazi/cli.ts', 'issue-user', '--db', dbPath], {
        encoding: 'utf8',
      });
      const proOut = execFileSync('npx', ['tsx', 'server/dazi/cli.ts', 'issue-user', '--db', dbPath, '--pro'], {
        encoding: 'utf8',
      });
      type CliLimits = {
        maxOwnedTeams: number;
        maxCapacity: number;
        v1: { maxOwnedTeams: number; maxCapacity: number };
        v2: { maxParticipatingNests: number; maxNestMembers: number; crossNestProjectReuse: boolean };
      };
      const freeUser = JSON.parse(freeOut) as { token: string; tier: string; limits: CliLimits };
      const proUser = JSON.parse(proOut) as { token: string; tier: string; limits: CliLimits };
      assert.equal(freeUser.tier, 'free');
      assert.equal(proUser.tier, 'pro');
      assert.equal(freeUser.limits.maxOwnedTeams, 1);
      assert.equal(freeUser.limits.maxCapacity, 3);
      assert.deepEqual(freeUser.limits.v1, { maxOwnedTeams: 1, maxCapacity: 3 });
      assert.deepEqual(freeUser.limits.v2, {
        maxParticipatingNests: 10,
        maxNestMembers: 8,
        crossNestProjectReuse: false,
      });
      assert.equal(proUser.limits.maxOwnedTeams, 5);
      assert.equal(proUser.limits.maxCapacity, 8);
      assert.deepEqual(proUser.limits.v1, { maxOwnedTeams: 5, maxCapacity: 8 });
      assert.deepEqual(proUser.limits.v2, {
        maxParticipatingNests: 10,
        maxNestMembers: 8,
        crossNestProjectReuse: true,
      });

      const srv = await startDaziServer({ dbPath });
      try {
        const freeReply = await postNest(srv.url, freeUser.token, { type: 'list' });
        const proReply = await postNest(srv.url, proUser.token, { type: 'list' });
        assert.equal(freeReply.status, 200);
        assert.equal(freeReply.body.pro, false);
        assert.equal(proReply.status, 200);
        assert.equal(proReply.body.pro, true);
      } finally {
        await srv.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
