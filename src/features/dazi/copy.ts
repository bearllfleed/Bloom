/**
 * 搭子封闭验证界面文案（集中管理，与 docs/dazi 01–05 口径保持一致）。
 */
import type { Pet, Plan, Rule, Team } from '@/domain/dazi/contract';

export const BETA_MAX_TEAMS = 1;
export const BETA_MAX_CAPACITY = 3;
export const CHALLENGE_LENGTHS = [7, 14, 21, 30] as const;

export const petInfo: Record<
  Pet,
  {
    name: string;
    species: string;
    trait: string;
    firstMeet: string;
    idleText: string;
    restText: string;
    autoCleanText: string;
    checkinText: string;
    pawBumpText: string;
    endedText: string;
  }
> = {
  cat: {
    name: '饭团',
    species: '奶橘猫',
    trait: '有点慢热，偷偷把爪子放到你手上',
    firstMeet: '饭团到家了，正从毯边探出半张脸看你们。',
    idleText: '饭团伸了个懒腰，碗里已有食物，正在窝边晒太阳。',
    restText: '饭团正在毯子里午睡。今天的搭子提醒已停，不影响目标天数，也不算缺席。',
    autoCleanText: '饭团刚从外面玩回来，抖落头顶的叶子就干净啦，不打卡也吃得饱。',
    checkinText: '记好了，饭团也吃饱啦。今天的小脚印已收好。',
    pawBumpText: '饭团伸出双爪和你们碰了个掌！',
    endedText: '这段日子，饭团帮你收好啦。',
  },
  dog: {
    name: '栗子',
    species: '垂耳犬',
    trait: '很热情，助跑两步，又乖乖坐好',
    firstMeet: '栗子叼着绿色领巾跑来，坐下，头歪向右边。',
    idleText: '栗子摇着尾巴在窝边晒太阳，餐点已经准备好。',
    restText: '栗子趴在毯子上小憩。今天的搭子提醒已停，不影响目标天数，也不算缺席。',
    autoCleanText: '栗子刚从外面玩回来，抖抖耳朵甩掉泥点就干爽啦，不打卡也吃得饱。',
    checkinText: '记好了，栗子也吃饱啦。今天的小脚印已收好。',
    pawBumpText: '栗子前爪轻拍，和你们碰了个掌！',
    endedText: '这段日子，栗子帮你收好啦。',
  },
};

export const daziCopy = {
  title: '搭子',
  heroTitle: '各有各的节奏，也能一起坚持',
  heroSubtitle: '你散步，我读书。各自打卡，一起养大饭团或栗子。',
  betaBadge: '内测免费',
  betaLimitHint: '内测免费可建 1 队（最多 3 人），受邀加入免费。',
  unconfiguredTitle: '本机预览',
  unconfiguredBody: '当前为本机预览，不会联网或上传任何内容。点击上方任一模式即可先体验设置与分享预览。',
  connectTitle: '连接内测测试身份',
  connectPrivacy:
    '个人记录、项目名、目标备注、心情、照片和健康数据都只留在本机。开启搭子后，仅在你逐项确认后同步该约定的最小汇总，不读取通讯录，不自动上传历史。',
  connectCodeLabel: '测试身份码',
  connectCodePlaceholder: '输入开发者发放的测试身份码（非邀请码）',
  connectCodeHint: '测试身份码仅存于当前会话内存，不写入个人备份；退出即清除。',
  connectAction: '连接内测身份',
  connecting: '连接中…',
  offlineTitle: '当前离线',
  offlineBody: '个人打卡仍会正常保存在本机，连网后再更新小队脚印。离线时暂隐藏其他成员进度。',
  retryAction: '重试连接',
  refreshAction: '刷新',
  createAction: '发起新约定',
  tryLocalAction: '先在本机试选模式',
  joinAction: '输入邀请码加入',
  privacyEntry: '账号与数据',
  activeSection: '进行中与等待中',
  memorialSection: '纪念册（已结束）',
  emptyTeamsTitle: '还没有搭子小队',
  emptyTeamsHint: '点上方任一模式发起约定，或输入朋友的邀请码加入。',
  freeForInvitee: '受邀加入免费，无需付费或解锁名额。',
  departureDayNote:
    '按「出发日」计日：只要当天有一笔有效正记录，约定就记 1 个出发日，个人页面仍保留你的完整目标进度（例如 10/30 分钟）。',
  inferenceWarning:
    '提醒：即使隐藏项目名与个人目标天数，百分比变化、碰爪或双人队新增脚印仍可能让朋友推测你的打卡节奏，这并非完全匿名。',
  applyDisclosure: (alias: string) =>
    `你将用「${alias}」申请加入，发起人会看到这个预设代称。你的个人项目、目标和历史记录不会发送。`,
  beijingTimeNotice: '周约定按周一至周日、北京时间次日 04:00 截止；结束后保留 48 小时宽限期用于补记与更正。',
  noManualCheckinNotice: '不在小队重复打卡：点「去打卡」回到原个人项目记录，满足规则后自动汇总。',
  petAutoCareNotice: '自动照料：不会挨饿、不会因缺席扣分或退级；每天全队最多留下 1 枚共同脚印。',
  reminderNotice: '提醒仅替换你已有个人项目提醒的外观，不新增催促，默认 22:00–08:00 安静。队友无法远程催你。',
  reminderLockScreenPreview: '有空的话，给自己留几分钟。',
  pendingRevocationsWarning: (count: number) =>
    `有 ${count} 项撤回或退出操作待联网确认。在服务器确认前，对方仍可能看到上次已同步的进度。`,
} as const;

