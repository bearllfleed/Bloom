/**
 * 搭子会员权益与降级过渡纯逻辑测试（覆盖 A13、A14）。
 * 测试范围说明：仅验证 src/domain/dazi/entitlement.ts 权益合并与决策纯函数，
 * 不覆盖 StoreKit/Play Billing 真实下单或服务端收据验证。
 */
import {
  decideCreateTeam,
  decideDowngradeTransitions,
  decideJoinTeam,
  decidePurchaseAction,
  FREE_LIMITS,
  PRO_LIMITS,
  resolveEntitlement,
  type EntitlementGrant,
  type OwnedTeamSnapshot,
} from '@/domain/dazi/entitlement';

const NOW = Date.parse('2026-12-13T12:00:00.000+08:00');
const DAY_MS = 86_400_000;

describe('dazi/entitlement 权益解析、购买冲突与受邀人边界（A13）', () => {
  it('取消续订未到期仍有效；订阅与永久取并集；乱序退款回调不误伤有效权益', () => {
    const grants: EntitlementGrant[] = [
      // 取消自动续订但未到期
      { id: 'sub-1', kind: 'monthly', expiresAt: NOW + 3 * DAY_MS, autoRenew: false, eventVersion: 2 },
      // 乱序旧回调（版本 1）不能覆盖版本 2
      { id: 'sub-1', kind: 'monthly', expiresAt: NOW - DAY_MS, revoked: true, eventVersion: 1 },
    ];
    const resolved = resolveEntitlement(grants, NOW);
    expect(resolved.tier).toBe('pro');
    expect(resolved.hasActiveSubscription).toBe(true);
    expect(resolved.limits).toEqual(PRO_LIMITS);

    // 订阅退款但同时持有永久买断 -> 仍为 Pro（并集不误伤）
    const union = resolveEntitlement(
      [
        { id: 'sub-1', kind: 'monthly', expiresAt: NOW + 3 * DAY_MS, revoked: true },
        { id: 'perm-1', kind: 'permanent', expiresAt: null, revoked: false },
      ],
      NOW,
    );
    expect(union.tier).toBe('pro');
    expect(union.hasPermanent).toBe(true);
    expect(union.hasActiveSubscription).toBe(false);

    // 试用恰好到期（左闭右开 now === expiresAt）回落免费
    const expiredTrial = resolveEntitlement([{ id: 'trial-1', kind: 'trial', expiresAt: NOW }], NOW);
    expect(expiredTrial.tier).toBe('free');
    expect(expiredTrial.limits).toEqual(FREE_LIMITS);
  });

  it('被邀请的免费用户加入有效席位无需付费；满员只提示邀请不可用', () => {
    expect(decideJoinTeam(0, 8, 3)).toEqual({ allowed: true, requiresPayment: false });
    expect(decideJoinTeam(0, 8, 8)).toMatchObject({
      allowed: false,
      requiresPayment: false,
      reason: 'team_full',
    });
    expect(decideJoinTeam(10, 8, 2)).toMatchObject({
      allowed: false,
      requiresPayment: false,
      reason: 'joined_team_limit',
    });
  });

  test.each([
    ['免费创建第 1 队 3 人允许', 'free', 0, 0, 3, true, undefined, undefined],
    ['免费创建第 2 队超额提示升级', 'free', 1, 1, 2, false, 'owned_team_limit', true],
    ['免费创建第 4 人超额提示升级', 'free', 0, 0, 4, false, 'capacity_limit', true],
    ['Pro 创建 8 人允许', 'pro', 2, 2, 8, true, undefined, undefined],
    ['请求 9 人无论会员均拒绝且不弹升级', 'pro', 0, 0, 9, false, 'invalid_capacity', false],
  ])('decideCreateTeam: %s', (_label, tier, owned, joined, cap, allowed, reason, promptUpgrade) => {
    const ent = resolveEntitlement(tier === 'pro' ? [{ id: 'p', kind: 'permanent', expiresAt: null }] : [], NOW);
    const decision = decideCreateTeam(ent, owned, joined, cap);
    expect(decision.allowed).toBe(allowed);
    if (!decision.allowed) {
      expect(decision.reason).toBe(reason);
      expect(decision.promptUpgrade).toBe(promptUpgrade);
    }
  });

  it('购买冲突：防交易待定二次扣费、防重复买断、试用中买断提示关闭续订、无资格不启试用', () => {
    const free = resolveEntitlement([], NOW);
    const permanent = resolveEntitlement([{ id: 'p', kind: 'permanent', expiresAt: null }], NOW);
    const trial = resolveEntitlement([{ id: 't', kind: 'trial', expiresAt: NOW + 2 * DAY_MS }], NOW);

    expect(decidePurchaseAction(free, 'permanent', { storePending: true })).toMatchObject({
      action: 'block',
      reason: 'pending_transaction',
    });
    expect(decidePurchaseAction(permanent, 'permanent')).toMatchObject({
      action: 'block',
      reason: 'already_owned',
    });
    expect(decidePurchaseAction(permanent, 'monthly')).toMatchObject({
      action: 'block',
      reason: 'already_owned',
    });
    expect(decidePurchaseAction(free, 'trial', { trialEligible: false })).toMatchObject({
      action: 'block',
      reason: 'trial_ineligible',
    });
    expect(decidePurchaseAction(free, 'trial', { trialEligible: true })).toEqual({ action: 'allow' });
    expect(decidePurchaseAction(trial, 'permanent', { autoRenewOffConfirmed: false })).toMatchObject({
      action: 'warn_cancel_subscription',
    });
    expect(decidePurchaseAction(trial, 'permanent', { autoRenewOffConfirmed: true })).toEqual({
      action: 'allow',
    });

    const monthly = resolveEntitlement([{ id: 'm', kind: 'monthly', expiresAt: NOW + 10 * DAY_MS }], NOW);
    expect(decidePurchaseAction(monthly, 'monthly')).toMatchObject({ action: 'block', reason: 'already_owned' });
    // 试用已属月度订阅周期内，拦截重复订阅月度
    expect(decidePurchaseAction(trial, 'monthly')).toMatchObject({ action: 'block', reason: 'already_owned' });
    expect(decidePurchaseAction(free, 'monthly')).toEqual({ action: 'allow' });
    expect(decidePurchaseAction(free, 'permanent')).toEqual({ action: 'allow' });
    expect(decideCreateTeam(free, 0, 10, 2)).toMatchObject({ allowed: false, reason: 'joined_team_limit' });
    const pro = resolveEntitlement([{ id: 'p', kind: 'permanent', expiresAt: null }], NOW);
    expect(decideCreateTeam(pro, 5, 5, 2)).toMatchObject({
      allowed: false,
      reason: 'owned_team_limit',
      promptUpgrade: false,
    });
  });
});

