import { translate } from '../../i18n/core';
import type { Rule, Team } from './contract';

const t = (key: string, opts?: Record<string, unknown>) =>
  translate(`domain.entitlement.${key}`, { ns: 'dazi', ...opts });

export type EntitlementTier = 'free' | 'pro';
export type GrantKind = 'permanent' | 'monthly' | 'trial';

export type EntitlementLimits = {
  maxOwnedTeams: number;
  maxCapacity: number;
  maxJoinedTeams: number;
  keepsakeWeeks: number;
};

export const FREE_LIMITS: EntitlementLimits = {
  maxOwnedTeams: 1,
  maxCapacity: 3,
  maxJoinedTeams: 10,
  keepsakeWeeks: 1,
};

export const PRO_LIMITS: EntitlementLimits = {
  maxOwnedTeams: 5,
  maxCapacity: 8,
  maxJoinedTeams: 10,
  keepsakeWeeks: 12,
};

export const DOWNGRADE_TRANSITION_DAYS = 14;
const DAY_MS = 86_400_000;

export type EntitlementGrant = {
  id: string;
  kind: GrantKind;
  /** 永久买断为 null；月度/试用为毫秒级到期时间（左闭右开 now < expiresAt）。 */
  expiresAt: number | null;
  /** 已取消自动续订不等于立即失效，仅影响后续是否续期。 */
  autoRenew?: boolean;
  /** 是否已被退款/撤销。 */
  revoked?: boolean;
  /** 可选商店回调版本号，用于合并同一 id 的乱序事件。 */
  eventVersion?: number;
};

export type ResolvedEntitlement = {
  tier: EntitlementTier;
  hasPermanent: boolean;
  hasActiveSubscription: boolean;
  hasActiveTrial: boolean;
  limits: EntitlementLimits;
};

/**
 * 合并多笔商店授权记录（含乱序回调去重）并取有效权益并集：
 * - 相同 id 保留 eventVersion 最大的一条，防取消/退款/续订回调乱序误伤；
 * - 取消续订（autoRenew: false）不立即失效，以真实 expiresAt 与 revoked 为准；
 * - 订阅与永久并存取并集，退订/退款其中一项不误伤另一项有效权益。
 */
export function resolveEntitlement(grants: readonly EntitlementGrant[], now: number): ResolvedEntitlement {
  const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : Number.POSITIVE_INFINITY;
  const latestById = new Map<string, EntitlementGrant>();

  for (const grant of grants) {
    if (!grant || typeof grant.id !== 'string' || grant.id.trim().length === 0) {
      continue;
    }
    const existing = latestById.get(grant.id);
    if (!existing) {
      latestById.set(grant.id, grant);
      continue;
    }
    const existingVer =
      typeof existing.eventVersion === 'number' && Number.isFinite(existing.eventVersion) ? existing.eventVersion : 0;
    const nextVer =
      typeof grant.eventVersion === 'number' && Number.isFinite(grant.eventVersion) ? grant.eventVersion : 0;
    if (nextVer >= existingVer) {
      latestById.set(grant.id, grant);
    }
  }

  let hasPermanent = false;
  let hasActiveSubscription = false;
  let hasActiveTrial = false;

  for (const grant of latestById.values()) {
    if (grant.revoked) {
      continue;
    }
    if (grant.kind === 'permanent') {
      hasPermanent = true;
      continue;
    }
    if (typeof grant.expiresAt === 'number' && Number.isFinite(grant.expiresAt) && safeNow < grant.expiresAt) {
      if (grant.kind === 'monthly') {
        hasActiveSubscription = true;
      } else if (grant.kind === 'trial') {
        hasActiveTrial = true;
      }
    }
  }

  const isPro = hasPermanent || hasActiveSubscription || hasActiveTrial;
  return {
    tier: isPro ? 'pro' : 'free',
    hasPermanent,
    hasActiveSubscription,
    hasActiveTrial,
    limits: isPro ? PRO_LIMITS : FREE_LIMITS,
  };
}

export type CreateTeamDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'owned_team_limit' | 'capacity_limit' | 'joined_team_limit' | 'invalid_capacity';
      /** 仅在创建人主动触发会员上限时提示升级，且提供继续免费选项。 */
      promptUpgrade: boolean;
      message: string;
    };

