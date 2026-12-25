/**
 * 搭子宠物提醒模板替换：
 * - 仅替换本人已有个人项目的首个合适主提醒，不新增并行催促，不移动时间
 * - 每天跨队最多 1 条宠物式提醒；默认 22:00–08:00 安静
 * - 休息、暂停、达标（各自100%/共同目标/挑战）、退队、离线、状态过期、未到开始日、超出起止日、健康关联均保留原个人提醒
 */
import type { LocalTeam, Person, Team } from '@/domain/dazi/contract';
import { beijingDate, endDate, mondayOf, phaseAt } from '@/domain/dazi/rules';
import { minutesOf, type PlannedNotice } from '@/domain/reminder';
import { visibilityOn } from '@/domain/rule';
import type { ProjectEntity } from '@/domain/types';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { waterBinding } from '@/services/healthWaterService';
import { projectEntities } from '@/services/projectData';

import type { DaziNoticeTransformer } from './reminderTransform';

const QUIET_START_MIN = 22 * 60;
const QUIET_END_MIN = 8 * 60;

function isQuietMinute(minutes: number): boolean {
  return minutes >= QUIET_START_MIN || minutes < QUIET_END_MIN;
}

function isTeamChallengeMet(team: Team, me: Person): boolean {
  if (team.rule.mode !== 'challenge') return false;
  if (team.rule.unit === 'days') {
    return (me.value ?? 0) >= team.rule.target;
  }
  const total = team.members.reduce((sum, m) => sum + (m.value ?? 0), 0);
  return total >= team.rule.target;
}

function isNoticeWithinRoundAndUnmet(team: Team, me: Person, noticeDate: string, currentWeekMonday: string): boolean {
  if (!team.start || noticeDate < team.start) {
    return false;
  }
  if (team.rule.mode === 'challenge') {
    const end = team.end ?? endDate(team.rule, team.start);
    if (!end || noticeDate > end) {
      return false;
    }
    return !isTeamChallengeMet(team, me);
  }
  if (team.rule.mode === 'private') {
    if (mondayOf(noticeDate) === currentWeekMonday && (me.value ?? 0) >= 100) {
      return false;
    }
    return true;
  }
  if (team.rule.mode === 'common') {
    if (mondayOf(noticeDate) === currentWeekMonday && (me.value ?? 0) >= team.rule.target) {
      return false;
    }
    return true;
  }
  return false;
}

export interface ReminderTransformInput {
  connected: boolean;
  offline: boolean;
  pendingRevocations: number;
  now?: number;
  teams: readonly Team[];
  local: Record<string, LocalTeam>;
  restingDates: Record<string, string | null>;
}

export function createDaziNoticeTransformer(getSnapshot: () => ReminderTransformInput): DaziNoticeTransformer {
  return (notices: readonly PlannedNotice[]): PlannedNotice[] => {
    const snap = getSnapshot();
    if (!snap.connected || snap.offline || snap.pendingRevocations > 0) {
      return [...notices];
    }

    const now = snap.now ?? clock.now();
    const todayBj = beijingDate(now);
    const currentWeekMonday = mondayOf(todayBj);

    let healthProjectId: string | undefined;
    const activeProjects = new Map<string, ProjectEntity>();
    try {
      healthProjectId = waterBinding()?.projectId;
      for (const project of projectEntities()) {
        if (project.status === 'active') {
          activeProjects.set(project.id, project);
        }
      }
    } catch {
      return [...notices];
    }

    const eligibleByProject = new Map<
      string,
      { team: Team; me: Person; project: ProjectEntity; restingDate: string | null }
    >();
    const sortedTeams = [...snap.teams].sort((a, b) => a.id.localeCompare(b.id));
    for (const team of sortedTeams) {
      if (team.phase !== 'active' || !team.start) continue;
      if (phaseAt(team.rule, team.start, now) !== 'active') continue;
      const me = team.members.find((m) => m.id === team.me);
      if (!me || me.status !== 'confirmed') continue;
      const local = snap.local[team.id];
      if (!local || local.stopped || !local.reminder || !local.binding?.projectId) continue;
      const projectId = local.binding.projectId;
      const project = activeProjects.get(projectId);
      if (!project || healthProjectId === projectId) continue;
      if (team.rule.mode === 'challenge' && isTeamChallengeMet(team, me)) continue;
      if (!eligibleByProject.has(projectId)) {
        eligibleByProject.set(projectId, {
          team,
          me,
          project,
          restingDate: snap.restingDates[team.id] ?? null,
        });
      }
    }

    if (eligibleByProject.size === 0) return [...notices];

    const replacedDays = new Set<string>();
    return notices.map((notice) => {
      if (!notice.projectId || notice.repeat) return notice;
      const wallDay = notice.wallDate ?? notice.date;
      if (replacedDays.has(wallDay)) return notice;
      const mins = minutesOf(notice.time);
      if (isQuietMinute(mins)) return notice;

      const entry = eligibleByProject.get(notice.projectId);
      if (!entry) return notice;
      if (entry.restingDate && (entry.restingDate === wallDay || entry.restingDate === notice.date)) {
        return notice;
      }
      if (!visibilityOn(entry.project, notice.date).visible) {
        return notice;
      }
      if (!isNoticeWithinRoundAndUnmet(entry.team, entry.me, notice.date, currentWeekMonday)) {
        return notice;
      }

      replacedDays.add(wallDay);
      return {
        ...notice,
        title: translate('service.reminders.title', { ns: 'dazi' }),
        body: translate('service.reminders.body', { ns: 'dazi' }),
      };
    });
  };
}