describe('dazi/entitlement 停用 Pro 后的降级过渡规则（A14）', () => {
  const free = resolveEntitlement([], NOW);
  const ownedTeams: OwnedTeamSnapshot[] = [
    {
      id: 't-keep-weekly',
      rule: { mode: 'private' },
      phase: 'active',
      capacity: 3,
      memberCount: 3,
      selectedToKeep: true,
    },
    {
      id: 't-over-weekly',
      rule: { mode: 'common', theme: '运动', target: 3 },
      phase: 'active',
      capacity: 6,
      memberCount: 5,
    },
    {
      id: 't-active-challenge',
      rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36_000 },
      phase: 'active',
      capacity: 5,
      memberCount: 5,
    },
    {
      id: 't-forming-over',
      rule: { mode: 'private' },
      phase: 'forming',
      capacity: 5,
      memberCount: 4,
    },
  ];

  it('降级后 14 天内：挑战保留至结算、未开局调名单、超额周约定进 14 天过渡期，不踢人不失宠', () => {
    const decisions = decideDowngradeTransitions(ownedTeams, free, NOW, NOW + 7 * DAY_MS);
    const byId = Object.fromEntries(decisions.map((d) => [d.teamId, d]));

    expect(byId['t-keep-weekly'].status).toBe('normal');
    expect(byId['t-over-weekly'].status).toBe('grace_period');
    expect(byId['t-over-weekly'].canAddMembers).toBe(false);
    expect(byId['t-active-challenge'].status).toBe('keep_until_settle');
    expect(byId['t-forming-over'].status).toBe('adjust_roster');

    for (const d of decisions) {
      expect(d.autoKickMembers).toBe(false);
      expect(d.keepPetAndKeepsake).toBe(true);
      expect(d.privacyAndDeleteAvailable).toBe(true);
    }
  });

  it('超过 14 天过渡期后：仅超额周约定转只读，挑战仍保留至结算，不自动踢人', () => {
    const decisions = decideDowngradeTransitions(ownedTeams, free, NOW, NOW + 14 * DAY_MS);
    const byId = Object.fromEntries(decisions.map((d) => [d.teamId, d]));

    expect(byId['t-keep-weekly'].status).toBe('normal');
    expect(byId['t-over-weekly'].status).toBe('read_only');
    expect(byId['t-active-challenge'].status).toBe('keep_until_settle');
    expect(byId['t-over-weekly'].autoKickMembers).toBe(false);
    expect(byId['t-over-weekly'].keepPetAndKeepsake).toBe(true);
  });

  test.each<[string, OwnedTeamSnapshot[], number, Record<string, { status: string; canAddMembers: boolean }>]>([
    [
      '已开始限时挑战排第一，不与唯一长期周队争保留名额；且已开局周队未满 3 人也不可加人',
      [
        {
          id: 'c-first',
          rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36_000 },
          phase: 'active',
          capacity: 5,
          memberCount: 5,
        },
        {
          id: 'w-only',
          rule: { mode: 'private' },
          phase: 'active',
          capacity: 3,
          memberCount: 2,
        },
      ],
      NOW + 20 * DAY_MS,
      {
        'c-first': { status: 'keep_until_settle', canAddMembers: false },
        'w-only': { status: 'normal', canAddMembers: false },
      },
    ],
    [
      'forming 队受实际队容量限制：capacity=2 且已 2 人时 canAddMembers=false',
      [
        { id: 't-ended', rule: { mode: 'private' }, phase: 'ended', capacity: 8, memberCount: 8 },
        { id: 't-forming-full', rule: { mode: 'private' }, phase: 'forming', capacity: 2, memberCount: 2 },
      ],
      NOW + DAY_MS,
      {
        't-ended': { status: 'normal', canAddMembers: false },
        't-forming-full': { status: 'normal', canAddMembers: false },
      },
    ],
    [
      'forming 队未达实际队容量且在免费上限内：capacity=3、memberCount=2 允许加人',
      [{ id: 't-forming-open', rule: { mode: 'private' }, phase: 'forming', capacity: 3, memberCount: 2 }],
      NOW + DAY_MS,
      {
        't-forming-open': { status: 'normal', canAddMembers: true },
      },
    ],
  ])('降级过渡回归：%s', (_label, teams, checkNow, expectedById) => {
    const decisions = decideDowngradeTransitions(teams, free, NOW, checkNow);
    for (const [id, expected] of Object.entries(expectedById)) {
      const actual = decisions.find((d) => d.teamId === id);
      expect(actual).toMatchObject(expected);
      expect(actual?.autoKickMembers).toBe(false);
      expect(actual?.keepPetAndKeepsake).toBe(true);
      expect(actual?.privacyAndDeleteAvailable).toBe(true);
    }
  });
});
