/** 封闭验证协议。个人项目、各自目标与记录标识只能出现在本机接口。 */
export const aliases = ['小满', '小雨', '小熊', '小鹿', '小白', '阿杰', '小雪', '小夏'] as const;
export const themes = ['运动', '阅读', '早睡', '学习', '日常'] as const;
export type Alias = (typeof aliases)[number];
export type Theme = (typeof themes)[number];
export type Pet = 'cat' | 'dog';
export type Rule =
  | { mode: 'private' }
  | { mode: 'common'; theme: Theme; target: number }
  | { mode: 'challenge'; theme: Theme; length: 7 | 14 | 21 | 30; unit: 'days' | 'seconds' | 'count'; target: number };
// target、value 均用同一单位（分钟挑战以整秒传输）。days 为人人达标，其余挑战为团队累计。
export type Plan = { rule: Rule; pet: Pet; capacity: number };
export type Person = {
  id: string;
  alias: Alias;
  owner: boolean;
  status: 'applying' | 'approved' | 'confirmed';
  value?: number;
};
export type Team = Plan & {
  id: string;
  version: number; // 名单与授权版本，进度变化不修改
  me: string; // 本队代号
  phase: 'forming' | 'active' | 'settling' | 'ended';
  members: Person[];
  start?: string; // 北京日期 YYYY-MM-DD
  end?: string;
  footprints: number;
  todayCount: number;
  weekTogether: boolean;
  received: string[]; // 今天给本人击掌的队内代号
  sent: string[];
  // 队主离开后暂停邀请，成员须一致选定接任者。只返回本人的选择。
  succession?: { until: number; myVote?: string };
};
export type InvitePreview = Plan & { ownerAlias: Alias; expiresAt: number };
export type DayValue = { date: string; value: number }; // private/common/days 为 0 或 1
export type Progress = {
  revision: number; // 本人本轮单调递增，跨日原子提交
  days: DayValue[];
  percentages?: { monday: string; value: number }[]; // 仅 private，整数 0..100
};
export type Management =
  | { type: 'voteOwner'; teamId: string; memberId: string; version: number }
  | { type: 'invite' | 'revokeInvite' | 'leave' | 'disband' | 'clear'; teamId: string }
  | { type: 'approve' | 'remove' | 'highFive' | 'block'; teamId: string; memberId: string }
  | { type: 'deleteAccount' };
export type Command =
  | Management
  | { type: 'list' }
  | { type: 'preview'; token: string }
  | { type: 'create'; plan: Plan; alias: Alias }
  | { type: 'apply'; token: string; alias: Alias }
  | { type: 'confirm'; teamId: string; version: number }
  | { type: 'sync'; teamId: string; version: number; progress: Progress };
// POST /v1/dazi，Authorization: Bearer <独立测试身份码>，失败非 2xx {error:string}，不含私人信息。
export type RequestBody = { requestId: string; command: Command };
export type Reply = {
  subject: string; // 本人账号的非敏感随机标识
  teams: Team[]; // 全量替换本人可见的摘要
  teamId?: string; // create、apply 返回
  token?: string; // invite 返回，重发使前一份过期
  preview?: InvitePreview;
};

// 以下仅在本机，不能整体序列化传输。
export type Binding = { projectId: string; weeklyDays?: number };
export type Choice = { id: string; name: string; kind: 'count' | 'seconds' | 'amount'; unavailable?: string };
export type LocalTeam = {
  binding?: Binding;
  resting?: boolean;
  collapsed?: boolean;
  pending?: boolean;
  stopped?: boolean;
  reminder?: boolean;
};
export type ClientState = {
  configured: boolean;
  connected: boolean; // 已输入身份码，离线仍为 true
  offline: boolean;
  busy: boolean;
  error?: string;
  teams: Team[];
  local: Record<string, LocalTeam>;
  pendingRevocations: number;
};
export interface DaziClient {
  getState(): ClientState;
  subscribe(listener: () => void): () => void;
  connect(code: string): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
  projects(): Choice[];
  send(command: Exclude<Command, { type: 'sync' | 'confirm' }>): Promise<Reply>;
  confirm(teamId: string, version: number, binding: Binding): Promise<void>;
  stop(teamId: string): Promise<void>; // 仅停止新贡献
  preferences(teamId: string, changes: Partial<Pick<LocalTeam, 'resting' | 'collapsed' | 'reminder'>>): Promise<void>;
}