/** 校验发起人是否可创建新队（草稿不占额度；等待中与进行中未归档小队占创建额度）。 */
export function decideCreateTeam(
  entitlement: ResolvedEntitlement,
  ownedActiveTeams: number,
  joinedActiveTeams: number,
  requestedCapacity: number,
): CreateTeamDecision {
  if (!Number.isInteger(requestedCapacity) || requestedCapacity < 2 || requestedCapacity > PRO_LIMITS.maxCapacity) {
    return {
      allowed: false,
      reason: 'invalid_capacity',
      promptUpgrade: false,
      message: t('invalidCapacity', { max: PRO_LIMITS.maxCapacity }),
    };
  }
  if (joinedActiveTeams >= entitlement.limits.maxJoinedTeams) {
    return {
      allowed: false,
      reason: 'joined_team_limit',
      promptUpgrade: false,
      message: t('joinedTeamLimit', { max: entitlement.limits.maxJoinedTeams }),
    };
  }
  if (ownedActiveTeams >= entitlement.limits.maxOwnedTeams) {
    const canUpgrade = entitlement.tier === 'free';
    return {
      allowed: false,
      reason: 'owned_team_limit',
      promptUpgrade: canUpgrade,
      message: canUpgrade
        ? t('ownedTeamLimitFree', { freeMax: FREE_LIMITS.maxOwnedTeams, proMax: PRO_LIMITS.maxOwnedTeams })
        : t('ownedTeamLimitPro', { max: entitlement.limits.maxOwnedTeams }),
    };
  }
  if (requestedCapacity > entitlement.limits.maxCapacity) {
    const canUpgrade = entitlement.tier === 'free';
    return {
      allowed: false,
      reason: 'capacity_limit',
      promptUpgrade: canUpgrade,
      message: canUpgrade
        ? t('capacityLimitFree', { freeMax: FREE_LIMITS.maxCapacity, proMax: PRO_LIMITS.maxCapacity })
        : t('capacityLimitPro', { max: entitlement.limits.maxCapacity }),
    };
  }
  return { allowed: true };
}

export type JoinTeamDecision =
  | { allowed: true; requiresPayment: false }
  | { allowed: false; requiresPayment: false; reason: 'team_full' | 'joined_team_limit'; message: string };

/**
 * 校验受邀人加入已有席位：
 * - 受邀人永远不需要为加入已有名额付费（requiresPayment 恒为 false）；
 * - 仅校验反滥用参与上限（10 队）与目标小队剩余名额；满员不推销会员。
 */
export function decideJoinTeam(
  joinedActiveTeams: number,
  teamCapacity: number,
  currentMemberCount: number,
): JoinTeamDecision {
  if (joinedActiveTeams >= FREE_LIMITS.maxJoinedTeams) {
    return {
      allowed: false,
      requiresPayment: false,
      reason: 'joined_team_limit',
      message: t('joinedTeamLimit', { max: FREE_LIMITS.maxJoinedTeams }),
    };
  }
  if (!Number.isInteger(teamCapacity) || !Number.isInteger(currentMemberCount) || currentMemberCount >= teamCapacity) {
    return {
      allowed: false,
      requiresPayment: false,
      reason: 'team_full',
      message: t('inviteUnavailable'),
    };
  }
  return { allowed: true, requiresPayment: false };
}

export type PurchaseActionDecision =
  | { action: 'allow'; message?: string }
  | { action: 'warn_cancel_subscription'; message: string }
  | { action: 'block'; reason: 'already_owned' | 'pending_transaction' | 'trial_ineligible'; message: string };

export type PurchaseContext = {
  storePending?: boolean;
  trialEligible?: boolean;
  autoRenewOffConfirmed?: boolean;
};

/** 购买冲突与防误扣纯决策（覆盖重复点购买、交易待定、试用中买断、无资格不显式/隐式试用）。 */
export function decidePurchaseAction(
  entitlement: ResolvedEntitlement,
  product: GrantKind,
  context: PurchaseContext = {},
): PurchaseActionDecision {
  if (context.storePending) {
    return {
      action: 'block',
      reason: 'pending_transaction',
      message: t('pendingTransaction'),
    };
  }
  if (entitlement.hasPermanent) {
    return {
      action: 'block',
      reason: 'already_owned',
      message: t('alreadyPermanent'),
    };
  }
  if (product === 'trial') {
    if (entitlement.hasActiveSubscription || entitlement.hasActiveTrial || !context.trialEligible) {
      return {
        action: 'block',
        reason: 'trial_ineligible',
        message: t('trialIneligible'),
      };
    }
    return { action: 'allow' };
  }
  if (product === 'monthly') {
    if (entitlement.hasActiveSubscription || entitlement.hasActiveTrial) {
      return {
        action: 'block',
        reason: 'already_owned',
        message: t('alreadySubscribed'),
      };
    }
    return { action: 'allow' };
  }
  // product === 'permanent'
  if (entitlement.hasActiveSubscription || entitlement.hasActiveTrial) {
    if (!context.autoRenewOffConfirmed) {
      return {
        action: 'warn_cancel_subscription',
        message: t('warnCancelSubscription'),
      };
    }
  }
  return { action: 'allow' };
}

export type OwnedTeamSnapshot = {
  id: string;
  rule: Rule;
  phase: Team['phase'];
  capacity: number;
  memberCount: number;
  /** 优先保留顺序（如创建时间早或用户主动勾选保留）。 */
  selectedToKeep?: boolean;
};

