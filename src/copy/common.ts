/**
 * 通用文案（附录 C）。界面文字集中在 src/copy，方便统一走查。
 */

export const tabLabels = {
  today: '今日',
  nest: '搭子',
  stats: '回顾',
  achievements: '图鉴',
} as const;

export const placeholderCopy = {
  /** 占位文案 */
  comingSoon: '即将上线',
} as const;

export const trustCopy = {
  localOnly: '数据只保存在这台手机上',
} as const;

export const bootCopy = {
  upgradeFailedTitle: '数据升级没有成功',
  upgradeFailedMessage: '你的数据没有变化。导出诊断日志发给开发同学，修复后再装新版本就好',
  startFailedTitle: '日芽没有成功启动',
  startFailedMessage: '启动过程中遇到了问题。请导出诊断日志发给开发同学，修复后再重新打开',
  exportLogs: '导出诊断日志',
} as const;

export function bootFailureCopyFor(reason: import('@/services/lifecycleService').BootFailureReason): {
  title: string;
  message: string;
} {
  return reason === 'database'
    ? { title: bootCopy.upgradeFailedTitle, message: bootCopy.upgradeFailedMessage }
    : { title: bootCopy.startFailedTitle, message: bootCopy.startFailedMessage };
}
