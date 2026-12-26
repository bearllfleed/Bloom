import type { DatabaseSync } from 'node:sqlite';
import type { NestReply } from '../../src/domain/dazi/nest';
import { beijingDate } from '../../src/domain/dazi/rules';
import { randomToken } from './db';
import { NestService, type NestAccount, type NestTier } from './nestService';
import type { AccountService } from './accountService';

export type FixtureSession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  subject: string;
  deviceId: string;
  maskedEmail: string;
};

export type SyntheticFixtureParams = {
  db: DatabaseSync;
  accountService: AccountService;
  readCapturedCode: (email: string) => string;
  clock?: () => number;
  aliceEmail?: string;
  bobEmail?: string;
  aliceTier?: NestTier;
  keepOldSessions?: boolean;
};

export type SyntheticFixtureResult = {
  aliceEmail: string;
  bobEmail: string;
  aliceTier: NestTier;
  aliceAccount: NestAccount;
  bobAccount: NestAccount;
  aliceOldSession: FixtureSession | null;
  bobSession: FixtureSession | null;
  aliceWaterProjectKey: string;
  aliceSleepProjectKey: string;
  fantuanNestId: string;
  doubaoNestId: string;
  fantuanWaterRowId: string;
  doubaoWaterRowId: string;
  doubaoSleepRowId: string;
  serverDate: string;
};

function assertSessionPayload(raw: unknown): FixtureSession {
  if (!raw || typeof raw !== 'object') {
    throw new Error('注册响应格式无效');
  }
  const obj = raw as { ok?: unknown; data?: unknown; error?: unknown };
  if (obj.ok !== true || !obj.data || typeof obj.data !== 'object') {
    throw new Error(typeof obj.error === 'string' ? obj.error : '账号注册失败');
  }
  const s = obj.data as Partial<FixtureSession>;
  if (
    typeof s.accessToken !== 'string' ||
    typeof s.refreshToken !== 'string' ||
    typeof s.expiresAt !== 'number' ||
    typeof s.subject !== 'string' ||
    typeof s.deviceId !== 'string' ||
    typeof s.maskedEmail !== 'string'
  ) {
    throw new Error('会话字段缺失');
  }
  return s as FixtureSession;
}

function assertChallengeId(raw: unknown): string {
  if (!raw || typeof raw !== 'object') {
    throw new Error('请求验证码响应格式无效');
  }
  const obj = raw as { ok?: unknown; data?: { challengeId?: unknown }; error?: unknown };
  if (obj.ok !== true || typeof obj.data?.challengeId !== 'string') {
    throw new Error(typeof obj.error === 'string' ? obj.error : '请求验证码失败');
  }
  return obj.data.challengeId;
}

function assertNestOk(res: ReturnType<NestService['execute']>, actionLabel: string): NestReply {
  if (!res.ok) {
    throw new Error(`夹具初始化步骤「${actionLabel}」失败: ${res.error}`);
  }
  return res.reply;
}

async function registerFixtureUser(params: {
  accountService: AccountService;
  readCapturedCode: (email: string) => string;
  email: string;
  deviceLabel: string;
  platform: 'ios' | 'android';
}): Promise<FixtureSession> {
  const reqCodeRes = await params.accountService.execute(
    { type: 'requestCode', email: params.email, purpose: 'register' },
    undefined,
    'cli-fixture',
  );
  if (reqCodeRes.status !== 200) {
    const errMsg =
      reqCodeRes.body && typeof reqCodeRes.body === 'object' && 'error' in reqCodeRes.body
        ? String((reqCodeRes.body as { error: unknown }).error)
        : `HTTP ${reqCodeRes.status}`;
    throw new Error(`测试夹具账号注册请求失败（请确认未使用已注册邮箱或更换 --db 路径）: ${errMsg}`);
  }
  const challengeId = assertChallengeId(reqCodeRes.body);
  const code = params.readCapturedCode(params.email);

  const verifyRes = await params.accountService.execute(
    {
      type: 'verifyCode',
      challengeId,
      code,
      deviceLabel: params.deviceLabel,
      platform: params.platform,
    },
    undefined,
    'cli-fixture',
  );
  if (verifyRes.status !== 200) {
    const errMsg =
      verifyRes.body && typeof verifyRes.body === 'object' && 'error' in verifyRes.body
        ? String((verifyRes.body as { error: unknown }).error)
        : `HTTP ${verifyRes.status}`;
    throw new Error(`测试夹具账号验证失败: ${errMsg}`);
  }
  return assertSessionPayload(verifyRes.body);
}

