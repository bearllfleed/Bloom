import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import type { AccountSession, RequestCodeData } from '../../src/domain/dazi/accountContract';
import {
  CODE_COOLDOWN_MS,
  CODE_MAX_ATTEMPTS,
  CODE_TTL_MS,
  EMAIL_RATE_MAX_REQUESTS,
  EMAIL_RATE_WINDOW_MS,
  REFRESH_TOKEN_TTL_MS,
  SOURCE_RATE_MAX_REQUESTS,
  computeAccessTokenHash,
  computeCodeHmac,
  computeEmailHmac,
  maskEmail,
} from './accountIdentity';
import { AccountService, markDeliveryUnavailable } from './accountService';
import { openDaziDatabase } from './db';
import { NestService } from './nestService';
import { DaziService } from './service';

type DeliveredEmail = {
  email: string;
  code: string;
  purpose: string;
};

type SuccessEnvelope<T> = { ok: true; data: T };
type ErrorEnvelope = { ok: false; code: string; error: string };

const TEST_SECRET = 'test-m1-account-secret-0123456789abcdef';

function createClock(initial = Date.parse('2026-12-15T02:00:00.000Z')) {
  let current = initial;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
      return current;
    },
    set: (ms: number) => {
      current = ms;
    },
  };
}

function createDeliverStub() {
  const deliveries: DeliveredEmail[] = [];
  let shouldFail = false;
  return {
    deliveries,
    setFail(next: boolean) {
      shouldFail = next;
    },
    deliverCode: async (email: string, code: string, purpose: string) => {
      if (shouldFail) {
        throw new Error('SMTP unavailable');
      }
      deliveries.push({ email, code, purpose });
    },
    lastCode(): string {
      const latest = deliveries[deliveries.length - 1];
      assert.ok(latest, '预期至少有一封已投递验证码邮件');
      return latest.code;
    },
  };
}

function makeTempDbPath(): { dir: string; dbPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'bloom-account-test-'));
  return { dir, dbPath: join(dir, 'account.sqlite') };
}

async function registerUser(
  svc: AccountService,
  deliver: ReturnType<typeof createDeliverStub>,
  email: string,
  deviceLabel = 'iPhone 16',
  platform: 'ios' | 'android' = 'ios',
  source = '127.0.0.1',
): Promise<AccountSession> {
  const reqRes = await svc.execute({ type: 'requestCode', email, purpose: 'register' }, undefined, source);
  assert.equal(reqRes.status, 200);
  const reqBody = reqRes.body as SuccessEnvelope<RequestCodeData>;
  assert.equal(reqBody.ok, true);

  const code = deliver.lastCode();
  const verRes = await svc.execute(
    {
      type: 'verifyCode',
      challengeId: reqBody.data.challengeId,
      code,
      deviceLabel,
      platform,
    },
    undefined,
    source,
  );
  assert.equal(verRes.status, 200);
  const verBody = verRes.body as SuccessEnvelope<AccountSession>;
  assert.equal(verBody.ok, true);
  return verBody.data;
}

