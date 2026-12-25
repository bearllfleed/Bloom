/**
 * 搭子客户端核心实现（实现 DaziClient 契约）：
 * - 连接受 __DEV__ / development variant / HTTPS 或本机回环 HTTP 门控；永不自动连接，身份码仅存内存
 * - 每账号独立本地 SQLite，隔离于个人备份与诊断；恢复前门控阻断并失效旧关联
 * - 仅同步已确认且收到开局快照并首次建立本机基线后的真实新增 checkin/focus，绝对值跨日提交
 * - 撤权优先于同步：离线撤权先停发并持久化「待联网撤回」，断网隐藏其他成员信息
 */
import { AppState } from 'react-native';

import { defaultDaziStorage, type DaziDb, type DaziStorageProvider } from '@/data/dazi/db';
import {
  openWindowBounds,
  queryDaziBaselineIds,
  queryDaziOpenCheckins,
  type DaziProjectedRecord,
} from '@/data/dazi/projectionQuery';
import { DaziAccountRepo, type OutboxRecord, type StoredBinding } from '@/data/dazi/repo';
import { DAZI_DATASET_KEY, daziRestoreGate } from '@/data/dazi/restoreGate';
import { metaRepo } from '@/data/repositories/metaRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import {
  aliases,
  type Binding,
  type Choice,
  type ClientState,
  type Command,
  type DaziClient,
  type LocalTeam,
  type Progress,
  type Reply,
  type Rule,
  type Team,
} from '@/domain/dazi/contract';
import { validatePlan } from '@/domain/dazi/rules';
import type { CheckinRecord, LocalDate, ProjectEntity } from '@/domain/types';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { events, type DataEvent } from '@/services/events';
import { reminderService } from '@/services/reminderService';
import { newId } from '@/utils/id';

import { resolveDaziConfig, type DaziConfig } from './config';
import {
  computeTeamProjection,
  isBoundProjectStillValid,
  listProjectChoices,
  validateProjectBinding,
} from './projection';
import { createDaziNoticeTransformer } from './reminders';
import { daziReminderTransform } from './reminderTransform';
import { DaziTransportError, postDaziCommand, type FetchLike } from './transport';

const t = (key: string) => translate(`service.client.${key}`, { ns: 'dazi' });

const REVOCATION_TYPES = new Set<Command['type']>(['clear', 'leave', 'disband', 'block', 'deleteAccount']);
const RETRY_DELAYS_MS = [2000, 5000, 15_000, 30_000, 60_000] as const;

export interface DaziClientDeps {
  resolveConfig?: () => DaziConfig;
  storage?: DaziStorageProvider;
  fetchImpl?: FetchLike;
  getNow?: () => number;
  getToday?: () => LocalDate;
  kickReminders?: () => void;
  subscribeEvents?: (listener: (event: DataEvent) => void) => () => void;
  subscribeAppState?: (listener: (nextState: string) => void) => () => void;
  readDatasetKey?: () => string | null;
  ensureDatasetKey?: () => string;
  listProjectCheckins?: (projectId: string) => CheckinRecord[];
  getProjectEntity?: (projectId: string) => ProjectEntity | null;
  makeId?: () => string;
}

function defaultSubscribeAppState(listener: (nextState: string) => void): () => void {
  if (!AppState || typeof AppState.addEventListener !== 'function') {
    return () => {};
  }
  const sub = AppState.addEventListener('change', listener);
  return () => sub.remove();
}

function defaultEnsureDatasetKey(): string {
  const existing = metaRepo.get(DAZI_DATASET_KEY);
  if (existing) return existing;
  const created = newId();
  metaRepo.setOnce(DAZI_DATASET_KEY, created);
  return metaRepo.get(DAZI_DATASET_KEY) ?? created;
}

function isSameRule(a: Rule, b: Rule): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function maskTeamsForState(
  rawTeams: readonly Team[],
  offline: boolean,
  hiddenTeams: ReadonlyMap<string, string>,
  hasPendingDeleteAccount: boolean,
): Team[] {
  if (hasPendingDeleteAccount) return [];
  const visible = rawTeams.filter((team) => {
    const reason = hiddenTeams.get(team.id);
    return reason !== 'leave' && reason !== 'disband' && reason !== 'block';
  });
  if (!offline) {
    return visible.map((team) => ({ ...team }));
  }
  return visible.map((team) => ({
    ...team,
    members: team.members.filter((m) => m.id === team.me),
    received: [],
    sent: [],
    todayCount: 0,
    weekTogether: false,
  }));
}

function deriveConfirmedAfterSync(
  binding: StoredBinding,
  progress: Progress,
): { days: Record<string, number>; percentages: Record<string, number> } {
  const days: Record<string, number> = { ...binding.confirmedDays };
  for (const item of progress.days) {
    if (item.value > 0) days[item.date] = item.value;
    else delete days[item.date];
  }
  const percentages: Record<string, number> = { ...binding.confirmedPercentages };
  for (const item of progress.percentages ?? []) {
    percentages[item.monday] = item.value;
  }
  return { days, percentages };
}