/**
 * 构建合成甲（Alice）与乙（Bob）双小窝夹具：
 * - 严格通过邮箱注册流程生成真实账号与设备会话，禁止客户端自报身份绑定旧窝；
 * - 甲在「饭团」公开明细分享喝水（1500/2000 毫升），在「豆包」仅比例分享同一项目（private）并附带早睡（percent）；
 * - 乙在「饭团」共同参与喝水（产生脚印）并向甲发送鼓励互动，在「豆包」有一条仅比例私人分享；
 * - 全程使用 V2 NestService 域约束写入，确保脚印、成员角色、项目键与权限一致。
 */
export async function seedSyntheticJiaYiFixture(params: SyntheticFixtureParams): Promise<SyntheticFixtureResult> {
  const clock = params.clock ?? (() => Date.now());
  const now = clock();
  const today = beijingDate(now);
  const aliceEmail = params.aliceEmail ?? 'jia-fixture@bloom.local';
  const bobEmail = params.bobEmail ?? 'yi-fixture@bloom.local';
  const aliceTier: NestTier = params.aliceTier ?? 'pro';
  const keepOldSessions = params.keepOldSessions ?? true;

  if (aliceEmail.trim().toLowerCase() === bobEmail.trim().toLowerCase()) {
    throw new Error('甲与乙的测试邮箱不能相同');
  }

  const aliceSession = await registerFixtureUser({
    accountService: params.accountService,
    readCapturedCode: params.readCapturedCode,
    email: aliceEmail,
    deviceLabel: '甲的旧手机 A',
    platform: 'ios',
  });
  const bobSession = await registerFixtureUser({
    accountService: params.accountService,
    readCapturedCode: params.readCapturedCode,
    email: bobEmail,
    deviceLabel: '乙的手机 C',
    platform: 'android',
  });

  const aliceAuth = params.accountService.authenticate(`Bearer ${aliceSession.accessToken}`);
  const bobAuth = params.accountService.authenticate(`Bearer ${bobSession.accessToken}`);
  if (!aliceAuth || !bobAuth) {
    throw new Error('夹具账号创建后无法通过会话鉴权');
  }

  // 发布跨窝同一项目在 V2 NestService 中需要 Pro 权益；完成后再恢复为目标 aliceTier（便于测试 Pro 到期场景）
  params.db.prepare('UPDATE accounts SET tier = ? WHERE id = ?').run('pro', aliceAuth.account.id);
  const aliceForSeed: NestAccount = { ...aliceAuth.account, tier: 'pro' };
  params.db.prepare("UPDATE accounts SET tier='pro' WHERE id=?").run(bobAuth.account.id);
  const bobForSeed: NestAccount = { ...bobAuth.account, tier: 'pro' };

  const nestService = new NestService(params.db, clock);
  let seq = 0;
  const nextId = (tag: string) => {
    seq += 1;
    return `fixture_${tag}_${seq}_${now}`;
  };

  const aliceWaterProjectKey = randomToken('pk_water', 12);
  const aliceSleepProjectKey = randomToken('pk_sleep', 12);
  const bobWaterProjectKey = randomToken('pk_bob_water', 12);
  const bobReadProjectKey = randomToken('pk_bob_read', 12);

  // 1. 「饭团」小窝：甲（小满）与乙（小雨）共同打卡喝水并产生脚印与互动
  const fantuanCreate = assertNestOk(
    nestService.execute(aliceForSeed, {
      requestId: nextId('create_fantuan'),
      command: { type: 'create', alias: '小满', name: '饭团', pet: 'cat', petName: '饭团' },
    }),
    '创建饭团小窝',
  );
  const fantuanNestId = fantuanCreate.nestId!;

  const fantuanInvite = assertNestOk(
    nestService.execute(aliceForSeed, {
      requestId: nextId('invite_fantuan'),
      command: { type: 'invite', nestId: fantuanNestId },
    }),
    '生成饭团邀请',
  );
  assertNestOk(
    nestService.execute(bobForSeed, {
      requestId: nextId('join_fantuan'),
      command: { type: 'join', token: fantuanInvite.token!, alias: '小雨' },
    }),
    '乙加入饭团',
  );

  const alicePublishFantuan = assertNestOk(
    nestService.execute(aliceForSeed, {
      requestId: nextId('alice_pub_fantuan'),
      command: {
        type: 'publish',
        nestId: fantuanNestId,
        items: [
          {
            key: aliceWaterProjectKey,
            info: { visibility: 'detail', name: '喝水', kind: 'amount' },
            progress: {
              date: today,
              percent: 75,
              detail: { value: 1500, target: 2000, unit: '毫升' },
            },
          },
        ],
      },
    }),
    '甲分享喝水到饭团',
  );
  const fantuanNest = alicePublishFantuan.nests.find((n) => n.id === fantuanNestId)!;
  const fantuanWaterRowId = fantuanNest.rows[0]!.id;
  const aliceFantuanMemberId = fantuanNest.me;

  assertNestOk(
    nestService.execute(bobForSeed, {
      requestId: nextId('bob_pub_fantuan'),
      command: {
        type: 'publish',
        nestId: fantuanNestId,
        items: [
          {
            key: bobWaterProjectKey,
            rowId: fantuanWaterRowId,
            info: { visibility: 'detail', name: '喝水', kind: 'amount' },
            progress: {
              date: today,
              percent: 100,
              detail: { value: 1500, target: 1500, unit: '毫升' },
            },
          },
        ],
      },
    }),
    '乙参加饭团喝水行',
  );

  assertNestOk(
    nestService.execute(bobForSeed, {
      requestId: nextId('bob_react_fantuan'),
      command: {
        type: 'react',
        nestId: fantuanNestId,
        rowId: fantuanWaterRowId,
        memberId: aliceFantuanMemberId,
        reaction: 'encourage',
        phrase: 0,
      },
    }),
    '乙向甲发送饭团鼓励互动',
  );

  // 2. 「豆包」小窝：甲以 private 分享同一个喝水项目，并另分享 percent 早睡；乙分享 private 阅读
  const doubaoCreate = assertNestOk(
    nestService.execute(aliceForSeed, {
      requestId: nextId('create_doubao'),
      command: { type: 'create', alias: '小满', name: '豆包', pet: 'dog', petName: '豆包' },
    }),
    '创建豆包小窝',
  );
  const doubaoNestId = doubaoCreate.nestId!;

  const doubaoInvite = assertNestOk(
    nestService.execute(aliceForSeed, {
      requestId: nextId('invite_doubao'),
      command: { type: 'invite', nestId: doubaoNestId },
    }),
    '生成豆包邀请',
  );
  assertNestOk(
    nestService.execute(bobForSeed, {
      requestId: nextId('join_doubao'),
      command: { type: 'join', token: doubaoInvite.token!, alias: '小雨' },
    }),
    '乙加入豆包',
  );

  const alicePublishDoubao = assertNestOk(
    nestService.execute(aliceForSeed, {
      requestId: nextId('alice_pub_doubao'),
      command: {
        type: 'publish',
        nestId: doubaoNestId,
        items: [
          {
            key: aliceWaterProjectKey,
            info: { visibility: 'private' },
            progress: {
              date: today,
              percent: 75,
            },
          },
          {
            key: aliceSleepProjectKey,
            info: { visibility: 'percent', name: '早睡', kind: 'count' },
            progress: {
              date: today,
              percent: 100,
            },
          },
        ],
      },
    }),
    '甲分享喝水(private)与早睡(percent)到豆包',
  );

  const doubaoWaterRowId = alicePublishDoubao.ownKeys.find(
    (k) => k.nestId === doubaoNestId && k.key === aliceWaterProjectKey,
  )!.rowId;
  const doubaoSleepRowId = alicePublishDoubao.ownKeys.find(
    (k) => k.nestId === doubaoNestId && k.key === aliceSleepProjectKey,
  )!.rowId;

  assertNestOk(
    nestService.execute(bobForSeed, {
      requestId: nextId('bob_pub_doubao'),
      command: {
        type: 'publish',
        nestId: doubaoNestId,
        items: [
          {
            key: bobReadProjectKey,
            info: { visibility: 'private' },
            progress: {
              date: today,
              percent: 50,
            },
          },
        ],
      },
    }),
    '乙在豆包分享仅比例项目',
  );

  // 恢复目标会员等级
  params.db.prepare('UPDATE accounts SET tier = ? WHERE id = ?').run(aliceTier, aliceAuth.account.id);

  if (!keepOldSessions) {
    await params.accountService.execute({ type: 'logout' }, `Bearer ${aliceSession.accessToken}`, 'cli-fixture');
    await params.accountService.execute({ type: 'logout' }, `Bearer ${bobSession.accessToken}`, 'cli-fixture');
  }

  return {
    aliceEmail,
    bobEmail,
    aliceTier,
    aliceAccount: { ...aliceAuth.account, tier: aliceTier },
    bobAccount: bobForSeed,
    aliceOldSession: keepOldSessions ? aliceSession : null,
    bobSession: keepOldSessions ? bobSession : null,
    aliceWaterProjectKey,
    aliceSleepProjectKey,
    fantuanNestId,
    doubaoNestId,
    fantuanWaterRowId,
    doubaoWaterRowId,
    doubaoSleepRowId,
    serverDate: today,
  };
}