export type TeamDowngradeStatus = 'normal' | 'keep_until_settle' | 'adjust_roster' | 'grace_period' | 'read_only';

export type TeamDowngradeDecision = {
  teamId: string;
  status: TeamDowngradeStatus;
  canAddMembers: boolean;
  /** 永远不自动踢人、不缩水宠物、不阻止隐私与删除操作。 */
  autoKickMembers: false;
  keepPetAndKeepsake: true;
  privacyAndDeleteAvailable: true;
  transitionEndsAt: number | null;
};

/**
 * 权益降级（停用 Pro / 过期 / 退款）后的小队过渡策略（对应文档 03 与 A14）：
 * - 已开始的限时挑战（active/settling）：保留本轮名单至结算，不把队友付费设为完成条件；
 * - 未开局（forming）且超容量：返回调整名单，不向受邀者收费；
 * - 长期周约定超队数或超人数：14 天过渡期（禁新增超额成员），超时未选保留方案仅超额队转只读；
 * - 绝不自动踢人、宠物不缩水、保留纪念、隐私与删除始终免费可用。
 */
export function decideDowngradeTransitions(
  ownedTeams: readonly OwnedTeamSnapshot[],
  entitlement: ResolvedEntitlement,
  downgradedAt: number,
  now: number,
): TeamDowngradeDecision[] {
  const transitionEndsAt = downgradedAt + DOWNGRADE_TRANSITION_DAYS * DAY_MS;
  const inGrace = now < transitionEndsAt;

  // 先排除已结束的队与已开始的限时挑战（挑战独立保留至结算，不和长期周队/筹备队争保留名额）
  const nonEndedCount = ownedTeams.filter((t) => t.phase !== 'ended').length;
  const quotaCandidates = ownedTeams.filter(
    (t) => t.phase !== 'ended' && !(t.rule.mode === 'challenge' && (t.phase === 'active' || t.phase === 'settling')),
  );
  // 决定哪些队在 maxOwnedTeams 免费保留名额内：优先用户选中的，其次顺序靠前的
  const sortedForQuota = [...quotaCandidates].sort((a, b) => {
    const aSel = a.selectedToKeep ? 0 : 1;
    const bSel = b.selectedToKeep ? 0 : 1;
    return aSel - bSel;
  });
  const keptTeamIds = new Set(sortedForQuota.slice(0, entitlement.limits.maxOwnedTeams).map((t) => t.id));

  return ownedTeams.map((team): TeamDowngradeDecision => {
    if (team.phase === 'ended') {
      return {
        teamId: team.id,
        status: 'normal',
        canAddMembers: false,
        autoKickMembers: false,
        keepPetAndKeepsake: true,
        privacyAndDeleteAvailable: true,
        transitionEndsAt: null,
      };
    }

    const overCapacity =
      team.capacity > entitlement.limits.maxCapacity || team.memberCount > entitlement.limits.maxCapacity;

    if (team.phase === 'forming') {
      const overOwnedQuota = !keptTeamIds.has(team.id);
      if (overCapacity || overOwnedQuota) {
        return {
          teamId: team.id,
          status: 'adjust_roster',
          canAddMembers: false,
          autoKickMembers: false,
          keepPetAndKeepsake: true,
          privacyAndDeleteAvailable: true,
          transitionEndsAt: null,
        };
      }
      return {
        teamId: team.id,
        status: 'normal',
        canAddMembers: team.memberCount < Math.min(team.capacity, entitlement.limits.maxCapacity),
        autoKickMembers: false,
        keepPetAndKeepsake: true,
        privacyAndDeleteAvailable: true,
        transitionEndsAt: null,
      };
    }

    // 已开始的限时挑战（active 或 settling）保留本轮名单至结算，进行中不可加人
    if (team.rule.mode === 'challenge') {
      const overTotalOwned = nonEndedCount > entitlement.limits.maxOwnedTeams;
      return {
        teamId: team.id,
        status: overCapacity || overTotalOwned ? 'keep_until_settle' : 'normal',
        canAddMembers: false,
        autoKickMembers: false,
        keepPetAndKeepsake: true,
        privacyAndDeleteAvailable: true,
        transitionEndsAt: null,
      };
    }

    // 长期周约定（private / common），进行中一律不可加人
    const overOwnedQuota = !keptTeamIds.has(team.id);
    if (overCapacity || overOwnedQuota) {
      return {
        teamId: team.id,
        status: inGrace ? 'grace_period' : 'read_only',
        canAddMembers: false,
        autoKickMembers: false,
        keepPetAndKeepsake: true,
        privacyAndDeleteAvailable: true,
        transitionEndsAt,
      };
    }

    return {
      teamId: team.id,
      status: 'normal',
      canAddMembers: false,
      autoKickMembers: false,
      keepPetAndKeepsake: true,
      privacyAndDeleteAvailable: true,
      transitionEndsAt: null,
    };
  });
}