describe('Bloom M1 正式账号身份服务 (AccountService)', () => {
  it('注册独立选择、登录不自动注册、抗枚举，且数据库仅存校验值与掩码不存明文凭据', async () => {
    const { dir, dbPath } = makeTempDbPath();
    const db = openDaziDatabase(dbPath);
    const clock = createClock();
    const deliver = createDeliverStub();

    try {
      const svc = new AccountService(db, { clock: clock.now, secret: TEST_SECRET, deliverCode: deliver.deliverCode });

      // 1. 未注册邮箱尝试 login / recover：返回同构 200（抗枚举），不发信，不自动注册
      const unknownLoginReq = await svc.execute(
        { type: 'requestCode', email: 'nobody@example.com', purpose: 'login' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(unknownLoginReq.status, 200);
      const unknownBody = unknownLoginReq.body as SuccessEnvelope<RequestCodeData>;
      assert.equal(unknownBody.ok, true);
      assert.equal(typeof unknownBody.data.challengeId, 'string');
      assert.equal(unknownBody.data.expiresAt, clock.now() + CODE_TTL_MS);
      assert.equal(unknownBody.data.retryAfterSeconds, 60);
      assert.equal(deliver.deliveries.length, 0);

      const unknownVerify = await svc.execute(
        {
          type: 'verifyCode',
          challengeId: unknownBody.data.challengeId,
          code: '123456',
          deviceLabel: 'Pixel',
          platform: 'android',
        },
        undefined,
        '127.0.0.1',
      );
      assert.equal(unknownVerify.status, 400);
      assert.equal((unknownVerify.body as ErrorEnvelope).code, 'INVALID_CODE');

      // 2. 独立注册新账号
      const regSession = await registerUser(svc, deliver, '  Alice.Wang+test@Example.COM ', 'Alice iPhone', 'ios');
      assert.equal(regSession.maskedEmail, maskEmail('alice.wang+test@example.com'));
      assert.ok(regSession.accessToken.startsWith('ba_at_'));
      assert.ok(regSession.refreshToken.startsWith('ba_rt_'));
      assert.ok(regSession.subject.startsWith('sub_'));
      assert.ok(regSession.deviceId.startsWith('dev_'));

      const auth = svc.authenticate(`Bearer ${regSession.accessToken}`);
      assert.ok(auth);
      assert.equal(auth.account.subject, regSession.subject);
      assert.equal(auth.account.tier, 'free');
      assert.equal(auth.deviceId, regSession.deviceId);

      // 3. 已注册邮箱再次 requestCode('register')：仍返回同构 200（抗枚举），不向原邮箱发信，也不能绕过登录
      clock.advance(CODE_COOLDOWN_MS);
      const countBeforeDupReg = deliver.deliveries.length;
      const dupRegReq = await svc.execute(
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'register' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(dupRegReq.status, 200);
      assert.equal(deliver.deliveries.length, countBeforeDupReg);
      const dupRegData = (dupRegReq.body as SuccessEnvelope<RequestCodeData>).data;
      const dupRegVerify = await svc.execute(
        {
          type: 'verifyCode',
          challengeId: dupRegData.challengeId,
          code: '000000',
          deviceLabel: 'Attacker',
          platform: 'android',
        },
        undefined,
        '127.0.0.1',
      );
      assert.equal(dupRegVerify.status, 400);

      // 4. 第二台设备通过 login 登录同一账号：subject 与 account.id 保持稳定
      const loginReq = await svc.execute(
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'login' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(loginReq.status, 200);
      const loginCode = deliver.lastCode();
      const loginVerify = await svc.execute(
        {
          type: 'verifyCode',
          challengeId: (loginReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: loginCode,
          deviceLabel: 'Alice Android',
          platform: 'android',
        },
        undefined,
        '127.0.0.1',
      );
      assert.equal(loginVerify.status, 200);
      const loginSession = (loginVerify.body as SuccessEnvelope<AccountSession>).data;
      assert.equal(loginSession.subject, regSession.subject);
      assert.notEqual(loginSession.deviceId, regSession.deviceId);
      assert.equal(svc.authenticate(`Bearer ${regSession.accessToken}`)?.deviceId, regSession.deviceId);
      assert.equal(svc.authenticate(`Bearer ${loginSession.accessToken}`)?.deviceId, loginSession.deviceId);

      // listDevices 不含任何明文凭据或邮箱
      const devices = svc.listDevices(auth.account.id);
      assert.equal(devices.length, 2);
      assert.ok(devices.every((d) => d.role === 'read_only'));
      const serializedDevices = JSON.stringify(devices);
      assert.equal(serializedDevices.includes('alice'), false);
      assert.equal(serializedDevices.includes(regSession.accessToken), false);
      assert.equal(serializedDevices.includes(regSession.refreshToken), false);

      // 5. 检查数据库落盘内容：绝无明文邮箱、明文验证码、明文 token 或明文 source
      const allTablesDump = JSON.stringify({
        accounts: db.prepare('SELECT * FROM accounts').all(),
        identities: db.prepare('SELECT * FROM account_identities').all(),
        devices: db.prepare('SELECT * FROM devices').all(),
        sessions: db.prepare('SELECT * FROM account_sessions').all(),
        challenges: db.prepare('SELECT * FROM email_challenges').all(),
        rateLimits: db.prepare('SELECT * FROM account_rate_limits').all(),
      });
      assert.equal(allTablesDump.includes('alice.wang+test@example.com'), false);
      assert.equal(allTablesDump.includes(loginCode), false);
      assert.equal(allTablesDump.includes(regSession.accessToken), false);
      assert.equal(allTablesDump.includes(regSession.refreshToken), false);
      assert.equal(allTablesDump.includes(loginSession.accessToken), false);
      assert.equal(allTablesDump.includes(loginSession.refreshToken), false);
      assert.equal(allTablesDump.includes('127.0.0.1'), false);
      assert.ok(allTablesDump.includes(regSession.maskedEmail));

      // 6. 发信边界异常时：非已登录用途（register/login/recover）对真实与哑挑战返回同构 200（防泄漏存在性），但失败挑战必须作废且不可验证；
      //    已登录 revoke 用途返回 503，关闭通道时所有 requestCode 统一返回 503 渠道不可用
      deliver.setFail(true);
      clock.advance(CODE_COOLDOWN_MS);
      const failedRegDeliver = await svc.execute(
        { type: 'requestCode', email: 'bob@example.com', purpose: 'register' },
        undefined,
        '127.0.0.2',
      );
      const failedLoginMissing = await svc.execute(
        { type: 'requestCode', email: 'missing@example.com', purpose: 'login' },
        undefined,
        '127.0.0.2',
      );
      const failedLoginExisting = await svc.execute(
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'login' },
        undefined,
        '127.0.0.2',
      );
      assert.equal(failedRegDeliver.status, 200);
      assert.equal(failedLoginMissing.status, 200);
      assert.equal(failedLoginExisting.status, 200);
      const failedRegChallengeId = (failedRegDeliver.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const failedChallengeRow = db
        .prepare('SELECT invalidated_at FROM email_challenges WHERE id = ?')
        .get(failedRegChallengeId) as { invalidated_at: number | null };
      assert.ok(failedChallengeRow.invalidated_at !== null);

      const verifyFailedChallenge = await svc.execute(
        {
          type: 'verifyCode',
          challengeId: failedRegChallengeId,
          code: '000000',
          deviceLabel: 'Bob Phone',
          platform: 'ios',
        },
        undefined,
        '127.0.0.2',
      );
      assert.equal(verifyFailedChallenge.status, 400);
      assert.equal((verifyFailedChallenge.body as ErrorEnvelope).code, 'INVALID_CODE');

      // 冷却期同样保持同构，不通过冷却差异泄漏账号是否存在
      const failedLoginExistingAgain = await svc.execute(
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'login' },
        undefined,
        '127.0.0.2',
      );
      const failedLoginMissingAgain = await svc.execute(
        { type: 'requestCode', email: 'missing@example.com', purpose: 'login' },
        undefined,
        '127.0.0.2',
      );
      assert.equal(failedLoginExistingAgain.status, 429);
      assert.equal(failedLoginMissingAgain.status, 429);

      // 已登录的 revoke 用途在发信异常时直接返回 503
      clock.advance(CODE_COOLDOWN_MS);
      const failedRevokeDeliver = await svc.execute(
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'revoke' },
        `Bearer ${regSession.accessToken}`,
        '127.0.0.2',
      );
      assert.equal(failedRevokeDeliver.status, 503);
      assert.equal((failedRevokeDeliver.body as ErrorEnvelope).code, 'DELIVERY_FAILED');
      deliver.setFail(false);

      // 信道显式关闭时：无论真实或未注册邮箱、任意 purpose，所有 requestCode 统一返回 503 渠道不可用
      const disabledSvc = new AccountService(db, {
        clock: clock.now,
        secret: TEST_SECRET,
        deliverCode: markDeliveryUnavailable(async () => {
          throw new Error('channel closed');
        }),
      });
      for (const reqPayload of [
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'login' },
        { type: 'requestCode', email: 'never-seen@example.com', purpose: 'login' },
        { type: 'requestCode', email: 'never-seen@example.com', purpose: 'register' },
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'recover' },
      ] as const) {
        const res = await disabledSvc.execute(reqPayload, undefined, '127.0.0.3');
        assert.equal(res.status, 503);
        assert.equal((res.body as ErrorEnvelope).code, 'DELIVERY_FAILED');
      }
      const disabledRevokeRes = await disabledSvc.execute(
        { type: 'requestCode', email: 'alice.wang+test@example.com', purpose: 'revoke' },
        `Bearer ${regSession.accessToken}`,
        '127.0.0.3',
      );
      assert.equal(disabledRevokeRes.status, 503);
      assert.equal((disabledRevokeRes.body as ErrorEnvelope).code, 'DELIVERY_FAILED');
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('限频、过期、尝试次数、单次消费与用途绑定严格生效', async () => {
    const db = openDaziDatabase(':memory:');
    const clock = createClock();
    const deliver = createDeliverStub();
    const svc = new AccountService(db, { clock: clock.now, secret: TEST_SECRET, deliverCode: deliver.deliverCode });

    try {
      const email = 'rate.user@example.com';

      // 冷却期 60s 内重复发送被 429 拦截
      const req1 = await svc.execute({ type: 'requestCode', email, purpose: 'register' }, undefined, '10.0.0.1');
      assert.equal(req1.status, 200);
      const req1Id = (req1.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const code1 = deliver.lastCode();

      clock.advance(30_000);
      const reqTooSoon = await svc.execute({ type: 'requestCode', email, purpose: 'register' }, undefined, '10.0.0.1');
      assert.equal(reqTooSoon.status, 429);
      assert.equal((reqTooSoon.body as ErrorEnvelope).code, 'RATE_LIMITED');

      // 超过冷却期再发：新挑战使旧挑战失效
      clock.advance(30_000);
      const req2 = await svc.execute({ type: 'requestCode', email, purpose: 'register' }, undefined, '10.0.0.1');
      assert.equal(req2.status, 200);
      const req2Id = (req2.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const code2 = deliver.lastCode();

      const oldCodeTry = await svc.execute(
        { type: 'verifyCode', challengeId: req1Id, code: code1, deviceLabel: 'Phone', platform: 'ios' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(oldCodeTry.status, 400);
      assert.equal((oldCodeTry.body as ErrorEnvelope).code, 'INVALID_CODE');

      // 尝试次数上限：连续错误 5 次后，第 6 次即使输入正确验证码也被拒绝
      for (let i = 0; i < CODE_MAX_ATTEMPTS; i += 1) {
        const wrongTry = await svc.execute(
          { type: 'verifyCode', challengeId: req2Id, code: '999999', deviceLabel: 'Phone', platform: 'ios' },
          undefined,
          '10.0.0.1',
        );
        assert.equal(wrongTry.status, 400);
        assert.equal((wrongTry.body as ErrorEnvelope).code, 'INVALID_CODE');
      }
      const afterExhausted = await svc.execute(
        { type: 'verifyCode', challengeId: req2Id, code: code2, deviceLabel: 'Phone', platform: 'ios' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(afterExhausted.status, 429);
      assert.equal((afterExhausted.body as ErrorEnvelope).code, 'TOO_MANY_ATTEMPTS');

      // 验证码过期返回 401
      clock.advance(CODE_COOLDOWN_MS);
      const req3 = await svc.execute({ type: 'requestCode', email, purpose: 'register' }, undefined, '10.0.0.1');
      assert.equal(req3.status, 200);
      const req3Id = (req3.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const code3 = deliver.lastCode();

      clock.advance(CODE_TTL_MS);
      const expiredRes = await svc.execute(
        { type: 'verifyCode', challengeId: req3Id, code: code3, deviceLabel: 'Phone', platform: 'ios' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(expiredRes.status, 401);
      assert.equal((expiredRes.body as ErrorEnvelope).code, 'CODE_EXPIRED');

      // 再发第 4 次并成功注册，验证单次消费 + 用途绑定
      clock.advance(CODE_COOLDOWN_MS);
      const req4 = await svc.execute({ type: 'requestCode', email, purpose: 'register' }, undefined, '10.0.0.1');
      assert.equal(req4.status, 200);
      const req4Id = (req4.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const code4 = deliver.lastCode();

      const okVerify = await svc.execute(
        { type: 'verifyCode', challengeId: req4Id, code: code4, deviceLabel: 'Phone', platform: 'ios' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(okVerify.status, 200);
      const session = (okVerify.body as SuccessEnvelope<AccountSession>).data;

      // 单次消费：重放同一 challengeId + code 必须拒绝
      const replayVerify = await svc.execute(
        { type: 'verifyCode', challengeId: req4Id, code: code4, deviceLabel: 'Phone2', platform: 'ios' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(replayVerify.status, 400);

      // 第 5 次（窗口内第 5 次，切换为 revoke 用途）成功，第 6 次触发同邮箱窗口限频 429
      const revokeReq = await svc.execute(
        { type: 'requestCode', email, purpose: 'revoke' },
        `Bearer ${session.accessToken}`,
        '10.0.0.1',
      );
      assert.equal(revokeReq.status, 200);
      const revokeChId = (revokeReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const revokeCode = deliver.lastCode();

      // 用途绑定：revoke 验证码禁止用于 verifyCode
      const crossPurposeVerify = await svc.execute(
        { type: 'verifyCode', challengeId: revokeChId, code: revokeCode, deviceLabel: 'Hack', platform: 'ios' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(crossPurposeVerify.status, 400);
      assert.equal((crossPurposeVerify.body as ErrorEnvelope).code, 'PURPOSE_MISMATCH');

      // 同一窗口内发满 EMAIL_RATE_MAX_REQUESTS (5) 后第 6 次（哪怕不同 purpose）被 429 拦截
      assert.equal(EMAIL_RATE_MAX_REQUESTS, 5);
      const overEmailWindow = await svc.execute(
        { type: 'requestCode', email, purpose: 'login' },
        undefined,
        '10.0.0.1',
      );
      assert.equal(overEmailWindow.status, 429);
      assert.equal((overEmailWindow.body as ErrorEnvelope).code, 'RATE_LIMITED');

      // 窗口过期后恢复，且测试单 source 限频
      clock.advance(EMAIL_RATE_WINDOW_MS + 1000);
      for (let i = 0; i < SOURCE_RATE_MAX_REQUESTS; i += 1) {
        const res = await svc.execute(
          { type: 'requestCode', email: `src${i}@example.com`, purpose: 'register' },
          undefined,
          '10.9.9.9',
        );
        assert.equal(res.status, 200);
      }
      const sourceLimited = await svc.execute(
        { type: 'requestCode', email: 'src_over@example.com', purpose: 'register' },
        undefined,
        '10.9.9.9',
      );
      assert.equal(sourceLimited.status, 429);
    } finally {
      db.close();
    }
  });

  it('会话轮换与复用检测（RFC 9700）、注销撤销、设备撤销不改窝及账号找回后旧机拒绝', async () => {
    const db = openDaziDatabase(':memory:');
    const clock = createClock();
    const deliver = createDeliverStub();
    const svc = new AccountService(db, { clock: clock.now, secret: TEST_SECRET, deliverCode: deliver.deliverCode });

    try {
      // 注册设备 A
      const sessionA1 = await registerUser(svc, deliver, 'owner@example.com', 'Old iPhone', 'ios');
      const authA1 = svc.authenticate(`Bearer ${sessionA1.accessToken}`);
      assert.ok(authA1);

      // 构造该账号已有小窝与分享行，验证 revokeDevice 绝不改窝
      db.prepare(
        `INSERT INTO nests (id, owner_account_id, name, pet, pet_name, paw_date, disbanded, archived, created_at, updated_at)
         VALUES ('nest_1', ?, '饭团小窝', 'cat', '饭团', NULL, 0, 0, ?, ?)`,
      ).run(authA1.account.id, clock.now(), clock.now());
      db.prepare(
        `INSERT INTO nest_members (id, nest_id, account_id, alias, owner, joined_at)
         VALUES ('mem_1', 'nest_1', ?, '小满', 1, ?)`,
      ).run(authA1.account.id, clock.now());
      db.prepare(`INSERT INTO nest_rows (id, nest_id, created_at) VALUES ('row_1', 'nest_1', ?)`).run(clock.now());
      db.prepare(
        `INSERT INTO nest_participants (
           id, nest_id, row_id, member_id, account_id, project_key, visibility,
           info_name, info_kind, revision, progress_date, progress_percent, joined_at, updated_at
         ) VALUES ('part_1', 'nest_1', 'row_1', 'mem_1', ?, 'pk_1', 'detail', '喝水', 'amount', 3, '2026-12-15', 75, ?, ?)`,
      ).run(authA1.account.id, clock.now(), clock.now());

      // accessToken 过期后 authenticate 返回 null，refresh 正常轮换
      clock.advance(sessionA1.expiresAt - clock.now() + 1);
      assert.equal(svc.authenticate(`Bearer ${sessionA1.accessToken}`), null);

      const refreshRes = await svc.execute(
        { type: 'refresh', refreshToken: sessionA1.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(refreshRes.status, 200);
      const sessionA2 = (refreshRes.body as SuccessEnvelope<AccountSession>).data;
      assert.equal(sessionA2.deviceId, sessionA1.deviceId);
      assert.notEqual(sessionA2.accessToken, sessionA1.accessToken);
      assert.notEqual(sessionA2.refreshToken, sessionA1.refreshToken);
      assert.ok(svc.authenticate(`Bearer ${sessionA2.accessToken}`));

      // 登录设备 B
      const loginBReq = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'login' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(loginBReq.status, 200);
      const loginBVer = await svc.execute(
        {
          type: 'verifyCode',
          challengeId: (loginBReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: deliver.lastCode(),
          deviceLabel: 'Spare Android',
          platform: 'android',
        },
        undefined,
        '127.0.0.1',
      );
      assert.equal(loginBVer.status, 200);
      const sessionB = (loginBVer.body as SuccessEnvelope<AccountSession>).data;

      // 复用检测：重放设备 A 已轮换的旧 refreshToken -> 返回 401 且吊销整族（sessionA2 也同时失效！）
      const reuseRes = await svc.execute(
        { type: 'refresh', refreshToken: sessionA1.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(reuseRes.status, 401);
      assert.equal(svc.authenticate(`Bearer ${sessionA2.accessToken}`), null);
      const reuseSuccessor = await svc.execute(
        { type: 'refresh', refreshToken: sessionA2.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(reuseSuccessor.status, 401);
      // 其他正常设备 B 不受设备 A 复用吊销影响
      assert.ok(svc.authenticate(`Bearer ${sessionB.accessToken}`));

      // 登录设备 C，测试 revokeDevice（仅撤销本人其他设备，不改窝）
      clock.advance(CODE_COOLDOWN_MS);
      const loginCReq = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'login' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(loginCReq.status, 200);
      const sessionC = (
        (
          await svc.execute(
            {
              type: 'verifyCode',
              challengeId: (loginCReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
              code: deliver.lastCode(),
              deviceLabel: 'Work iPad',
              platform: 'ios',
            },
            undefined,
            '127.0.0.1',
          )
        ).body as SuccessEnvelope<AccountSession>
      ).data;

      // purpose: 'revoke' 必须携带 access 且邮箱匹配当前账号
      const noAuthRevokeCode = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'revoke' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(noAuthRevokeCode.status, 401);

      const wrongEmailRevokeCode = await svc.execute(
        { type: 'requestCode', email: 'other@example.com', purpose: 'revoke' },
        `Bearer ${sessionC.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(wrongEmailRevokeCode.status, 403);
      assert.equal((wrongEmailRevokeCode.body as ErrorEnvelope).code, 'EMAIL_MISMATCH');

      // 错误用途（login 验证码）不能用于 revokeDevice
      clock.advance(CODE_COOLDOWN_MS);
      const loginOnlyReq = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'login' },
        undefined,
        '127.0.0.1',
      );
      const wrongPurposeRevoke = await svc.execute(
        {
          type: 'revokeDevice',
          targetDeviceId: sessionB.deviceId,
          challengeId: (loginOnlyReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: deliver.lastCode(),
        },
        `Bearer ${sessionC.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(wrongPurposeRevoke.status, 400);
      assert.equal((wrongPurposeRevoke.body as ErrorEnvelope).code, 'PURPOSE_MISMATCH');

      // 用专属 purpose:'revoke' 撤销设备 B，但不能撤销当前设备 C
      const revReq = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'revoke' },
        `Bearer ${sessionC.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(revReq.status, 200);
      const revChId = (revReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId;
      const revCode = deliver.lastCode();

      const selfRevoke = await svc.execute(
        {
          type: 'revokeDevice',
          targetDeviceId: sessionC.deviceId,
          challengeId: revChId,
          code: revCode,
        },
        `Bearer ${sessionC.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(selfRevoke.status, 400);
      assert.equal((selfRevoke.body as ErrorEnvelope).code, 'CANNOT_REVOKE_CURRENT_DEVICE');

      // 重新获取 revoke 验证码并撤销设备 B
      clock.advance(CODE_COOLDOWN_MS);
      const revReq2 = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'revoke' },
        `Bearer ${sessionC.accessToken}`,
        '127.0.0.1',
      );
      const rev2Res = await svc.execute(
        {
          type: 'revokeDevice',
          targetDeviceId: sessionB.deviceId,
          challengeId: (revReq2.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: deliver.lastCode(),
        },
        `Bearer ${sessionC.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(rev2Res.status, 200);
      assert.deepEqual((rev2Res.body as SuccessEnvelope<{ done: true }>).data, { done: true });

      // 设备 B 立即失效；小窝和参与行完好无损
      assert.equal(svc.authenticate(`Bearer ${sessionB.accessToken}`), null);
      const refreshB = await svc.execute(
        { type: 'refresh', refreshToken: sessionB.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(refreshB.status, 401);
      const nestPart = db
        .prepare('SELECT revision, progress_percent FROM nest_participants WHERE id = ?')
        .get('part_1') as {
        revision: number;
        progress_percent: number;
      };
      assert.equal(nestPart.revision, 3);
      assert.equal(nestPart.progress_percent, 75);

      // 通过 recover 找回账号到新设备 D：撤销所有旧会话与旧设备（设备 C 必须被拒绝）
      clock.advance(EMAIL_RATE_WINDOW_MS + 1000);
      const recoverReq = await svc.execute(
        { type: 'requestCode', email: 'owner@example.com', purpose: 'recover' },
        undefined,
        '127.0.0.1',
      );
      assert.equal(recoverReq.status, 200);
      const recoverVer = await svc.execute(
        {
          type: 'verifyCode',
          challengeId: (recoverReq.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: deliver.lastCode(),
          deviceLabel: 'New iPhone 17',
          platform: 'ios',
        },
        undefined,
        '127.0.0.1',
      );
      assert.equal(recoverVer.status, 200);
      const sessionD = (recoverVer.body as SuccessEnvelope<AccountSession>).data;
      assert.equal(sessionD.subject, sessionA1.subject);

      // 找回后旧机 C 立即被拒绝（access + refresh 均失效）
      assert.equal(svc.authenticate(`Bearer ${sessionC.accessToken}`), null);
      const refreshC = await svc.execute(
        { type: 'refresh', refreshToken: sessionC.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(refreshC.status, 401);
      assert.ok(svc.authenticate(`Bearer ${sessionD.accessToken}`));

      // 设备列表：A/B/C 均为 revoked，仅 D 为 read_only
      const deviceList = svc.listDevices(authA1.account.id);
      assert.equal(deviceList.length, 4);
      assert.equal(deviceList.filter((d) => d.role === 'read_only').length, 1);
      assert.equal(deviceList.find((d) => d.role === 'read_only')?.deviceId, sessionD.deviceId);
      assert.equal(deviceList.filter((d) => d.role === 'revoked').length, 3);

      // logout 仅撤销当前设备 D，并失效 D 的 access & refresh
      const logoutRes = await svc.execute({ type: 'logout' }, `Bearer ${sessionD.accessToken}`, '127.0.0.1');
      assert.equal(logoutRes.status, 200);
      assert.deepEqual((logoutRes.body as SuccessEnvelope<{ done: true }>).data, { done: true });
      assert.equal(svc.authenticate(`Bearer ${sessionD.accessToken}`), null);
      const refreshD = await svc.execute(
        { type: 'refresh', refreshToken: sessionD.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(refreshD.status, 401);

      // 刷新令牌过期返回 401
      const sessionE = await (async () => {
        clock.advance(CODE_COOLDOWN_MS);
        const r = await svc.execute(
          { type: 'requestCode', email: 'owner@example.com', purpose: 'login' },
          undefined,
          '127.0.0.1',
        );
        const v = await svc.execute(
          {
            type: 'verifyCode',
            challengeId: (r.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
            code: deliver.lastCode(),
            deviceLabel: 'Device E',
            platform: 'ios',
          },
          undefined,
          '127.0.0.1',
        );
        return (v.body as SuccessEnvelope<AccountSession>).data;
      })();
      clock.advance(REFRESH_TOKEN_TTL_MS + 1);
      const expiredRefresh = await svc.execute(
        { type: 'refresh', refreshToken: sessionE.refreshToken },
        undefined,
        '127.0.0.1',
      );
      assert.equal(expiredRefresh.status, 401);
    } finally {
      db.close();
    }
  });

  it('账号隔离、拒绝自报字段与拒绝 V2 测试身份码', async () => {
    const db = openDaziDatabase(':memory:');
    const clock = createClock();
    const deliver = createDeliverStub();
    const svc = new AccountService(db, { clock: clock.now, secret: TEST_SECRET, deliverCode: deliver.deliverCode });
    const v1Service = new DaziService(db, clock.now);
    const nestService = new NestService(db, clock.now);

    try {
      // V2 测试码绝对不能登录 M1；M1 token 也不能用于 V2
      const v2Pro = v1Service.issueIdentity('pro');
      assert.equal(svc.authenticate(`Bearer ${v2Pro.token}`), null);
      const v2LogoutAttempt = await svc.execute({ type: 'logout' }, `Bearer ${v2Pro.token}`, '127.0.0.1');
      assert.equal(v2LogoutAttempt.status, 401);

      const sessionA = await registerUser(svc, deliver, 'user.a@example.com', 'A Phone', 'ios');
      const sessionB = await registerUser(svc, deliver, 'user.b@example.com', 'B Phone', 'android');

      assert.equal(nestService.authenticate(`Bearer ${sessionA.accessToken}`), null);

      const authA = svc.authenticate(`Bearer ${sessionA.accessToken}`)!;
      const authB = svc.authenticate(`Bearer ${sessionB.accessToken}`)!;
      assert.notEqual(authA.account.id, authB.account.id);
      assert.notEqual(authA.account.subject, authB.account.subject);

      // 账号隔离：A 不能撤销 B 的设备，listDevices 仅返回各自设备
      const revReqA = await svc.execute(
        { type: 'requestCode', email: 'user.a@example.com', purpose: 'revoke' },
        `Bearer ${sessionA.accessToken}`,
        '127.0.0.1',
      );
      const crossRevoke = await svc.execute(
        {
          type: 'revokeDevice',
          targetDeviceId: sessionB.deviceId,
          challengeId: (revReqA.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: deliver.lastCode(),
        },
        `Bearer ${sessionA.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(crossRevoke.status, 404);
      assert.equal((crossRevoke.body as ErrorEnvelope).code, 'DEVICE_NOT_FOUND');
      assert.ok(svc.authenticate(`Bearer ${sessionB.accessToken}`));

      // A 不能使用 B 的 revoke challenge
      const revReqB = await svc.execute(
        { type: 'requestCode', email: 'user.b@example.com', purpose: 'revoke' },
        `Bearer ${sessionB.accessToken}`,
        '127.0.0.1',
      );
      const stolenChallengeAttempt = await svc.execute(
        {
          type: 'revokeDevice',
          targetDeviceId: sessionB.deviceId,
          challengeId: (revReqB.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
          code: deliver.lastCode(),
        },
        `Bearer ${sessionA.accessToken}`,
        '127.0.0.1',
      );
      assert.equal(stolenChallengeAttempt.status, 400);
      assert.equal((stolenChallengeAttempt.body as ErrorEnvelope).code, 'INVALID_CODE');

      // 拒绝自报字段与未知包装字段
      const selfReportedPayloads: unknown[] = [
        { type: 'requestCode', email: 'x@example.com', purpose: 'register', accountId: authA.account.id },
        { type: 'requestCode', email: 'x@example.com', purpose: 'register', tier: 'pro' },
        {
          type: 'verifyCode',
          challengeId: 'chl_1',
          code: '123456',
          deviceLabel: 'X',
          platform: 'ios',
          deviceId: 'dev_evil',
        },
        {
          type: 'verifyCode',
          challengeId: 'chl_1',
          code: '123456',
          deviceLabel: 'X',
          platform: 'ios',
          subject: 'sub_evil',
        },
        { type: 'refresh', refreshToken: sessionA.refreshToken, isPro: true },
        { type: 'logout', epoch: 9 },
        { command: { type: 'logout' } },
        ['logout'],
        null,
      ];

      for (const payload of selfReportedPayloads) {
        const res = await svc.execute(payload, `Bearer ${sessionA.accessToken}`, '127.0.0.1');
        assert.equal(res.status, 400);
        const err = res.body as ErrorEnvelope;
        assert.equal(err.ok, false);
        assert.ok(err.code === 'FORBIDDEN_IDENTITY_FIELD' || err.code === 'VALIDATION_ERROR');
      }
    } finally {
      db.close();
    }
  });

  it('真实持久库重启、旧版本迁移与删除账号后彻底拒绝复活', async () => {
    const { dir, dbPath } = makeTempDbPath();
    const clock = createClock();
    const deliver = createDeliverStub();

    try {
      // 阶段 1：真实文件库写入 + 重启后继续可用
      let session1: AccountSession;
      let accountId: string;
      {
        const db1 = openDaziDatabase(dbPath);
        try {
          const svc1 = new AccountService(db1, {
            clock: clock.now,
            secret: TEST_SECRET,
            deliverCode: deliver.deliverCode,
          });
          session1 = await registerUser(svc1, deliver, 'persist@example.com', 'Persist iPhone', 'ios');
          accountId = svc1.authenticate(`Bearer ${session1.accessToken}`)!.account.id;
        } finally {
          db1.close();
        }
      }

      // 模拟重启：重新打开同一持久库并再次实例化 AccountService（幂等迁移）
      let session2: AccountSession;
      {
        const db2 = openDaziDatabase(dbPath);
        try {
          const svc2 = new AccountService(db2, {
            clock: clock.now,
            secret: TEST_SECRET,
            deliverCode: deliver.deliverCode,
          });
          const authAfterRestart = svc2.authenticate(`Bearer ${session1.accessToken}`);
          assert.ok(authAfterRestart);
          assert.equal(authAfterRestart.account.id, accountId);

          const refreshAfterRestart = await svc2.execute(
            { type: 'refresh', refreshToken: session1.refreshToken },
            undefined,
            '127.0.0.1',
          );
          assert.equal(refreshAfterRestart.status, 200);
          session2 = (refreshAfterRestart.body as SuccessEnvelope<AccountSession>).data;
          assert.equal(svc2.listDevices(accountId).length, 1);

          // 删除账号后：access / refresh 立即拒绝，邮箱不可 login / recover，重注册只能生成全新账号
          svc2.deleteAccount(accountId);
          assert.equal(svc2.authenticate(`Bearer ${session2.accessToken}`), null);
          assert.deepEqual(svc2.listDevices(accountId), []);

          const refreshDeleted = await svc2.execute(
            { type: 'refresh', refreshToken: session2.refreshToken },
            undefined,
            '127.0.0.1',
          );
          assert.equal(refreshDeleted.status, 401);

          // 用同邮箱尝试 login / recover：返回同构 200 抗枚举但绝不投递、不登录旧号
          const deliverBefore = deliver.deliveries.length;
          clock.advance(CODE_COOLDOWN_MS);
          const recoverDeleted = await svc2.execute(
            { type: 'requestCode', email: 'persist@example.com', purpose: 'recover' },
            undefined,
            '127.0.0.1',
          );
          assert.equal(recoverDeleted.status, 200);
          assert.equal(deliver.deliveries.length, deliverBefore);

          // 删除后允许以全新身份重新注册，绝不复活旧 accountId / subject
          const reReg = await registerUser(svc2, deliver, 'persist@example.com', 'Fresh Phone', 'android');
          const reAuth = svc2.authenticate(`Bearer ${reReg.accessToken}`)!;
          assert.notEqual(reAuth.account.id, accountId);
          assert.notEqual(reReg.subject, session1.subject);

          // 错误签名密钥禁止打开已有持久库，且库内不泄密密钥原文
          assert.throws(
            () =>
              new AccountService(db2, {
                clock: clock.now,
                secret: 'wrong-secret-must-be-rejected',
                deliverCode: deliver.deliverCode,
              }),
            /签名密钥与持久化账号库不匹配/,
          );
          const metaDump = JSON.stringify(db2.prepare('SELECT * FROM account_service_meta').all());
          assert.equal(metaDump.includes(TEST_SECRET), false);
          assert.equal(metaDump.includes('wrong-secret'), false);
        } finally {
          db2.close();
        }
      }

      // 阶段 2：旧版本 M1 v1 库（缺少 v2 列与部分索引）升级迁移验证
      const legacyDbPath = join(dir, 'legacy-v1.sqlite');
      {
        const legacyDb = openDaziDatabase(legacyDbPath);
        try {
          legacyDb.exec(`
            CREATE TABLE account_schema_migrations (
              version INTEGER PRIMARY KEY,
              name TEXT NOT NULL,
              applied_at INTEGER NOT NULL
            );
            CREATE TABLE account_identities (
              id TEXT PRIMARY KEY,
              account_id TEXT NOT NULL REFERENCES accounts(id),
              issuer TEXT NOT NULL CHECK (issuer IN ('email')),
              identifier_hmac TEXT NOT NULL,
              masked_identifier TEXT NOT NULL,
              verified_at INTEGER NOT NULL,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL
            );
            CREATE UNIQUE INDEX idx_account_identities_unique
              ON account_identities(issuer, identifier_hmac);
            CREATE TABLE devices (
              id TEXT PRIMARY KEY,
              account_id TEXT NOT NULL REFERENCES accounts(id),
              label TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              last_seen_at INTEGER NOT NULL,
              revoked_at INTEGER
            );
            CREATE TABLE account_sessions (
              id TEXT PRIMARY KEY,
              account_id TEXT NOT NULL REFERENCES accounts(id),
              device_id TEXT NOT NULL REFERENCES devices(id),
              access_token_hash TEXT NOT NULL UNIQUE,
              refresh_token_hash TEXT NOT NULL UNIQUE,
              access_expires_at INTEGER NOT NULL,
              refresh_expires_at INTEGER NOT NULL,
              revoked_at INTEGER,
              created_at INTEGER NOT NULL
            );
            CREATE TABLE email_challenges (
              id TEXT PRIMARY KEY,
              account_id TEXT REFERENCES accounts(id),
              purpose TEXT NOT NULL,
              email_hmac TEXT NOT NULL,
              masked_email TEXT NOT NULL,
              code_hmac TEXT NOT NULL,
              attempts INTEGER NOT NULL DEFAULT 0,
              max_attempts INTEGER NOT NULL DEFAULT 5,
              created_at INTEGER NOT NULL,
              expires_at INTEGER NOT NULL,
              consumed_at INTEGER
            );
            CREATE TABLE account_rate_limits (
              bucket_key TEXT PRIMARY KEY,
              count INTEGER NOT NULL,
              window_started_at INTEGER NOT NULL,
              window_reset_at INTEGER NOT NULL,
              last_sent_at INTEGER NOT NULL
            );
          `);
          legacyDb
            .prepare('INSERT INTO account_schema_migrations (version, name, applied_at) VALUES (1, ?, ?)')
            .run('m1_v1_core_identity', clock.now());

          const emailHmac = computeEmailHmac(TEST_SECRET, 'legacy@example.com');
          const oldAccessToken = 'ba_at_legacy_migrated_token_001';
          const oldAccessHash = computeAccessTokenHash(TEST_SECRET, oldAccessToken);
          const oldRefreshHash = computeCodeHmac(TEST_SECRET, {
            challengeId: 'dummy',
            purpose: 'login',
            emailHmac,
            salt: 's',
            code: '0',
          });
          legacyDb
            .prepare(
              `INSERT INTO accounts (id, subject, token_hash, tier, created_at, deleted_at)
               VALUES ('acct_legacy', 'sub_legacy', 'm1_disabled_legacy', 'pro', ?, NULL)`,
            )
            .run(clock.now());
          legacyDb
            .prepare(
              `INSERT INTO account_identities (
                 id, account_id, issuer, identifier_hmac, masked_identifier, verified_at, created_at, updated_at
               ) VALUES ('ident_legacy', 'acct_legacy', 'email', ?, 'le***y@example.com', ?, ?, ?)`,
            )
            .run(emailHmac, clock.now(), clock.now(), clock.now());
          legacyDb
            .prepare(
              `INSERT INTO devices (id, account_id, label, created_at, last_seen_at, revoked_at)
               VALUES ('dev_legacy', 'acct_legacy', 'Legacy iPhone', ?, ?, NULL)`,
            )
            .run(clock.now(), clock.now());
          legacyDb
            .prepare(
              `INSERT INTO account_sessions (
                 id, account_id, device_id, access_token_hash, refresh_token_hash,
                 access_expires_at, refresh_expires_at, revoked_at, created_at
               ) VALUES ('ses_legacy', 'acct_legacy', 'dev_legacy', ?, ?, ?, ?, NULL, ?)`,
            )
            .run(oldAccessHash, oldRefreshHash, clock.now() + 60_000, clock.now() + 86_400_000, clock.now());
        } finally {
          legacyDb.close();
        }
      }

      const migratedDb = openDaziDatabase(legacyDbPath);
      try {
        const migratedSvc = new AccountService(migratedDb, {
          clock: clock.now,
          secret: TEST_SECRET,
          deliverCode: deliver.deliverCode,
        });
        // 再次实例化验证幂等
        new AccountService(migratedDb, {
          clock: clock.now,
          secret: TEST_SECRET,
          deliverCode: deliver.deliverCode,
        });

        const migratedAuth = migratedSvc.authenticate('Bearer ba_at_legacy_migrated_token_001');
        assert.ok(migratedAuth);
        assert.equal(migratedAuth.account.id, 'acct_legacy');
        assert.equal(migratedAuth.account.tier, 'pro');
        assert.equal(migratedSvc.listDevices('acct_legacy').length, 1);
      } finally {
        migratedDb.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('并发验证单次验证码、并发同邮箱注册与并发刷新轮换复用检测', async () => {
    const db = new DatabaseSync(':memory:');
    const clock = createClock();
    const deliver = createDeliverStub();
    const svc = new AccountService(db, { clock: clock.now, secret: TEST_SECRET, deliverCode: deliver.deliverCode });

    try {
      // 0. 并发 requestCode 同一邮箱：只有一个放行（200），另一个被冷却限频拦截（429）
      const [concReq1, concReq2] = await Promise.all([
        svc.execute(
          { type: 'requestCode', email: 'conc.req@example.com', purpose: 'register' },
          undefined,
          '127.0.0.1',
        ),
        svc.execute(
          { type: 'requestCode', email: 'conc.req@example.com', purpose: 'register' },
          undefined,
          '127.0.0.1',
        ),
      ]);
      assert.deepEqual(
        [concReq1.status, concReq2.status].sort((a, b) => a - b),
        [200, 429],
      );

      // 1. 两个注册挑战竞争同一新邮箱：后发挑战使前一个自动失效，且并发提交同一有效挑战仅一个建号成功
      const req1 = await svc.execute(
        { type: 'requestCode', email: 'race@example.com', purpose: 'register' },
        undefined,
        '127.0.0.1',
      );
      const code1 = deliver.lastCode();
      clock.advance(CODE_COOLDOWN_MS);
      const req2 = await svc.execute(
        { type: 'requestCode', email: 'race@example.com', purpose: 'register' },
        undefined,
        '127.0.0.1',
      );
      const code2 = deliver.lastCode();

      // req1 已被 req2 作废，只有 req2 有效；先测同一个有效 req2 被并发提交两次（单次消费）
      const [verA, verB] = await Promise.all([
        svc.execute(
          {
            type: 'verifyCode',
            challengeId: (req2.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
            code: code2,
            deviceLabel: 'Race 1',
            platform: 'ios',
          },
          undefined,
          '127.0.0.1',
        ),
        svc.execute(
          {
            type: 'verifyCode',
            challengeId: (req2.body as SuccessEnvelope<RequestCodeData>).data.challengeId,
            code: code2,
            deviceLabel: 'Race 2',
            platform: 'android',
          },
          undefined,
          '127.0.0.1',
        ),
      ]);
      const statuses = [verA.status, verB.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 400]);
      assert.equal(code1.length, 6);
      assert.equal(req1.status, 200);

      const winnerSession = (verA.status === 200 ? verA.body : verB.body) as SuccessEnvelope<AccountSession>;

      // 2. 并发 refresh 同一 refreshToken：第 1 个成功轮换，第 2 个触发复用检测并连带吊销新会话
      const [ref1, ref2] = await Promise.all([
        svc.execute({ type: 'refresh', refreshToken: winnerSession.data.refreshToken }, undefined, '127.0.0.1'),
        svc.execute({ type: 'refresh', refreshToken: winnerSession.data.refreshToken }, undefined, '127.0.0.1'),
      ]);
      const refStatuses = [ref1.status, ref2.status].sort((a, b) => a - b);
      assert.deepEqual(refStatuses, [200, 401]);

      const rotatedWinner = (ref1.status === 200 ? ref1.body : ref2.body) as SuccessEnvelope<AccountSession>;
      // 复用检测已触发，连带吊销整族，winner 的新 accessToken 必须也已失效
      assert.equal(svc.authenticate(`Bearer ${rotatedWinner.data.accessToken}`), null);
    } finally {
      db.close();
    }
  });
});
