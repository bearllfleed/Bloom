/**
 * 通用文案入口（由 src/i18n/resources/<locale>/common.json 动态驱动）。
 */
import { translate } from '@/i18n/core';

export const tabLabels = {
  get today() {
    return translate('tabs.today', { ns: 'common' });
  },
  get nest() {
    return translate('tabs.nest', { ns: 'common' });
  },
  get stats() {
    return translate('tabs.stats', { ns: 'common' });
  },
  get achievements() {
    return translate('tabs.achievements', { ns: 'common' });
  },
};

export const placeholderCopy = {
  get comingSoon() {
    return translate('placeholder.comingSoon', { ns: 'common' });
  },
};

export const trustCopy = {
  get localOnly() {
    return translate('trust.localOnly', { ns: 'common' });
  },
};

export const bootCopy = {
  get upgradeFailedTitle() {
    return translate('boot.upgradeFailedTitle', { ns: 'common' });
  },
  get upgradeFailedMessage() {
    return translate('boot.upgradeFailedMessage', { ns: 'common' });
  },
  get startFailedTitle() {
    return translate('boot.startFailedTitle', { ns: 'common' });
  },
  get startFailedMessage() {
    return translate('boot.startFailedMessage', { ns: 'common' });
  },
  get exportLogs() {
    return translate('boot.exportLogs', { ns: 'common' });
  },
};

export function bootFailureCopyFor(reason: import('@/services/lifecycleService').BootFailureReason): {
  title: string;
  message: string;
} {
  return reason === 'database'
    ? { title: bootCopy.upgradeFailedTitle, message: bootCopy.upgradeFailedMessage }
    : { title: bootCopy.startFailedTitle, message: bootCopy.startFailedMessage };
}
