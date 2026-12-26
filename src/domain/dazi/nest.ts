/** 搭子小窝协议。团队长期存在，每个项目只有自愿参加的成员。 */
import { translateArray } from '../../i18n/core';
import type { ProjectSlot } from '../project/options';
import type { FrequencyRule } from '../types';
import type { Alias, Choice, Pet } from './contract';

export type { Alias, Pet } from './contract';

export type Visibility = 'percent' | 'detail' | 'private';
export type AudienceScope = 'nest' | 'confirmed';
export type ProjectKind = Choice['kind'];
// 保留的互动地址，和服务器生成的项目 ID 分开；不关联任何打卡项目。
export const MEMBER_INBOX = 'member-inbox';
export type Reaction = 'highFive' | 'flower' | 'remind' | 'petRemind' | 'encourage';
export const MAX_CUSTOM_MESSAGE_LEN = 80;
export const MAX_NICKNAME_LEN = 20;
export const encouragements: readonly string[] = new Proxy([] as string[], {
  get(_target, prop, receiver) {
    const list = translateArray('encouragements', { ns: 'dazi' });
    const value = Reflect.get(list, prop, receiver);
    return typeof value === 'function' ? value.bind(list) : value;
  },
  ownKeys() {
    return Reflect.ownKeys(translateArray('encouragements', { ns: 'dazi' }));
  },
  getOwnPropertyDescriptor(_target, prop) {
    const list = translateArray('encouragements', { ns: 'dazi' });
    const desc = Reflect.getOwnPropertyDescriptor(list, prop);
    return desc ? { ...desc, configurable: true } : undefined;
  },
});

/** 可复制的项目配置白名单，不含个人备注、提醒、健康关联或开始/截止日期。 */
export type SharedProjectTemplate = {
  name: string;
  iconId: string;
  colorId: string;
  unit: string;
  rule: FrequencyRule;
  slot?: ProjectSlot;
  presets?: number[];
};

// percent 只含已确认的公开名称、类型和比例。private 连名称和类型也不发。
export type ShareInfo =
  { visibility: 'private' } | { visibility: 'percent' | 'detail'; name: string; kind: ProjectKind };
export type Snapshot = {
  date: string; // YYYY-MM-DD，仅当前归属日的汇总，不发送明细或历史
  percent: number; // 0..100 整数
  detail?: { value: number; target: number; unit: string }; // 仅 detail，按显示单位
};
export type NestMember = { id: string; alias: string; owner: boolean; nickname?: string };
export type Participant = ShareInfo & {
  syncState?: 'paused' | 'active';
  memberId: string;
  progress?: Snapshot;
  revision: number;
};
export type NestRow = {
  id: string;
  template?: SharedProjectTemplate;
  participants: Participant[]; // 标题取首个愿意公开名称的参与者；全 private 时不开放加入
};
export type NestMessage = {
  read?: boolean;
  id: string;
  from: string; // 队内成员 id
  rowId: string;
  reaction: Reaction;
  phrase?: number; // encouragements 下标
  text?: string; // 自定义互动文字（最多 80 字符）
  date: string;
};
export type PetRoomId = 'window-sunny' | (string & {});
export type PetCushionId = 'default' | (string & {});
export type PetAccessorySlot = 'head' | 'neck' | 'body';
export type PetPropSlot = 'left' | 'right';

/** 预留给未来小屋主题、软垫、穿戴配饰与窗台摆件的可选外观配置（默认全缺省）。 */
export type NestAppearance = {
  roomId?: PetRoomId;
  cushionId?: PetCushionId;
  accessories?: Partial<Record<PetAccessorySlot, string>>;
  props?: Partial<Record<PetPropSlot, string>>;
};

export type NestProfile = { name: string; pet: Pet; petName: string };
export type Nest = NestProfile & {
  id: string;
  me: string;
  createdAt: number; // epoch ms
  members: NestMember[];
  rows: NestRow[];
  footprints: number; // 有人完成项目的自然日，单日最多一次
  pawDate?: string; // 最近一次同一项目至少两人完成的日期
  messages: NestMessage[]; // 仅当前用户收到的互动
  appearance?: NestAppearance;
};
export type NestInvite = NestProfile & { ownerAlias: string; memberCount?: number; expiresAt: number };

