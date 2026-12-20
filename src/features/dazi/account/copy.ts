/**
 * 搭子账号与找回小窝的文案、输入校验与隐私安全格式化函数。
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

import type { AccountAuthPurpose } from './types';

export const EMAIL_MAX_LENGTH = 160;
export const CODE_MAX_LENGTH = 12;

export const accountCopy = {
  title: '搭子账号',
  devicesTitle: '登录设备',
  nestDetailFallbackTitle: '小窝详情',
  readOnlyShortNote: '登录即可进入小窝，并自动在当前手机继续同步。',
  separationNote: '个人项目、历史记录、心情与备注仅保存在本机。',
  unconfiguredTitle: '暂未开启搭子账号',
  unconfiguredBody: '当前未连接搭子服务，本机记录可正常使用。',
  restoringLabel: '正在检查账号状态…',
  offlineRetryHint: '请检查网络后重试，本机打卡不受影响。',
  localTestMailNote: '未注册邮箱将自动注册。',
  welcomeHelperTitle: '登录搭子账号或导入个人备份',
  welcomeHelperBody: '登录后可查看你的搭子小窝；个人历史打卡可通过 .bloom 备份导入。',
  emptyNestsTitle: '还没有加入小窝',
  emptyNestsBody: '去搭子页创建小窝，或用邀请码加入朋友的小窝。',
  overviewMissingTitle: '暂未获取到小窝列表',
  overviewMissingBody: '已登录账号，请点击重试加载小窝。',
  authModeCopy: {
    auth: {
      tab: '登录 / 注册',
      hint: '输入邮箱获取验证码，未注册邮箱将自动注册。',
      submit: '继续',
    },
    login: {
      tab: '登录',
      hint: '输入邮箱获取验证码登录。',
      submit: '继续',
    },
    register: {
      tab: '注册',
      hint: '注册一个新的搭子账号。',
      submit: '继续',
    },
    recover: {
      tab: '找回账号',
      hint: '找回后其他设备将全部退出，旧手机里的个人记录不受影响。',
      submit: '验证找回并退出其他设备',
    },
  } satisfies Record<AccountAuthPurpose, { tab: string; hint: string; submit: string }>,
  recoverConfirmTitle: '确认找回并退出其他设备？',
  recoverConfirmMessage:
    '验证成功后，该账号在所有其他设备上的登录都会立即退出；同步会暂停，旧手机中的本地记录仍会保留。',
  logoutConfirmTitle: '退出当前搭子账号？',
  logoutConfirmMessage: '退出后这台手机将停止同步，你的本地项目和打卡记录会完整保留。',
  lostDeviceLimitNote: '提示：撤销同步设备会暂停分享，无法远程清空对方手机里的本地记录。',
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^[0-9A-Za-z]{4,12}$/;

export function validateEmail(raw: string): { valid: true; email: string } | { valid: false; error: string } {
  const email = raw.trim();
  if (!email) return { valid: false, error: '请输入邮箱地址' };
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    return { valid: false, error: '请输入正确的邮箱格式' };
  }
  return { valid: true, email };
}

export function validateVerificationCode(raw: string): { valid: true; code: string } | { valid: false; error: string } {
  const code = raw.trim();
  if (!code) return { valid: false, error: '请输入验证码' };
  if (!CODE_PATTERN.test(code)) {
    return { valid: false, error: '验证码格式不正确，请核对后重试' };
  }
  return { valid: true, code };
}

export function formatEpochDateTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '时间未知';
  const shifted = new Date(ms + 8 * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function formatDevicePlatform(platform?: RecoveryPlatform): string {
  if (platform === 'ios') return 'iOS';
  if (platform === 'android') return 'Android';
  return '移动设备';
}

export function formatDeviceRole(device: DeviceSummary, currentDeviceId?: string): string {
  const isCurrent = Boolean(currentDeviceId && device.deviceId === currentDeviceId);
  if (device.revokedAt || device.role === 'revoked') return '已退出';
  if (device.role === 'sync_owner') return isCurrent ? '当前设备 · 正在同步' : '当前同步设备';
  return isCurrent ? '当前设备 · 仅查看' : '仅查看';
}

export function formatOverviewDeviceRole(role: RecoveryDeviceRole): string {
  switch (role) {
    case 'sync_owner':
      return '当前同步设备';
    case 'read_only':
      return '仅查看（暂不自动同步）';
    case 'unassigned':
      return '仅查看（暂未指定同步设备）';
    case 'revoked':
      return '当前设备已退出登录';
  }
}

export function formatSyncStateLabel(syncState?: RecoverySyncState): string {
  switch (syncState) {
    case 'active':
      return '同步中';
    case 'paused':
      return '暂未更新';
    case 'pending_verify':
      return '待确认';
    case 'revoked':
      return '已停止';
    default:
      return '仅查看';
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
  const title = activePublic ? activePublic.name : allPaused ? '暂未更新' : '私人项目';

  const myGrant = grants.find((g) => g.nestId === nest.id && g.rowId === row.id);
  const sorted = [...row.participants].sort((a, b) => Number(b.memberId === nest.me) - Number(a.memberId === nest.me));

  const participants: RecoveryParticipantDisplay[] = sorted.map((p) => {
    const isMe = p.memberId === nest.me;
    const alias = isMe ? '我' : memberAliasOf(nest, p.memberId);

    if (isPausedParticipant(p)) {
      return {
        memberId: p.memberId,
        alias,
        isMe,
        isPaused: true,
        isHiddenPrivate: true,
        visibilityLabel: '暂未更新',
        progressText: '暂未更新',
        percent: 0,
        isDetail: false,
        syncStateLabel: isMe && myGrant ? formatSyncStateLabel(myGrant.syncState) : '暂未更新',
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
          p.visibility === 'detail' ? '公开数值' : p.visibility === 'private' ? '仅比例（私密）' : '仅公开比例',
        progressText: '等待新记录',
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
        visibilityLabel: '公开数值',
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
        visibilityLabel: '仅公开比例',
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
      visibilityLabel: '仅比例（私密）',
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
