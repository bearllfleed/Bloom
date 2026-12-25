/**
 * 搭子小窝 V2 客户端核心实现（实现 NestClient 契约）：
 * - 连接受 __DEV__ / development variant / HTTPS 或本机回环 HTTP 门控（沿用 resolveDaziConfig 仅换 /v2/dazi）
 * - 身份码仅驻内存；每账号独立 SQLite（与 V1 完全隔离），按数据集标识校验防备份还原串号
 * - 只同步已授权的当前北京自然日汇总，不传备注/心情/健康关联/历史明细；本地归属日不同于北京日时不误发历史进度
 * - 跨组复用同一个本机项目时校验 Pro 权益，加入已有分享行时校验同 kind；一次记录同步所有已授权小窝
 * - 撤权优先（unshare / leave / disband / deleteAccount）、离线防重复与过期清理、并发去重与不可变状态
 */
import { AppState } from 'react-native';

import type { DaziDb, DaziStorageProvider } from '@/data/dazi/db';
import { defaultNestStorage } from '@/data/dazi/nestDb';
import { queryNestDailyBounds, queryNestDailyCounts } from '@/data/dazi/nestQuery';
import { NestAccountRepo, type NestOutboxRecord, type StoredNestBinding } from '@/data/dazi/nestRepo';
import { DAZI_DATASET_KEY, daziRestoreGate } from '@/data/dazi/restoreGate';
import { metaRepo } from '@/data/repositories/metaRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import { aliases } from '@/domain/dazi/contract';
import {
  encouragements,
  MAX_CUSTOM_MESSAGE_LEN,
  type AudienceScope,
  type LocalShare,
  type Nest,
  type NestAction,
  type NestBinding,
  type NestChoice,
  type NestClient,
  type NestCommand,
  type NestReply,
  type NestState,
  type Participant,
  type ProjectKind,
  type PublishItem,
  type ShareInfo,
  type Snapshot,
  type Visibility,
} from '@/domain/dazi/nest';
import { beijingDate } from '@/domain/dazi/rules';
import { ruleOn } from '@/domain/rule';
import type { LocalDate, ProjectEntity, WeekStart } from '@/domain/types';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { events, type DataEvent } from '@/services/events';
import { waterBinding } from '@/services/healthWaterService';
import { usePrefs } from '@/stores/prefsStore';
import { newId } from '@/utils/id';

import type { DaziConfig } from './config';
import { resolveNestConfig } from './nestConfig';
import {
  computeProjectSnapshot,
  isBoundProjectStillValid,
  isSameSnapshot,
  listNestChoices,
  MAX_PET_NAME_LEN,
  MAX_PROJECT_NAME_LEN,
  MAX_TEAM_NAME_LEN,
  projectKindOf,
  stripSnapshotForVisibility,
  validateBoundedText,
  validateProjectUnit,
} from './nestProjection';
import { NestTransportError, postNestCommand } from './nestTransport';
import type { FetchLike } from './transport';

const t = (key: string, opts?: Record<string, unknown>) =>
  translate(`service.nestLegacy.${key}`, { ns: 'dazi', ...opts });
const tProj = (key: string) => translate(`service.nestProjection.${key}`, { ns: 'dazi' });

const RETRY_DELAYS_MS = [2000, 5000, 15_000, 30_000, 60_000] as const;
const MAX_PUBLISH_ITEMS = 50;

export interface NestClientDeps {
  resolveConfig?: () => DaziConfig;
  storage?: DaziStorageProvider;
  fetchImpl?: FetchLike;
  getNow?: () => number;
  getToday?: () => LocalDate;
  getWeekStart?: () => WeekStart;
  subscribeEvents?: (listener: (event: DataEvent) => void) => () => void;
  subscribeClock?: (listener: () => void) => () => void;
  subscribeAppState?: (listener: (nextState: string) => void) => () => void;
  readDatasetKey?: () => string | null;
  ensureDatasetKey?: () => string;
  listProjectEntities?: () => ProjectEntity[];
  getProjectEntity?: (projectId: string) => ProjectEntity | null;
  getWaterProjectId?: () => string | undefined;
  readDailyCounts?: (projectId: string, fromDate: LocalDate, toDate: LocalDate) => ReadonlyMap<LocalDate, number>;
  makeId?: () => string;
}

function defaultSubscribeAppState(listener: (nextState: string) => void): () => void {
  if (!AppState || typeof AppState.addEventListener !== 'function') {
    return () => {};
  }
  const sub = AppState.addEventListener('change', listener);
  return () => sub.remove();
}

export function defaultEnsureDatasetKey(): string {
  const existing = metaRepo.get(DAZI_DATASET_KEY);
  if (existing) return existing;
  const created = newId();
  metaRepo.setOnce(DAZI_DATASET_KEY, created);
  return metaRepo.get(DAZI_DATASET_KEY) ?? created;
}

