/**
 * 搭子小窝文案、校验常量与纯展示格式化辅助函数。
 */
import type { Nest, NestMessage, NestRow, Participant, Pet, ProjectKind, Reaction } from '@/domain/dazi/nest';
import { encouragements } from '@/domain/dazi/nest';
import { normalizeNickname } from '@/domain/nickname';
import { stageInfoOf } from '@/domain/dazi/growth';

import { inviteShareUrl, normalizeInviteCode } from './inviteLinks';

export const NEST_REFRESH_INTERVAL_MS = 30_000;
export const TEAM_NAME_MAX = 12;
export const PET_NAME_MAX = 8;

export const RANDOM_TEAM_NAMES = [
  '两个小懒蛋',
  '晨跑小队',
  '快乐养成记',
  '早睡俱乐部',
  '一起慢慢变好',
  '小小行动派',
] as const;

export const RANDOM_PET_NAMES = ['饭团', '栗子', '奥利奥', '糯米', '年糕', '豆包', '芝麻', '土豆', '团子'] as const;

export const petSpeciesMeta: Record<Pet, { species: string; defaultName: string; pettedLine: string }> = {
  cat: {
    species: '小猫',
    defaultName: '饭团',
    pettedLine: '把脑袋靠在你手心里',
  },
  dog: {
    species: '边牧',
    defaultName: '栗子',
    pettedLine: '折耳轻轻一弹，开心地摇起了尾巴',
  },
};

export interface ReactionMeta {
  reaction: Exclude<Reaction, 'encourage'>;
  label: string;
  sentText: string;
  messageVerb: (petName: string) => string;
}

export const QUICK_REACTIONS: readonly ReactionMeta[] = [
  {
    reaction: 'flower',
    label: '送花',
    sentText: '送花',
    messageVerb: () => '送给你一朵小花',
  },
  {
    reaction: 'highFive',
    label: '击掌',
    sentText: '击掌',
    messageVerb: () => '和你击了个掌',
  },
  {
    reaction: 'remind',
    label: '轻轻提醒',
    sentText: '轻轻提醒',
    messageVerb: () => '轻轻提醒了你一下',
  },
  {
    reaction: 'petRemind',
    label: '宠物提醒',
    sentText: '宠物提醒',
    messageVerb: (petName) => `让${petName}来看看你`,
  },
];

export const nestCopy = {
  title: '搭子',
  emptyHeroTitle: '一起坚持吧',
  emptyHeroBody: '和朋友打卡，一起养只小宠物',
  unconfiguredTitle: '暂未开启搭子',
  unconfiguredBody: '当前未连接搭子服务，你的个人记录都安全保存在本机。',
  connectTitle: '连接搭子',
  connectPrivacy: '未分享的项目与个人记录仅保存在本机。',
  connectCodeLabel: '身份码',
  connectCodePlaceholder: '输入身份码',
  connectCodeHint: '可随时退出或删除搭子账号。',
  connectAction: '继续',
  connecting: '连接中…',
  offlineBanner: '当前离线，个人打卡已保存在本机，联网后自动刷新。',
  autoCareHint: '每天只要有人完成任意项目，小窝就会留下 1 枚共同脚印。即使暂停几天，也不会惩罚。',
  inviteRuleHint: '单人一次有效，24 小时过期。',
  joinDisclosure: '加入不会分享你的个人记录',
  reminderPrefHint: '关闭后仍可收到花朵、击掌与鼓励；22:00 至 08:00 为免打扰时段。',
} as const;

