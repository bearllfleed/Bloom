/**
 * 把领域层算出的提醒交给系统，并在数据变化后重排。
 * 触发：启动、回前台、打卡、项目变更、导入。界面通过 planNow 看接下来的提醒。
 */
import { planReminders, type PlanResult, type SchedulableProject } from '@/domain/reminder';
import type { ProjectEntity } from '@/domain/types';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { createLogger } from '@/platform/logger';
import { notifications } from '@/platform/notifications';
import { usePrefs } from '@/stores/prefsStore';

import { daziReminderTransform } from './dazi/reminderTransform';
import { events } from './events';
import { progressData } from './projectData';

const log = createLogger('reminder');
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function schedulable(project: ProjectEntity): SchedulableProject {
  return {
    snapshot: project,
    name: project.name,
    reminders: project.reminders,
    options: project.options,
    skipDone: project.remindSkipDone,
    skipPeriodMet: project.remindSkipPeriodMet,
  };
}

export function planNow(): PlanResult {
  const wall = clock.wallClock();
  const prefs = usePrefs.getState();
  const { entities, counts } = progressData();
  const plan = planReminders({
    nowDate: wall.date,
    nowMinutes: wall.minutes,
    logicalToday: clock.today(),
    dayEndHour: prefs.dayEndHour,
    projects: entities.map(schedulable),
    counts,
    settings: { weekStart: prefs.weekStart },
    evening: { enabled: prefs.eveningSummary, time: prefs.eveningSummaryTime },
  });
  return {
    ...plan,
    notices: daziReminderTransform.apply(plan.notices),
  };
}

async function reschedule(): Promise<void> {
  try {
    const plan = planNow();
    await notifications.replace(
      plan.notices.map((notice) => ({
        id: notice.id,
        title: notice.title,
        body: notice.body,
        fireAt: clock.toSystemTime(clock.timestampAt(notice.wallDate ?? notice.date, notice.time)),
        sound: notice.sound,
        data: { kind: notice.projectId ? 'reminder' : 'evening', projectId: notice.focusId, date: notice.date },
      })),
    );
    log.info(`已排 ${plan.notices.length} 条提醒`);
  } catch (error) {
    log.warn('重排提醒失败', error);
  }
}

export const reminderService = {
  /** 启动时调用一次：订阅数据变化，并立刻排一次 */
  start(): void {
    if (started) return;
    started = true;
    events.subscribe((event) => {
      if (
        event.type === 'checkinChanged' ||
        event.type === 'waterChanged' ||
        event.type === 'projectChanged' ||
        event.type === 'projectsChanged' ||
        event.type === 'localeChanged' ||
        event.type === 'dataReplaced'
      ) {
        if (event.type === 'localeChanged') {
          void notifications.refreshChannels();
        }
        reminderService.kick();
      }
    });
    this.kick();
  },

  kick(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void reschedule();
    }, 300);
  },

  async sendTest(): Promise<void> {
    await notifications.scheduleIn(
      5,
      translate('notifications.testTitle', { ns: 'common' }),
      translate('notifications.testBody', { ns: 'common' }),
    );
  },
};
