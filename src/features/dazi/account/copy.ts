/**
 * 搭子账号与找回小窝的文案、输入校验与隐私安全格式化函数（由 dazi 语言包动态驱动）。
 */
import type { ProjectKind } from '@/domain/dazi/nest';
import type {
  DeviceSummary,
  FriendVisibleParticipant,
  RecoveryDeviceRole,
  RecoveryGrantSummary,
  RecoveryNest,
  RecoveryNestRow,
  RecoveryPlatform,
  RecoverySyncState,
} from '@/domain/dazi/recoveryContract';
import { memberAliasOf } from '@/features/dazi/nest/copy';
import { translate } from '@/i18n/core';

import type { AccountAuthPurpose } from './types';

export const EMAIL_MAX_LENGTH = 160;
export const CODE_MAX_LENGTH = 12;

const t = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'dazi', ...opts });

function makeAuthModeCopy(mode: AccountAuthPurpose) {
  return {
    get tab() {
      return t(`account.copy.authMode.${mode}.tab`);
    },
    get hint() {
      return t(`account.copy.authMode.${mode}.hint`);
    },
    get submit() {
      return t(`account.copy.authMode.${mode}.submit`);
    },
  };
}

export const accountCopy = {
  get title() {
    return t('account.copy.title');
  },
  get devicesTitle() {
    return t('account.copy.devicesTitle');
  },
  get nestDetailFallbackTitle() {
    return t('account.copy.nestDetailFallbackTitle');
  },
  get readOnlyShortNote() {
    return t('account.copy.readOnlyShortNote');
  },
  get separationNote() {
    return t('account.copy.separationNote');
  },
  get unconfiguredTitle() {
    return t('account.copy.unconfiguredTitle');
  },
  get unconfiguredBody() {
    return t('account.copy.unconfiguredBody');
  },
  get restoringLabel() {
    return t('account.copy.restoringLabel');
  },
  get offlineRetryHint() {
    return t('account.copy.offlineRetryHint');
  },
  get localTestMailNote() {
    return t('account.copy.localTestMailNote');
  },
  get welcomeHelperTitle() {
    return t('account.copy.welcomeHelperTitle');
  },
  get welcomeHelperBody() {
    return t('account.copy.welcomeHelperBody');
  },
  get emptyNestsTitle() {
    return t('account.copy.emptyNestsTitle');
  },
  get emptyNestsBody() {
    return t('account.copy.emptyNestsBody');
  },
  get overviewMissingTitle() {
    return t('account.copy.overviewMissingTitle');
  },
  get overviewMissingBody() {
    return t('account.copy.overviewMissingBody');
  },
  authModeCopy: {
    auth: makeAuthModeCopy('auth'),
    login: makeAuthModeCopy('login'),
    register: makeAuthModeCopy('register'),
    recover: makeAuthModeCopy('recover'),
  } satisfies Record<AccountAuthPurpose, { readonly tab: string; readonly hint: string; readonly submit: string }>,
  get recoverConfirmTitle() {
    return t('account.copy.recoverConfirmTitle');
  },
  get recoverConfirmMessage() {
    return t('account.copy.recoverConfirmMessage');
  },
  get logoutConfirmTitle() {
    return t('account.copy.logoutConfirmTitle');
  },
  get logoutConfirmMessage() {
    return t('account.copy.logoutConfirmMessage');
  },
  get lostDeviceLimitNote() {
    return t('account.copy.lostDeviceLimitNote');
  },
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^[0-9A-Za-z]{4,12}$/;

export function validateEmail(raw: string): { valid: true; email: string } | { valid: false; error: string } {
  const email = raw.trim();
  if (!email) return { valid: false, error: t('account.copy.validate.emailEmpty') };
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    return { valid: false, error: t('account.copy.validate.emailInvalid') };
  }
  return { valid: true, email };
}

export function validateVerificationCode(raw: string): { valid: true; code: string } | { valid: false; error: string } {
  const code = raw.trim();
  if (!code) return { valid: false, error: t('account.copy.validate.codeEmpty') };
  if (!CODE_PATTERN.test(code)) {
    return { valid: false, error: t('account.copy.validate.codeInvalid') };
  }
  return { valid: true, code };
}