function rowKey(nestId: string, rowId: string): string {
  return `${nestId}::${rowId}`;
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
  } else {
    for (const val of Object.values(value as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return Object.freeze(value);
}

function cloneNest(nest: Nest): Nest {
  return {
    ...nest,
    members: nest.members.map((m) => ({ ...m })),
    rows: nest.rows.map((r) => ({
      id: r.id,
      ...(r.template ? { template: r.template } : {}),
      participants: r.participants.map((p) => ({
        ...p,
        ...(p.progress
          ? {
              progress: {
                date: p.progress.date,
                percent: p.progress.percent,
                ...(p.progress.detail ? { detail: { ...p.progress.detail } } : {}),
              },
            }
          : {}),
      })),
    })),
    messages: nest.messages.map((m) => ({ ...m })),
  };
}

function buildVisibleNests(
  rawNests: readonly Nest[],
  hidden: readonly { nestId: string; rowId: string; reason: string }[],
  hasDeleteAccount: boolean,
): Nest[] {
  if (hasDeleteAccount) return [];
  const hiddenNestIds = new Set<string>();
  const hiddenRowKeys = new Set<string>();
  for (const h of hidden) {
    if (h.rowId === '') hiddenNestIds.add(h.nestId);
    else hiddenRowKeys.add(rowKey(h.nestId, h.rowId));
  }

  const visible: Nest[] = [];
  for (const nest of rawNests) {
    if (hiddenNestIds.has(nest.id)) continue;
    const cloned = cloneNest(nest);
    if (hiddenRowKeys.size > 0) {
      cloned.rows = cloned.rows
        .map((row) => {
          if (!hiddenRowKeys.has(rowKey(nest.id, row.id))) return row;
          return {
            ...row,
            participants: row.participants.filter((p) => p.memberId !== nest.me),
          };
        })
        .filter((row) => row.participants.length > 0);
    }
    visible.push(cloned);
  }
  return visible;
}

function buildVisibleBindings(
  currentRepo: NestAccountRepo,
  hidden: readonly { nestId: string; rowId: string; reason: string }[],
  hasDeleteAccount: boolean,
): NestBinding[] {
  if (hasDeleteAccount) return [];
  const hiddenNestIds = new Set<string>();
  const hiddenRowKeys = new Set<string>();
  for (const h of hidden) {
    if (h.rowId === '') hiddenNestIds.add(h.nestId);
    else hiddenRowKeys.add(rowKey(h.nestId, h.rowId));
  }
  const outboxKeys = new Set(currentRepo.listOutbox().map((o) => rowKey(o.nestId, o.rowId)));
  const revocations = currentRepo.listRevocations();

  const result: NestBinding[] = [];
  for (const b of currentRepo.listBindings()) {
    const k = rowKey(b.nestId, b.rowId);
    if (hiddenNestIds.has(b.nestId) || hiddenRowKeys.has(k)) continue;
    const hasRev = revocations.some(
      (r) => r.command.type === 'deleteAccount' || (r.nestId === b.nestId && (!r.rowId || r.rowId === b.rowId)),
    );
    if (hasRev) continue;

    const pending = (!b.stopped && outboxKeys.has(k)) || b.pending;
    result.push({
      projectId: b.projectId,
      nestId: b.nestId,
      rowId: b.rowId,
      visibility: b.visibility,
      ...(pending && !b.stopped ? { pending: true } : {}),
      ...(b.stopped ? { stopped: true } : {}),
    });
  }
  return result;
}

export function createNestClient(deps: NestClientDeps = {}): NestClient {
  const getConfig = deps.resolveConfig ?? (() => resolveNestConfig());
  const storage = deps.storage ?? defaultNestStorage;
  const fetchImpl = deps.fetchImpl;
  const getNow = deps.getNow ?? (() => clock.now());
  const getToday = deps.getToday ?? (() => clock.today());
  const getWeekStart = deps.getWeekStart ?? (() => usePrefs.getState().weekStart);
  const subscribeEvents = deps.subscribeEvents ?? ((l) => events.subscribe(l));
  const subscribeClock = deps.subscribeClock ?? ((l) => clock.subscribe(l));
  const subscribeAppState = deps.subscribeAppState ?? defaultSubscribeAppState;
  const readDatasetKey = deps.readDatasetKey ?? (() => metaRepo.get(DAZI_DATASET_KEY));
  const ensureDatasetKey = deps.ensureDatasetKey ?? defaultEnsureDatasetKey;
  const listEntities = deps.listProjectEntities ?? (() => projectRepo.listEntities());
  const getEntity = deps.getProjectEntity ?? ((id: string) => projectRepo.getEntity(id));
  const getWaterId = deps.getWaterProjectId ?? (() => waterBinding()?.projectId);
  const readCounts =
    deps.readDailyCounts ??
    ((projectId: string, fromDate: LocalDate, toDate: LocalDate) => queryNestDailyCounts(projectId, fromDate, toDate));
  const makeId = deps.makeId ?? (() => newId());

  const listeners = new Set<() => void>();

  let state: NestState = deepFreeze({
    configured: getConfig().configured,
    connected: false,
    offline: false,
    busy: false,
    pro: false,
    allowReminders: true,
    nests: [],
    bindings: [],
  });

  let endpoint: string | null = null;
  let token: string | null = null;
  let subject: string | null = null;
  let db: DaziDb | null = null;
  let repo: NestAccountRepo | null = null;
  let rawNests: Nest[] = [];
  let rawPro = false;
  let rawAllowReminders = true;
  let sessionGen = 0;
  let restoreGen = 0;
  let globalRevokeGen = 0;
  let urgentDeleteAccount = false;
  const urgentStoppedNests = new Set<string>();
  const urgentStoppedRows = new Set<string>();
  const nestRevokeGen = new Map<string, number>();
  const rowRevokeGen = new Map<string, number>();
  const completedRevocationReplies = new Map<string, NestReply>();
  let queue: Promise<void> = Promise.resolve();
  let refreshInFlight: { gen: number; promise: Promise<void> } | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;
  let scanScheduled = false;
  let pendingScanProjects: Set<string> | 'all' | null = null;
  let unsubEvents: (() => void) | null = null;
  let unsubClock: (() => void) | null = null;
  let unsubAppState: (() => void) | null = null;
  let unsubRestore: (() => void) | null = null;

  function bumpNestRevokeGen(nestId: string): void {
    nestRevokeGen.set(nestId, (nestRevokeGen.get(nestId) ?? 0) + 1);
  }

  function bumpRowRevokeGen(nestId: string, rowId: string): void {
    const k = rowKey(nestId, rowId);
    rowRevokeGen.set(k, (rowRevokeGen.get(k) ?? 0) + 1);
  }

  function invalidateRefreshInFlight(): void {
    refreshInFlight = null;
  }

  function markUrgentRevocation(command: NestCommand): void {
    if (command.type === 'deleteAccount') {
      urgentDeleteAccount = true;
      globalRevokeGen += 1;
      return;
    }
    if (command.type === 'leave' || command.type === 'disband') {
      urgentStoppedNests.add(command.nestId);
      bumpNestRevokeGen(command.nestId);
      return;
    }
    if (command.type === 'unshare') {
      urgentStoppedRows.add(rowKey(command.nestId, command.rowId));
      bumpRowRevokeGen(command.nestId, command.rowId);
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
    if (!token || !repo || retryTimer || daziRestoreGate.isBlocked()) return;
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

  function rebuildState(patch: Partial<Pick<NestState, 'connected' | 'offline' | 'busy' | 'error'>> = {}): void {
    const cfg = getConfig();
    const nextConnected = patch.connected ?? state.connected;
    const nextOffline = patch.offline ?? state.offline;
    const nextBusy = patch.busy ?? state.busy;
    const nextError = 'error' in patch ? patch.error : state.error;

    if (!nextConnected || !repo) {
      state = deepFreeze({
        configured: cfg.configured,
        connected: false,
        offline: false,
        busy: nextBusy,
        pro: false,
        allowReminders: true,
        ...(nextError ? { error: nextError } : {}),
        nests: [],
        bindings: [],
      });
      emit();
      return;
    }

    const revocations = repo.listRevocations();
    const hidden = repo.listHidden();
    const hasDeleteAccount = revocations.some((r) => r.command.type === 'deleteAccount');
    const nests = buildVisibleNests(rawNests, hidden, hasDeleteAccount);
    const bindings = buildVisibleBindings(repo, hidden, hasDeleteAccount);

    state = deepFreeze({
      configured: cfg.configured,
      connected: true,
      offline: nextOffline,
      busy: nextBusy,
      pro: rawPro,
      allowReminders: rawAllowReminders,
      ...(nextError ? { error: nextError } : {}),
      nests,
      bindings,
    });
    emit();
  }

  function cleanupSession(preserveError?: string): void {
    sessionGen += 1;
    invalidateRefreshInFlight();
    clearRetryTimer();
    retryAttempt = 0;
    scanScheduled = false;
    pendingScanProjects = null;

    if (unsubEvents) {
      unsubEvents();
      unsubEvents = null;
    }
    if (unsubClock) {
      unsubClock();
      unsubClock = null;
    }
    if (unsubAppState) {
      unsubAppState();
      unsubAppState = null;
    }
    if (unsubRestore) {
      unsubRestore();
      unsubRestore = null;
    }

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
    rawNests = [];
    rawPro = false;
    rawAllowReminders = true;
    urgentStoppedNests.clear();
    urgentStoppedRows.clear();
    urgentDeleteAccount = false;
    globalRevokeGen += 1;
    nestRevokeGen.clear();
    rowRevokeGen.clear();
    completedRevocationReplies.clear();

    rebuildState({
      connected: false,
      offline: false,
      busy: false,
      error: preserveError,
    });
  }

  function ensureDatasetConsistency(currentRepo: NestAccountRepo): string {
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

  function findServerParticipant(nests: readonly Nest[], nestId: string, rowId: string): Participant | undefined {
    const nest = nests.find((n) => n.id === nestId);
    if (!nest) return undefined;
    const row = nest.rows.find((r) => r.id === rowId);
    if (!row) return undefined;
    return row.participants.find((p) => p.memberId === nest.me);
  }

  function reconcileWithReply(currentRepo: NestAccountRepo, reply: NestReply): void {
    rawNests = reply.nests;
    rawPro = reply.pro;
    rawAllowReminders = reply.allowReminders;

    const serverNestIds = new Set(reply.nests.map((n) => n.id));
    const ownKeyMap = new Map<string, string>();
    for (const entry of reply.ownKeys) {
      ownKeyMap.set(rowKey(entry.nestId, entry.rowId), entry.key);
    }

    for (const h of currentRepo.listHidden()) {
      if (h.rowId === '' && !serverNestIds.has(h.nestId)) {
        currentRepo.unhide(h.nestId, '');
      } else if (h.rowId !== '' && !ownKeyMap.has(rowKey(h.nestId, h.rowId))) {
        currentRepo.unhide(h.nestId, h.rowId);
      }
    }

    const boundKeys = new Set<string>();
    for (const binding of currentRepo.listBindings()) {
      const k = rowKey(binding.nestId, binding.rowId);
      const serverKey = ownKeyMap.get(k);
      const serverPart = findServerParticipant(reply.nests, binding.nestId, binding.rowId);
      const localKey = currentRepo.getProjectKey(binding.projectId);

      if (!serverKey || !serverPart || !localKey || localKey !== serverKey) {
        currentRepo.clearBinding(binding.nestId, binding.rowId);
        continue;
      }

      boundKeys.add(k);
      const nextRev = Math.max(binding.lastRevision, serverPart.revision);
      const visChanged = serverPart.visibility !== binding.visibility;
      if (visChanged || nextRev !== binding.lastRevision) {
        const nextBinding: StoredNestBinding = {
          ...binding,
          lastRevision: nextRev,
          visibility: serverPart.visibility,
          sharedName: serverPart.visibility === 'private' ? null : serverPart.name,
          sharedKind: serverPart.visibility === 'private' ? null : serverPart.kind,
          ...(serverPart.visibility !== 'detail' ? { confirmedDetail: null, attemptedDetail: null } : {}),
        };
        if (serverPart.visibility === 'detail' && !serverPart.progress?.detail) {
          nextBinding.confirmedDetail = null;
        }
        currentRepo.saveBinding(nextBinding);
      }
    }

    // 若之前因网络中断丢了 publish 回执，按本账号自己的 project_keys 恢复绑定（绝不跨账号或还原后自动转授权）
    if (daziRestoreGate.isBlocked()) return;
    const hiddenSet = new Set(
      currentRepo.listHidden().map((h) => (h.rowId === '' ? h.nestId : rowKey(h.nestId, h.rowId))),
    );
    const today = getToday();
    const healthId = getWaterId();
    for (const entry of reply.ownKeys) {
      const k = rowKey(entry.nestId, entry.rowId);
      if (boundKeys.has(k)) continue;
      if (hiddenSet.has(entry.nestId) || hiddenSet.has(k)) continue;
      if (urgentDeleteAccount || urgentStoppedNests.has(entry.nestId)) continue;
      const revocations = currentRepo.listRevocations();
      if (
        revocations.some(
          (r) =>
            r.command.type === 'deleteAccount' || (r.nestId === entry.nestId && (!r.rowId || r.rowId === entry.rowId)),
        )
      ) {
        continue;
      }
      const projectId = currentRepo.findProjectIdByKey(entry.key);
      if (!projectId) continue;
      const project = getEntity(projectId);
      const serverPart = findServerParticipant(reply.nests, entry.nestId, entry.rowId);
      if (!project || !serverPart) continue;
      if (healthId === projectId) continue;
      if (project.status === 'paused' || project.status === 'graduated') continue;
      const kind = projectKindOf(project, today);
      if (serverPart.visibility !== 'private' && serverPart.kind !== kind) continue;

      urgentStoppedRows.delete(k);

      const serverProg = serverPart.progress;
      currentRepo.saveBinding({
        nestId: entry.nestId,
        rowId: entry.rowId,
        projectId,
        projectKey: entry.key,
        visibility: serverPart.visibility,
        sharedName: serverPart.visibility === 'private' ? null : serverPart.name,
        sharedKind: serverPart.visibility === 'private' ? null : serverPart.kind,
        lastRevision: serverPart.revision,
        confirmedDate: serverProg ? serverProg.date : null,
        confirmedPercent: serverProg ? serverProg.percent : null,
        confirmedDetail: serverPart.visibility === 'detail' && serverProg?.detail ? serverProg.detail : null,
        attemptedDate: null,
        attemptedPercent: null,
        attemptedDetail: null,
        pending: false,
        stopped: false,
      });
    }
  }

  async function flushPendingRevocations(
    gen: number,
  ): Promise<{ ok: boolean; hadNetworkSuccess: boolean; error?: string }> {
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
        const reply = await postNestCommand(endpoint, token, item.id, item.command, fetchImpl);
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
        reconcileWithReply(repo, reply);
      } catch (err) {
        if (err instanceof NestTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          throw err;
        }
        if (
          err instanceof NestTransportError &&
          (err.kind === 'invalid' || err.kind === 'forbidden' || err.kind === 'conflict' || err.kind === 'gone')
        ) {
          // 服务端已明确不存在或成员已被移除时，不再卡死后续撤回或同步
          hadNetworkSuccess = true;
          repo.deleteRevocation(item.id);
          continue;
        }
        const isNet = err instanceof NestTransportError && err.kind === 'network';
        if (isNet) scheduleRetry();
        const msg = t('stoppedPendingRevocation');
        rebuildState({
          offline: isNet ? true : state.offline,
          error: msg,
        });
        return { ok: false, hadNetworkSuccess, error: msg };
      }
    }
    return { ok: true, hadNetworkSuccess };
  }

  function dropExpiredOutbox(currentRepo: NestAccountRepo, serverToday: string): void {
    for (const item of currentRepo.listOutbox()) {
      if (item.progress.date !== serverToday) {
        currentRepo.deleteOutbox(item.nestId, item.rowId);
      }
    }
  }

  function scanBindingsIntoOutbox(
    currentRepo: NestAccountRepo,
    targetProjectIds?: ReadonlySet<string>,
    forceRows?: ReadonlySet<string>,
  ): { stoppedReason?: string } {
    if (daziRestoreGate.isBlocked() || urgentDeleteAccount) return {};
    ensureDatasetConsistency(currentRepo);

    const revocations = currentRepo.listRevocations();
    if (revocations.some((r) => r.command.type === 'deleteAccount')) return {};

    const now = getNow();
    const serverToday = beijingDate(now);
    const localToday = getToday();
    const weekStart = getWeekStart();
    const healthId = getWaterId();

    dropExpiredOutbox(currentRepo, serverToday);

    let stoppedReason: string | undefined;
    const nestIds = new Set(rawNests.map((n) => n.id));
    const dateMismatch = localToday !== serverToday;

    for (const binding of currentRepo.listBindings()) {
      const k = rowKey(binding.nestId, binding.rowId);
      if (targetProjectIds && !targetProjectIds.has(binding.projectId)) continue;

      if (
        !nestIds.has(binding.nestId) ||
        binding.stopped ||
        urgentStoppedNests.has(binding.nestId) ||
        urgentStoppedRows.has(k)
      ) {
        if (binding.stopped || urgentStoppedNests.has(binding.nestId) || urgentStoppedRows.has(k)) {
          currentRepo.deleteOutbox(binding.nestId, binding.rowId);
        }
        continue;
      }

      if (revocations.some((r) => r.nestId === binding.nestId && (!r.rowId || r.rowId === binding.rowId))) {
        currentRepo.deleteOutbox(binding.nestId, binding.rowId);
        continue;
      }

      let project: ProjectEntity | null;
      try {
        project = getEntity(binding.projectId);
      } catch {
        continue;
      }

      const validity = isBoundProjectStillValid({
        binding,
        project,
        healthProjectId: healthId,
        today: localToday,
      });
      if (!validity.valid) {
        currentRepo.stopBinding(binding.nestId, binding.rowId);
        urgentStoppedRows.add(k);
        bumpRowRevokeGen(binding.nestId, binding.rowId);
        stoppedReason = stoppedReason ?? validity.reason;
        continue;
      }

      // 本地归属日与北京日不一致时，绝不把历史归属日冒充为北京今日，也不发过期/未来日期引发重试循环
      if (dateMismatch) {
        currentRepo.deleteOutbox(binding.nestId, binding.rowId);
        continue;
      }

      let counts: ReadonlyMap<LocalDate, number>;
      try {
        const bounds = queryNestDailyBounds(project!, serverToday, weekStart);
        counts = readCounts(binding.projectId, bounds.minDate, bounds.maxDate);
      } catch {
        stoppedReason = stoppedReason ?? t('readLocalRecordsFailed');
        continue;
      }

      const computed = computeProjectSnapshot({
        project: project!,
        date: serverToday,
        weekStart,
        dailyCounts: counts,
      });
      if (!computed.ok) {
        currentRepo.stopBinding(binding.nestId, binding.rowId);
        urgentStoppedRows.add(k);
        bumpRowRevokeGen(binding.nestId, binding.rowId);
        stoppedReason = stoppedReason ?? computed.error;
        continue;
      }

      const nextSnapshot = stripSnapshotForVisibility(computed.snapshot, binding.visibility);
      const existingOutbox = currentRepo.getOutbox(binding.nestId, binding.rowId);

      if (
        existingOutbox &&
        existingOutbox.progress.date === serverToday &&
        isSameSnapshot(existingOutbox.progress, nextSnapshot)
      ) {
        continue;
      }

      const confirmedSnap: Snapshot | null =
        binding.confirmedDate === serverToday && binding.confirmedPercent !== null
          ? {
              date: binding.confirmedDate,
              percent: binding.confirmedPercent,
              ...(binding.visibility === 'detail' && binding.confirmedDetail
                ? { detail: binding.confirmedDetail }
                : {}),
            }
          : null;

      const attemptedSnap: Snapshot | null =
        binding.attemptedDate === serverToday && binding.attemptedPercent !== null
          ? {
              date: binding.attemptedDate,
              percent: binding.attemptedPercent,
              ...(binding.visibility === 'detail' && binding.attemptedDetail
                ? { detail: binding.attemptedDetail }
                : {}),
            }
          : null;

      if (
        confirmedSnap &&
        isSameSnapshot(confirmedSnap, nextSnapshot) &&
        (!attemptedSnap || isSameSnapshot(attemptedSnap, nextSnapshot))
      ) {
        if (existingOutbox && !existingOutbox.attempted) {
          currentRepo.deleteOutbox(binding.nestId, binding.rowId);
        }
        continue;
      }

      const isForced = Boolean(forceRows?.has(k));
      if (
        !isForced &&
        !confirmedSnap &&
        !attemptedSnap &&
        nextSnapshot.percent === 0 &&
        (nextSnapshot.detail?.value ?? 0) === 0
      ) {
        if (existingOutbox && !existingOutbox.attempted) {
          currentRepo.deleteOutbox(binding.nestId, binding.rowId);
        }
        continue;
      }

      const serverRev = findServerParticipant(rawNests, binding.nestId, binding.rowId)?.revision ?? 0;
      const nextRevision = Math.max(binding.lastRevision, serverRev) + 1;
      if (!Number.isSafeInteger(nextRevision) || nextRevision < 1) {
        continue;
      }

      const outboxItem: NestOutboxRecord = {
        nestId: binding.nestId,
        rowId: binding.rowId,
        requestId: makeId(),
        revision: nextRevision,
        progress: nextSnapshot,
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
  ): Promise<{ ok: boolean; hadNetworkSuccess: boolean; rejectedError?: string; networkError?: string }> {
    if (!repo || !endpoint || !token || daziRestoreGate.isBlocked() || urgentDeleteAccount) {
      return { ok: false, hadNetworkSuccess: false };
    }
    const revocations = repo.listRevocations();
    if (revocations.some((r) => r.command.type === 'deleteAccount')) {
      return { ok: false, hadNetworkSuccess: false };
    }

    let hadNetworkSuccess = false;
    let rejectedError: string | undefined;
    const serverToday = beijingDate(getNow());
    const localToday = getToday();
    const healthId = getWaterId();
    const nestIds = new Set(rawNests.map((n) => n.id));
    const items = repo.listOutbox();

    for (const item of items) {
      if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked() || urgentDeleteAccount) {
        return { ok: false, hadNetworkSuccess, rejectedError };
      }
      const k = rowKey(item.nestId, item.rowId);
      if (
        urgentStoppedNests.has(item.nestId) ||
        urgentStoppedRows.has(k) ||
        revocations.some((r) => r.nestId === item.nestId && (!r.rowId || r.rowId === item.rowId))
      ) {
        repo.deleteOutbox(item.nestId, item.rowId);
        continue;
      }

      // 过期或跨归属日条目直接清理，避免反复重试
      if (item.progress.date !== serverToday || localToday !== serverToday) {
        repo.deleteOutbox(item.nestId, item.rowId);
        continue;
      }

      const binding = repo.getBinding(item.nestId, item.rowId);
      if (!binding || binding.stopped || !nestIds.has(item.nestId)) {
        repo.deleteOutbox(item.nestId, item.rowId);
        continue;
      }

      let project: ProjectEntity | null;
      try {
        project = getEntity(binding.projectId);
      } catch {
        continue;
      }
      const validity = isBoundProjectStillValid({
        binding,
        project,
        healthProjectId: healthId,
        today: localToday,
      });
      if (!validity.valid) {
        repo.stopBinding(item.nestId, item.rowId);
        urgentStoppedRows.add(k);
        bumpRowRevokeGen(item.nestId, item.rowId);
        rejectedError = rejectedError ?? validity.reason;
        continue;
      }

      const payload = stripSnapshotForVisibility(item.progress, binding.visibility);
      const rGen = restoreGen;
      const gRevGen = globalRevokeGen;
      const nRevGen = nestRevokeGen.get(item.nestId) ?? 0;
      const rowRevGenVal = rowRevokeGen.get(k) ?? 0;

      repo.markOutboxAttempted(item.nestId, item.rowId);
      try {
        const reply = await postNestCommand(
          endpoint,
          token,
          item.requestId,
          {
            type: 'sync',
            nestId: item.nestId,
            rowId: item.rowId,
            revision: item.revision,
            progress: payload,
          },
          fetchImpl,
        );
        if (
          gen !== sessionGen ||
          rGen !== restoreGen ||
          gRevGen !== globalRevokeGen ||
          nRevGen !== (nestRevokeGen.get(item.nestId) ?? 0) ||
          rowRevGenVal !== (rowRevokeGen.get(k) ?? 0) ||
          urgentDeleteAccount ||
          urgentStoppedNests.has(item.nestId) ||
          urgentStoppedRows.has(k) ||
          !repo ||
          daziRestoreGate.isBlocked()
        ) {
          return { ok: false, hadNetworkSuccess, rejectedError };
        }
        hadNetworkSuccess = true;
        repo.commitOutboxSuccess(item.nestId, item.rowId, payload);
        reconcileWithReply(repo, reply);
      } catch (err) {
        if (gen !== sessionGen || !repo) return { ok: false, hadNetworkSuccess, rejectedError };
        if (err instanceof NestTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          throw err;
        }
        if (err instanceof NestTransportError && err.kind === 'network') {
          scheduleRetry();
          const msg = t('offlineSavedLocally');
          rebuildState({ offline: true, error: msg });
          return { ok: false, hadNetworkSuccess, rejectedError, networkError: msg };
        }
        if (err instanceof NestTransportError && err.kind === 'server') {
          scheduleRetry();
          rebuildState({ error: err.message });
          return { ok: false, hadNetworkSuccess, rejectedError: err.message, networkError: err.message };
        }
        if (err instanceof NestTransportError && err.kind === 'forbidden') {
          hadNetworkSuccess = true;
          repo.stopBinding(item.nestId, item.rowId);
          repo.clearAttempted(item.nestId, item.rowId);
          rejectedError = err.message;
          try {
            const listReply = await postNestCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
            if (gen === sessionGen && repo && !daziRestoreGate.isBlocked()) {
              reconcileWithReply(repo, listReply);
            }
          } catch {
            // 保留已拦截错误提示
          }
          rebuildState({ offline: false, error: rejectedError });
          continue;
        }
        // 409/400/404 等业务或过期拒绝：删除当前过期/冲突条目，避免反复重试，必要时刷新版本
        hadNetworkSuccess = true;
        repo.deleteOutbox(item.nestId, item.rowId);
        repo.clearAttempted(item.nestId, item.rowId);
        rejectedError = err instanceof Error ? err.message : t('syncRejected');
        if (err instanceof NestTransportError && err.kind === 'conflict') {
          try {
            const listReply = await postNestCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
            if (gen === sessionGen && repo && !daziRestoreGate.isBlocked()) {
              reconcileWithReply(repo, listReply);
            }
          } catch {
            // 忽略刷新失败
          }
        }
        rebuildState({ offline: false, error: rejectedError });
      }
    }

    return { ok: true, hadNetworkSuccess, rejectedError };
  }

  async function performRescanAndFlush(gen: number, targetProjectIds?: ReadonlySet<string>): Promise<void> {
    if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked() || urgentDeleteAccount) {
      return;
    }

    const revRes = await flushPendingRevocations(gen);
    if (!revRes.ok || gen !== sessionGen || !repo || urgentDeleteAccount) return;

    const scanRes = scanBindingsIntoOutbox(repo, targetProjectIds);
    rebuildState({});

    const flushRes = await flushOutbox(gen);
    if (!flushRes.ok || gen !== sessionGen || !repo) return;

    let hadNetworkSuccess = revRes.hadNetworkSuccess || flushRes.hadNetworkSuccess;
    let listError: string | undefined;

    if (state.offline && !hadNetworkSuccess) {
      const rGen = restoreGen;
      try {
        const reply = await postNestCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
        if (gen !== sessionGen || rGen !== restoreGen || !repo || daziRestoreGate.isBlocked()) return;
        reconcileWithReply(repo, reply);
        hadNetworkSuccess = true;
      } catch (err) {
        if (gen !== sessionGen || !repo) return;
        if (err instanceof NestTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          return;
        }
        if (err instanceof NestTransportError && err.kind === 'network') {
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
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function scheduleBackgroundScan(gen: number, projectId?: string): void {
    if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
    invalidateRefreshInFlight();
    if (projectId === undefined) {
      pendingScanProjects = 'all';
    } else if (pendingScanProjects !== 'all') {
      if (!pendingScanProjects) pendingScanProjects = new Set<string>();
      pendingScanProjects.add(projectId);
    }

    if (scanScheduled) return;
    scanScheduled = true;
    queueMicrotask(() => {
      const batch = pendingScanProjects;
      pendingScanProjects = null;
      scanScheduled = false;
      if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
      const targets = batch === 'all' || batch === null ? undefined : batch;
      void enqueue(async () => {
        if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
        await performRescanAndFlush(gen, targets);
      }).catch(() => {});
    });
  }

  function applyLocalRevocationImmediately(currentRepo: NestAccountRepo, command: NestCommand): void {
    switch (command.type) {
      case 'unshare': {
        currentRepo.stopBinding(command.nestId, command.rowId);
        currentRepo.clearBinding(command.nestId, command.rowId);
        currentRepo.hideRow(command.nestId, command.rowId, 'unshare');
        break;
      }
      case 'leave':
      case 'disband': {
        currentRepo.clearBindingsForNest(command.nestId);
        currentRepo.hideNest(command.nestId, command.type);
        break;
      }
      case 'deleteAccount': {
        currentRepo.clearAllBindings();
        for (const nest of rawNests) {
          currentRepo.hideNest(nest.id, 'deleteAccount');
        }
        break;
      }
      default:
        break;
    }
  }

  function registerLifecycleSubscriptions(gen: number): void {
    unsubRestore = daziRestoreGate.register({
      onBegin: () => {
        if (gen !== sessionGen) return;
        restoreGen += 1;
        invalidateRefreshInFlight();
        clearRetryTimer();
      },
      onEnd: (replaced: boolean) => {
        if (gen !== sessionGen || !repo || !token) return;
        invalidateRefreshInFlight();
        if (replaced) {
          const freshDataset = ensureDatasetKey();
          repo.invalidateDataset(freshDataset);
          rebuildState({ error: t('backupRestoredInvalidated') });
        } else {
          ensureDatasetConsistency(repo);
          scheduleBackgroundScan(gen);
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
              !urgentStoppedNests.has(b.nestId) &&
              !urgentStoppedRows.has(rowKey(b.nestId, b.rowId)),
          );
        if (!hasTarget) return;
        scheduleBackgroundScan(gen, event.projectId);
        return;
      }

      if (event.type === 'projectChanged') {
        const bound = repo
          .listBindings()
          .filter(
            (b) =>
              b.projectId === event.projectId &&
              !b.stopped &&
              !urgentStoppedNests.has(b.nestId) &&
              !urgentStoppedRows.has(rowKey(b.nestId, b.rowId)),
          );
        if (bound.length === 0) return;

        const localToday = getToday();
        const healthId = getWaterId();
        let stoppedNow: string | undefined;
        let project: ProjectEntity | null = null;
        try {
          project = getEntity(event.projectId);
        } catch {
          project = null;
        }
        for (const b of bound) {
          const v = isBoundProjectStillValid({
            binding: b,
            project,
            healthProjectId: healthId,
            today: localToday,
          });
          if (!v.valid) {
            repo.stopBinding(b.nestId, b.rowId);
            const rk = rowKey(b.nestId, b.rowId);
            urgentStoppedRows.add(rk);
            bumpRowRevokeGen(b.nestId, b.rowId);
            stoppedNow = stoppedNow ?? v.reason;
          }
        }
        if (stoppedNow) {
          rebuildState({ error: stoppedNow });
        }
        scheduleBackgroundScan(gen, event.projectId);
        return;
      }

      if (event.type === 'projectsChanged' || event.type === 'waterChanged') {
        if (event.type === 'waterChanged') {
          const localToday = getToday();
          const healthId = getWaterId();
          for (const b of repo.listBindings()) {
            if (b.stopped) continue;
            let project: ProjectEntity | null = null;
            try {
              project = getEntity(b.projectId);
            } catch {
              continue;
            }
            const v = isBoundProjectStillValid({
              binding: b,
              project,
              healthProjectId: healthId,
              today: localToday,
            });
            if (!v.valid) {
              repo.stopBinding(b.nestId, b.rowId);
              urgentStoppedRows.add(rowKey(b.nestId, b.rowId));
              bumpRowRevokeGen(b.nestId, b.rowId);
              rebuildState({ error: v.reason });
            }
          }
        }
        scheduleBackgroundScan(gen);
        return;
      }

      if (event.type === 'dataReplaced') {
        ensureDatasetConsistency(repo);
        scheduleBackgroundScan(gen);
      }
    });

    unsubClock = subscribeClock(() => {
      if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked() || urgentDeleteAccount) return;
      scheduleBackgroundScan(gen);
    });

    let lastAppState = 'active';
    unsubAppState = subscribeAppState((nextAppState) => {
      const prev = lastAppState;
      lastAppState = nextAppState;
      if (gen !== sessionGen || !repo) return;
      if (nextAppState === 'active' && prev !== 'active') {
        invalidateRefreshInFlight();
        void enqueue(async () => {
          if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) return;
          await performRescanAndFlush(gen);
          if (gen !== sessionGen || !repo || !endpoint || !token || daziRestoreGate.isBlocked()) return;
          if (repo.listRevocations().length > 0) return;
          try {
            const reply = await postNestCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
            if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) return;
            reconcileWithReply(repo, reply);
            await performRescanAndFlush(gen);
          } catch (err) {
            if (err instanceof NestTransportError && err.kind === 'auth') {
              cleanupSession(err.message);
            } else if (err instanceof NestTransportError && err.kind === 'network') {
              rebuildState({ offline: true, error: err.message });
              scheduleRetry();
            }
          }
        }).catch(() => {});
      }
    });
  }

  function validateAction(command: NestAction): void {
    switch (command.type) {
      case 'create': {
        if (command.alias !== undefined && !aliases.includes(command.alias as (typeof aliases)[number])) {
          throw new Error(t('selectPresetAlias'));
        }
        const nameRes = validateBoundedText(command.name, MAX_TEAM_NAME_LEN, tProj('labelTeamName'));
        if (!nameRes.ok) throw new Error(nameRes.error);
        if (command.pet !== 'cat' && command.pet !== 'dog') {
          throw new Error(t('selectCatOrDog'));
        }
        const petRes = validateBoundedText(command.petName, MAX_PET_NAME_LEN, tProj('labelPetName'));
        if (!petRes.ok) throw new Error(petRes.error);
        return;
      }
      case 'edit': {
        if (!command.nestId) throw new Error(t('selectNestToEdit'));
        const nameRes = validateBoundedText(command.name, MAX_TEAM_NAME_LEN, tProj('labelTeamName'));
        if (!nameRes.ok) throw new Error(nameRes.error);
        if (command.pet !== 'cat' && command.pet !== 'dog') {
          throw new Error(t('selectCatOrDog'));
        }
        const petRes = validateBoundedText(command.petName, MAX_PET_NAME_LEN, tProj('labelPetName'));
        if (!petRes.ok) throw new Error(petRes.error);
        return;
      }
      case 'invite':
      case 'revokeInvite':
      case 'leave':
      case 'disband': {
        if (!command.nestId) throw new Error(t('invalidNestId'));
        return;
      }
      case 'preview': {
        if (!command.token || !command.token.trim()) {
          throw new Error(t('enterInviteCode'));
        }
        return;
      }
      case 'join': {
        if (!command.token || !command.token.trim()) {
          throw new Error(t('inviteInvalidResend'));
        }
        if (command.alias !== undefined && !aliases.includes(command.alias as (typeof aliases)[number])) {
          throw new Error(t('selectPresetAlias'));
        }
        return;
      }
      case 'removeMember': {
        if (!command.nestId || !command.memberId) {
          throw new Error(t('invalidRemoveMemberParams'));
        }
        return;
      }
      case 'react': {
        if (!command.nestId || !command.rowId || !command.memberId) {
          throw new Error(t('invalidReactParams'));
        }
        if (
          command.reaction !== 'highFive' &&
          command.reaction !== 'flower' &&
          command.reaction !== 'remind' &&
          command.reaction !== 'petRemind' &&
          command.reaction !== 'encourage'
        ) {
          throw new Error(t('unsupportedReaction'));
        }
        if (command.text !== undefined) {
          const textRes = validateBoundedText(command.text, MAX_CUSTOM_MESSAGE_LEN, tProj('labelInteractText'));
          if (!textRes.ok) throw new Error(textRes.error);
        }
        if (command.reaction === 'encourage') {
          const hasPhrase = command.phrase !== undefined;
          if (
            hasPhrase &&
            (typeof command.phrase !== 'number' ||
              !Number.isInteger(command.phrase) ||
              command.phrase < 0 ||
              command.phrase >= encouragements.length)
          ) {
            throw new Error(t('invalidPresetEncouragement'));
          }
          if (!hasPhrase && command.text === undefined) {
            throw new Error(t('enterOrSelectEncouragement'));
          }
        }
        return;
      }
      case 'preferences': {
        if (typeof command.allowReminders !== 'boolean') {
          throw new Error(t('invalidReminderPref'));
        }
        return;
      }
      case 'list':
      case 'deleteAccount':
        return;
    }
  }

  async function executeRevocation(
    command:
      | { type: 'unshare'; nestId: string; rowId: string }
      | { type: 'leave' | 'disband'; nestId: string }
      | { type: 'deleteAccount' },
  ): Promise<NestReply> {
    if (!state.connected || !repo || !token || !endpoint) {
      throw new Error(t('connectFirst'));
    }
    invalidateRefreshInFlight();
    markUrgentRevocation(command);
    applyLocalRevocationImmediately(repo, command);
    const preRevocationId = makeId();
    const preNestId = 'nestId' in command ? command.nestId : null;
    const preRowId = command.type === 'unshare' ? command.rowId : null;
    repo.enqueueRevocation({
      id: preRevocationId,
      nestId: preNestId,
      rowId: preRowId,
      command,
      createdAt: getNow(),
    });
    rebuildState({ busy: true, error: undefined });

    return enqueue(async () => {
      const gen = sessionGen;
      const alreadyDone = completedRevocationReplies.get(preRevocationId);
      if (alreadyDone) {
        completedRevocationReplies.delete(preRevocationId);
        return alreadyDone;
      }
      if (!repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }

      const earlier = repo.listRevocations().filter((r) => r.id !== preRevocationId);
      for (const prev of earlier) {
        if (gen !== sessionGen || !repo || !endpoint || !token) {
          throw new Error(t('disconnectedRevocationQueued'));
        }
        try {
          const prevReply = await postNestCommand(endpoint, token, prev.id, prev.command, fetchImpl);
          if (gen !== sessionGen || !repo) throw new Error(t('sessionChangedRetry'));
          repo.deleteRevocation(prev.id);
          if (prev.command.type === 'deleteAccount') {
            const currentSubject = subject;
            repo.wipeAll();
            cleanupSession();
            if (currentSubject) {
              try {
                storage.remove(currentSubject);
              } catch {
                // 忽略清理失败
              }
            }
            return prevReply;
          }
          reconcileWithReply(repo, prevReply);
        } catch (err) {
          if (err instanceof NestTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          if (
            err instanceof NestTransportError &&
            (err.kind === 'invalid' || err.kind === 'forbidden' || err.kind === 'conflict' || err.kind === 'gone')
          ) {
            repo.deleteRevocation(prev.id);
            continue;
          }
          const isNet = err instanceof NestTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const msg = t('revocationQueued');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
          throw new Error(msg);
        }
      }

      try {
        const reply = await postNestCommand(endpoint, token, preRevocationId, command, fetchImpl);
        if (gen !== sessionGen || !repo) {
          throw new Error(t('connectionChangedRevocationRecorded'));
        }
        repo.deleteRevocation(preRevocationId);
        if (command.type === 'deleteAccount') {
          const currentSubject = subject;
          repo.wipeAll();
          cleanupSession();
          if (currentSubject) {
            try {
              storage.remove(currentSubject);
            } catch {
              // 忽略清理失败
            }
          }
          return reply;
        }
        reconcileWithReply(repo, reply);
        rebuildState({ offline: false, busy: false, error: undefined });
        return reply;
      } catch (err) {
        if (err instanceof NestTransportError && err.kind === 'auth') {
          cleanupSession(err.message);
          throw new Error(err.message);
        }
        if (
          err instanceof NestTransportError &&
          (err.kind === 'invalid' || err.kind === 'forbidden' || err.kind === 'conflict' || err.kind === 'gone')
        ) {
          repo.deleteRevocation(preRevocationId);
          if (command.type === 'disband') {
            repo.unhide(command.nestId, '');
            urgentStoppedNests.delete(command.nestId);
          }
          rebuildState({ offline: false, busy: false, error: err.message });
          throw new Error(err.message);
        }
        const isNet = err instanceof NestTransportError && err.kind === 'network';
        if (isNet) scheduleRetry();
        const msg = t('revocationQueued');
        rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
        throw new Error(msg);
      }
    });
  }

  return {
    getState(): NestState {
      const cfg = getConfig();
      if (cfg.configured !== state.configured) {
        if (!cfg.configured && state.connected) {
          cleanupSession();
        } else {
          state = deepFreeze({ ...state, configured: cfg.configured });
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
        let initialReply: NestReply;
        try {
          initialReply = await postNestCommand(targetEndpoint, trimmedCode, makeId(), { type: 'list' }, fetchImpl);
        } catch (err) {
          const message = err instanceof Error ? err.message : t('connectFailed');
          rebuildState({ connected: false, busy: false, error: message });
          throw new Error(message);
        }

        let openedDb: DaziDb | null = null;
        try {
          openedDb = storage.open(initialReply.subject);
          const accountRepo = new NestAccountRepo(openedDb);
          accountRepo.setMeta('subject', initialReply.subject);
          ensureDatasetConsistency(accountRepo);

          sessionGen += 1;
          const activeGen = sessionGen;
          db = openedDb;
          repo = accountRepo;
          endpoint = targetEndpoint;
          token = trimmedCode;
          subject = initialReply.subject;
          rawNests = initialReply.nests;
          rawPro = initialReply.pro;
          rawAllowReminders = initialReply.allowReminders;

          registerLifecycleSubscriptions(activeGen);
          reconcileWithReply(accountRepo, initialReply);
          rebuildState({ connected: true, offline: false, busy: true, error: undefined });

          const revRes = await flushPendingRevocations(activeGen);
          if (activeGen !== sessionGen || !repo) {
            throw new Error(t('accountAlreadyDeleted'));
          }
          let preservedError: string | undefined = revRes.error ?? daziRestoreGate.blockedReason() ?? undefined;
          if (revRes.ok && !daziRestoreGate.isBlocked()) {
            const scanRes = scanBindingsIntoOutbox(repo);
            const flushRes = await flushOutbox(activeGen);
            preservedError = flushRes.networkError ?? flushRes.rejectedError ?? scanRes.stoppedReason;
          }

          if (activeGen === sessionGen && repo) {
            const hasPendingRev = repo.listRevocations().length > 0;
            rebuildState({
              connected: true,
              busy: false,
              offline: hasPendingRev ? state.offline : Boolean(state.offline),
              error: hasPendingRev ? state.error : preservedError,
            });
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
      const activeGen = sessionGen;
      if (refreshInFlight && refreshInFlight.gen === activeGen) {
        return refreshInFlight.promise;
      }

      const promise = enqueue(async () => {
        if (activeGen !== sessionGen || !repo || !token || !endpoint) {
          throw new Error(t('connectFirst'));
        }
        clearRetryTimer();
        retryAttempt = 0;
        rebuildState({ busy: true });

        try {
          const revRes = await flushPendingRevocations(activeGen);
          if (activeGen !== sessionGen || !repo) {
            throw new Error(t('connectionLost'));
          }
          if (!revRes.ok) {
            rebuildState({ busy: false });
            throw new Error(revRes.error ?? t('pendingRevocationRetry'));
          }
          if (daziRestoreGate.isBlocked()) {
            const msg = t('restoringBackup');
            rebuildState({ busy: false, error: msg });
            throw new Error(msg);
          }

          const scan1 = scanBindingsIntoOutbox(repo);
          const flush1 = await flushOutbox(activeGen);
          if (activeGen !== sessionGen || !repo) {
            throw new Error(t('connectionLost'));
          }
          if (!flush1.ok) {
            rebuildState({ busy: false });
            throw new Error(flush1.networkError ?? flush1.rejectedError ?? t('syncProgressFailed'));
          }

          const reply = await postNestCommand(endpoint, token, makeId(), { type: 'list' }, fetchImpl);
          if (activeGen !== sessionGen || !repo || daziRestoreGate.isBlocked()) {
            rebuildState({ busy: false });
            throw new Error(t('connectionChangedRetry'));
          }

          reconcileWithReply(repo, reply);
          const scan2 = scanBindingsIntoOutbox(repo);
          const flush2 = await flushOutbox(activeGen);
          if (activeGen !== sessionGen || !repo) {
            throw new Error(t('connectionLost'));
          }
          if (!flush2.ok) {
            rebuildState({ busy: false });
            throw new Error(flush2.networkError ?? flush2.rejectedError ?? t('syncProgressFailed'));
          }

          const preserved = flush2.rejectedError ?? scan2.stoppedReason ?? flush1.rejectedError ?? scan1.stoppedReason;
          rebuildState({ offline: false, busy: false, error: preserved });
        } catch (err) {
          if (activeGen !== sessionGen) {
            throw new Error(err instanceof Error ? err.message : t('disconnected'));
          }
          if (err instanceof NestTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          const isNet = err instanceof NestTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const message = err instanceof Error ? err.message : t('refreshFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: message });
          throw new Error(message);
        }
      });

      refreshInFlight = { gen: activeGen, promise };
      try {
        return await promise;
      } finally {
        if (refreshInFlight?.promise === promise) {
          refreshInFlight = null;
        }
      }
    },

    projects(): NestChoice[] {
      let entities: ProjectEntity[];
      let healthId: string | undefined;
      try {
        entities = listEntities();
        healthId = getWaterId();
      } catch {
        return [];
      }
      return listNestChoices({
        entities,
        healthProjectId: healthId,
        today: getToday(),
        weekStart: getWeekStart(),
        readDailyCounts: (project, date, weekStart) => {
          const bounds = queryNestDailyBounds(project, date, weekStart);
          return readCounts(project.id, bounds.minDate, bounds.maxDate);
        },
      });
    },

    async send(command: NestAction, customRequestId?: string): Promise<NestReply> {
      if (!state.connected || !repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }
      if (!command || typeof command !== 'object' || !('type' in command)) {
        throw new Error(t('invalidCommand'));
      }
      const cmdType = (command as NestCommand).type;
      if (cmdType === 'publish' || cmdType === 'visibility' || cmdType === 'unshare' || cmdType === 'sync') {
        throw new Error(t('useDedicatedShareApi'));
      }

      validateAction(command);
      invalidateRefreshInFlight();

      if (command.type === 'deleteAccount') {
        return executeRevocation({ type: 'deleteAccount' });
      }
      if (command.type === 'leave' || command.type === 'disband') {
        return executeRevocation({ type: command.type, nestId: command.nestId });
      }

      return enqueue(async () => {
        const gen = sessionGen;
        if (!repo || !token || !endpoint) {
          throw new Error(t('connectFirst'));
        }
        const existingRevocations = repo.listRevocations();
        if (urgentDeleteAccount || existingRevocations.some((r) => r.command.type === 'deleteAccount')) {
          throw new Error(t('deleteAccountPending'));
        }
        if (
          'nestId' in command &&
          typeof command.nestId === 'string' &&
          existingRevocations.some((r) => r.nestId === command.nestId && !r.rowId)
        ) {
          throw new Error(t('nestPendingRevocation'));
        }

        if (existingRevocations.length > 0) {
          const revRes = await flushPendingRevocations(gen);
          if (!revRes.ok || gen !== sessionGen || !repo) {
            const msg = t('pendingRevocationRetryLater');
            rebuildState({ busy: false, error: msg });
            throw new Error(msg);
          }
        }

        rebuildState({ busy: true, error: undefined });
        const wireCommand: NestAction =
          command.type === 'preview' || command.type === 'join'
            ? { ...command, token: command.token.trim() }
            : command.type === 'create' || command.type === 'edit'
              ? { ...command, name: command.name.trim(), petName: command.petName.trim() }
              : command;

        try {
          const reply = await postNestCommand(endpoint, token, customRequestId ?? makeId(), wireCommand, fetchImpl);
          if (gen !== sessionGen || !repo) {
            throw new Error(t('disconnectedReconnect'));
          }
          if (
            wireCommand.type === 'join' &&
            reply.nestId &&
            !urgentDeleteAccount &&
            !repo
              .listRevocations()
              .some((r) => r.command.type === 'deleteAccount' || (r.nestId === reply.nestId && !r.rowId))
          ) {
            urgentStoppedNests.delete(reply.nestId);
            repo.unhide(reply.nestId, '');
          }
          reconcileWithReply(repo, reply);
          rebuildState({ offline: false, busy: false, error: undefined });
          return reply;
        } catch (err) {
          if (gen !== sessionGen) {
            throw new Error(err instanceof Error ? err.message : t('operationCancelled'));
          }
          if (err instanceof NestTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          const isNet = err instanceof NestTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const msg = err instanceof Error ? err.message : t('operationFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
          throw new Error(msg);
        }
      });
    },

    async publish(nestId: string, items: LocalShare[]): Promise<void> {
      if (!state.connected || !repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }
      if (!nestId) {
        throw new Error(t('invalidNestId'));
      }
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error(t('selectAtLeastOneProject'));
      }
      if (items.length > MAX_PUBLISH_ITEMS) {
        throw new Error(t('maxPublishItems', { max: MAX_PUBLISH_ITEMS }));
      }
      invalidateRefreshInFlight();

      return enqueue(async () => {
        const gen = sessionGen;
        if (!repo || !token || !endpoint) {
          throw new Error(t('connectFirst'));
        }
        if (daziRestoreGate.isBlocked()) {
          throw new Error(t('restoringBackup'));
        }
        const revocations = repo.listRevocations();
        if (urgentDeleteAccount || revocations.some((r) => r.command.type === 'deleteAccount')) {
          throw new Error(t('deleteAccountPendingNoShare'));
        }
        if (revocations.some((r) => r.nestId === nestId && !r.rowId)) {
          throw new Error(t('nestPendingRevocationNoShare'));
        }

        const nest = rawNests.find((n) => n.id === nestId);
        if (!nest) {
          throw new Error(t('nestNotFoundRefresh'));
        }

        const now = getNow();
        const localToday = getToday();
        const serverToday = beijingDate(now);
        const weekStart = getWeekStart();
        const healthId = getWaterId();
        const canAttachTodaySnapshot = localToday === serverToday;

        const existingBindings = repo.listBindings();
        const activeNestIds = new Set(rawNests.map((n) => n.id));

        const seenProjects = new Set<string>();
        const seenRows = new Set<string>();
        const prepared: {
          local: LocalShare;
          key: string;
          info: ShareInfo;
          kind: ProjectKind;
          name: string;
          progress?: Snapshot;
        }[] = [];

        for (const item of items) {
          if (!item || typeof item.projectId !== 'string' || !item.projectId) {
            throw new Error(t('selectLocalProject'));
          }
          if (item.visibility !== 'percent' && item.visibility !== 'detail' && item.visibility !== 'private') {
            throw new Error(t('invalidVisibility'));
          }
          if (seenProjects.has(item.projectId)) {
            throw new Error(t('duplicateShareInBatch'));
          }
          seenProjects.add(item.projectId);

          if (item.rowId !== undefined) {
            if (!item.rowId) {
              throw new Error(t('invalidRowId'));
            }
            if (seenRows.has(item.rowId)) {
              throw new Error(t('duplicateJoinRowInBatch'));
            }
            seenRows.add(item.rowId);
          }

          const existingInThisNest = existingBindings.find(
            (b) => b.nestId === nestId && b.projectId === item.projectId,
          );
          if (existingInThisNest) {
            throw new Error(existingInThisNest.stopped ? t('alreadyStoppedInNest') : t('alreadySharedInNest'));
          }

          const usedInOtherNest = existingBindings.some(
            (b) =>
              b.nestId !== nestId &&
              b.projectId === item.projectId &&
              !b.stopped &&
              activeNestIds.has(b.nestId) &&
              !revocations.some((r) => r.nestId === b.nestId && (!r.rowId || r.rowId === b.rowId)),
          );
          if (usedInOtherNest && !rawPro) {
            throw new Error(t('crossNestNeedsPro'));
          }

          const project = getEntity(item.projectId);
          if (!project) {
            throw new Error(t('projectNotFound'));
          }
          if (healthId === project.id) {
            throw new Error(t('healthCannotShare'));
          }
          if (project.status === 'paused') {
            throw new Error(t('pausedCannotShare'));
          }
          if (project.status === 'graduated') {
            throw new Error(t('graduatedCannotShare'));
          }

          const nameRes = validateBoundedText(project.name, MAX_PROJECT_NAME_LEN, tProj('labelProjectName'));
          if (!nameRes.ok) throw new Error(nameRes.error);
          const effectiveDate = localToday < project.startDate ? project.startDate : localToday;
          const rule = ruleOn(project.ruleVersions, effectiveDate);
          const unitRes = validateProjectUnit(project, rule);
          if (!unitRes.ok) throw new Error(unitRes.error);

          const kind = projectKindOf(project, localToday);

          if (item.rowId !== undefined) {
            const targetRow = nest.rows.find((r) => r.id === item.rowId);
            if (!targetRow) {
              throw new Error(t('targetRowNotFound'));
            }
            if (targetRow.participants.some((p) => p.memberId === nest.me)) {
              throw new Error(t('alreadyJoinedRow'));
            }
            const publicParticipants = targetRow.participants.filter((p) => p.visibility !== 'private');
            if (publicParticipants.length === 0) {
              throw new Error(t('privateRowNoJoin'));
            }
            const firstPublic = publicParticipants[0]!;
            if (firstPublic.kind !== kind) {
              throw new Error(t('sameKindRequiredToJoin'));
            }
          }

          const info: ShareInfo =
            item.visibility === 'private'
              ? { visibility: 'private' }
              : { visibility: item.visibility, name: nameRes.value, kind };

          let progress: Snapshot | undefined;
          if (canAttachTodaySnapshot) {
            const bounds = queryNestDailyBounds(project, serverToday, weekStart);
            const counts = readCounts(project.id, bounds.minDate, bounds.maxDate);
            const computed = computeProjectSnapshot({
              project,
              date: serverToday,
              weekStart,
              dailyCounts: counts,
            });
            if (!computed.ok) {
              throw new Error(computed.error);
            }
            progress = stripSnapshotForVisibility(computed.snapshot, item.visibility);
          }

          const key = repo.getOrCreateProjectKey(project.id, () => makeId());
          prepared.push({
            local: item,
            key,
            info,
            kind,
            name: nameRes.value,
            ...(progress ? { progress } : {}),
          });
        }

        if (revocations.length > 0) {
          const revRes = await flushPendingRevocations(gen);
          if (!revRes.ok || gen !== sessionGen || !repo) {
            throw new Error(t('completeRevocationBeforeShare'));
          }
        }

        const wireItems: PublishItem[] = prepared.map((p) => ({
          key: p.key,
          ...(p.local.rowId !== undefined ? { rowId: p.local.rowId } : {}),
          info: p.info,
          ...(p.progress ? { progress: p.progress } : {}),
        }));

        rebuildState({ busy: true, error: undefined });
        let reply: NestReply;
        try {
          reply = await postNestCommand(
            endpoint,
            token,
            makeId(),
            { type: 'publish', nestId, items: wireItems },
            fetchImpl,
          );
        } catch (err) {
          if (gen !== sessionGen) throw new Error(t('disconnected'));
          if (err instanceof NestTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          const isNet = err instanceof NestTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const msg = isNet ? t('offlineCannotShare') : err instanceof Error ? err.message : t('shareFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
          throw new Error(msg);
        }

        if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) {
          throw new Error(t('connectionChangedRefresh'));
        }

        ensureDatasetConsistency(repo);
        const remainingRevocations = repo.listRevocations();
        const hasGlobalRev =
          urgentDeleteAccount || remainingRevocations.some((r) => r.command.type === 'deleteAccount');
        const hasNestRev =
          urgentStoppedNests.has(nestId) || remainingRevocations.some((r) => r.nestId === nestId && !r.rowId);

        for (const p of prepared) {
          const matchedKey = reply.ownKeys.find((ok) => ok.nestId === nestId && ok.key === p.key);
          if (!matchedKey) continue;
          const k = rowKey(nestId, matchedKey.rowId);
          const hasRowRev = remainingRevocations.some((r) => r.nestId === nestId && r.rowId === matchedKey.rowId);
          if (!hasGlobalRev && !hasNestRev && !hasRowRev) {
            urgentStoppedRows.delete(k);
            repo.unhide(nestId, matchedKey.rowId);
          }
          const serverPart = findServerParticipant(reply.nests, nestId, matchedKey.rowId);
          repo.saveBinding({
            nestId,
            rowId: matchedKey.rowId,
            projectId: p.local.projectId,
            projectKey: p.key,
            visibility: p.local.visibility,
            sharedName: p.local.visibility === 'private' ? null : p.name,
            sharedKind: p.local.visibility === 'private' ? null : p.kind,
            lastRevision: serverPart?.revision ?? (p.progress ? 1 : 0),
            confirmedDate: p.progress ? p.progress.date : null,
            confirmedPercent: p.progress ? p.progress.percent : null,
            confirmedDetail: p.local.visibility === 'detail' && p.progress?.detail ? p.progress.detail : null,
            attemptedDate: null,
            attemptedPercent: null,
            attemptedDetail: null,
            pending: false,
            stopped: false,
          });
        }

        reconcileWithReply(repo, reply);
        rebuildState({ offline: false, busy: false, error: undefined });
      });
    },

    async setVisibility(
      nestId: string,
      rowId: string,
      visibility: Visibility,
      audienceScope?: AudienceScope,
    ): Promise<void> {
      if (!state.connected || !repo || !token || !endpoint) {
        throw new Error(t('connectFirst'));
      }
      if (!nestId || !rowId) {
        throw new Error(t('invalidShareId'));
      }
      if (visibility !== 'percent' && visibility !== 'detail' && visibility !== 'private') {
        throw new Error(t('invalidVisibility'));
      }
      invalidateRefreshInFlight();

      return enqueue(async () => {
        const gen = sessionGen;
        if (!repo || !token || !endpoint) {
          throw new Error(t('connectFirst'));
        }
        if (daziRestoreGate.isBlocked()) {
          throw new Error(t('restoringBackup'));
        }
        const revocations = repo.listRevocations();
        if (
          urgentDeleteAccount ||
          revocations.some(
            (r) => r.command.type === 'deleteAccount' || (r.nestId === nestId && (!r.rowId || r.rowId === rowId)),
          )
        ) {
          throw new Error(t('pendingRevocationNoVisibility'));
        }

        const binding = repo.getBinding(nestId, rowId);
        const nest = rawNests.find((n) => n.id === nestId);
        const row = nest?.rows.find((r) => r.id === rowId);
        const mePart = row?.participants.find((p) => p.memberId === nest?.me);
        if (!nest || !row || !mePart) {
          throw new Error(t('shareRecordNotFound'));
        }

        let info: ShareInfo;
        let nextSharedName: string | null = null;
        let nextSharedKind: ProjectKind | null = null;

        if (visibility === 'private') {
          info = { visibility: 'private' };
        } else {
          if (!binding || binding.stopped) {
            throw new Error(t('stoppedCannotExpand'));
          }
          const project = getEntity(binding.projectId);
          if (!project) {
            throw new Error(t('boundProjectNotFound'));
          }
          if (getWaterId() === project.id) {
            throw new Error(t('healthNoPublicShare'));
          }
          if (project.status === 'paused') {
            throw new Error(t('pausedNoVisibility'));
          }
          if (project.status === 'graduated') {
            throw new Error(t('graduatedNoVisibility'));
          }
          const nameRes = validateBoundedText(project.name, MAX_PROJECT_NAME_LEN, tProj('labelProjectName'));
          if (!nameRes.ok) throw new Error(nameRes.error);
          const localToday = getToday();
          const effectiveDate = localToday < project.startDate ? project.startDate : localToday;
          const rule = ruleOn(project.ruleVersions, effectiveDate);
          const unitRes = validateProjectUnit(project, rule);
          if (!unitRes.ok) throw new Error(unitRes.error);

          const kind = projectKindOf(project, localToday);
          const otherPublic = row.participants.find((p) => p.memberId !== nest.me && p.visibility !== 'private');
          if (otherPublic && otherPublic.visibility !== 'private' && otherPublic.kind !== kind) {
            throw new Error(t('kindMismatchRow'));
          }

          info = { visibility, name: nameRes.value, kind };
          nextSharedName = nameRes.value;
          nextSharedKind = kind;
        }

        if (revocations.length > 0) {
          const revRes = await flushPendingRevocations(gen);
          if (!revRes.ok || gen !== sessionGen || !repo) {
            throw new Error(t('completeRevocationBeforeEdit'));
          }
        }

        rebuildState({ busy: true, error: undefined });
        let reply: NestReply;
        try {
          reply = await postNestCommand(
            endpoint,
            token,
            makeId(),
            { type: 'visibility', nestId, rowId, info, ...(audienceScope ? { audienceScope } : {}) },
            fetchImpl,
          );
        } catch (err) {
          if (gen !== sessionGen) throw new Error(t('disconnected'));
          if (err instanceof NestTransportError && err.kind === 'auth') {
            cleanupSession(err.message);
            throw new Error(err.message);
          }
          const isNet = err instanceof NestTransportError && err.kind === 'network';
          if (isNet) scheduleRetry();
          const msg = isNet
            ? t('offlineCannotEditVisibility')
            : err instanceof Error
              ? err.message
              : t('editVisibilityFailed');
          rebuildState({ offline: isNet ? true : state.offline, busy: false, error: msg });
          throw new Error(msg);
        }

        if (gen !== sessionGen || !repo || daziRestoreGate.isBlocked()) {
          throw new Error(t('connectionChangedRefresh'));
        }

        if (binding) {
          const nextBinding: StoredNestBinding = {
            ...binding,
            visibility,
            sharedName: nextSharedName,
            sharedKind: nextSharedKind,
            ...(visibility !== 'detail' ? { confirmedDetail: null, attemptedDetail: null } : { confirmedDetail: null }),
          };
          repo.saveBinding(nextBinding);

          // 若正在待发箱内有待发项，需要剥离或重建以防超出新可见范围
          const pendingOutbox = repo.getOutbox(nestId, rowId);
          if (pendingOutbox && visibility !== 'detail' && pendingOutbox.progress.detail) {
            repo.deleteOutbox(nestId, rowId);
          }
        }

        reconcileWithReply(repo, reply);

        // 切到 detail 时立刻补发一次当前详情汇总（服务端 handleVisibility 不带 progress）
        if (visibility === 'detail' && binding && !binding.stopped) {
          const forceRows = new Set([rowKey(nestId, rowId)]);
          scanBindingsIntoOutbox(repo, new Set([binding.projectId]), forceRows);
          const flushRes = await flushOutbox(gen);
          if (gen !== sessionGen || !repo) return;
          rebuildState({
            offline: Boolean(flushRes.networkError),
            busy: false,
            error: flushRes.networkError ?? flushRes.rejectedError,
          });
          return;
        }

        rebuildState({ offline: false, busy: false, error: undefined });
      });
    },

    async unshare(nestId: string, rowId: string): Promise<void> {
      if (!nestId || !rowId) {
        throw new Error(t('invalidUnshareParams'));
      }
      await executeRevocation({ type: 'unshare', nestId, rowId });
    },
  };
}

export const nestClient: NestClient = createNestClient();