// key 为账号内随机且稳定的不透明标识，用于校验跨组 Pro，绝不使用本机项目 ID。
export type PublishItem = {
  key: string;
  rowId?: string; // 缺省时新建一行，指定时参加该行
  info: ShareInfo;
  progress?: Snapshot;
  template?: SharedProjectTemplate;
  audienceScope?: AudienceScope;
};
export type NestAction =
  | { type: 'list' }
  | ({ type: 'create'; alias?: Alias | string; nickname?: string } & NestProfile)
  | ({ type: 'edit'; nestId: string } & NestProfile)
  | { type: 'invite' | 'revokeInvite' | 'leave' | 'disband'; nestId: string }
  | { type: 'preview'; token: string }
  | { type: 'join'; token: string; alias?: Alias | string; nickname?: string }
  | { type: 'removeMember'; nestId: string; memberId: string }
  | {
      type: 'react';
      nestId: string;
      rowId: string;
      memberId: string;
      reaction: Reaction;
      phrase?: number;
      text?: string;
    }
  | { type: 'preferences'; allowReminders: boolean }
  | { type: 'deleteAccount' };
export type NestCommand =
  | NestAction
  | { type: 'publish'; nestId: string; items: PublishItem[] } // 原子批量提交
  | { type: 'visibility'; nestId: string; rowId: string; info: ShareInfo; audienceScope?: AudienceScope }
  | { type: 'unshare'; nestId: string; rowId: string }
  | { type: 'sync'; nestId: string; rowId: string; revision: number; progress: Snapshot };
export type NestRequest = { requestId: string; command: NestCommand };
export type NestReply = {
  subject: string;
  pro: boolean;
  allowReminders: boolean;
  nests: Nest[];
  ownKeys: { nestId: string; rowId: string; key: string }[]; // 仅本人
  nestId?: string; // create / join
  token?: string; // invite
  preview?: NestInvite;
};

// 以下仅本机。UI 不接触 key、身份码持久化或同步队列。
export type NestBinding = {
  projectId: string;
  nestId: string;
  rowId: string;
  visibility: Visibility;
  audienceScope?: AudienceScope;
  pending?: boolean;
  stopped?: boolean;
};
export type NestState = {
  accountMode?: boolean;
  privacyNests?: { id: string; name: string; shares: { rowId: string; name?: string }[] }[];
  pushEnabled?: boolean;
  pushAvailable?: boolean;
  configured: boolean;
  connected: boolean;
  offline: boolean;
  busy: boolean;
  pro: boolean;
  allowReminders: boolean;
  error?: string;
  nests: Nest[];
  bindings: NestBinding[];
};
export type NestChoice = Choice & {
  iconId?: string;
  template?: SharedProjectTemplate;
  progress?: Snapshot;
  startDate?: string;
  periodEnd?: string;
  periodType?: 'day' | 'week' | 'month';
  weekStart?: number;
  precision?: number;
};
export type LocalShare = {
  projectId: string;
  rowId?: string;
  visibility: Visibility;
  audienceScope?: AudienceScope;
};
export interface NestClient {
  getState(): NestState;
  subscribe(listener: () => void): () => void;
  connect(code: string): Promise<void>;
  disconnect(): Promise<void>;
  readMessages?(ids: readonly string[]): Promise<void>;
  refresh(): Promise<void>;
  projects(): NestChoice[];
  send(command: NestAction, requestId?: string): Promise<NestReply>;
  publish(nestId: string, items: LocalShare[]): Promise<void>;
  joinRow?(nestId: string, rowId: string): Promise<{ projectId: string }>;
  pendingJoinFor?(nestId: string, rowId: string): boolean;
  setVisibility(nestId: string, rowId: string, visibility: Visibility, audienceScope?: AudienceScope): Promise<void>;
  unshare(nestId: string, rowId: string): Promise<void>;
}
