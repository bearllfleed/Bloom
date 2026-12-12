import { fromDayNumber, toDayNumber } from '@/domain/date';
import { clock } from '@/platform/clock';
import { createLogger } from '@/platform/logger';

import { achievementService, warmAchievementProject } from './achievementService';
import { completionDays, projectData } from './projectData';
import { summarize } from './queries';
import { getStatsOverview, projectHabit, statsBounds } from './statsQuery';

const log = createLogger('warmup');

export function* tabWarmup() {
  const data = projectData();
  if (!data.items.length) return;
  const today = clock.today();
  let first = today;
  for (const { project } of data.items) {
    if (project.startDate < first) first = project.startDate;
    summarize(project);
    yield;
  }
  for (const { project, counts } of data.items) {
    if (counts.size) projectHabit(project.id, counts, today);
    yield;
  }
  statsBounds();
  yield;
  getStatsOverview();
  yield;
  for (const { project, counts } of data.items) {
    warmAchievementProject(project, counts);
    yield;
  }
  if (!data.totals) {
    const earliest = toDayNumber(first);
    for (let day = toDayNumber(today); day >= earliest; day--) {
      data.overview(fromDayNumber(day));
      if (day % 42 === 0) yield;
    }
    completionDays();
    yield;
  }
  achievementService.gallerySnapshot();
}

export function scheduleTabWarmup() {
  const steps = tabWarmup();
  let idle: number | undefined;
  const schedule = () => {
    idle = requestIdleCallback(
      (deadline) => {
        const start = performance.now();
        try {
          if (deadline.didTimeout) {
            if (steps.next().done) return;
          } else
            while (deadline.timeRemaining() > 2 && performance.now() - start < 4) {
              if (steps.next().done) return;
            }
          timer = setTimeout(schedule, 16);
        } catch (error) {
          log.warn('页签预热中止', error);
        }
      },
      { timeout: 500 },
    );
  };
  let timer = setTimeout(schedule, 500);
  return () => {
    clearTimeout(timer);
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}