export const modeLabels: Record<Rule['mode'], string> = {
  private: '各自坚持',
  common: '共同目标',
  challenge: '共同挑战',
};

export const modeSummaries: Record<Rule['mode'], string> = {
  private: '各自选项目与每周天数，只分享完成比例，不公开项目名与个人目标天数。',
  common: '同一预设主题，每人每周达到相同出发天数，按天去重。',
  challenge: '限时 7/14/21/30 天，人人达标天数或团队累计时长/次数。',
};

export const modeExamples: Record<Rule['mode'], string> = {
  private: '比如我散步每周 3 天，你读书每周 5 天，彼此只看完成比例。',
  common: '比如一起运动，每人每周出发 3 天，同一天记录多次也只算 1 天。',
  challenge: '比如 14 天合读 600 分钟，或 21 天每人各运动 9 天。',
};

export const challengeUnitLabels: Record<'days' | 'seconds' | 'count', string> = {
  days: '人人达标（天）',
  seconds: '团队累计（分钟）',
  count: '团队累计（次）',
};

export const phaseLabels: Record<Team['phase'], string> = {
  forming: '待确认',
  active: '进行中',
  settling: '结算宽限期',
  ended: '已结束',
};

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0 && secs > 0) return `${secs} 秒`;
  if (secs === 0) return `${mins} 分钟`;
  return `${mins} 分 ${secs} 秒`;
}

export function formatBeijingDateTime(ms: number): string {
  const shifted = new Date(ms + 8 * 3600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}（北京时间）`;
}

export function describeRule(rule: Rule): string {
  if (rule.mode === 'private') return '各自坚持 · 每周按各自天数算百分比';
  if (rule.mode === 'common') return `共同目标 · ${rule.theme} · 每周 ${rule.target} 天`;
  if (rule.unit === 'days') return `共同挑战 · ${rule.theme} · ${rule.length} 天内每人 ${rule.target} 天`;
  if (rule.unit === 'seconds') {
    return `共同挑战 · ${rule.theme} · ${rule.length} 天合记 ${formatDurationSeconds(rule.target)}`;
  }
  return `共同挑战 · ${rule.theme} · ${rule.length} 天合记 ${rule.target} 次`;
}

export function describePlanShort(plan: Plan): string {
  const pet = petInfo[plan.pet];
  return `${describeRule(plan.rule)} · ${pet.species}「${pet.name}」 · 上限 ${plan.capacity} 人`;
}

export function formatMemberValue(rule: Rule, value: number | undefined): string {
  if (value === undefined) return '未分享';
  if (rule.mode === 'private') return `${value}%`;
  if (rule.mode === 'common') return `${value}/${rule.target} 天`;
  if (rule.unit === 'days') return `${value}/${rule.target} 天`;
  if (rule.unit === 'seconds') return formatDurationSeconds(value);
  return `${value} 次`;
}