export function createDaziClient(deps: DaziClientDeps = {}): DaziClient {
  const getConfig = deps.resolveConfig ?? (() => resolveDaziConfig());
  const storage = deps.storage ?? defaultDaziStorage;
  const fetchImpl = deps.fetchImpl;
  const getNow = deps.getNow ?? (() => clock.now());
  const getToday = deps.getToday ?? (() => clock.today());
  const kickReminders = deps.kickReminders ?? (() => reminderService.kick());
  const subscribeEvents = deps.subscribeEvents ?? ((l) => events.subscribe(l));
  const subscribeAppState = deps.subscribeAppState ?? defaultSubscribeAppState;
  const readDatasetKey = deps.readDatasetKey ?? (() => metaRepo.get(DAZI_DATASET_KEY));
  const ensureDatasetKey = deps.ensureDatasetKey ?? defaultEnsureDatasetKey;
  const readOpenCheckins = (
    projectId: string,
    rule: Rule,
    roundStart: string,
    baselineAt: number,
    now: number,
  ): DaziProjectedRecord[] => {
    const bounds = openWindowBounds(rule, roundStart, now);
    if (deps.listProjectCheckins) {
      return deps
        .listProjectCheckins(projectId)
        .filter((r) => {
          const val = r.valueMinor ?? 1;
          return r.date >= bounds.minDate && r.date <= bounds.maxDate && r.createdAt >= baselineAt && val > 0;
        })
        .map((r) => ({
          id: r.id,
          date: r.date,
          createdAt: r.createdAt,
          valueMinor: r.valueMinor ?? 1,
        }));
    }
    return queryDaziOpenCheckins({
      projectId,
      minDate: bounds.minDate,
      maxDate: bounds.maxDate,
      baselineAt,
    });
  };
  const readBaselineIds = (projectId: string, rule: Rule, roundStart: string, now: number): string[] => {
    const bounds = openWindowBounds(rule, roundStart, now);
    if (deps.listProjectCheckins) {
      return deps
        .listProjectCheckins(projectId)
        .filter((r) => r.date >= bounds.minDate)
        .map((r) => r.id);
    }
    return queryDaziBaselineIds({ projectId, minDate: bounds.minDate });
  };
  const makeId = deps.makeId ?? (() => newId());

  const listeners = new Set<() => void>();

  let state: ClientState = {
    configured: getConfig().configured,
    connected: false,
    offline: false,
    busy: false,
    teams: [],
    local: {},
    pendingRevocations: 0,
  };

  let endpoint: string | null = null;
  let token: string | null = null;
  let subject: string | null = null;
  let db: DaziDb | null = null;
  let repo: DaziAccountRepo | null = null;
  let rawTeams: Team[] = [];
  let knownMemberIdsByTeam = new Map<string, Set<string>>();
  let sessionGen = 0;
  let restoreGen = 0;
  let globalRevokeGen = 0;
  let urgentDeleteAccount = false;
  const urgentStoppedTeams = new Set<string>();
  const teamRevokeGen = new Map<string, number>();
  const completedRevocationReplies = new Map<string, Reply>();
  let queue: Promise<void> = Promise.resolve();
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;
  let unsubEvents: (() => void) | null = null;
  let unsubAppState: (() => void) | null = null;
  let unsubRestore: (() => void) | null = null;

  function bumpTeamRevokeGen(teamId: string): void {
    teamRevokeGen.set(teamId, (teamRevokeGen.get(teamId) ?? 0) + 1);
  }

  function markUrgentRevocation(command: Command): void {
    if (command.type === 'deleteAccount') {
      urgentDeleteAccount = true;
      globalRevokeGen += 1;
      return;
    }
    if (command.type === 'block') {
      globalRevokeGen += 1;
      urgentStoppedTeams.add(command.teamId);
      bumpTeamRevokeGen(command.teamId);
      for (const t of rawTeams) {
        if (t.members.some((m) => m.id === command.memberId)) {
          urgentStoppedTeams.add(t.id);
          bumpTeamRevokeGen(t.id);
        }
      }
      return;
    }
    if ('teamId' in command && typeof command.teamId === 'string') {
      urgentStoppedTeams.add(command.teamId);
      bumpTeamRevokeGen(command.teamId);
    }
  }

  function emit(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function clearRetryTimer(): void {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry(): void {
    if (!token || !repo || retryTimer) return;
    const delay = RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
    retryAttempt += 1;
    const gen = sessionGen;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (gen !== sessionGen || !token) return;
      void enqueue(async () => {
        if (gen !== sessionGen || !token) return;
        await performRescanAndFlush(gen);
      }).catch(() => {});
    }, delay);
  }

  function buildLocalSnapshot(currentRepo: DaziAccountRepo, teams: readonly Team[]): Record<string, LocalTeam> {
    const today = getToday();
    const revocations = currentRepo.listRevocations();
    const outboxByTeam = new Set(currentRepo.listOutbox().map((o) => o.teamId));
    const bindingsByTeam = new Map(currentRepo.listBindings().map((b) => [b.teamId, b]));
    const prefsByTeam = new Map(currentRepo.listPrefs().map((p) => [p.teamId, p]));
    const hidden = currentRepo.listHiddenTeams();

    const teamIds = new Set<string>();
    for (const t of teams) {
      const hiddenReason = hidden.get(t.id);
      if (hiddenReason !== 'leave' && hiddenReason !== 'disband' && hiddenReason !== 'block') {
        teamIds.add(t.id);
      }
    }
    for (const b of bindingsByTeam.values()) {
      const hiddenReason = hidden.get(b.teamId);
      if (hiddenReason !== 'leave' && hiddenReason !== 'disband' && hiddenReason !== 'block') {
        teamIds.add(b.teamId);
      }
    }

    const result: Record<string, LocalTeam> = {};
    for (const teamId of teamIds) {
      const binding = bindingsByTeam.get(teamId);
      const prefs = prefsByTeam.get(teamId);
      const hasPendingRevocation = revocations.some((r) => r.teamId === teamId || r.command.type === 'deleteAccount');
      const resting = prefs?.restingDate === today;
      const collapsed = Boolean(prefs?.collapsed);
      const reminder = Boolean(prefs?.reminder);
      const stopped = Boolean(binding?.stopped || hasPendingRevocation || hidden.get(teamId) === 'clear');
      const pending = Boolean((binding && !binding.baselineEstablished && !stopped) || outboxByTeam.has(teamId));

      const entry: LocalTeam = {};
      if (binding && !stopped) {
        entry.binding = {
          projectId: binding.projectId,
          ...(binding.weeklyDays !== undefined ? { weeklyDays: binding.weeklyDays } : {}),
        };
      }
      if (resting) entry.resting = true;
      if (collapsed) entry.collapsed = true;
      if (pending) entry.pending = true;
      if (stopped) entry.stopped = true;
      if (reminder) entry.reminder = true;
      result[teamId] = entry;
    }
    return result;
  }

  function rebuildState(patch: Partial<Pick<ClientState, 'connected' | 'offline' | 'busy' | 'error'>> = {}): void {
    const cfg = getConfig();
    const nextConnected = patch.connected ?? state.connected;
    const nextOffline = patch.offline ?? state.offline;
    const nextBusy = patch.busy ?? state.busy;
    const nextError = 'error' in patch ? patch.error : state.error;

    if (!nextConnected || !repo) {
      state = {
        configured: cfg.configured,
        connected: false,
        offline: false,
        busy: nextBusy,
        ...(nextError ? { error: nextError } : {}),
        teams: [],
        local: {},
        pendingRevocations: 0,
      };
      emit();
      return;
    }

    const revocations = repo.listRevocations();
    const hidden = repo.listHiddenTeams();
    const hasDeleteAccount = revocations.some((r) => r.command.type === 'deleteAccount');
    const visibleTeams = maskTeamsForState(rawTeams, nextOffline, hidden, hasDeleteAccount);
    const local = buildLocalSnapshot(repo, rawTeams);

    state = {
      configured: cfg.configured,
      connected: true,
      offline: nextOffline,
      busy: nextBusy,
      ...(nextError ? { error: nextError } : {}),
      teams: visibleTeams,
      local,
      pendingRevocations: revocations.length,
    };
    emit();
  }

  function cleanupSession(preserveError?: string): void {
    sessionGen += 1;
    clearRetryTimer();
    retryAttempt = 0;

    if (unsubEvents) {
      unsubEvents();
      unsubEvents = null;
    }
    if (unsubAppState) {
      unsubAppState();
      unsubAppState = null;
    }
    if (unsubRestore) {
      unsubRestore();
      unsubRestore = null;
    }

    daziReminderTransform.set(null);

    if (db) {
      try {
        db.closeSync();
      } catch {
        // 忽略关闭异常
      }
      db = null;
    }
    repo = null;
    token = null;
    endpoint = null;
    subject = null;
    rawTeams = [];
    knownMemberIdsByTeam = new Map();
    urgentStoppedTeams.clear();
    urgentDeleteAccount = false;
    globalRevokeGen += 1;
    teamRevokeGen.clear();
    completedRevocationReplies.clear();

    rebuildState({
      connected: false,
      offline: false,
      busy: false,
      error: preserveError,
    });
    kickReminders();
  }

  function ensureDatasetConsistency(currentRepo: DaziAccountRepo): string {
    const current = readDatasetKey();
    const stored = currentRepo.getMeta('dataset_id');
    if (!current) {
      const fresh = ensureDatasetKey();
      if (stored && stored !== fresh) {
        currentRepo.invalidateDataset(fresh);
      } else {
        currentRepo.setMeta('dataset_id', fresh);
      }
      return fresh;
    }
    if (stored && stored !== current) {
      currentRepo.invalidateDataset(current);
      return current;
    }
    if (!stored) {
      currentRepo.setMeta('dataset_id', current);
    }
    return current;
  }

  function reconcileTeamsWithBindings(currentRepo: DaziAccountRepo, teams: readonly Team[]): void {
    const serverIds = new Set(teams.map((t) => t.id));
    for (const hiddenId of currentRepo.listHiddenTeams().keys()) {
      if (!serverIds.has(hiddenId)) {
        currentRepo.unhideTeam(hiddenId);
      }
    }

    const teamMap = new Map(teams.map((t) => [t.id, t]));
    const now = getNow();

    for (const binding of currentRepo.listBindings()) {
      const team = teamMap.get(binding.teamId);
      if (!team) {
        currentRepo.clearTeamBinding(binding.teamId);
        const prefs = currentRepo.getPrefs(binding.teamId);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        continue;
      }

      const me = team.members.find((m) => m.id === team.me);
      if (!me || me.status !== 'confirmed') {
        currentRepo.clearTeamBinding(team.id);
        const prefs = currentRepo.getPrefs(team.id);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        continue;
      }

      if (team.phase === 'ended') {
        currentRepo.stopTeam(team.id);
        const prefs = currentRepo.getPrefs(team.id);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        continue;
      }

      if (team.phase === 'forming' || !team.start) {
        if (team.version !== binding.confirmedVersion) {
          currentRepo.clearTeamBinding(team.id);
          const prefs = currentRepo.getPrefs(team.id);
          if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        }
        continue;
      }

      // 轮次已开始或进入结算期：检查是否切换了新一轮或规则发生变化
      if (binding.roundStart && binding.roundStart !== team.start) {
        currentRepo.clearTeamBinding(team.id);
        const prefs = currentRepo.getPrefs(team.id);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        continue;
      }
      if (!isSameRule(binding.rule, team.rule)) {
        currentRepo.clearTeamBinding(team.id);
        const prefs = currentRepo.getPrefs(team.id);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        continue;
      }

      if (team.version !== binding.confirmedVersion) {
        if (!binding.baselineEstablished) {
          currentRepo.clearTeamBinding(team.id);
          const prefs = currentRepo.getPrefs(team.id);
          if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
          continue;
        }
        const previousKnown = knownMemberIdsByTeam.get(team.id);
        const currentMemberIds = new Set(team.members.map((m) => m.id));
        const membersExpanded =
          !previousKnown ||
          currentMemberIds.size > previousKnown.size ||
          [...currentMemberIds].some((id) => !previousKnown.has(id));
        if (membersExpanded) {
          currentRepo.clearTeamBinding(team.id);
          const prefs = currentRepo.getPrefs(team.id);
          if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
          continue;
        }
        // 进行中有成员退出导致名单缩小、本人仍为 confirmed：保留基线并同步最新 version
        currentRepo.saveBinding({ ...binding, confirmedVersion: team.version });
        const outbox = currentRepo.getOutbox(team.id);
        if (outbox && outbox.version !== team.version) {
          currentRepo.upsertOutboxAndBumpRevision({ ...outbox, version: team.version });
        }
      }

      if (
        !binding.baselineEstablished &&
        !binding.stopped &&
        !urgentStoppedTeams.has(team.id) &&
        !urgentDeleteAccount
      ) {
        try {
          const existingCheckins = readBaselineIds(binding.projectId, team.rule, team.start, now);
          currentRepo.establishBaseline(team.id, team.start, now, existingCheckins);
        } catch {
          // 数据库读取异常时绝不建立空基线，避免旧记录倒灌
        }
      }
    }

    for (const team of teams) {
      knownMemberIdsByTeam.set(team.id, new Set(team.members.map((m) => m.id)));
    }
  }

  function applyReplyTeams(currentRepo: DaziAccountRepo, reply: Reply): void {
    rawTeams = reply.teams;
    reconcileTeamsWithBindings(currentRepo, reply.teams);
  }

  async function flushPendingRevocations(gen: number): Promise<{ ok: boolean; hadNetworkSuccess: boolean }> {
    if (!repo || !endpoint || !token || daziRestoreGate.isBlocked()) {
      return { ok: false, hadNetworkSuccess: false };
    }
    const items = repo.listRevocations();
    if (items.length === 0) return { ok: true, hadNetworkSuccess: false };

    let hadNetworkSuccess = false;
    for (const item of items) {
      if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked()) {
        return { ok: false, hadNetworkSuccess };
      }
      const rGen = restoreGen;
      try {
        const reply = await postDaziCommand(endpoint, token, item.id, item.command, fetchImpl);
        if (gen !== sessionGen || rGen !== restoreGen || !repo) return { ok: false, hadNetworkSuccess };
        hadNetworkSuccess = true;
        repo.deleteRevocation(item.id);
        if (item.command.type === 'deleteAccount') {
          const currentSubject = subject;
          repo.wipeAll();
          cleanupSession();
          completedRevocationReplies.set(item.id, reply);
          if (currentSubject) {
            try {
              storage.remove(currentSubject);
            } catch {
              // 忽略清理文件失败
            }
          }
          return { ok: true, hadNetworkSuccess: true };
        }
        completedRevocationReplies.set(item.id, reply);
        applyReplyTeams(repo, reply);
      } catch (err) {
        if (err instanceof DaziTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          throw err;
        }
        if (err instanceof DaziTransportError && err.kind === 'invalid' && err.status === 404) {
          // 服务端明确已无该记录/团队，视为已撤回完成
          hadNetworkSuccess = true;
          repo.deleteRevocation(item.id);
          continue;
        }
        const isNet = err instanceof DaziTransportError && err.kind === 'network';
        if (isNet) scheduleRetry();
        rebuildState({
          offline: isNet ? true : state.offline,
          error: t('stoppedPendingRevocation'),
        });
        return { ok: false, hadNetworkSuccess };
      }
    }
    return { ok: true, hadNetworkSuccess };
  }

  function scanBindingsIntoOutbox(currentRepo: DaziAccountRepo, targetProjectId?: string): { stoppedReason?: string } {
    if (daziRestoreGate.isBlocked() || urgentDeleteAccount) return {};
    ensureDatasetConsistency(currentRepo);

    const today = getToday();
    const now = getNow();
    const teamMap = new Map(rawTeams.map((t) => [t.id, t]));
    const revocations = currentRepo.listRevocations();
    const hasDeleteAccount = revocations.some((r) => r.command.type === 'deleteAccount');
    if (hasDeleteAccount) return {};

    let stoppedReason: string | undefined;

    for (const binding of currentRepo.listBindings()) {
      if (targetProjectId && binding.projectId !== targetProjectId) continue;
      const team = teamMap.get(binding.teamId);
      if (
        !team ||
        binding.stopped ||
        urgentStoppedTeams.has(team.id) ||
        !binding.baselineEstablished ||
        !binding.roundStart
      ) {
        if (binding.stopped || urgentStoppedTeams.has(binding.teamId)) {
          currentRepo.deleteOutbox(binding.teamId);
        }
        continue;
      }
      if (revocations.some((r) => r.teamId === team.id)) {
        currentRepo.deleteOutbox(team.id);
        continue;
      }
      if (team.phase === 'forming' || team.phase === 'ended') continue;

      let validity: ReturnType<typeof isBoundProjectStillValid>;
      try {
        validity = isBoundProjectStillValid(binding, team.rule, today);
      } catch {
        // 读取个人库失败时保持现有待发，不清空也不误停发
        continue;
      }
      if (!validity.valid) {
        if (validity.permanent) {
          currentRepo.stopTeam(team.id);
          urgentStoppedTeams.add(team.id);
          bumpTeamRevokeGen(team.id);
          const prefs = currentRepo.getPrefs(team.id);
          if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
          stoppedReason = validity.reason;
          kickReminders();
        }
        continue;
      }

      const excludedIds = currentRepo.getExcludedIds(team.id);
      let checkins: DaziProjectedRecord[];
      try {
        checkins = readOpenCheckins(binding.projectId, team.rule, binding.roundStart, binding.baselineAt!, now);
      } catch {
        // 数据库异常时保持既有待发箱不动，绝不把异常当空记录清零
        stoppedReason = stoppedReason ?? t('readLocalRecordsFailed');
        continue;
      }
      const existingOutbox = currentRepo.getOutbox(team.id);
      const proj = computeTeamProjection({
        binding,
        rule: team.rule,
        excludedIds,
        now,
        checkins,
      });

      if (!proj) {
        if (existingOutbox && !existingOutbox.attempted) {
          currentRepo.deleteOutbox(team.id);
        }
        continue;
      }

      const nextPayloadStr = JSON.stringify(proj.progressPayload);
      if (existingOutbox && existingOutbox.version === team.version) {
        const { revision: _r, ...prevPayload } = existingOutbox.progress;
        if (JSON.stringify(prevPayload) === nextPayloadStr) {
          // 内容完全一致：沿用原有 revision 与 requestId 保证幂等重放
          continue;
        }
      }

      const nextRevision = binding.lastRevision + 1;
      if (!Number.isSafeInteger(nextRevision) || nextRevision < 1) {
        continue;
      }
      const outboxItem: OutboxRecord = {
        teamId: team.id,
        version: team.version,
        requestId: makeId(),
        revision: nextRevision,
        progress: {
          revision: nextRevision,
          ...proj.progressPayload,
        },
        attempted: false,
        createdAt: now,
      };
      currentRepo.upsertOutboxAndBumpRevision(outboxItem);
    }

    if (stoppedReason) {
      rebuildState({ error: stoppedReason });
    }
    return { stoppedReason };
  }

  async function flushOutbox(
    gen: number,
  ): Promise<{ ok: boolean; hadNetworkSuccess: boolean; rejectedError?: string }> {
    if (!repo || !endpoint || !token || daziRestoreGate.isBlocked() || urgentDeleteAccount) {
      return { ok: false, hadNetworkSuccess: false };
    }
    const revocations = repo.listRevocations();
    if (revocations.some((r) => r.command.type === 'deleteAccount')) {
      return { ok: false, hadNetworkSuccess: false };
    }

    let hadNetworkSuccess = false;
    let rejectedError: string | undefined;

    const today = getToday();
    const teamMap = new Map(rawTeams.map((t) => [t.id, t]));
    const items = repo.listOutbox();
    for (const item of items) {
      if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked() || urgentDeleteAccount) {
        return { ok: false, hadNetworkSuccess, rejectedError };
      }
      if (urgentStoppedTeams.has(item.teamId) || revocations.some((r) => r.teamId === item.teamId)) {
        repo.deleteOutbox(item.teamId);
        continue;
      }
      const binding = repo.getBinding(item.teamId);
      const team = teamMap.get(item.teamId);
      if (!binding || binding.stopped || !binding.baselineEstablished || !team || team.phase === 'ended') {
        repo.deleteOutbox(item.teamId);
        continue;
      }
      let validity: ReturnType<typeof isBoundProjectStillValid>;
      try {
        validity = isBoundProjectStillValid(binding, team.rule, today);
      } catch {
        // 个人库读取异常时保留待发箱，不误删也不发送
        continue;
      }
      if (!validity.valid) {
        repo.stopTeam(item.teamId);
        urgentStoppedTeams.add(item.teamId);
        bumpTeamRevokeGen(item.teamId);
        const prefs = repo.getPrefs(item.teamId);
        if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
        rejectedError = rejectedError ?? validity.reason;
        kickReminders();
        continue;
      }

      if (
        item.progress.days.length === 0 ||
        !Number.isSafeInteger(item.progress.revision) ||
        item.progress.revision < 1
      ) {
        repo.deleteOutbox(item.teamId);
        continue;
      }

      const rGen = restoreGen;
      const gRevGen = globalRevokeGen;
      const tRevGen = teamRevokeGen.get(item.teamId) ?? 0;
      repo.markOutboxAttempted(item.teamId);
      try {
        const reply = await postDaziCommand(
          endpoint,
          token,
          item.requestId,
          {
            type: 'sync',
            teamId: item.teamId,
            version: item.version,
            progress: item.progress,
          },
          fetchImpl,
        );
        if (
          gen !== sessionGen ||
          rGen !== restoreGen ||
          gRevGen !== globalRevokeGen ||
          tRevGen !== (teamRevokeGen.get(item.teamId) ?? 0) ||
          urgentDeleteAccount ||
          urgentStoppedTeams.has(item.teamId) ||
          !repo ||
          daziRestoreGate.isBlocked()
        ) {
          return { ok: false, hadNetworkSuccess, rejectedError };
        }
        hadNetworkSuccess = true;

        const latestBinding = repo.getBinding(item.teamId);
        if (latestBinding && latestBinding.baselineEstablished) {
          const nextConfirmed = deriveConfirmedAfterSync(latestBinding, item.progress);
          repo.commitOutboxSuccess(item.teamId, nextConfirmed.days, nextConfirmed.percentages);
        } else {
          repo.deleteOutbox(item.teamId);
        }
        applyReplyTeams(repo, reply);
      } catch (err) {
        if (gen !== sessionGen || !repo) return { ok: false, hadNetworkSuccess, rejectedError };
        if (err instanceof DaziTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          return { ok: false, hadNetworkSuccess, rejectedError };
        }
        if (err instanceof DaziTransportError && err.kind === 'network') {
          scheduleRetry();
          rebuildState({
            offline: true,
            error: t('offlineSavedLocally'),
          });
          return { ok: false, hadNetworkSuccess, rejectedError };
        }
        if (err instanceof DaziTransportError && err.kind === 'server') {
          scheduleRetry();
          rebuildState({ error: err.message });
          return { ok: false, hadNetworkSuccess, rejectedError: err.message };
        }
        if (err instanceof DaziTransportError && err.kind === 'forbidden') {
          // 403 仅按队停止违规待发并保留安全错误，刷一次当前权限不注销整体会话
          hadNetworkSuccess = true;
          repo.stopTeam(item.teamId);
          repo.clearAttemptedDays(item.teamId);
          const prefs = repo.getPrefs(item.teamId);
          if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
          rejectedError = err.message;
          try {
            const listReply = await postDaziCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
            if (gen === sessionGen && repo && !daziRestoreGate.isBlocked()) {
              applyReplyTeams(repo, listReply);
            }
          } catch {
            // 保留已拦截的 403 提示
          }
          rebuildState({ offline: false, error: rejectedError });
          continue;
        }
        // 4xx 业务拒绝（如窗口已封存、版本旧、已退队）：清除过期批次并保留提示
        hadNetworkSuccess = true;
        repo.deleteOutbox(item.teamId);
        repo.clearAttemptedDays(item.teamId);
        rejectedError = err instanceof Error ? err.message : t('syncRejected');
        rebuildState({ offline: false, error: rejectedError });
      }
    }
    return { ok: true, hadNetworkSuccess, rejectedError };
  }

  async function performRescanAndFlush(gen: number, targetProjectId?: string): Promise<void> {
    if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked() || urgentDeleteAccount)
      return;

    const revRes = await flushPendingRevocations(gen);
    if (!revRes.ok || gen !== sessionGen || !repo || urgentDeleteAccount) return;

    const scanRes = scanBindingsIntoOutbox(repo, targetProjectId);
    rebuildState({});

    const flushRes = await flushOutbox(gen);
    if (!flushRes.ok || gen !== sessionGen || !repo) return;

    let hadNetworkSuccess = revRes.hadNetworkSuccess || flushRes.hadNetworkSuccess;
    let listError: string | undefined;

    // 若当前处于离线态且本次没有任何成功网络请求，重试必须通过真实 list 验证连通性再清 offline
    if (state.offline && !hadNetworkSuccess) {
      const rGen = restoreGen;
      try {
        const reply = await postDaziCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
        if (gen !== sessionGen || rGen !== restoreGen || !repo || daziRestoreGate.isBlocked()) return;
        applyReplyTeams(repo, reply);
        hadNetworkSuccess = true;
      } catch (err) {
        if (gen !== sessionGen || !repo) return;
        if (err instanceof DaziTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          return;
        }
        if (err instanceof DaziTransportError && err.kind === 'network') {
          scheduleRetry();
          rebuildState({ offline: true, error: err.message });
          return;
        }
        listError = err instanceof Error ? err.message : t('refreshFailed');
      }
    }

    const preservedError = flushRes.rejectedError ?? scanRes.stoppedReason ?? listError;
    if (hadNetworkSuccess && !preservedError) {
      clearRetryTimer();
      retryAttempt = 0;
    }

    rebuildState({
      offline: hadNetworkSuccess ? false : state.offline,
      error: preservedError ?? (hadNetworkSuccess ? undefined : state.error),
    });
    kickReminders();
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function applyLocalRevocationImmediately(currentRepo: DaziAccountRepo, command: Command): void {
    switch (command.type) {
      case 'clear': {
        currentRepo.stopTeam(command.teamId);
        currentRepo.clearTeamBinding(command.teamId);
        currentRepo.hideTeam(command.teamId, 'clear');
        const prefs = currentRepo.getPrefs(command.teamId);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        break;
      }
      case 'leave':
      case 'disband': {
        currentRepo.stopTeam(command.teamId);
        currentRepo.clearTeamBinding(command.teamId);
        currentRepo.hideTeam(command.teamId, command.type);
        const prefs = currentRepo.getPrefs(command.teamId);
        if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        break;
      }
      case 'block': {
        const targetTeams = new Set<string>([command.teamId]);
        for (const t of rawTeams) {
          if (t.members.some((m) => m.id === command.memberId)) {
            targetTeams.add(t.id);
          }
        }
        for (const tid of targetTeams) {
          currentRepo.stopTeam(tid);
          currentRepo.clearTeamBinding(tid);
          currentRepo.hideTeam(tid, 'block');
          const prefs = currentRepo.getPrefs(tid);
          if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        }
        break;
      }
      case 'deleteAccount': {
        currentRepo.clearAllBindings();
        for (const prefs of currentRepo.listPrefs()) {
          if (prefs.reminder) currentRepo.savePrefs({ ...prefs, reminder: false });
        }
        for (const t of rawTeams) {
          currentRepo.hideTeam(t.id, 'deleteAccount');
        }
        break;
      }
      default:
        break;
    }
    kickReminders();
  }

  function registerLifecycleSubscriptions(gen: number): void {
    unsubRestore = daziRestoreGate.register({
      onBegin: () => {
        if (gen !== sessionGen) return;
        restoreGen += 1;
        clearRetryTimer();
      },
      onEnd: (replaced: boolean) => {
        if (gen !== sessionGen || !repo || !token) return;
        if (replaced) {
          const freshDataset = ensureDatasetKey();
          repo.invalidateDataset(freshDataset);
          for (const prefs of repo.listPrefs()) {
            if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
          }
          rebuildState({ error: t('backupRestoredInvalidated') });
          kickReminders();
        } else {
          ensureDatasetConsistency(repo);
          void enqueue(async () => {
            if (gen !== sessionGen || !repo) return;
            await performRescanAndFlush(gen);
          }).catch(() => {});
        }
      },
    });

    unsubEvents = subscribeEvents((event) => {
      if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;

      if (event.type === 'checkinChanged') {
        const hasTarget = repo
          .listBindings()
          .some(
            (b) =>
              b.projectId === event.projectId &&
              !b.stopped &&
              !urgentStoppedTeams.has(b.teamId) &&
              b.baselineEstablished,
          );
        if (!hasTarget) return;
        queueMicrotask(() => {
          if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
          void enqueue(async () => {
            if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
            await performRescanAndFlush(gen, event.projectId);
          }).catch(() => {});
        });
        return;
      }

      if (event.type === 'projectChanged') {
        const boundForProject = repo
          .listBindings()
          .filter((b) => b.projectId === event.projectId && !b.stopped && !urgentStoppedTeams.has(b.teamId));
        if (boundForProject.length === 0) return;

        const today = getToday();
        const teamMap = new Map(rawTeams.map((t) => [t.id, t]));
        let stoppedNow: string | undefined;
        for (const b of boundForProject) {
          const team = teamMap.get(b.teamId);
          if (!team) continue;
          try {
            const v = isBoundProjectStillValid(b, team.rule, today);
            if (!v.valid && v.permanent) {
              repo.stopTeam(b.teamId);
              urgentStoppedTeams.add(b.teamId);
              bumpTeamRevokeGen(b.teamId);
              const prefs = repo.getPrefs(b.teamId);
              if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
              stoppedNow = v.reason;
            }
          } catch {
            // 个人库读取异常时不得影响个人打卡/项目操作事件派发
          }
        }
        if (stoppedNow) {
          rebuildState({ error: stoppedNow });
          kickReminders();
        }
        queueMicrotask(() => {
          if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
          void enqueue(async () => {
            if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
            await performRescanAndFlush(gen, event.projectId);
          }).catch(() => {});
        });
        return;
      }

      if (event.type === 'projectsChanged' || event.type === 'waterChanged') {
        if (event.type === 'waterChanged') {
          const today = getToday();
          const teamMap = new Map(rawTeams.map((t) => [t.id, t]));
          for (const b of repo.listBindings()) {
            const team = teamMap.get(b.teamId);
            if (!team || b.stopped) continue;
            const v = isBoundProjectStillValid(b, team.rule, today);
            if (!v.valid && v.permanent) {
              repo.stopTeam(b.teamId);
              urgentStoppedTeams.add(b.teamId);
              bumpTeamRevokeGen(b.teamId);
              const prefs = repo.getPrefs(b.teamId);
              if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
              rebuildState({ error: v.reason });
              kickReminders();
            }
          }
        }
        queueMicrotask(() => {
          if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
          void enqueue(async () => {
            if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
            await performRescanAndFlush(gen);
          }).catch(() => {});
        });
      }
    });

    let lastAppState = 'active';
    unsubAppState = subscribeAppState((nextAppState) => {
      const prev = lastAppState;
      lastAppState = nextAppState;
      if (gen !== sessionGen || !repo) return;
      if (nextAppState === 'active' && prev !== 'active') {
        void enqueue(async () => {
          if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) return;
          await performRescanAndFlush(gen);
          if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked()) return;
          if (repo.listRevocations().length > 0) return;
          try {
            const reply = await postDaziCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
            if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) return;
            applyReplyTeams(repo, reply);
            await performRescanAndFlush(gen);
          } catch (err) {
            if (err instanceof DaziTransportError && err.kind === 'auth') {
              cleanupSession(err.message);
            } else if (err instanceof DaziTransportError && err.kind === 'network') {
              rebuildState({ offline: true, error: err.message });
              scheduleRetry();
            }
          }
        }).catch(() => {});
      }
    });

    daziReminderTransform.set(
      createDaziNoticeTransformer(() => {
        const restingDates: Record<string, string | null> = {};
        if (repo) {
          for (const p of repo.listPrefs()) {
            restingDates[p.teamId] = p.restingDate;
          }
        }
        return {
          connected: state.connected,
          offline: state.offline,
          pendingRevocations: state.pendingRevocations,
          now: getNow(),
          teams: state.teams,
          local: state.local,
          restingDates,
        };
      }),
    );
  }

  return {
    getState(): ClientState {
      const cfg = getConfig();
      if (cfg.configured !== state.configured) {
        if (!cfg.configured && state.connected) {
          cleanupSession();
        } else {
          state = { ...state, configured: cfg.configured };
        }
      }
      return state;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async connect(code: string): Promise<void> {
      const cfg = getConfig();
      if (!cfg.configured || !cfg.endpoint) {
        throw new Error(t('notConfigured'));
      }
      const trimmedCode = typeof code === 'string' ? code.trim() : '';
      if (!trimmedCode) {
        throw new Error(t('enterIdentityCode'));
      }

      return enqueue(async () => {
        if (state.connected) {
          cleanupSession();
        }
        rebuildState({ busy: true, error: undefined });

        const targetEndpoint = cfg.endpoint!;
        let initialReply: Reply;
        try {
          initialReply = await postDaziCommand(targetEndpoint, trimmedCode, makeId(), { type: 'list' }, fetchImpl);
        } catch (err) {
          const message = err instanceof Error ? err.message : t('connectFailed');
          rebuildState({ connected: false, busy: false, error: message });
          throw new Error(message);
        }

        let openedDb: DaziDb | null = null;
        try {
          openedDb = storage.open(initialReply.subject);
          const accountRepo = new DaziAccountRepo(openedDb);
          accountRepo.setMeta('subject', initialReply.subject);
          ensureDatasetConsistency(accountRepo);

          sessionGen += 1;
          const activeGen = sessionGen;
          db = openedDb;
          repo = accountRepo;
          endpoint = targetEndpoint;
          token = trimmedCode;
          subject = initialReply.subject;
          rawTeams = initialReply.teams;

          registerLifecycleSubscriptions(activeGen);
          applyReplyTeams(accountRepo, initialReply);
          rebuildState({ connected: true, offline: false, busy: true, error: undefined });

          // 先清理持久化的待联网撤回，再扫描补传
          const revRes = await flushPendingRevocations(activeGen);
          if (activeGen !== sessionGen || !repo) {
            // 挂起的 deleteAccount 已完成并清理会话
            throw new Error(t('accountAlreadyDeleted'));
          }
          let preservedError: string | undefined;
          if (revRes.ok) {
            const scanRes = scanBindingsIntoOutbox(repo);
            const flushRes = await flushOutbox(activeGen);
            preservedError = flushRes.rejectedError ?? scanRes.stoppedReason;
          }

          if (activeGen === sessionGen && repo) {
            const hasPendingRev = repo.listRevocations().length > 0;
            rebuildState({
              connected: true,
              busy: false,
              offline: hasPendingRev ? state.offline : false,
              error: hasPendingRev ? state.error : preservedError,
            });
            kickReminders();
          }
        } catch (err) {
          if (openedDb && db !== openedDb) {
            try {
              openedDb.closeSync();
            } catch {
              // 忽略关闭失败
            }
          }
          const msg = err instanceof Error ? err.message : t('initStorageFailed');
          if (state.connected) {
            cleanupSession(msg);
          } else {
            rebuildState({ connected: false, busy: false, error: msg });
          }
          throw new Error(msg);
        }
      });
    },

    async disconnect(): Promise<void> {
      return enqueue(async () => {
        cleanupSession();
      });
    },

    async refresh(): Promise<void> {
      if (!state.connected || !repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }
      return enqueue(async () => {
        const gen = sessionGen;
        if (!repo || !token || !endpoint) return;
        clearRetryTimer();
        retryAttempt = 0;
        rebuildState({ busy: true });

        try {
          const revRes = await flushPendingRevocations(gen);
          if (!revRes.ok || gen !== sessionGen || !repo) {
            if (gen === sessionGen) rebuildState({ busy: false });
            return;
          }
          if (daziRestoreGate.isBlocked()) {
            rebuildState({ busy: false });
            return;
          }

          const scan1 = scanBindingsIntoOutbox(repo);
          const flush1 = await flushOutbox(gen);
          if (!flush1.ok || gen !== sessionGen || !repo) {
            if (gen === sessionGen) rebuildState({ busy: false });
            return;
          }

          const reply = await postDaziCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
          if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) {
            if (gen === sessionGen) rebuildState({ busy: false });
            return;
          }

          applyReplyTeams(repo, reply);
          const scan2 = scanBindingsIntoOutbox(repo);
          const flush2 = await flushOutbox(gen);
          if (gen === sessionGen && repo) {
            const preserved =
              flush2.rejectedError ?? scan2.stoppedReason ?? flush1.rejectedError ?? scan1.stoppedReason;
            rebuildState({ offline: false, busy: false, error: preserved });
            kickReminders();
          }
        } catch (err) {
          if (gen !== sessionGen) return;
          if (err instanceof DaziTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            return;
          }
          const isNet = err instanceof DaziTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const message = err instanceof Error ? err.message : t('refreshFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: message });
        }
      });
    },

    projects(): Choice[] {
      return listProjectChoices(state.local, state.teams, getToday());
    },

    async send(command: Exclude<Command, { type: 'sync' | 'confirm' }>): Promise<Reply> {
      if (!state.connected || !repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }
      const cmdType = (command as Command).type;
      if (cmdType === 'sync' || cmdType === 'confirm') {
        throw new Error(t('useDedicatedApi'));
      }

      if (command.type === 'create') {
        if (!aliases.includes(command.alias)) {
          throw new Error(t('selectPresetAlias'));
        }
        const planError = validatePlan(command.plan);
        if (planError) {
          throw new Error(planError);
        }
      } else if (command.type === 'apply') {
        if (!aliases.includes(command.alias)) {
          throw new Error(t('selectPresetAlias'));
        }
        if (!command.token || !command.token.trim()) {
          throw new Error(t('inviteInvalidResend'));
        }
      } else if (command.type === 'preview') {
        if (!command.token || !command.token.trim()) {
          throw new Error(t('inviteInvalidLink'));
        }
      } else if (command.type === 'voteOwner') {
        if (!command.teamId || !command.memberId || !Number.isSafeInteger(command.version) || command.version < 1) {
          throw new Error(t('invalidVoteOwnerParams'));
        }
      }

      const isRevocation = REVOCATION_TYPES.has(command.type);
      let preRevocationId: string | null = null;
      if (isRevocation) {
        // 同步紧急停发与持久化待联网撤回：绝不让队列中更早的 sync 先发出或落盘
        markUrgentRevocation(command);
        applyLocalRevocationImmediately(repo, command);
        preRevocationId = makeId();
        const preTeamId = 'teamId' in command && typeof command.teamId === 'string' ? command.teamId : null;
        repo.enqueueRevocation({
          id: preRevocationId,
          teamId: preTeamId,
          command,
          createdAt: getNow(),
        });
        rebuildState({ busy: true, error: undefined });
      }

      return enqueue(async () => {
        const gen = sessionGen;
        if (isRevocation && preRevocationId) {
          const alreadyDone = completedRevocationReplies.get(preRevocationId);
          if (alreadyDone) {
            completedRevocationReplies.delete(preRevocationId);
            return alreadyDone;
          }
        }
        if (!repo || !token || !endpoint) {
          throw new Error(t('connectFirst'));
        }
        const existingRevocations = repo.listRevocations();

        if (!isRevocation) {
          if (urgentDeleteAccount || existingRevocations.some((r) => r.command.type === 'deleteAccount')) {
            throw new Error(t('deleteAccountPending'));
          }
          if (
            'teamId' in command &&
            typeof command.teamId === 'string' &&
            existingRevocations.some((r) => r.teamId === command.teamId)
          ) {
            throw new Error(t('teamPendingRevocation'));
          }
        }

        rebuildState({ busy: true, error: undefined });

        if (isRevocation) {
          const revocationId = preRevocationId ?? makeId();
          completedRevocationReplies.delete(revocationId);

          // 先发送更早排队但不含本条的撤回，随后发送本条并拿回 Reply
          const earlier = repo.listRevocations().filter((r) => r.id !== revocationId);
          for (const prev of earlier) {
            if (gen !== sessionGen || !repo || !endpoint || !token) {
              throw new Error(t('disconnectedRevocationQueued'));
            }
            try {
              const prevReply = await postDaziCommand(endpoint, token, prev.id, prev.command, fetchImpl);
              if (gen !== sessionGen || !repo) throw new Error(t('sessionChangedRetry'));
              repo.deleteRevocation(prev.id);
              if (prev.command.type === 'deleteAccount') {
                const currentSubject = subject;
                repo.wipeAll();
                cleanupSession();
                if (currentSubject) storage.remove(currentSubject);
                return prevReply;
              }
              applyReplyTeams(repo, prevReply);
            } catch (err) {
              if (err instanceof DaziTransportError && err.kind === 'auth') {
                cleanupSession(err.message);
                throw new Error(err.message);
              }
              const isNet = err instanceof DaziTransportError && err.kind === 'network';
              if (isNet) scheduleRetry();
              const msg = t('revocationQueuedWithWarning');
              rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
              throw new Error(msg);
            }
          }

          try {
            const reply = await postDaziCommand(endpoint, token, revocationId, command, fetchImpl);
            if (gen !== sessionGen || !repo) {
              throw new Error(t('connectionChangedRevocationRecorded'));
            }
            repo.deleteRevocation(revocationId);
            if (command.type === 'deleteAccount') {
              const currentSubject = subject;
              repo.wipeAll();
              cleanupSession();
              if (currentSubject) {
                try {
                  storage.remove(currentSubject);
                } catch {
                  // 忽略删除文件错误
                }
              }
              return reply;
            }
            applyReplyTeams(repo, reply);
            rebuildState({ offline: false, busy: false, error: undefined });
            kickReminders();
            return reply;
          } catch (err) {
            if (err instanceof DaziTransportError && err.kind === 'auth') {
              cleanupSession(err.message);
              throw new Error(err.message);
            }
            const isNet = err instanceof DaziTransportError && err.kind === 'network';
            if (isNet) scheduleRetry();
            const msg = t('revocationQueuedWithWarning');
            rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
            throw new Error(msg);
          }
        }

        // 普通管理/查询指令：先清掉待联网撤回
        if (existingRevocations.length > 0) {
          const revRes = await flushPendingRevocations(gen);
          if (!revRes.ok || gen !== sessionGen || !repo) {
            const msg = t('pendingRevocationRetryLater');
            rebuildState({ busy: false, error: msg });
            throw new Error(msg);
          }
        }

        try {
          const reply = await postDaziCommand(endpoint, token, makeId(), command, fetchImpl);
          if (gen !== sessionGen || !repo) {
            throw new Error(t('disconnectedReconnect'));
          }
          applyReplyTeams(repo, reply);
          rebuildState({ offline: false, busy: false, error: undefined });
          kickReminders();
          return reply;
        } catch (err) {
          if (gen !== sessionGen) {
            throw new Error(err instanceof Error ? err.message : t('operationCancelled'));
          }
          if (err instanceof DaziTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          const isNet = err instanceof DaziTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const msg = err instanceof Error ? err.message : t('operationFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
          throw new Error(msg);
        }
      });
    },

    async confirm(teamId: string, version: number, binding: Binding): Promise<void> {
      if (!state.connected || !repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }
      if (!binding || typeof binding.projectId !== 'string') {
        throw new Error(t('selectProject'));
      }

      return enqueue(async () => {
        const gen = sessionGen;
        if (!repo || !token || !endpoint) {
          throw new Error(t('connectFirst'));
        }
        const revocations = repo.listRevocations();
        if (revocations.some((r) => r.command.type === 'deleteAccount' || r.teamId === teamId)) {
          throw new Error(t('pendingRevocationCannotConfirm'));
        }
        if (daziRestoreGate.isBlocked()) {
          throw new Error(t('restoringBackup'));
        }

        const team = rawTeams.find((t) => t.id === teamId);
        if (!team) {
          throw new Error(t('teamNotFoundRefresh'));
        }
        if (team.version !== version) {
          throw new Error(t('teamUpdatedRecheck'));
        }
        if (team.phase === 'ended') {
          throw new Error(t('roundEndedCannotConfirm'));
        }

        const validation = validateProjectBinding({
          team,
          projectId: binding.projectId,
          weeklyDays: binding.weeklyDays,
          today: getToday(),
          localTeams: state.local,
          teams: rawTeams,
        });
        if (!validation.ok) {
          throw new Error(validation.error);
        }

        if (revocations.length > 0) {
          const revRes = await flushPendingRevocations(gen);
          if (!revRes.ok || gen !== sessionGen || !repo) {
            throw new Error(t('completeRevocationBeforeConfirm'));
          }
        }

        rebuildState({ busy: true, error: undefined });
        let reply: Reply;
        try {
          reply = await postDaziCommand(endpoint, token, makeId(), { type: 'confirm', teamId, version }, fetchImpl);
        } catch (err) {
          if (gen !== sessionGen) throw new Error(t('disconnected'));
          if (err instanceof DaziTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          const isNet = err instanceof DaziTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const msg = isNet ? t('offlineCannotConfirm') : err instanceof Error ? err.message : t('confirmFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
          throw new Error(msg);
        }

        if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) {
          throw new Error(t('connectionChangedRecheck'));
        }

        const datasetId = ensureDatasetConsistency(repo);
        const updatedTeam = reply.teams.find((t) => t.id === teamId);
        const existingBinding = repo.getBinding(teamId);
        const sameRound =
          Boolean(updatedTeam?.start) &&
          existingBinding?.roundStart === updatedTeam?.start &&
          existingBinding?.datasetId === datasetId &&
          isSameRule(existingBinding.rule, updatedTeam!.rule);

        // 同轮内换项目时保留已确认值为冻结基数；如果是同项目且已建基线则保留现有基线
        if (sameRound && existingBinding && existingBinding.projectId === binding.projectId) {
          repo.saveBinding({
            ...existingBinding,
            weeklyDays: validation.weeklyDays,
            confirmedVersion: version,
            stopped: false,
            pending: !existingBinding.baselineEstablished,
          });
        } else {
          const frozenDays: Record<string, number> =
            sameRound && existingBinding
              ? (() => {
                  const merged = { ...existingBinding.frozenDays };
                  for (const [d, v] of Object.entries(existingBinding.confirmedDays)) {
                    if (team.rule.mode !== 'challenge' || team.rule.unit === 'days') {
                      merged[d] = Math.max(merged[d] ?? 0, v > 0 ? 1 : 0);
                    } else {
                      merged[d] = (merged[d] ?? 0) + v;
                    }
                  }
                  return merged;
                })()
              : {};

          const nextBinding: StoredBinding = {
            teamId,
            datasetId,
            projectId: binding.projectId,
            weeklyDays: validation.weeklyDays,
            confirmedVersion: version,
            roundStart: updatedTeam?.start ?? null,
            rule: updatedTeam?.rule ?? team.rule,
            meId: updatedTeam?.me ?? team.me,
            baselineEstablished: false,
            baselineAt: null,
            stopped: false,
            pending: true,
            lastRevision: sameRound && existingBinding ? existingBinding.lastRevision : 0,
            frozenDays,
            confirmedDays: sameRound && existingBinding ? { ...existingBinding.confirmedDays } : {},
            confirmedPercentages: sameRound && existingBinding ? { ...existingBinding.confirmedPercentages } : {},
            attemptedDays: sameRound && existingBinding ? { ...existingBinding.attemptedDays } : {},
          };
          repo.saveBinding(nextBinding);
          repo.deleteOutbox(teamId);
          repo.replaceExcludedIds(teamId, []);
        }

        repo.unhideTeam(teamId);
        urgentStoppedTeams.delete(teamId);
        applyReplyTeams(repo, reply);
        rebuildState({ offline: false, busy: false, error: undefined });
        kickReminders();
      });
    },

    async stop(teamId: string): Promise<void> {
      if (!state.connected || !repo) {
        throw new Error(t('connectFirst'));
      }
      const existing = repo.getBinding(teamId);
      const team = rawTeams.find((t) => t.id === teamId);
      if (team || existing) {
        urgentStoppedTeams.add(teamId);
        bumpTeamRevokeGen(teamId);
        repo.stopTeam(teamId);
        const prefs = repo.getPrefs(teamId);
        if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
        rebuildState({});
        kickReminders();
      }
      return enqueue(async () => {
        if (!repo) throw new Error(t('connectFirst'));
        const currentTeam = rawTeams.find((t) => t.id === teamId);
        const currentExisting = repo.getBinding(teamId);
        if (!currentTeam && !currentExisting) {
          throw new Error(t('teamNotFound'));
        }
        repo.stopTeam(teamId);
        const prefs = repo.getPrefs(teamId);
        if (prefs.reminder) repo.savePrefs({ ...prefs, reminder: false });
        rebuildState({});
        kickReminders();
      });
    },

    async preferences(
      teamId: string,
      changes: Partial<Pick<LocalTeam, 'resting' | 'collapsed' | 'reminder'>>,
    ): Promise<void> {
      if (!state.connected || !repo) {
        throw new Error(t('connectFirst'));
      }
      if (!changes || typeof changes !== 'object') {
        throw new Error(t('invalidPrefsParams'));
      }
      const allowedKeys = new Set(['resting', 'collapsed', 'reminder']);
      const keys = Object.keys(changes);
      if (keys.length === 0 || keys.some((k) => !allowedKeys.has(k))) {
        throw new Error(t('unsupportedPrefs'));
      }
      for (const k of keys) {
        const val = changes[k as keyof typeof changes];
        if (val !== undefined && typeof val !== 'boolean') {
          throw new Error(t('invalidPrefValue'));
        }
      }

      return enqueue(async () => {
        if (!repo) throw new Error(t('connectFirst'));
        const team = rawTeams.find((t) => t.id === teamId);
        const hiddenReason = repo.listHiddenTeams().get(teamId);
        if (!team || hiddenReason === 'leave' || hiddenReason === 'disband' || hiddenReason === 'block') {
          throw new Error(t('teamNotFound'));
        }

        const prefs = repo.getPrefs(teamId);
        const nextPrefs = { ...prefs };

        if (changes.resting !== undefined) {
          nextPrefs.restingDate = changes.resting ? getToday() : null;
        }
        if (changes.collapsed !== undefined) {
          nextPrefs.collapsed = changes.collapsed;
        }
        if (changes.reminder !== undefined) {
          if (changes.reminder) {
            if (team.phase === 'ended') {
              throw new Error(t('endedCannotEnableReminder'));
            }
            const binding = repo.getBinding(teamId);
            if (!binding || binding.stopped) {
              throw new Error(t('bindProjectBeforeReminder'));
            }
            const getEntity = deps.getProjectEntity ?? ((pid) => projectRepo.getEntity(pid));
            const project = getEntity(binding.projectId);
            if (!project || project.status !== 'active') {
              throw new Error(t('projectNotActiveReminder'));
            }
            const validity = isBoundProjectStillValid(binding, team.rule, getToday());
            if (!validity.valid) {
              throw new Error(validity.reason);
            }
            if (!project.reminders.some((slot) => slot.enabled)) {
              throw new Error(t('projectNoReminderTime'));
            }
          }
          nextPrefs.reminder = changes.reminder;
        }

        repo.savePrefs(nextPrefs);
        rebuildState({});
        if (changes.resting !== undefined || changes.reminder !== undefined) {
          kickReminders();
        }
      });
    },
  };
}