export function formatEpochDateTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return t('account.copy.unknownTime');
  const shifted = new Date(ms + 8 * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function formatDevicePlatform(platform?: RecoveryPlatform): string {
  if (platform === 'ios') return t('account.copy.platform.ios');
  if (platform === 'android') return t('account.copy.platform.android');
  return t('account.copy.platform.mobile');
}

export function formatDeviceRole(device: DeviceSummary, currentDeviceId?: string): string {
  const isCurrent = Boolean(currentDeviceId && device.deviceId === currentDeviceId);
  if (device.revokedAt || device.role === 'revoked') return t('account.copy.deviceRole.revoked');
  if (device.role === 'sync_owner') {
    return isCurrent ? t('account.copy.deviceRole.currentSync') : t('account.copy.deviceRole.otherSync');
  }
  return isCurrent ? t('account.copy.deviceRole.currentReadOnly') : t('account.copy.deviceRole.otherReadOnly');
}

export function formatOverviewDeviceRole(role: RecoveryDeviceRole): string {
  return t(`account.copy.overviewRole.${role}`);
}

export function formatSyncStateLabel(syncState?: RecoverySyncState): string {
  switch (syncState) {
    case 'active':
    case 'paused':
    case 'pending_verify':
    case 'revoked':
      return t(`account.copy.syncState.${syncState}`);
    default:
      return t('account.copy.syncState.default');
  }
}

export interface RecoveryParticipantDisplay {
  memberId: string;
  alias: string;
  isMe: boolean;
  isPaused: boolean;
  isHiddenPrivate: boolean;
  visibilityLabel: string;
  progressText: string;
  percent: number;
  isDetail: boolean;
  syncStateLabel?: string;
}

export interface RecoveryRowDisplay {
  rowId: string;
  title: string;
  kind?: ProjectKind;
  allPrivate: boolean;
  allPaused: boolean;
  participants: RecoveryParticipantDisplay[];
}

function isPausedParticipant(
  p: FriendVisibleParticipant,
): p is Extract<FriendVisibleParticipant, { syncState: 'paused' }> {
  return p.syncState === 'paused';
}

/**
 * 严格遵循隐私范围格式化小窝行：
 * - paused 行仅显示「暂未更新」，隐藏名称、类型与旧进度；
 * - private 行仅显示比例，不显示名称、类型或数值明细；
 * - percent 行显示确认名称与比例，不显示明细；
 * - detail 行显示确认名称与数值明细。
 */
export function formatRecoveryRowDisplay(
  row: RecoveryNestRow,
  nest: Pick<RecoveryNest, 'id' | 'me' | 'members'>,
  grants: readonly RecoveryGrantSummary[] = [],
): RecoveryRowDisplay {
  const activePublic = row.participants.find(
    (p): p is Extract<FriendVisibleParticipant, { visibility: 'percent' | 'detail'; syncState?: 'active' }> =>
      !isPausedParticipant(p) && p.visibility !== 'private',
  );

  const allPaused = row.participants.length > 0 && row.participants.every((p) => isPausedParticipant(p));
  const allPrivate = !activePublic;
  const title = activePublic
    ? activePublic.name
    : allPaused
      ? t('account.copy.rowDisplay.paused')
      : t('account.copy.rowDisplay.privateTitle');

  const myGrant = grants.find((g) => g.nestId === nest.id && g.rowId === row.id);
  const sorted = [...row.participants].sort((a, b) => Number(b.memberId === nest.me) - Number(a.memberId === nest.me));

  const participants: RecoveryParticipantDisplay[] = sorted.map((p) => {
    const isMe = p.memberId === nest.me;
    const alias = isMe ? t('common.me') : memberAliasOf(nest, p.memberId);

    if (isPausedParticipant(p)) {
      const pausedText = t('account.copy.rowDisplay.paused');
      return {
        memberId: p.memberId,
        alias,
        isMe,
        isPaused: true,
        isHiddenPrivate: true,
        visibilityLabel: pausedText,
        progressText: pausedText,
        percent: 0,
        isDetail: false,
        syncStateLabel: isMe && myGrant ? formatSyncStateLabel(myGrant.syncState) : pausedText,
      };
    }

    if (!p.progress)
      return {
        memberId: p.memberId,
        alias,
        isMe,
        isPaused: false,
        isHiddenPrivate: p.visibility === 'private' && !isMe,
        visibilityLabel:
          p.visibility === 'detail'
            ? t('account.copy.rowDisplay.visDetail')
            : p.visibility === 'private'
              ? t('account.copy.rowDisplay.visPrivate')
              : t('account.copy.rowDisplay.visPercent'),
        progressText: t('account.copy.rowDisplay.waitingRecord'),
        percent: 0,
        isDetail: false,
      };
    const pct = Math.max(0, Math.min(100, Math.round(p.progress?.percent ?? 0)));
    if (p.visibility === 'detail' && p.progress?.detail) {
      const { value, target, unit } = p.progress.detail;
      return {
        memberId: p.memberId,
        alias,
        isMe,
        isPaused: false,
        isHiddenPrivate: false,
        visibilityLabel: t('account.copy.rowDisplay.visDetail'),
        progressText: `${value} / ${target} ${unit}`,
        percent: pct,
        isDetail: true,
        syncStateLabel: isMe && myGrant ? formatSyncStateLabel(myGrant.syncState) : undefined,
      };
    }

    if (p.visibility === 'percent') {
      return {
        memberId: p.memberId,
        alias,
        isMe,
        isPaused: false,
        isHiddenPrivate: false,
        visibilityLabel: t('account.copy.rowDisplay.visPercent'),
        progressText: `${pct}%`,
        percent: pct,
        isDetail: false,
        syncStateLabel: isMe && myGrant ? formatSyncStateLabel(myGrant.syncState) : undefined,
      };
    }

    return {
      memberId: p.memberId,
      alias,
      isMe,
      isPaused: false,
      isHiddenPrivate: !isMe,
      visibilityLabel: t('account.copy.rowDisplay.visPrivate'),
      progressText: `${pct}%`,
      percent: pct,
      isDetail: false,
      syncStateLabel: isMe && myGrant ? formatSyncStateLabel(myGrant.syncState) : undefined,
    };
  });

  return {
    rowId: row.id,
    title,
    kind: activePublic?.kind,
    allPrivate,
    allPaused,
    participants,
  };
}
