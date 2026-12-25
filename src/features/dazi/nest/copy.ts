/**
 * 搭子小窝文案、校验常量与纯展示格式化辅助函数（由 dazi 语言包动态驱动）。
 */
import type { Nest, NestMessage, NestRow, Participant, Pet, ProjectKind, Reaction } from '@/domain/dazi/nest';
import { encouragements } from '@/domain/dazi/nest';
import { normalizeNickname } from '@/domain/nickname';
import { stageInfoOf } from '@/domain/dazi/growth';
import { i18n, translate, translateArray } from '@/i18n/core';

import { inviteShareUrl, normalizeInviteCode } from './inviteLinks';

export const NEST_REFRESH_INTERVAL_MS = 30_000;
export const TEAM_NAME_MAX = 12;
export const PET_NAME_MAX = 8;

const t = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'dazi', ...opts });

function localizedArrayProxy(key: string): readonly string[] {
  return new Proxy([] as string[], {
    get(_target, prop, receiver) {
      const list = translateArray(key, { ns: 'dazi' });
      const value = Reflect.get(list, prop, receiver);
      return typeof value === 'function' ? value.bind(list) : value;
    },
    ownKeys() {
      return Reflect.ownKeys(translateArray(key, { ns: 'dazi' }));
    },
    getOwnPropertyDescriptor(_target, prop) {
      const list = translateArray(key, { ns: 'dazi' });
      const desc = Reflect.getOwnPropertyDescriptor(list, prop);
      return desc ? { ...desc, configurable: true } : undefined;
    },
  });
}

export const RANDOM_TEAM_NAMES: readonly string[] = localizedArrayProxy('nest.randomTeamNames');

export const RANDOM_PET_NAMES: readonly string[] = localizedArrayProxy('nest.randomPetNames');

export const petSpeciesMeta: Record<
  Pet,
  { readonly species: string; readonly defaultName: string; readonly pettedLine: string }
> = {
  cat: {
    get species() {
      return t('nest.species.cat.species');
    },
    get defaultName() {
      return t('nest.species.cat.defaultName');
    },
    get pettedLine() {
      return t('nest.species.cat.pettedLine');
    },
  },
  dog: {
    get species() {
      return t('nest.species.dog.species');
    },
    get defaultName() {
      return t('nest.species.dog.defaultName');
    },
    get pettedLine() {
      return t('nest.species.dog.pettedLine');
    },
  },
};

export interface ReactionMeta {
  reaction: Exclude<Reaction, 'encourage'>;
  readonly label: string;
  readonly sentText: string;
  messageVerb: (petName: string) => string;
}

export const QUICK_REACTIONS: readonly ReactionMeta[] = [
  {
    reaction: 'flower',
    get label() {
      return t('nest.reactions.flower.label');
    },
    get sentText() {
      return t('nest.reactions.flower.sentText');
    },
    messageVerb: () => t('nest.reactions.flower.messageVerb'),
  },
  {
    reaction: 'highFive',
    get label() {
      return t('nest.reactions.highFive.label');
    },
    get sentText() {
      return t('nest.reactions.highFive.sentText');
    },
    messageVerb: () => t('nest.reactions.highFive.messageVerb'),
  },
  {
    reaction: 'remind',
    get label() {
      return t('nest.reactions.remind.label');
    },
    get sentText() {
      return t('nest.reactions.remind.sentText');
    },
    messageVerb: () => t('nest.reactions.remind.messageVerb'),
  },
  {
    reaction: 'petRemind',
    get label() {
      return t('nest.reactions.petRemind.label');
    },
    get sentText() {
      return t('nest.reactions.petRemind.sentText');
    },
    messageVerb: (petName) => t('nest.reactions.petRemind.messageVerb', { petName }),
  },
];