export function pickRandomChoice(options: readonly string[], current: string): string {
  const candidates = options.filter((item) => item !== current);
  if (candidates.length === 0) return options[0] ?? '';
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function validateNestProfile(name: string, petName: string): string | null {
  const trimmedName = name.trim();
  const trimmedPet = petName.trim();
  const nameLen = [...trimmedName].length;
  const petLen = [...trimmedPet].length;
  if (nameLen < 1 || nameLen > TEAM_NAME_MAX) {
    return `小窝名称需为 1 至 ${TEAM_NAME_MAX} 个字`;
  }
  if (petLen < 1 || petLen > PET_NAME_MAX) {
    return `宠物名字需为 1 至 ${PET_NAME_MAX} 个字`;
  }
  return null;
}

export function companionDaysOf(createdAt: number, nowMs: number): number {
  if (!Number.isFinite(createdAt) || !Number.isFinite(nowMs) || nowMs <= createdAt) return 1;
  return Math.max(1, Math.floor((nowMs - createdAt) / 86_400_000) + 1);
}

export function stageSummaryOf(footprints: number) {
  return stageInfoOf(footprints);
}

/** 成员显示名：自己显示「我」；他人优先昵称，无昵称按成员序号区分。 */
export function memberAliasOf(nest: Pick<Nest, 'members'>, memberId: string): string {
  const idx = nest.members.findIndex((m) => m.id === memberId);
  if (idx === -1) return '搭子';
  const member = nest.members[idx]!;
  const label = normalizeNickname(member.nickname) || normalizeNickname(member.alias);
  return label || (nest.members.length <= 2 ? '搭子' : `搭子 ${idx + 1}`);
}

export function formatInviteShareMessage(nest: Pick<Nest, 'name' | 'petName'>, token: string): string {
  const code = normalizeInviteCode(token);
  const publicUrl = inviteShareUrl(code);
  return [`来「日芽」和我一起养${nest.petName}吧 🐾`, `邀请码 ${code}`, ...(publicUrl ? [publicUrl] : [])].join('\n');
}

export function inviteShareContent(
  nest: Pick<Nest, 'name' | 'petName'>,
  token: string,
  platform: 'ios' | 'android' | 'web' | 'windows' | 'macos',
): { title: string; message: string; url?: string } {
  const code = normalizeInviteCode(token);
  const title = `${nest.name}邀请你加入日芽`;
  const publicUrl = inviteShareUrl(code);
  if (platform === 'ios') {
    return {
      title,
      message: `来「日芽」和我一起养${nest.petName}吧 🐾\n邀请码 ${code}`,
      ...(publicUrl ? { url: publicUrl } : {}),
    };
  }
  return { title, message: formatInviteShareMessage(nest, code) };
}

export interface NestRowDisplayMeta {
  title: string;
  kind?: ProjectKind;
  iconId?: string;
  joined: boolean;
  canJoin: boolean;
  allPrivate: boolean;
}

export function rowDisplayMeta(row: NestRow, me: string): NestRowDisplayMeta {
  const joined = row.participants.some((p) => p.memberId === me);
  const firstPublic = row.participants.find(
    (p): p is Extract<Participant, { visibility: 'percent' | 'detail' }> => p.visibility !== 'private',
  );
  if (!firstPublic) {
    return {
      title: '私人项目',
      joined,
      canJoin: false,
      allPrivate: true,
    };
  }
  return {
    title: row.template?.name || firstPublic.name,
    kind: firstPublic.kind,
    iconId: row.template?.iconId,
    joined,
    canJoin: !joined,
    allPrivate: false,
  };
}

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatParticipantProgress(participant: Participant, row?: Pick<NestRow, 'template'>): string {
  const pct = Math.max(0, Math.min(100, Math.round(participant.progress?.percent ?? 0)));
  if (participant.visibility === 'detail' && participant.progress?.detail) {
    const { value, target, unit } = participant.progress.detail;
    const rule = row?.template?.rule;
    const isWeekly = rule?.kind === 'weeklyDays' || rule?.kind === 'weeklyTimes';
    const isMonthly = rule?.kind === 'monthlyDays' || rule?.kind === 'monthlyTimes';
    const isOneTap = !isWeekly && !isMonthly && !rule?.measure && target === 1 && (unit === '次' || unit === '');
    if (isOneTap) {
      return pct >= 100 || value >= 1 ? '今日已完成' : '未开始';
    }
    const prefix = isWeekly ? '本周 ' : isMonthly ? '本月 ' : '';
    return `${prefix}${formatNum(value)} / ${formatNum(target)} ${unit}`;
  }
  return `${pct}%`;
}

export function formatParticipantPreview(
  participant: Participant,
  fallbackRowTitle: string,
  row?: Pick<NestRow, 'template'>,
): string {
  const name = participant.visibility === 'private' ? '私人项目' : participant.name || fallbackRowTitle;
  return `${name} · ${formatParticipantProgress(participant, row)}`;
}

export function formatMessageBody(message: NestMessage, petName: string): string {
  const custom = message.text?.trim();
  if (message.reaction === 'encourage') {
    if (custom) return `：「${custom}」`;
    const idx = typeof message.phrase === 'number' ? message.phrase : 0;
    const text = encouragements[idx] ?? encouragements[0];
    return `送来鼓励「${text}」`;
  }
  const found = QUICK_REACTIONS.find((item) => item.reaction === message.reaction);
  const verb = found ? found.messageVerb(petName) : '发来了一条互动';
  return custom ? `${verb}：「${custom}」` : verb;
}

export function formatBeijingExpiry(ms: number): string {
  const shifted = new Date(ms + 8 * 3_600_000);
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${m}-${d} ${hh}:${mm}`;
}

export function kindIconMeta(kind: ProjectKind | undefined): {
  iconId: string;
  accentLight: string;
  accentDark: string;
  tintLight: string;
  tintDark: string;
} {
  if (kind === 'seconds') {
    return {
      iconId: 'study/book',
      accentLight: '#3C8C79',
      accentDark: '#6FD1BA',
      tintLight: '#E7F4EE',
      tintDark: '#1F342E',
    };
  }
  if (kind === 'amount') {
    return {
      iconId: 'health/water-cup',
      accentLight: '#3687B9',
      accentDark: '#73BDF0',
      tintLight: '#E5F3FC',
      tintDark: '#1E2F3D',
    };
  }
  if (kind === 'count') {
    return {
      iconId: 'sport/sneaker',
      accentLight: '#CE7537',
      accentDark: '#F0A26B',
      tintLight: '#FFF0E7',
      tintDark: '#3A281E',
    };
  }
  return {
    iconId: 'collect/star',
    accentLight: '#558875',
    accentDark: '#7EC4AA',
    tintLight: '#EAF4EF',
    tintDark: '#20332C',
  };
}
