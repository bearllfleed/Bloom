import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import {
  RECOVERY_PROTOCOL_SAMPLES,
  type RecoveryOverviewData,
  type RecoveryResponse,
  type RecoverySuccessEnvelope,
} from '../../src/domain/dazi/recoveryContract';
import { assertRestrictedTempFilePath, createTestLocalMailboxAdapter, localDevStore } from './accountCli';
import { assertLoopbackHost, startAccountServer } from './accountHttp';
import { seedSyntheticJiaYiFixture } from './accountOverviewFixtures';
import { AccountService } from './accountService';
import { openDaziDatabase } from './db';
import { validateRecoveryOverviewDataPrivacy } from './recoveryValidate';
import { DaziService } from './service';

function beijingMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+08:00`);
}

async function postJson(
  url: string,
  path: string,
  payload: unknown,
  accessToken?: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (accessToken !== undefined) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

async function loginOrRecoverViaHttp(params: {
  url: string;
  email: string;
  purpose: 'register' | 'login' | 'recover';
  deviceLabel: string;
  platform: 'ios' | 'android';
  readLastCode: (email: string) => string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  subject: string;
  deviceId: string;
  maskedEmail: string;
}> {
  const reqRes = await postJson(params.url, '/v3/account', {
    type: 'requestCode',
    email: params.email,
    purpose: params.purpose,
  });
  assert.equal(reqRes.status, 200, JSON.stringify(reqRes.body));
  const reqData = reqRes.body.data as { challengeId: string };
  const code = params.readLastCode(params.email);

  const verifyRes = await postJson(params.url, '/v3/account', {
    type: 'verifyCode',
    challengeId: reqData.challengeId,
    code,
    deviceLabel: params.deviceLabel,
    platform: params.platform,
  });
  assert.equal(verifyRes.status, 200, JSON.stringify(verifyRes.body));
  return verifyRes.body.data as {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    subject: string;
    deviceId: string;
    maskedEmail: string;
  };
}

function snapshotDbCounts(db: DatabaseSync): Record<string, number> {
  const tables = [
    'accounts',
    'nests',
    'nest_members',
    'nest_rows',
    'nest_participants',
    'nest_footprints',
    'nest_messages',
    'nest_idempotency',
  ];
  const counts: Record<string, number> = {};
  for (const t of tables) {
    counts[t] = (db.prepare(`SELECT COUNT(*) AS cnt FROM ${t}`).get() as { cnt: number }).cnt;
  }
  return counts;
}

describe('本机开发库', () => {
  it('首次生成私有密钥，重启复用，已有库丢失密钥时拒绝重建', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'bloom-dev-store-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const dir = join(root, 'dev');
    const key = join(dir, 'account.key');
    const first = localDevStore(dir);
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.equal(statSync(key).mode & 0o777, 0o600);
    assert.equal(first.secret.length, 64);
    writeFileSync(first.dbPath, '');
    assert.ok(localDevStore(dir).secret === first.secret);
    chmodSync(key, 0o644);
    assert.throws(() => localDevStore(dir), /私有文件/);
    chmodSync(key, 0o600);
    writeFileSync(key, '');
    assert.throws(() => localDevStore(dir), /损坏/);
    unlinkSync(key);
    assert.throws(() => localDevStore(dir), /密钥缺失/);
    assert.throws(() => statSync(key), { code: 'ENOENT' });
  });
});

describe('Bloom M2 服务端只读找回与账号 HTTP + SQLite 联调测试', () => {
  it('回环守卫、URL 格式、环境隔离（不挂 V2 路由/不认 V2 测试码）、请求限长与无敏感日志', async () => {
    assert.throws(() => assertLoopbackHost('0.0.0.0'));
    assert.throws(() => assertLoopbackHost('192.168.1.8'));
    await assert.rejects(() =>
      startAccountServer({
        dbPath: ':memory:',
        host: '0.0.0.0',
        secret: 'test_secret_123456',
        deliverCode: async () => {},
      }),
    );

    const dir = mkdtempSync(join(tmpdir(), 'bloom-m1-isolation-'));
    const dbPath = join(dir, 'account.sqlite');
    const now = beijingMs('2026-12-15T10:00:00.000');

    const logs: string[] = [];
    const origLog = console.log;
    const origInfo = console.info;
    const origWarn = console.warn;
    const origError = console.error;
    console.log = (...args) => logs.push(args.map(String).join(' '));
    console.info = (...args) => logs.push(args.map(String).join(' '));
    console.warn = (...args) => logs.push(args.map(String).join(' '));
    console.error = (...args) => logs.push(args.map(String).join(' '));

    const srv = await startAccountServer({
      dbPath,
      clock: () => now,
      secret: 'm1_secret_isolation_test_key',
      deliverCode: async () => {},
    });

    try {
      assert.equal(srv.url.endsWith('/'), false);

      const health = await fetch(`${srv.url}/health`);
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { ok: true });
      assert.equal(health.headers.get('cache-control'), 'no-store');
      assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

      // 绝不挂载 V1/V2 或测试读码路由
      for (const path of ['/v2/dazi', '/v1/dazi', '/mailbox', '/codes', '/debug/codes']) {
        const res = await fetch(`${srv.url}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(res.status, 404, `${path} 必须返回 404`);
      }

      const getV3 = await fetch(`${srv.url}/v3/dazi`, { method: 'GET' });
      assert.equal(getV3.status, 405);

      // V2 测试身份码绝对不能登录 M1 /v3/dazi 或 /v3/account
      const v2Service = new DaziService(srv.db, () => now);
      const v2Issued = v2Service.issueIdentity('pro');

      const v2OnDazi = await postJson(
        srv.url,
        '/v3/dazi',
        RECOVERY_PROTOCOL_SAMPLES.recoveryOverviewRequest,
        v2Issued.token,
      );
      assert.equal(v2OnDazi.status, 401);
      assert.equal(v2OnDazi.body.code, 'SESSION_EXPIRED');

      const v2OnLogout = await postJson(srv.url, '/v3/account', { type: 'logout' }, v2Issued.token);
      assert.equal(v2OnLogout.status, 401);

      // 请求体超过 64KB 拒绝
      const oversizedPayload = {
        requestId: 'req_oversized',
        command: { type: 'recoveryOverview', cursor: 'a'.repeat(70 * 1024) },
      };
      const oversizedRes = await fetch(`${srv.url}/v3/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(oversizedPayload),
      });
      assert.equal(oversizedRes.status, 413);

      // 无效 JSON 拒绝
      const badJsonRes = await fetch(`${srv.url}/v3/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad json',
      });
      assert.equal(badJsonRes.status, 400);

      // 确认无敏感日志输出
      const combinedLog = logs.join('\n');
      assert.equal(combinedLog.includes(v2Issued.token), false);
      assert.equal(combinedLog.includes('m1_secret_isolation_test_key'), false);
    } finally {
      console.log = origLog;
      console.info = origInfo;
      console.warn = origWarn;
      console.error = origError;
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('文件 SQLite + HTTP 实测：甲旧机、乙朋友、新机、错误账号、找回后旧会话失效、过期立即不可读、拒绝写命令、重复读取不改行', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bloom-m1-e2e-'));
    const dbPath = join(dir, 'm1-e2e.sqlite');
    const mailboxPath = join(dir, 'test-mailbox.jsonl');
    let now = beijingMs('2026-12-15T10:30:00.000');

    const mailbox = createTestLocalMailboxAdapter({
      enabled: true,
      filePath: mailboxPath,
      clock: () => now,
    });
    const readLastCode = (email: string): string => {
      const target = email.trim().toLowerCase();
      const matched = mailbox.readEntries().filter((e) => e.email.trim().toLowerCase() === target);
      assert.ok(matched.length > 0, `未在受限本地邮箱中找到 ${email} 的验证码`);
      return matched[matched.length - 1]!.code;
    };

    const srv = await startAccountServer({
      dbPath,
      clock: () => now,
      secret: 'm1_e2e_file_sqlite_secret_999',
      deliverCode: mailbox.deliverCode,
    });

    try {
      // 1. 构建合成甲乙小窝夹具（通过邮箱注册与 V2 NestService，禁止自报身份绑定）
      const fixture = await seedSyntheticJiaYiFixture({
        db: srv.db,
        accountService: srv.accountService,
        readCapturedCode: readLastCode,
        clock: () => now,
        aliceEmail: 'alice-jia@bloom.test',
        bobEmail: 'bob-yi@bloom.test',
        aliceTier: 'pro',
        keepOldSessions: true,
      });

      // 验证受限临时邮箱文件权限为 0600，且 HTTP 无法读码
      const st = statSync(mailboxPath);
      assert.equal(st.mode & 0o777, 0o600);
      const httpMailboxAttempt = await fetch(`${srv.url}/test-mailbox.jsonl`);
      assert.equal(httpMailboxAttempt.status, 404);

      const aliceOldToken = fixture.aliceOldSession!.accessToken;
      const bobToken = fixture.bobSession!.accessToken;

      // 2. 未登录访问 /v3/dazi 立即 401
      const unauthRes = await postJson(srv.url, '/v3/dazi', {
        requestId: 'req_unauth_1',
        command: { type: 'recoveryOverview' },
      });
      assert.equal(unauthRes.status, 401);
      assert.equal(unauthRes.body.code, 'SESSION_EXPIRED');

      // 3. 甲旧机 A 只读找回：看到「饭团」和「豆包」、宠物、脚印、互动与 3 条本人 grants
      const oldOverviewRes = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_alice_old_1', command: { type: 'recoveryOverview' } },
        aliceOldToken,
      );
      assert.equal(oldOverviewRes.status, 200);
      const oldEnvelope = oldOverviewRes.body as unknown as RecoverySuccessEnvelope<
        'recoveryOverview',
        RecoveryOverviewData
      >;
      assert.equal(oldEnvelope.ok, true);
      assert.equal(oldEnvelope.protocolVersion, 'v3');
      assert.equal(oldEnvelope.epoch, 0);
      assert.equal(oldEnvelope.serverDate, '2026-12-15');
      assert.equal(oldEnvelope.data.deviceRole, 'read_only');
      assert.equal(oldEnvelope.data.syncOwnerDevice, null);
      assert.equal(oldEnvelope.data.entitlement.tier, 'pro');
      assert.equal(oldEnvelope.data.entitlement.crossNestShareAllowed, true);
      assert.equal(oldEnvelope.data.nests.length, 2);
      assert.equal(oldEnvelope.data.grants.length, 3);

      const privacyCheckAlice = validateRecoveryOverviewDataPrivacy(oldEnvelope.data);
      assert.equal(privacyCheckAlice.ok, true, privacyCheckAlice.ok ? undefined : privacyCheckAlice.error);

      const fantuanForAlice = oldEnvelope.data.nests.find((n) => n.id === fixture.fantuanNestId)!;
      const doubaoForAlice = oldEnvelope.data.nests.find((n) => n.id === fixture.doubaoNestId)!;
      assert.equal(fantuanForAlice.pet, 'cat');
      assert.equal(fantuanForAlice.footprints, 1);
      assert.equal(fantuanForAlice.messages.length, 1);
      assert.equal(fantuanForAlice.messages[0]!.reaction, 'encourage');
      assert.equal(doubaoForAlice.pet, 'dog');
      assert.equal(doubaoForAlice.footprints, 1);

      // 确认本人 grants 跨窝共享同一个 projectKey，但拥有稳定可区分的 grantId，且 private 行无 name/kind/detail
      const aliceFantuanGrant = oldEnvelope.data.grants.find((g) => g.nestId === fixture.fantuanNestId)!;
      const aliceDoubaoPrivateGrant = oldEnvelope.data.grants.find(
        (g) => g.nestId === fixture.doubaoNestId && g.visibility === 'private',
      )!;
      const aliceDoubaoPercentGrant = oldEnvelope.data.grants.find(
        (g) => g.nestId === fixture.doubaoNestId && g.visibility === 'percent',
      )!;
      assert.equal(aliceFantuanGrant.projectKey, aliceDoubaoPrivateGrant.projectKey);
      assert.notEqual(aliceFantuanGrant.grantId, aliceDoubaoPrivateGrant.grantId);
      assert.equal(aliceFantuanGrant.lastProgress?.detail?.value, 1500);
      assert.equal('name' in aliceDoubaoPrivateGrant, false);
      assert.equal('kind' in aliceDoubaoPrivateGrant, false);
      assert.equal(aliceDoubaoPrivateGrant.lastProgress?.detail, undefined);
      assert.equal(aliceDoubaoPercentGrant.visibility, 'percent');
      if (aliceDoubaoPercentGrant.visibility === 'percent') {
        assert.equal(aliceDoubaoPercentGrant.name, '早睡');
      }
      assert.equal(aliceDoubaoPercentGrant.lastProgress?.detail, undefined);

      // 4. 乙朋友 C 视角：绝不泄露甲的 projectKey、绝不泄露 private 名称/类型/明细，且乙的 grants 只有乙自己的记录
      const bobOverviewRes = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_bob_1', command: { type: 'recoveryOverview' } },
        bobToken,
      );
      assert.equal(bobOverviewRes.status, 200);
      const bobEnvelope = bobOverviewRes.body as unknown as RecoverySuccessEnvelope<
        'recoveryOverview',
        RecoveryOverviewData
      >;
      assert.equal(validateRecoveryOverviewDataPrivacy(bobEnvelope.data).ok, true);
      assert.equal(bobEnvelope.data.grants.length, 2);
      for (const g of bobEnvelope.data.grants) {
        assert.notEqual(g.projectKey, fixture.aliceWaterProjectKey);
        assert.notEqual(g.projectKey, fixture.aliceSleepProjectKey);
      }
      const doubaoForBob = bobEnvelope.data.nests.find((n) => n.id === fixture.doubaoNestId)!;
      const alicePrivateRowForBob = doubaoForBob.rows.find((r) => r.id === fixture.doubaoWaterRowId)!;
      const alicePrivatePartForBob = alicePrivateRowForBob.participants[0]!;
      assert.equal(alicePrivatePartForBob.visibility, 'private');
      assert.notEqual(alicePrivatePartForBob.syncState, 'paused');
      assert.equal('name' in alicePrivatePartForBob, false);
      assert.equal('kind' in alicePrivatePartForBob, false);
      assert.equal('projectKey' in alicePrivatePartForBob, false);
      if (alicePrivatePartForBob.syncState !== 'paused') {
        assert.equal(alicePrivatePartForBob.progress?.percent, 75);
        assert.equal(alicePrivatePartForBob.progress?.detail, undefined);
      }

      // 5. 登录不自动注册新邮箱；注册为独立选择且新账号看不到甲/乙任何记录
      const accountsBeforeUnregLogin = snapshotDbCounts(srv.db).accounts;
      const mailboxCountBefore = mailbox.readEntries().length;
      const loginUnregistered = await postJson(srv.url, '/v3/account', {
        type: 'requestCode',
        email: 'stranger@bloom.test',
        purpose: 'login',
      });
      if (loginUnregistered.status === 200) {
        // 抗枚举模式下仅返回哑挑战且不发信，提交任意验证码仍被拒绝且不自动建号
        assert.equal(mailbox.readEntries().length, mailboxCountBefore);
        const decoyChalId = (loginUnregistered.body.data as { challengeId: string }).challengeId;
        const decoyVerify = await postJson(srv.url, '/v3/account', {
          type: 'verifyCode',
          challengeId: decoyChalId,
          code: '000000',
          deviceLabel: '未注册试探机',
          platform: 'ios',
        });
        assert.notEqual(decoyVerify.status, 200);
      } else {
        assert.notEqual(loginUnregistered.status, 200);
      }
      assert.equal(snapshotDbCounts(srv.db).accounts, accountsBeforeUnregLogin);

      const strangerSession = await loginOrRecoverViaHttp({
        url: srv.url,
        email: 'stranger@bloom.test',
        purpose: 'register',
        deviceLabel: '陌生人手机',
        platform: 'ios',
        readLastCode,
      });
      const strangerOverviewRes = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_stranger_1', command: { type: 'recoveryOverview' } },
        strangerSession.accessToken,
      );
      assert.equal(strangerOverviewRes.status, 200);
      const strangerData = (
        strangerOverviewRes.body as unknown as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>
      ).data;
      assert.equal(strangerData.nests.length, 0);
      assert.equal(strangerData.grants.length, 0);

      // 6. 甲新机 B 通过邮箱登录：无需旧机扫码或邀请即可只读找回全部原窝，且重复读取不改任何数据库行
      const aliceNewB = await loginOrRecoverViaHttp({
        url: srv.url,
        email: 'alice-jia@bloom.test',
        purpose: 'login',
        deviceLabel: '甲的新手机 B',
        platform: 'android',
        readLastCode,
      });
      assert.equal(aliceNewB.subject, fixture.aliceAccount.subject);

      const countsBeforeReads = snapshotDbCounts(srv.db);
      const firstNewRead = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_alice_new_1', command: { type: 'recoveryOverview' } },
        aliceNewB.accessToken,
      );
      assert.equal(firstNewRead.status, 200);
      const firstNewData = (
        firstNewRead.body as unknown as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>
      ).data;
      assert.equal(firstNewData.deviceRole, 'read_only');
      assert.equal(firstNewData.devices.length, 2);
      assert.equal(firstNewData.nests.length, 2);
      assert.equal(firstNewData.grants.length, 3);

      // 分页读取测试（limit: 1 + cursor）
      const page1 = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_alice_page_1', command: { type: 'recoveryOverview', limit: 1 } },
        aliceNewB.accessToken,
      );
      assert.equal(page1.status, 200);
      const page1Data = (page1.body as unknown as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>)
        .data;
      assert.equal(page1Data.nests.length, 1);
      assert.ok(page1Data.nextCursor);
      const page2 = await postJson(
        srv.url,
        '/v3/dazi',
        {
          requestId: 'req_alice_page_2',
          command: { type: 'recoveryOverview', limit: 1, cursor: page1Data.nextCursor },
        },
        aliceNewB.accessToken,
      );
      assert.equal(page2.status, 200);
      const page2Data = (page2.body as unknown as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>)
        .data;
      assert.equal(page2Data.nests.length, 1);
      assert.equal(page2Data.nextCursor, undefined);

      // 重复读取 5 次：grantId / grantVersion / revision / epoch 稳定不变，且数据库行数完全不变
      for (let i = 0; i < 5; i += 1) {
        const repeatRes = await postJson(
          srv.url,
          '/v3/dazi',
          { requestId: `req_repeat_${i}`, command: { type: 'recoveryOverview' } },
          aliceNewB.accessToken,
        );
        assert.equal(repeatRes.status, 200);
        const repeatData = (
          repeatRes.body as unknown as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>
        ).data;
        assert.deepEqual(
          repeatData.grants.map((g) => ({
            grantId: g.grantId,
            grantVersion: g.grantVersion,
            revision: g.revision,
            acceptedEpoch: g.acceptedEpoch,
          })),
          firstNewData.grants.map((g) => ({
            grantId: g.grantId,
            grantVersion: g.grantVersion,
            revision: g.revision,
            acceptedEpoch: g.acceptedEpoch,
          })),
        );
      }
      assert.deepEqual(snapshotDbCounts(srv.db), countsBeforeReads);

      // 7. 拒绝自报身份字段与全部 M1 禁止的写/接管命令
      const forbiddenRes = await postJson(
        srv.url,
        '/v3/dazi',
        {
          requestId: 'req_forbid_1',
          command: { type: 'recoveryOverview' },
          accountId: fixture.bobAccount.id,
        },
        aliceNewB.accessToken,
      );
      assert.equal(forbiddenRes.status, 400);
      assert.equal(forbiddenRes.body.code, 'FORBIDDEN_IDENTITY_FIELD');

      for (const writeSample of [
        RECOVERY_PROTOCOL_SAMPLES.prepareTakeoverRequest,
        RECOVERY_PROTOCOL_SAMPLES.takeoverRequest,
        RECOVERY_PROTOCOL_SAMPLES.resumeSharesPrivateRequest,
        RECOVERY_PROTOCOL_SAMPLES.syncDetailRequest,
        RECOVERY_PROTOCOL_SAMPLES.unshareRequest,
        RECOVERY_PROTOCOL_SAMPLES.leaveRequest,
        RECOVERY_PROTOCOL_SAMPLES.revokeDeviceRequest,
        RECOVERY_PROTOCOL_SAMPLES.deleteAccountRequest,
      ]) {
        const writeRes = await postJson(srv.url, '/v3/dazi', writeSample, aliceNewB.accessToken);
        assert.ok([400, 403, 409].includes(writeRes.status), `${writeSample.command.type} 无有效授权必须被拒绝`);
        assert.equal((writeRes.body as unknown as RecoveryResponse).ok, false);
      }

      // 8. 刷新令牌轮换（refresh）及旧 refreshToken 复用吊销整个会话族（RFC 9700）
      const refreshRes = await postJson(srv.url, '/v3/account', {
        type: 'refresh',
        refreshToken: aliceNewB.refreshToken,
      });
      assert.equal(refreshRes.status, 200);
      const rotated = refreshRes.body.data as typeof aliceNewB;
      assert.notEqual(rotated.accessToken, aliceNewB.accessToken);
      assert.notEqual(rotated.refreshToken, aliceNewB.refreshToken);

      const rotatedRead = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_rotated_ok', command: { type: 'recoveryOverview' } },
        rotated.accessToken,
      );
      assert.equal(rotatedRead.status, 200);

      // 重用已轮换的旧 refreshToken：拒绝（401）并吊销该轮换会话族（rotated.accessToken 随之 401）
      const reuseOldRefresh = await postJson(srv.url, '/v3/account', {
        type: 'refresh',
        refreshToken: aliceNewB.refreshToken,
      });
      assert.equal(reuseOldRefresh.status, 401);
      const rotatedAfterReuse = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_rotated_after_reuse', command: { type: 'recoveryOverview' } },
        rotated.accessToken,
      );
      assert.equal(rotatedAfterReuse.status, 401);
      assert.equal(rotatedAfterReuse.body.code, 'SESSION_EXPIRED');

      // 9. 另用有效登录测试撤销其他设备（revokeDevice 必须使用同一账号邮箱 purpose:'revoke' + access）
      now += 61_000;
      const aliceValidB2 = await loginOrRecoverViaHttp({
        url: srv.url,
        email: 'alice-jia@bloom.test',
        purpose: 'login',
        deviceLabel: '甲的有效新机 B2',
        platform: 'android',
        readLastCode,
      });

      const revokeReq = await postJson(
        srv.url,
        '/v3/account',
        { type: 'requestCode', email: 'alice-jia@bloom.test', purpose: 'revoke' },
        aliceValidB2.accessToken,
      );
      assert.equal(revokeReq.status, 200);
      const revokeChalId = (revokeReq.body.data as { challengeId: string }).challengeId;
      const revokeExec = await postJson(
        srv.url,
        '/v3/account',
        {
          type: 'revokeDevice',
          targetDeviceId: fixture.aliceOldSession!.deviceId,
          challengeId: revokeChalId,
          code: readLastCode('alice-jia@bloom.test'),
        },
        aliceValidB2.accessToken,
      );
      assert.equal(revokeExec.status, 200);
      assert.deepEqual(revokeExec.body, { ok: true, data: { done: true } });

      // 被撤销的旧机立即 401，新机仍能看到原有小窝（不改窝）
      const revokedOldRead = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_old_after_revoke', command: { type: 'recoveryOverview' } },
        aliceOldToken,
      );
      assert.equal(revokedOldRead.status, 401);
      assert.equal(revokedOldRead.body.code, 'SESSION_EXPIRED');

      const validB2Read = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_b2_after_revoke', command: { type: 'recoveryOverview' } },
        aliceValidB2.accessToken,
      );
      assert.equal(validB2Read.status, 200);

      // 10. 找回（recover）通过原邮箱验证后撤销所有旧会话
      const recoveredSession = await loginOrRecoverViaHttp({
        url: srv.url,
        email: 'alice-jia@bloom.test',
        purpose: 'recover',
        deviceLabel: '甲的找回新机 C2',
        platform: 'ios',
        readLastCode,
      });
      const prevB2Read = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_b2_after_recover', command: { type: 'recoveryOverview' } },
        aliceValidB2.accessToken,
      );
      assert.equal(prevB2Read.status, 401);
      assert.equal(prevB2Read.body.code, 'SESSION_EXPIRED');

      const recoveredRead = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_recovered_ok', command: { type: 'recoveryOverview' } },
        recoveredSession.accessToken,
      );
      assert.equal(recoveredRead.status, 200);

      // 11. 过期立即不可读（推进时钟超过 expiresAt）
      const savedNow = now;
      now = recoveredSession.expiresAt + 1;
      const expiredRead = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_expired', command: { type: 'recoveryOverview' } },
        recoveredSession.accessToken,
      );
      assert.equal(expiredRead.status, 401);
      assert.equal(expiredRead.body.code, 'SESSION_EXPIRED');
      now = savedNow;

      // 12. 乙退出登录（logout）后立即失效
      const bobLogout = await postJson(srv.url, '/v3/account', { type: 'logout' }, bobToken);
      assert.equal(bobLogout.status, 200);
      assert.deepEqual(bobLogout.body, { ok: true, data: { done: true } });

      const bobAfterLogout = await postJson(
        srv.url,
        '/v3/dazi',
        { requestId: 'req_bob_after_logout', command: { type: 'recoveryOverview' } },
        bobToken,
      );
      assert.equal(bobAfterLogout.status, 401);
      assert.equal(bobAfterLogout.body.code, 'SESSION_EXPIRED');
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('测试专用本地邮箱适配安全门控与独立 CLI 校验', async () => {
    // 默认关闭时禁止落盘
    const disabledMailbox = createTestLocalMailboxAdapter({ enabled: false });
    assert.equal(disabledMailbox.enabled, false);
    await assert.rejects(() => disabledMailbox.deliverCode('a@b.com', '123456', 'login'));

    // 禁止写入非临时目录（如仓库路径）
    assert.throws(() => assertRestrictedTempFilePath(join(process.cwd(), 'server/dazi/bad-mailbox.jsonl')));

    const mailboxTmpDir = mkdtempSync(join(tmpdir(), 'bloom-m1-mailbox-'));
    try {
      // 禁止跟随符号链接（文件软链、悬空软链、目录软链、初始化后替换软链）
      const targetRealFile = join(mailboxTmpDir, 'target.jsonl');
      writeFileSync(targetRealFile, '', { mode: 0o600 });
      const fileSymlink = join(mailboxTmpDir, 'link.jsonl');
      symlinkSync(targetRealFile, fileSymlink);
      assert.throws(() => createTestLocalMailboxAdapter({ enabled: true, filePath: fileSymlink }), /符号链接/);

      const danglingSymlink = join(mailboxTmpDir, 'dangling.jsonl');
      symlinkSync(join(mailboxTmpDir, 'missing.jsonl'), danglingSymlink);
      assert.throws(() => assertRestrictedTempFilePath(danglingSymlink), /符号链接/);

      const realSubdir = join(mailboxTmpDir, 'real-sub');
      mkdirSync(realSubdir, { mode: 0o700 });
      const linkSubdir = join(mailboxTmpDir, 'link-sub');
      symlinkSync(realSubdir, linkSubdir);
      assert.throws(
        () => createTestLocalMailboxAdapter({ enabled: true, filePath: join(linkSubdir, 'mail.jsonl') }),
        /符号链接/,
      );

      // 已存在过宽权限（0644）的文件在写入前锁定为 0600
      const looseFile = join(mailboxTmpDir, 'loose.jsonl');
      writeFileSync(looseFile, '', { mode: 0o644 });
      chmodSync(looseFile, 0o644);
      const looseAdapter = createTestLocalMailboxAdapter({ enabled: true, filePath: looseFile });
      await looseAdapter.deliverCode('perm@bloom.test', '112233', 'login');
      assert.equal(statSync(looseFile).mode & 0o777, 0o600);
      assert.equal(looseAdapter.readEntries().length, 1);

      // 运行期替换成软链时，deliverCode 与 readEntries 均拒绝跟随
      unlinkSync(looseFile);
      symlinkSync(targetRealFile, looseFile);
      await assert.rejects(() => looseAdapter.deliverCode('perm@bloom.test', '445566', 'login'));
      assert.throws(() => looseAdapter.readEntries());
    } finally {
      rmSync(mailboxTmpDir, { recursive: true, force: true });
    }

    // 独立 CLI --help 可直接执行
    const helpOut = execFileSync('npx', ['tsx', 'server/dazi/accountCli.ts', '--help'], {
      encoding: 'utf8',
    });
    assert.match(helpOut, /Bloom M2/);
    assert.match(helpOut, /BLOOM_ACCOUNT_SECRET/);
    assert.match(helpOut, /seed-fixture/);
    assert.match(helpOut, /--allow-test-mailbox/);

    // 端到端 CLI：持久库无密钥拒绝启动、环境变量优先、错误密钥拒绝、关闭本地邮箱统一返回渠道不可用、开启邮箱保留联调行为
    const cliDir = mkdtempSync(join(tmpdir(), 'bloom-m1-cli-'));
    const cliDb = join(cliDir, 'cli.sqlite');
    const cliMailboxPath = join(cliDir, 'cli-mailbox.jsonl');
    const envWithoutSecret = { ...process.env };
    delete envWithoutSecret.BLOOM_ACCOUNT_SECRET;

    const startServeChild = (args: string[], env: NodeJS.ProcessEnv) =>
      new Promise<{ url: string; stop: () => Promise<void> }>((resolve, reject) => {
        // 直接持有服务进程，避免终止 npx 后其子进程仍占用端口与测试管道。
        const child = spawn(process.execPath, ['--import', 'tsx', 'server/dazi/accountCli.ts', 'serve', ...args], {
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            child.kill('SIGTERM');
            reject(new Error(`CLI serve 启动超时: ${stdout}\n${stderr}`));
          }
        }, 8000);

        const stop = () =>
          new Promise<void>((resStop) => {
            if (child.exitCode !== null) {
              resStop();
              return;
            }
            child.once('exit', () => resStop());
            child.kill('SIGTERM');
          });

        child.stdout.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf8');
          const match = /M2 账号与项目接续服务已启动:\s*(http:\/\/\S+)/.exec(stdout);
          if (match && match[1] && !settled) {
            settled = true;
            clearTimeout(timeout);
            resolve({ url: match[1], stop });
          }
        });
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf8');
        });
        child.once('exit', (code) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(new Error(`CLI serve 提前退出 (${code}): ${stderr}`));
          }
        });
      });

    try {
      // 未配置 BLOOM_ACCOUNT_SECRET 与 --secret 时，持久库拒绝启动
      assert.throws(() =>
        execFileSync('npx', ['tsx', 'server/dazi/accountCli.ts', 'seed-fixture', '--db', cliDb], {
          env: envWithoutSecret,
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      );
      assert.throws(() =>
        execFileSync('npx', ['tsx', 'server/dazi/accountCli.ts', 'serve', '--db', cliDb, '--port', '0'], {
          env: envWithoutSecret,
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      );

      // 环境变量 BLOOM_ACCOUNT_SECRET 优先于 --secret
      const envPrimarySecret = 'cli_env_primary_secret_987654';
      const seedOut = execFileSync(
        'npx',
        [
          'tsx',
          'server/dazi/accountCli.ts',
          'seed-fixture',
          '--db',
          cliDb,
          '--alice-email',
          'cli-jia@bloom.test',
          '--bob-email',
          'cli-yi@bloom.test',
          '--secret',
          'cli_arg_fallback_ignored',
        ],
        {
          env: { ...envWithoutSecret, BLOOM_ACCOUNT_SECRET: envPrimarySecret },
          encoding: 'utf8',
        },
      );
      const parsed = JSON.parse(seedOut) as { nests: unknown[] };
      assert.equal(parsed.nests.length, 2);

      // 校验库内拒绝错误密钥且保留正确环境变量密钥
      const verifyDb = openDaziDatabase(cliDb);
      try {
        assert.throws(
          () =>
            new AccountService(verifyDb, {
              secret: 'cli_arg_fallback_ignored',
              deliverCode: async () => {},
            }),
          /签名密钥与持久化账号库不匹配/,
        );
      } finally {
        verifyDb.close();
      }

      // 关闭本机测试邮箱时，所有 requestCode 统一返回 503 渠道不可用（不泄漏账号是否存在）
      const closedMailSrv = await startServeChild(['--db', cliDb, '--port', '0'], {
        ...envWithoutSecret,
        BLOOM_ACCOUNT_SECRET: envPrimarySecret,
      });
      try {
        for (const body of [
          { type: 'requestCode', email: 'cli-jia@bloom.test', purpose: 'login' },
          { type: 'requestCode', email: 'unknown-cli@bloom.test', purpose: 'login' },
          { type: 'requestCode', email: 'unknown-cli@bloom.test', purpose: 'register' },
          { type: 'requestCode', email: 'cli-jia@bloom.test', purpose: 'recover' },
        ]) {
          const res = await postJson(closedMailSrv.url, '/v3/account', body);
          assert.equal(res.status, 503);
          assert.equal(res.body.code, 'DELIVERY_FAILED');
        }
      } finally {
        await closedMailSrv.stop();
      }

      // 显式开启临时邮箱 + 稳定密钥时保留完整联调链路
      const openMailSrv = await startServeChild(['--db', cliDb, '--port', '0', '--test-mailbox', cliMailboxPath], {
        ...envWithoutSecret,
        BLOOM_ACCOUNT_SECRET: envPrimarySecret,
      });
      try {
        const mailboxReader = createTestLocalMailboxAdapter({ enabled: true, filePath: cliMailboxPath });
        const session = await loginOrRecoverViaHttp({
          url: openMailSrv.url,
          email: 'cli-jia@bloom.test',
          purpose: 'login',
          deviceLabel: 'CLI 联调手机',
          platform: 'ios',
          readLastCode: (email) => {
            const entries = mailboxReader.readEntries().filter((e) => e.email === email);
            assert.ok(entries.length > 0);
            return entries[entries.length - 1]!.code;
          },
        });
        assert.equal(statSync(cliMailboxPath).mode & 0o777, 0o600);

        const overviewRes = await postJson(
          openMailSrv.url,
          '/v3/dazi',
          { requestId: 'req_cli_e2e_1', command: { type: 'recoveryOverview' } },
          session.accessToken,
        );
        assert.equal(overviewRes.status, 200);
        const overviewData = (
          overviewRes.body as unknown as RecoverySuccessEnvelope<'recoveryOverview', RecoveryOverviewData>
        ).data;
        assert.equal(overviewData.nests.length, 2);
      } finally {
        await openMailSrv.stop();
      }
    } finally {
      rmSync(cliDir, { recursive: true, force: true });
    }
  });
});