export const nestCopy = {
  get title() {
    return t('nest.copy.title');
  },
  get emptyHeroTitle() {
    return t('nest.copy.emptyHeroTitle');
  },
  get emptyHeroBody() {
    return t('nest.copy.emptyHeroBody');
  },
  get unconfiguredTitle() {
    return t('nest.copy.unconfiguredTitle');
  },
  get unconfiguredBody() {
    return t('nest.copy.unconfiguredBody');
  },
  get connectTitle() {
    return t('nest.copy.connectTitle');
  },
  get connectPrivacy() {
    return t('nest.copy.connectPrivacy');
  },
  get connectCodeLabel() {
    return t('nest.copy.connectCodeLabel');
  },
  get connectCodePlaceholder() {
    return t('nest.copy.connectCodePlaceholder');
  },
  get connectCodeHint() {
    return t('nest.copy.connectCodeHint');
  },
  get connectAction() {
    return t('nest.copy.connectAction');
  },
  get connecting() {
    return t('nest.copy.connecting');
  },
  get offlineBanner() {
    return t('nest.copy.offlineBanner');
  },
  get autoCareHint() {
    return t('nest.copy.autoCareHint');
  },
  get inviteRuleHint() {
    return t('nest.copy.inviteRuleHint');
  },
  get joinDisclosure() {
    return t('nest.copy.joinDisclosure');
  },
  get reminderPrefHint() {
    return t('nest.copy.reminderPrefHint');
  },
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
    return t('nest.copy.validateNameRange', { max: TEAM_NAME_MAX });
  }
  if (petLen < 1 || petLen > PET_NAME_MAX) {
    return t('nest.copy.validatePetNameRange', { max: PET_NAME_MAX });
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
  if (idx === -1) return t('common.defaultBuddy');
  const member = nest.members[idx]!;
  const nickname = normalizeNickname(member.nickname);
  if (nickname) return nickname;
  const rawAlias = normalizeNickname(member.alias);
  if (rawAlias) {
    const presetKey = `presets.aliases.${rawAlias}`;
    return i18n.exists(presetKey, { ns: 'dazi' }) ? t(presetKey) : rawAlias;
  }
  return nest.members.length <= 2 ? t('common.defaultBuddy') : t('common.numberedBuddy', { index: idx + 1 });
}

export function formatInviteShareMessage(nest: Pick<Nest, 'name' | 'petName'>, token: string): string {
  const code = normalizeInviteCode(token);
  const publicUrl = inviteShareUrl(code);
  return [
    t('nest.copy.inviteShareLine1', { petName: nest.petName }),
    t('nest.copy.inviteShareCode', { code }),
    ...(publicUrl ? [publicUrl] : []),
  ].join('\n');
}

export function inviteShareContent(
  nest: Pick<Nest, 'name' | 'petName'>,
  token: string,
  platform: 'ios' | 'android' | 'web' | 'windows' | 'macos',
): { title: string; message: string; url?: string } {
  const code = normalizeInviteCode(token);
  const title = t('nest.copy.inviteShareTitle', { name: nest.name });
  const publicUrl = inviteShareUrl(code);
  if (platform === 'ios') {
    return {
      title,
      message: `${t('nest.copy.inviteShareLine1', { petName: nest.petName })}\n${t('nest.copy.inviteShareCode', { code })}`,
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
      title: t('nest.copy.privateProject'),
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

export function isDefaultCountUnit(unit: string | undefined): boolean {
  const trimmed = (unit ?? '').trim();
  if (!trimmed) return true;
  if (trimmed === translate('units.times', { ns: 'dazi', lng: 'zh-Hans' })) return true;
  const lower = trimmed.toLowerCase();
  return lower === 'time' || lower === 'times';
}

export function formatParticipantProgress(participant: Participant, row?: Pick<NestRow, 'template'>): string {
  const pct = Math.max(0, Math.min(100, Math.round(participant.progress?.percent ?? 0)));
  if (participant.visibility === 'detail' && participant.progress?.detail) {
    const { value, target, unit } = participant.progress.detail;
    const rule = row?.template?.rule;
    const isWeekly = rule?.kind === 'weeklyDays' || rule?.kind === 'weeklyTimes';
    const isMonthly = rule?.kind === 'monthlyDays' || rule?.kind === 'monthlyTimes';
    const isOneTap = !isWeekly && !isMonthly && !rule?.measure && target === 1 && isDefaultCountUnit(unit);
    if (isOneTap) {
      return pct >= 100 || value >= 1 ? t('nest.progress.doneToday') : t('nest.progress.notStarted');
    }
    const prefix = isWeekly ? t('nest.progress.weeklyPrefix') : isMonthly ? t('nest.progress.monthlyPrefix') : '';
    return `${prefix}${formatNum(value)} / ${formatNum(target)} ${unit}`;
  }
  return `${pct}%`;
}

export function formatParticipantPreview(
  participant: Participant,
  fallbackRowTitle: string,
  row?: Pick<NestRow, 'template'>,
): string {
  const name =
    participant.visibility === 'private' ? t('nest.copy.privateProject') : participant.name || fallbackRowTitle;
  return `${name} · ${formatParticipantProgress(participant, row)}`;
}

export function formatMessageBody(message: NestMessage, petName: string): string {
  const custom = message.text?.trim();
  if (message.reaction === 'encourage') {
    if (custom) return t('nest.reactions.encourage.customBody', { text: custom });
    const idx = typeof message.phrase === 'number' ? message.phrase : 0;
    const text = encouragements[idx] ?? encouragements[0] ?? '';
    return t('nest.reactions.encourage.presetBody', { text });
  }
  const found = QUICK_REACTIONS.find((item) => item.reaction === message.reaction);
  const verb = found ? found.messageVerb(petName) : t('nest.reactions.fallbackVerb');
  return custom ? t('nest.reactions.verbWithCustom', { verb, text: custom }) : verb;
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
