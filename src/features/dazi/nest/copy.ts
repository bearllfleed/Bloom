/**
 * 搭子小窝 V2 文案、校验常量与纯展示格式化辅助函数。
 */
import type { Nest, NestMessage, NestRow, Participant, Pet, ProjectKind, Reaction } from '@/domain/dazi/nest';
import { encouragements } from '@/domain/dazi/nest';
import { stageInfoOf } from '@/domain/dazi/growth';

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

export const RANDOM_PET_NAMES = ['饭团', '栗子', '糯米', '年糕', '豆包', '芝麻', '土豆', '团子'] as const;

export const petSpeciesMeta: Record<Pet, { species: string; defaultName: string; pettedLine: string }> = {
  cat: {
    species: '小猫',
    defaultName: '饭团',
    pettedLine: '把脑袋靠在你手心里',
  },
  dog: {
    species: '小狗',
    defaultName: '栗子',
    pettedLine: '开心地摇了摇尾巴',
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
    reaction: 'highFive',
    label: '击掌',
    sentText: '击掌',
    messageVerb: () => '和你击了个掌',
  },
  {
    reaction: 'flower',
    label: '送花',
    sentText: '送花',
    messageVerb: () => '送给你一朵小花',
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
  title: '搭子小窝',
  emptyHeroTitle: '一起住进小窝吧',
  emptyHeroBody: '有人陪你早睡，也有人和你各做各的。\n先给小窝取个名字，项目以后慢慢加。',
  unconfiguredTitle: '本机体验模式',
  unconfiguredBody: '当前未配置搭子测试服务，不会发起任何联网请求。你可以先在本地草拟小窝名称与宠物形象。',
  connectTitle: '连接搭子测试身份',
  connectPrivacy:
    '个人历史记录、备注、心情、照片和健康数据始终只留在本机。开启搭子后，仅同步你预览确认的当前进度汇总：公开名称与比例、或额外公开数值与目标；选择「仅完成比例」会隐藏名称与类型且不开放他人加入。窝内现有及后续新成员都可看到已分享内容。',
  connectCodeLabel: '测试身份码',
  connectCodePlaceholder: '输入测试身份码（非邀请码）',
  connectCodeHint: '测试身份码仅用于本地验证连接；你可以随时断开或删除搭子账号。',
  connectAction: '连接搭子身份',
  connecting: '连接中…',
  offlineBanner: '当前处于离线状态，个人打卡仍保存在本机，连网后会自动刷新小窝。',
  autoCareHint: '自动照料：不会挨饿、不会因缺席扣分；每天只要有人完成任意项目，小窝就留下 1 枚共同脚印。',
  inviteRuleHint:
    '一次一人有效，24 小时内有效。任意成员均可邀请；新成员加入后可看到窝内已分享的当前汇总，不会自动参加项目。',
  joinDisclosure:
    '加入后可看到小窝中已分享的当前汇总，未主动分享的项目与历史记录、备注、心情、健康数据均不会发送。后续新加入成员同样可见已分享内容。',
  reminderPrefHint: '关闭后仍可收到花朵、击掌与鼓励卡；22:00 至 08:00 为免打扰时段。',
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
    return `团队名称需为 1 至 ${TEAM_NAME_MAX} 个字`;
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

export function memberAliasOf(nest: Pick<Nest, 'members'>, memberId: string): string {
  return nest.members.find((m) => m.id === memberId)?.alias ?? '搭子';
}

export interface NestRowDisplayMeta {
  title: string;
  kind?: ProjectKind;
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
    title: firstPublic.name,
    kind: firstPublic.kind,
    joined,
    canJoin: !joined,
    allPrivate: false,
  };
}

export function formatParticipantProgress(participant: Participant): string {
  const pct = Math.max(0, Math.min(100, Math.round(participant.progress?.percent ?? 0)));
  if (participant.visibility === 'detail' && participant.progress?.detail) {
    const { value, target, unit } = participant.progress.detail;
    return `${value} / ${target} ${unit}`;
  }
  return `${pct}%`;
}

export function formatParticipantPreview(participant: Participant, fallbackRowTitle: string): string {
  const name = participant.visibility === 'private' ? '私人项目' : participant.name || fallbackRowTitle;
  return `${name} · ${formatParticipantProgress(participant)}`;
}

export function formatMessageBody(message: NestMessage, petName: string): string {
  if (message.reaction === 'encourage') {
    const idx = typeof message.phrase === 'number' ? message.phrase : 0;
    const text = encouragements[idx] ?? encouragements[0];
    return `送来鼓励「${text}」`;
  }
  const found = QUICK_REACTIONS.find((item) => item.reaction === message.reaction);
  return found ? found.messageVerb(petName) : '发来了一条互动';
}

export function formatBeijingExpiry(ms: number): string {
  const shifted = new Date(ms + 8 * 3_600_000);
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${m}-${d} ${hh}:${mm}（北京时间）`;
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
