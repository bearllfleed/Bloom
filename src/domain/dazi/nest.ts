/** 搭子小窝协议。团队长期存在，每个项目只有自愿参加的成员。 */
import type { Alias, Choice, Pet } from './contract';

export type { Alias, Pet } from './contract';

export type Visibility = 'percent' | 'detail' | 'private';
export type ProjectKind = Choice['kind'];
export type Reaction = 'highFive' | 'flower' | 'remind' | 'petRemind' | 'encourage';
export const encouragements = [
  '今天也很棒！',
  '慢慢来，不着急。',
  '一起加油呀！',
  '偶尔偷懒也没关系。',
  '今天辛苦啦。',
] as const;

// percent 只含已确认的公开名称、类型和比例。private 连名称和类型也不发。
export type ShareInfo =
  { visibility: 'private' } | { visibility: 'percent' | 'detail'; name: string; kind: ProjectKind };
export type Snapshot = {
  date: string; // YYYY-MM-DD，仅当前归属日的汇总，不发送明细或历史
  percent: number; // 0..100 整数
  detail?: { value: number; target: number; unit: string }; // 仅 detail，按显示单位
};
export type NestMember = { id: string; alias: Alias; owner: boolean };
export type Participant = ShareInfo & {
  memberId: string;
  progress?: Snapshot;
  revision: number;
};
export type NestRow = {
  id: string;
  participants: Participant[]; // 标题取首个愿意公开名称的参与者；全 private 时不开放加入
};
export type NestMessage = {
  id: string;
  from: string; // 队内成员 id
  rowId: string;
  reaction: Reaction;
  phrase?: number; // encouragements 下标
  date: string;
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
};
export type NestInvite = NestProfile & { ownerAlias: Alias; expiresAt: number };

// key 为账号内随机且稳定的不透明标识，用于校验跨组 Pro，绝不使用本机项目 ID。
export type PublishItem = {
  key: string;
  rowId?: string; // 缺省时新建一行，指定时参加该行
  info: ShareInfo;
  progress?: Snapshot;
};
export type NestAction =
  | { type: 'list' }
  | ({ type: 'create'; alias: Alias } & NestProfile)
  | ({ type: 'edit'; nestId: string } & NestProfile)
  | { type: 'invite' | 'revokeInvite' | 'leave' | 'disband'; nestId: string }
  | { type: 'preview'; token: string }
  | { type: 'join'; token: string; alias: Alias }
  | { type: 'removeMember'; nestId: string; memberId: string }
  | { type: 'react'; nestId: string; rowId: string; memberId: string; reaction: Reaction; phrase?: number }
  | { type: 'preferences'; allowReminders: boolean }
  | { type: 'deleteAccount' };
export type NestCommand =
  | NestAction
  | { type: 'publish'; nestId: string; items: PublishItem[] } // 原子批量提交
  | { type: 'visibility'; nestId: string; rowId: string; info: ShareInfo }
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
  pending?: boolean;
  stopped?: boolean;
};
export type NestState = {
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
  progress?: Snapshot;
  startDate?: string;
  periodEnd?: string;
  periodType?: 'day' | 'week' | 'month';
  weekStart?: number;
  precision?: number;
};
export type LocalShare = { projectId: string; rowId?: string; visibility: Visibility };
export interface NestClient {
  getState(): NestState;
  subscribe(listener: () => void): () => void;
  connect(code: string): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
  projects(): NestChoice[];
  send(command: NestAction): Promise<NestReply>;
  publish(nestId: string, items: LocalShare[]): Promise<void>;
  setVisibility(nestId: string, rowId: string, visibility: Visibility): Promise<void>;
  unshare(nestId: string, rowId: string): Promise<void>;
}
