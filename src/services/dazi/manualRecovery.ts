import type { AccountNestRequest } from '@/domain/dazi/accountNest';
import type { LocalShare, NestChoice, SharedProjectTemplate, ShareInfo, Snapshot } from '@/domain/dazi/nest';
import type {
  RecoveryGrantSummary as Grant,
  RecoveryRequest,
  ResumeShareRow,
  TakeoverCommand,
} from '@/domain/dazi/recoveryContract';
import type { LocalDate } from '@/domain/types';
import { translate } from '@/i18n/core';
import type { ProjectDraft } from '@/services/projectService';
import { emptyMatches, matchProjects, shapeOf, type MatchIndex } from './matchService';
import type { AccountClient } from './accountTypes';
import { isSameSnapshot, stripSnapshotForVisibility, templateToProjectDraft } from './nestProjection';

const t = (key: string) => translate(`service.manualRecovery.${key}`, { ns: 'dazi' });

type Picked = {
  local: string;
  version: number;
  wait: boolean;
  privateOnly?: boolean;
  after?: string;
  baseline?: Snapshot;
};
type Binding = Picked & {
  epoch: number;
  revision: number;
  last: Snapshot | null;
  approved?: Snapshot;
  kind: NestChoice['kind'];
  shape?: string;
};
type Job = { request: RecoveryRequest; selected?: Record<string, Binding>; sent?: boolean };
export type PendingJoinRecord = { projectId: string; requestId: string; projectKey: string };
export type RecoveryJournal = {
  projectKeys?: Record<string, string>;
  pendingJoins?: Record<string, PendingJoinRecord>;
  draft: Record<string, Picked>;
  bindings: Record<string, Binding>;
  queue: Job[];
  /** 已观察到到期的旧授权只能由用户重新确认。 */
  suspended?: string[];
  notice?: string;
};
export function emptyJournal(): RecoveryJournal {
  return { draft: {}, bindings: {}, queue: [] };
}
type Deps = {
  client: AccountClient;
  scope: () => string;
  load: (scope: string) => RecoveryJournal;
  save: (scope: string, j: RecoveryJournal) => void;
  choices: () => NestChoice[];
  id: () => string;
  createProject?: (draft: ProjectDraft) => { ok: true; id: string } | { ok: false; error: string };
  getToday?: () => LocalDate;
};
export function incompatible(g: Grant, p: NestChoice) {
  if (p.unavailable) return p.unavailable;
  if (!p.progress) return t('cannotComputeProgress');
  if (g.visibility !== 'private' && g.kind !== p.kind) return t('kindMismatch');
  if (g.visibility === 'detail' && g.lastProgress?.detail && g.lastProgress.detail.unit !== p.progress.detail?.unit)
    return t('unitMismatch');
}
function snapshot(g: Grant, p: NestChoice, privateOnly = false) {
  if (!p.progress || incompatible(g, p)) throw Error(t('projectChangedReselect'));
  return stripSnapshotForVisibility(p.progress, privateOnly ? 'private' : g.visibility);
}
function sameTemplate(a: SharedProjectTemplate | undefined, b: SharedProjectTemplate | undefined) {
  return Boolean(a && b && JSON.stringify(a) === JSON.stringify(b));
}
function withBaseline(progress: Snapshot, baseline: Snapshot | undefined): Snapshot {
  if (
    !baseline ||
    baseline.date !== progress.date ||
    !baseline.detail ||
    !progress.detail ||
    baseline.detail.target !== progress.detail.target ||
    baseline.detail.unit !== progress.detail.unit
  )
    return progress;
  const value = baseline.detail.value + progress.detail.value;
  return {
    date: progress.date,
    percent: Math.max(0, Math.min(100, Math.round((value / progress.detail.target) * 100))),
    detail: { value, target: progress.detail.target, unit: progress.detail.unit },
  };
}
function message(code?: string) {
  switch (code) {
    case 'RECOVERY_PAUSED':
      return t('recoveryPaused');
    case 'ENTITLEMENT_REQUIRED':
      return t('entitlementRequired');
    case 'OWNER_CHANGED':
      return t('ownerChanged');
    case 'DATE_MISMATCH':
      return t('dateMismatch');
    case 'PROJECT_INCOMPATIBLE':
      return t('projectIncompatible');
    case 'STALE_PROGRESS':
      return t('staleProgress');
    default:
      return t('grantChanged');
  }
}
export function createManualRecovery(deps: Deps) {
  const { client, load, save, id, choices, scope, createProject, getToday } = deps;
  let busy = false;
  const view = () => {
    const v = client.getState().overview;
    if (!v || v.epoch === undefined) throw Error(t('loginAndRefresh'));
    return v;
  };
  function requirePro() {
    if (view().entitlement.tier !== 'pro') throw Error(message('ENTITLEMENT_REQUIRED'));
  }
  function suspend(key: string, j: RecoveryJournal) {
    j.suspended = view().grants.map((g) => g.grantId);
    j.queue = j.queue.filter((job) => job.request.command.type === 'unshare');
    j.bindings = {};
    j.draft = {};
    save(key, j);
  }
  function check(key: string) {
    if (scope() !== key) throw Error(t('scopeChangedRecheck'));
  }
  async function exclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
    if (busy) throw Error(t('confirmingSyncBusy'));
    check(key);
    busy = true;
    try {
      return await task();
    } finally {
      busy = false;
    }
  }
  async function index(key: string) {
    check(key);
    const v = view();
    requirePro();
    const response = await client.recovery({ requestId: id(), command: { type: 'matchCatalog' } }, () => check(key));
    check(key);
    if (response.commandType !== 'matchCatalog' || view() !== v || response.epoch !== v.epoch)
      throw Error(t('refreshAndRecheck'));
    return matchProjects(response.data, v.grants, choices());
  }
  function prepare(j: RecoveryJournal, matches: MatchIndex) {
    const v = view(),
      projects = choices(),
      groups = new Map<string, { project: NestChoice; rows: ResumeShareRow[]; bindings: Record<string, Binding> }>();
    const switching = v.deviceRole !== 'sync_owner';
    const epoch = v.epoch! + Number(switching);
    const used = new Map<string, string>();
    for (const g of v.grants) {
      const pick = j.draft[g.grantId];
      const retained = !switching && j.bindings[g.grantId];
      if (!pick && !retained) continue;
      const local = pick?.local || (retained && retained.local);
      if (!local) continue;
      if (used.has(local) && used.get(local) !== g.projectKey) throw Error(t('cannotMergeGroups'));
      used.set(local, g.projectKey);
      if (!pick) continue;
      const p = projects.find((x) => x.id === local);
      if (!p || pick.version !== g.grantVersion) throw Error(t('projectOrGrantChanged'));
      if (pick.after && pick.after !== p.periodEnd) throw Error(t('periodChanged'));
      const progress = snapshot(g, p, pick.privateOnly);
      if (progress.date !== v.serverDate) throw Error(message('DATE_MISMATCH'));
      const group = groups.get(g.projectKey) ?? { project: p, rows: [], bindings: {} as Record<string, Binding> };
      if (group.project.id !== p.id) throw Error(t('sameProjectForGroup'));
      const base = {
        expectedRevision: g.revision,
        grantId: g.grantId,
        rowId: g.rowId,
        nestId: g.nestId,
        expectedGrantVersion: g.grantVersion + Number(switching),
      };
      group.rows.push(
        pick.privateOnly || g.visibility === 'private'
          ? { ...base, visibility: 'private' }
          : { ...base, visibility: g.visibility, name: p.name, kind: p.kind },
      );
      group.bindings[g.grantId] = {
        local,
        epoch,
        after: pick.after,
        baseline: pick.baseline,
        kind: p.kind,
        shape: shapeOf(p),
        approved: progress,
        version: base.expectedGrantVersion + 1,
        revision: g.revision,
        wait: pick.wait,
        last: pick.wait || progress.percent === 0 ? withBaseline(progress, pick.baseline) : null,
      };
      groups.set(g.projectKey, group);
    }
    if (!groups.size || Object.keys(j.draft).length !== [...groups.values()].reduce((n, g) => n + g.rows.length, 0))
      throw Error(t('reselectResumeProject'));
    const jobs: Job[] = [];
    for (const [projectKey, group] of groups) {
      const active = switching ? [] : v.grants.filter((g) => g.projectKey === projectKey && g.syncState === 'active');
      if (
        active.some(
          (g) => j.bindings[g.grantId] && j.bindings[g.grantId]?.local !== group.project.id && !j.draft[g.grantId],
        )
      )
        throw Error(t('checkOtherSyncingNests'));
      const match = matches.proofs.get(group.project.id);
      const exact = !!match && group.rows.every((row) => matches.hints[row.grantId]?.local === group.project.id);
      jobs.push({
        request: {
          requestId: id(),
          command: {
            type: 'resumeShares',
            epoch,
            projectKey,
            matchMode: exact ? 'exact' : 'manual',
            ...(match ? { match } : {}),
            rows: group.rows,
          },
        },
        selected: group.bindings,
      });
    }
    return jobs;
  }
  // Persist before every network boundary. A lost reply is resolved by its original id.
  async function drain(key: string, j: RecoveryJournal) {
    while (j.queue.length) {
      check(key);
      const job = j.queue[0]!,
        { requestId, command: c } = job.request;
      const guard = () => {
        check(key);
        if (!job.selected) return;
        const projects = choices();
        for (const b of Object.values(job.selected ?? {})) {
          const p = projects.find((x) => x.id === b.local);
          if (!p?.progress || p.unavailable || b.kind !== p.kind || (b.shape && b.shape !== shapeOf(p)))
            throw Object.assign(Error(), { code: 'PROJECT_INCOMPATIBLE', status: 400 });
          if (
            c.type === 'resumeShares' &&
            c.rows.some((r) => r.visibility !== 'private' && (r.name !== p.name || r.kind !== p.kind))
          )
            throw Object.assign(Error(), { code: 'GRANT_CHANGED', status: 409 });
          if (
            c.type === 'resumeShares' &&
            b.approved &&
            !isSameSnapshot(
              b.approved,
              stripSnapshotForVisibility(p.progress, b.approved.detail ? 'detail' : 'private'),
            )
          )
            throw Object.assign(Error(), { code: 'STALE_PROGRESS', status: 409 });
        }
      };
      try {
        let committed = false;
        if (job.sent) {
          const r = await client.recovery({ requestId: id(), command: { type: 'operationStatus', requestId } });
          check(key);
          if (r.commandType !== 'operationStatus' || r.data.targetRequestId !== requestId)
            throw Error(t('cannotConfirmSyncStatus'));
          if (r.data.status === 'rejected' || r.data.status === 'recheck_required')
            throw Object.assign(Error(), { code: r.data.errorCode ?? 'GRANT_CHANGED', status: 409 });
          committed = r.data.status === 'committed';
        }
        if (!committed) {
          guard();
          job.sent = true;
          save(key, j);
          const r = await client.recovery(job.request, guard);
          check(key);
          if (r.commandType !== c.type) throw Error(t('retryConfirm'));
          if (
            r.commandType === 'takeover' &&
            c.type === 'takeover' &&
            (r.epoch !== c.expectedEpoch + 1 || r.data.syncOwnerDeviceId !== view().currentDeviceId)
          )
            throw Error(t('checkDevice'));
          if (
            r.commandType === 'resumeShares' &&
            c.type === 'resumeShares' &&
            (r.epoch !== c.epoch ||
              r.data.projectKey !== c.projectKey ||
              !c.rows.every((row) =>
                r.data.updatedRows.some(
                  (x) =>
                    x.grantId === row.grantId &&
                    x.grantVersion === row.expectedGrantVersion + 1 &&
                    x.visibility === row.visibility,
                ),
              ))
          )
            throw Error(t('checkGrant'));
          if (
            r.commandType === 'sync' &&
            c.type === 'sync' &&
            (r.epoch !== c.epoch ||
              r.data.grantId !== c.grantId ||
              r.data.grantVersion !== c.grantVersion ||
              r.data.revision !== c.baseRevision + 1)
          )
            throw Error(t('checkProgress'));
        }
        if (c.type === 'takeover') {
          j.bindings = {};
          for (const pick of Object.values(j.draft)) pick.version++;
        }
        if (c.type === 'resumeShares') {
          Object.assign(j.bindings, job.selected);
          j.suspended = j.suspended?.filter((id) => !c.rows.some((r) => r.grantId === id));
          for (const row of c.rows) delete j.draft[row.grantId];
        }
        if (c.type === 'sync') {
          const b = j.bindings[c.grantId];
          if (b) {
            b.last = c.progress;
            b.revision = c.baseRevision + 1;
          }
        }
        j.queue.shift();
        save(key, j);
      } catch (e) {
        check(key);
        const err = e as { status?: number; code?: string };
        if (err.status && err.status >= 400 && err.status < 500 && err.status !== 429) {
          if (c.type === 'sync') delete j.bindings[c.grantId];
          if (c.type === 'resumeShares') for (const row of c.rows) delete j.draft[row.grantId];
          if (err.code === 'OWNER_CHANGED') j.bindings = {};
          j.queue.shift();
          if (c.type === 'takeover' || err.code === 'OWNER_CHANGED') j.queue = [];
          if (err.code === 'ENTITLEMENT_REQUIRED') suspend(key, j);
          if (err.code === 'RECOVERY_PAUSED') j.queue = j.queue.filter((x) => x.request.command.type === 'unshare');
          j.notice = message(err.code);
          save(key, j);
          await client.refreshOverview();
          throw Error(j.notice);
        }
        throw e;
      }
    }
  }
  async function flush(key: string, j: RecoveryJournal) {
    check(key);
    if (view().entitlement.tier !== 'pro') suspend(key, j);
    if (j.queue.length) {
      await drain(key, j);
      await client.refreshOverview();
      check(key);
    }
    const v = view();
    if (v.entitlement.tier !== 'pro' || v.deviceRole !== 'sync_owner') {
      j.bindings = {};
      save(key, j);
      return;
    }
    const projects = choices();
    if (j.notice === message('DATE_MISMATCH')) j.notice = undefined;
    for (const [grantId, b] of Object.entries(j.bindings)) {
      const g = v.grants.find((x) => x.grantId === grantId);
      const p = projects.find((x) => x.id === b.local);
      if (
        !g ||
        g.grantVersion !== b.version ||
        g.acceptedEpoch !== b.epoch ||
        g.syncState !== 'active' ||
        b.epoch !== v.epoch ||
        g.revision !== b.revision ||
        !p ||
        p.kind !== b.kind ||
        (b.shape && b.shape !== shapeOf(p)) ||
        incompatible(g, p)
      ) {
        delete j.bindings[grantId];
        j.notice = t('partialSyncStopped');
        continue;
      }
      const localProgress = snapshot(g, p);
      if (localProgress.date !== v.serverDate) {
        j.notice = message('DATE_MISMATCH');
        continue;
      }
      if (b.after && localProgress.date <= b.after) continue;
      if (b.after && localProgress.date > b.after) {
        delete b.after;
        delete b.approved;
      }
      if (b.approved && b.last === null && !isSameSnapshot(b.approved, localProgress)) {
        delete j.bindings[grantId];
        j.notice = message('STALE_PROGRESS');
        continue;
      }
      delete b.approved;
      if (b.baseline && b.baseline.date !== localProgress.date) delete b.baseline;
      const progress = withBaseline(localProgress, b.baseline);
      if (isSameSnapshot(progress, b.last)) continue;
      if (progress.percent === 0 && (!b.last || b.last.date !== progress.date)) {
        b.last = progress;
        continue;
      }
      j.queue.push({
        request: {
          requestId: id(),
          command: {
            type: 'sync',
            nestId: g.nestId,
            rowId: g.rowId,
            epoch: b.epoch,
            grantVersion: b.version,
            baseRevision: b.revision,
            grantId,
            progress,
          },
        },
        selected: { [grantId]: b },
      });
    }
    save(key, j);
    if (j.queue.length) {
      await drain(key, j);
      await client.refreshOverview();
    }
  }
  async function scan(key: string): Promise<Pick<MatchIndex, 'enabled' | 'hints'>> {
    check(key);
    const unavailable = { enabled: false, hints: {} };
    if (load(key).queue.length) return unavailable;
    const { enabled, hints } = await index(key);
    check(key);
    return load(key).queue.length ? unavailable : { enabled, hints };
  }
  async function performTakeover(key: string, j: RecoveryJournal) {
    const v = view();
    const plan = await client.recovery(
      {
        requestId: id(),
        command: { type: 'prepareTakeover', expectedEpoch: v.epoch!, lostOldDevice: false },
      },
      () => check(key),
    );
    check(key);
    if (plan.commandType !== 'prepareTakeover') throw Error(t('refreshAndRetry'));
    const { membershipVersion, affectedNestsCount, pausedRowsCount } = plan.data.impactSummary;
    const takeover: TakeoverCommand = {
      type: 'takeover',
      expectedEpoch: plan.epoch,
      planId: plan.data.planId,
      confirmedImpact: {
        acknowledgedOldDeviceStop: true,
        membershipVersion,
        affectedNestsCount,
        pausedRowsCount,
      },
    };
    j.draft = {};
    j.queue = [{ request: { requestId: id(), command: takeover } }];
    j.notice = undefined;
    save(key, j);
    await drain(key, j);
    await client.refreshOverview();
    check(key);
    const next = view();
    if (next.deviceRole !== 'sync_owner') throw Error(message('OWNER_CHANGED'));
    return next;
  }
  function automaticTemplate(g: Grant): SharedProjectTemplate | undefined {
    const v = view();
    const row = v.nests.find((nest) => nest.id === g.nestId)?.rows.find((item) => item.id === g.rowId);
    if (row?.template) return row.template;
    if (g.visibility === 'private') return undefined;
    const target = Math.max(1, Math.round(g.lastProgress?.detail?.target ?? 1));
    const unit =
      g.lastProgress?.detail?.unit ?? translate(g.kind === 'seconds' ? 'units.minutes' : 'units.times', { ns: 'dazi' });
    return {
      name: g.name,
      iconId: g.kind === 'seconds' ? 'study/book' : g.kind === 'amount' ? 'health/water-cup' : 'sport/sneaker',
      colorId: 'sage',
      unit,
      rule:
        g.kind === 'seconds'
          ? { kind: 'daily', timesPerDay: Math.max(60, target * 60), measure: { mode: 'duration', precision: 0 } }
          : g.kind === 'amount'
            ? { kind: 'daily', timesPerDay: target, measure: { mode: 'amount', precision: 0 } }
            : { kind: 'daily', timesPerDay: target },
    };
  }
  async function registerCurrentBindings(key: string, grantIds?: readonly string[]) {
    try {
      check(key);
      const v = view();
      if (v.deviceRole !== 'sync_owner') return;
      const j = load(key);
      const matches = await index(key);
      check(key);
      if (view() !== v) return;
      for (const g of v.grants) {
        if (grantIds && !grantIds.includes(g.grantId)) continue;
        const b = j.bindings[g.grantId];
        const match = b ? matches.proofs.get(b.local) : undefined;
        if (!b || !match || b.epoch !== v.epoch || b.version !== g.grantVersion || g.syncState !== 'active') continue;
        await client
          .recovery(
            {
              requestId: id(),
              command: {
                type: 'registerMatch',
                grantId: g.grantId,
                grantVersion: g.grantVersion,
                epoch: b.epoch,
                match,
              },
            },
            () => check(key),
          )
          .catch(() => undefined);
      }
    } catch {
      // Match registration only improves a future login. Current synchronization must continue if it is unavailable.
    }
  }
  async function autoSync(key: string): Promise<{ selected: number; created: number; unresolved: number }> {
    check(key);
    if (busy) return { selected: 0, created: 0, unresolved: 0 };
    let j = load(key);
    if (j.queue.length) return { selected: 0, created: 0, unresolved: 0 };
    const v = view();
    if (v.entitlement.tier !== 'pro') {
      if (
        Object.keys(j.bindings).length ||
        Object.keys(j.draft).length ||
        v.grants.some((g) => !j.suspended?.includes(g.grantId))
      )
        suspend(key, j);
      return { selected: 0, created: 0, unresolved: v.grants.length };
    }
    const bindingValid = (g: Grant) => {
      const b = j.bindings[g.grantId];
      return Boolean(
        b &&
        v.deviceRole === 'sync_owner' &&
        g.syncState === 'active' &&
        b.version === g.grantVersion &&
        b.epoch === v.epoch &&
        g.acceptedEpoch === v.epoch &&
        choices().some((p) => p.id === b.local && !p.unavailable && p.progress),
      );
    };
    const targets = v.grants.filter(
      (g) =>
        !j.suspended?.includes(g.grantId) &&
        g.audienceScope === 'nest' &&
        (v.deviceRole !== 'sync_owner' || !bindingValid(g)),
    );
    if (!targets.length) return { selected: 0, created: 0, unresolved: 0 };

    const matches = await index(key);
    check(key);
    if (view() !== v || busy) return { selected: 0, created: 0, unresolved: targets.length };
    j = load(key);
    if (j.queue.length) return { selected: 0, created: 0, unresolved: targets.length };
    j.draft = {};
    const groups = new Map<string, Grant[]>();
    for (const g of targets) groups.set(g.projectKey, [...(groups.get(g.projectKey) ?? []), g]);
    let created = 0;
    let unresolved = 0;
    for (const [projectKey, grants] of groups) {
      const template = grants.map(automaticTemplate).find(Boolean);
      const hinted = new Set(
        grants.map((g) => matches.hints[g.grantId]?.local).filter((value): value is string => Boolean(value)),
      );
      const remembered = Object.entries(j.projectKeys ?? {}).find(
        ([, keyForProject]) => keyForProject === projectKey,
      )?.[0];
      const local = hinted.size === 1 ? [...hinted][0] : remembered;
      let createdProject = false;
      let project = local ? choices().find((p) => p.id === local && !p.unavailable && p.progress) : undefined;
      if (!project && template) {
        const candidates = choices().filter((p) => !p.unavailable && p.progress && sameTemplate(p.template, template));
        if (candidates.length === 1) project = candidates[0];
      }
      if (!project && template && createProject) {
        const today = getToday ? getToday() : (v.serverDate as LocalDate);
        if (today === v.serverDate) {
          const result = createProject(templateToProjectDraft(template, today));
          if (result.ok) {
            project = choices().find((p) => p.id === result.id && !p.unavailable && p.progress);
            created += Number(Boolean(project));
            createdProject = Boolean(project);
          }
        }
      }
      if (!project || grants.some((g) => incompatible(g, project!)) || project.progress?.date !== v.serverDate) {
        unresolved += grants.length;
        continue;
      }
      (j.projectKeys ??= {})[project.id] = projectKey;
      for (const g of grants) {
        j.draft[g.grantId] = {
          local: project.id,
          version: g.grantVersion,
          wait: true,
          ...(createdProject && g.lastProgress ? { baseline: g.lastProgress } : {}),
        };
      }
    }
    save(key, j);
    const selected = Object.keys(j.draft).length;
    if (selected) {
      await confirm(key, async () => true);
      await registerCurrentBindings(key);
    }
    return { selected, created, unresolved };
  }
  async function confirm(
    key: string,
    approve: (total: number, paused: number, old?: string, matching?: boolean) => Promise<boolean>,
    pauseAll = false,
  ) {
    return exclusive(key, async () => {
      const j = load(key);
      requirePro();
      if (j.queue.length) throw Error(t('checkLastOperation'));
      const v = view(),
        matches = pauseAll ? emptyMatches() : await index(key);
      check(key);
      if (view() !== v) throw Error(t('recheckNest'));
      const jobs = pauseAll ? [] : prepare(j, matches);
      const switching = pauseAll || v.deviceRole !== 'sync_owner';
      let takeover: TakeoverCommand | undefined;
      if (switching) {
        const plan = await client.recovery({
          requestId: id(),
          command: { type: 'prepareTakeover', expectedEpoch: v.epoch!, lostOldDevice: false },
        });
        check(key);
        if (plan.commandType !== 'prepareTakeover' || JSON.stringify(plan.data.grants) !== JSON.stringify(v.grants))
          throw Error(t('progressChangedRefresh'));
        const { membershipVersion, affectedNestsCount, pausedRowsCount } = plan.data.impactSummary;
        takeover = {
          type: 'takeover',
          expectedEpoch: plan.epoch,
          planId: plan.data.planId,
          confirmedImpact: {
            acknowledgedOldDeviceStop: true,
            membershipVersion,
            affectedNestsCount,
            pausedRowsCount,
          },
        };
      }
      const count = pauseAll ? 0 : Object.keys(j.draft).length;
      if (!(await approve(count, switching ? v.grants.length - count : 0, v.syncOwnerDevice?.label, matches.enabled)))
        return;
      check(key);
      if (view() !== v) throw Error(t('nestUpdatedRecheck'));
      if (!pauseAll) {
        const signature = (items: Job[]) => JSON.stringify(items.map((x) => [x.request.command, x.selected]));
        if (signature(jobs) !== signature(prepare(j, matches))) throw Error(t('localDataChangedReconfirm'));
      } else j.draft = {};
      if (takeover) jobs.unshift({ request: { requestId: id(), command: takeover } });
      j.queue = jobs;
      j.notice = undefined;
      save(key, j);
      await flush(key, j);
    });
  }
  return {
    share(key: string, nestId: string, items: LocalShare[], change = false) {
      return exclusive(key, async () => {
        const j = load(key);
        requirePro();
        let v = view();
        if (j.queue.length) throw Error(t('finishingLastSync'));
        if (v.deviceRole !== 'sync_owner' && (v.epoch !== 0 || v.grants.length)) {
          v = await performTakeover(key, j);
        }
        const nest = v.nests.find((n) => n.id === nestId);
        if (!nest || !items.length || items.length > 50 || new Set(items.map((x) => x.projectId)).size !== items.length)
          throw Error(t('reselectShareProject'));
        const members = nest.members.map((m) => m.id).sort();
        const projects = choices();
        const prepared = items.map(({ projectId, rowId, visibility, audienceScope }) => {
          const p = projects.find((x) => x.id === projectId);
          if (!p?.progress || p.unavailable) throw Error(p?.unavailable || t('projectUnavailable'));
          if (p.progress.date !== v.serverDate) throw Error(message('DATE_MISMATCH'));
          const previous = v.grants.find((g) => g.nestId === nestId && g.rowId === rowId);
          const current = j.bindings[previous?.grantId ?? ''];
          const upgrading = change && audienceScope === 'nest' && visibility === 'detail';
          if (
            change &&
            !upgrading &&
            (!previous ||
              current?.local !== projectId ||
              current.version !== previous.grantVersion ||
              current.epoch !== v.epoch ||
              current.shape !== shapeOf(p))
          )
            throw Error(t('recheckGrant'));
          if (upgrading && !previous) throw Error(t('refreshAndRetry'));
          if (rowId && !change) {
            const publicItem = nest.rows
              .find((r) => r.id === rowId)
              ?.participants.find((a) => a.visibility !== 'private');
            if (!publicItem || publicItem.kind !== p.kind) throw Error(t('selectSameKind'));
          }
          // Persist only the opaque per-project key. A key by itself is never permission to upload.
          const existing = v.grants.find((g) => j.bindings[g.grantId]?.local === projectId);
          const keys = (j.projectKeys ??= {});
          const projectKey = previous?.projectKey ?? existing?.projectKey ?? keys[projectId] ?? id();
          keys[projectId] = projectKey;
          const info: ShareInfo =
            visibility === 'private' ? { visibility } : { visibility, name: p.name, kind: p.kind };
          const progress = stripSnapshotForVisibility(p.progress, visibility);
          if (visibility === 'detail' && !progress.detail) throw Error(t('cannotProvideDetail'));
          const effectiveScope = audienceScope ?? (visibility === 'detail' && !change ? 'nest' : undefined);
          return {
            p,
            previous,
            item: {
              key: projectKey,
              rowId,
              info,
              progress,
              ...(!rowId && !change && visibility !== 'private' && p.template ? { template: p.template } : {}),
              ...(effectiveScope ? { audienceScope: effectiveScope } : {}),
            },
          };
        });
        const first = prepared[0]!;
        const isOpenPublish = !change && prepared.every((x) => x.item.audienceScope === 'nest');
        const isUpgradeToOpen =
          change && first.item.audienceScope === 'nest' && first.item.info.visibility === 'detail';
        const command: AccountNestRequest['command'] = change
          ? {
              type: 'visibility',
              nestId,
              rowId: first.previous!.rowId,
              info: first.item.info,
              ...(first.item.audienceScope ? { audienceScope: first.item.audienceScope } : {}),
            }
          : { type: 'publish', nestId, items: prepared.map((x) => x.item) };
        const guard = () => {
          check(key);
          const current = choices();
          for (const { p, item } of prepared) {
            const fresh = current.find((x) => x.id === p.id);
            if (
              !fresh?.progress ||
              fresh.unavailable ||
              fresh.name !== p.name ||
              shapeOf(fresh) !== shapeOf(p) ||
              !isSameSnapshot(item.progress, stripSnapshotForVisibility(fresh.progress, item.info.visibility))
            )
              throw Error(t('localProjectChanged'));
          }
        };
        save(key, j);
        await client.nest(
          {
            requestId: id(),
            epoch: v.epoch!,
            command,
            ...(!isOpenPublish && !isUpgradeToOpen ? { members } : {}),
            ...(change ? { grantId: first.previous!.grantId, grantVersion: first.previous!.grantVersion } : {}),
          },
          guard,
        );
        check(key);
        await client.refreshOverview();
        check(key);
        const next = view();
        if (next.deviceRole !== 'sync_owner' || next.epoch !== (v.epoch || 1)) throw Error(message('OWNER_CHANGED'));
        for (const { p, previous, item } of prepared) {
          const g = next.grants.find((x) => x.nestId === nestId && x.projectKey === item.key);
          if (
            !g ||
            g.syncState !== 'active' ||
            g.acceptedEpoch !== next.epoch ||
            g.visibility !== item.info.visibility ||
            (item.rowId && g.rowId !== item.rowId) ||
            g.grantVersion !== (previous ? previous.grantVersion + 1 : 1)
          )
            throw Error(t('shareStateChanged'));
          j.bindings[g.grantId] = {
            local: p.id,
            version: g.grantVersion,
            epoch: next.epoch!,
            revision: g.revision,
            kind: p.kind,
            shape: shapeOf(p),
            wait: false,
            last: g.lastProgress ?? null,
          };
          delete j.draft[g.grantId];
        }
        save(key, j);
        await flush(key, j);
        await registerCurrentBindings(
          key,
          prepared
            .map(({ item }) => next.grants.find((g) => g.nestId === nestId && g.projectKey === item.key)?.grantId)
            .filter((grantId): grantId is string => Boolean(grantId)),
        );
      });
    },
    joinRow(key: string, nestId: string, rowId: string) {
      return exclusive(key, async (): Promise<{ projectId: string }> => {
        if (!createProject) throw Error(t('joinCreateUnsupported'));
        const j = load(key);
        requirePro();
        let v = view();
        if (j.queue.length) throw Error(t('finishingLastSync'));
        if (v.deviceRole !== 'sync_owner' && (v.epoch !== 0 || v.grants.length)) {
          v = await performTakeover(key, j);
        }
        const nest = v.nests.find((n) => n.id === nestId);
        const row = nest?.rows.find((r) => r.id === rowId);
        if (!nest || !row) throw Error(t('shareStopped'));
        const rowKey = `${nestId}::${rowId}`;
        if (row.participants.some((p) => p.memberId === nest.me)) {
          if (j.pendingJoins?.[rowKey]) {
            delete j.pendingJoins[rowKey];
            save(key, j);
          }
          const existingGrant = v.grants.find((g) => g.nestId === nestId && g.rowId === rowId);
          const boundLocal = existingGrant ? j.bindings[existingGrant.grantId]?.local : undefined;
          if (boundLocal) return { projectId: boundLocal };
          throw Error(t('alreadyJoinedRow'));
        }

        const firstPublic = row.participants.find(
          (p): p is Extract<typeof p, { visibility: 'percent' | 'detail' }> =>
            p.syncState !== 'paused' && p.visibility !== 'private',
        );
        if (!firstPublic) throw Error(t('rowCannotJoin'));

        let template: SharedProjectTemplate | undefined = row.template;
        if (!template) {
          const detail = firstPublic.progress?.detail;
          const target = detail?.target ?? 1;
          const unit =
            detail?.unit ?? translate(firstPublic.kind === 'seconds' ? 'units.minutes' : 'units.times', { ns: 'dazi' });
          const isDuration = firstPublic.kind === 'seconds';
          const isAmount = firstPublic.kind === 'amount';
          template = {
            name: firstPublic.name,
            iconId: isDuration ? 'study/book' : isAmount ? 'health/water-cup' : 'sport/sneaker',
            colorId: 'sage',
            unit,
            rule: isDuration
              ? {
                  kind: 'daily',
                  timesPerDay: Math.max(60, Math.round(target * 60)),
                  measure: { mode: 'duration', precision: 0 },
                }
              : isAmount
                ? {
                    kind: 'daily',
                    timesPerDay: Math.max(1, Math.round(target)),
                    measure: { mode: 'amount', precision: 0 },
                  }
                : { kind: 'daily', timesPerDay: Math.max(1, Math.round(target)) },
          };
        }

        const today = getToday ? getToday() : (v.serverDate as LocalDate);
        if (today !== v.serverDate) throw Error(message('DATE_MISMATCH'));

        const pendingMap = (j.pendingJoins ??= {});
        let pending = pendingMap[rowKey];
        let localChoice = pending ? choices().find((c) => c.id === pending!.projectId) : undefined;

        if (!pending || !localChoice) {
          const created = createProject(templateToProjectDraft(template, today));
          if (!created.ok) throw Error(t('createMatchingProjectFailed'));
          const keys = (j.projectKeys ??= {});
          const projectKey = id();
          keys[created.id] = projectKey;
          pending = {
            projectId: created.id,
            requestId: id(),
            projectKey,
          };
          pendingMap[rowKey] = pending;
          save(key, j);
          localChoice = choices().find((c) => c.id === pending!.projectId);
        }

        if (!localChoice?.progress || localChoice.unavailable) {
          throw Error(localChoice?.unavailable || t('newProjectUnavailable'));
        }
        const progress = stripSnapshotForVisibility(localChoice.progress, 'detail');
        if (!progress.detail) throw Error(t('cannotProvideDetail'));

        try {
          await client.nest(
            {
              requestId: pending.requestId,
              epoch: v.epoch!,
              command: {
                type: 'publish',
                nestId,
                items: [
                  {
                    key: pending.projectKey,
                    rowId,
                    info: { visibility: 'detail', name: localChoice.name, kind: localChoice.kind },
                    progress,
                    audienceScope: 'nest',
                  },
                ],
              },
            },
            () => check(key),
          );
        } catch (err) {
          const status = (err as { status?: number }).status;
          if (status === 404) {
            delete pendingMap[rowKey];
            save(key, j);
            await client.refreshOverview().catch(() => {});
            throw Error(t('shareStopped'));
          }
          if (status === 409) {
            delete pendingMap[rowKey];
            save(key, j);
            await client.refreshOverview().catch(() => {});
            return { projectId: pending.projectId };
          }
          throw err;
        }

        check(key);
        delete pendingMap[rowKey];
        await client.refreshOverview();
        check(key);
        const next = view();
        const g = next.grants.find(
          (x) => x.nestId === nestId && x.rowId === rowId && x.projectKey === pending!.projectKey,
        );
        if (g && g.syncState === 'active' && g.acceptedEpoch === next.epoch) {
          j.bindings[g.grantId] = {
            local: pending.projectId,
            version: g.grantVersion,
            epoch: next.epoch!,
            revision: g.revision,
            kind: localChoice.kind,
            shape: shapeOf(localChoice),
            wait: false,
            last: g.lastProgress ?? null,
          };
        }
        save(key, j);
        if (g) await registerCurrentBindings(key, [g.grantId]);
        return { projectId: pending.projectId };
      });
    },
    pendingJoinFor(nestId: string, rowId: string): boolean {
      try {
        const j = load(scope());
        return Boolean(j.pendingJoins?.[`${nestId}::${rowId}`]);
      } catch {
        return false;
      }
    },
    busy: () => busy,
    scan,
    autoSync,
    async suggestions(key: string) {
      return (await scan(key)).hints;
    },
    register(key: string, g: Grant) {
      return exclusive(key, async () => {
        const j = load(key),
          b = j.bindings[g.grantId];
        const v = view();
        if (
          j.queue.length ||
          !b ||
          v.deviceRole !== 'sync_owner' ||
          b.epoch !== v.epoch ||
          b.version !== g.grantVersion ||
          g.syncState !== 'active'
        )
          throw Error(t('confirmCurrentShareFirst'));
        const match = (await index(key)).proofs.get(b.local);
        if (!match) throw Error(t('cannotRegisterMatch'));
        const guard = () => {
          check(key);
          const p = choices().find((p) => p.id === b.local);
          if (!p || incompatible(g, p) || b.kind !== p.kind || (b.shape && b.shape !== shapeOf(p)) || view() !== v)
            throw Error(t('projectChangedReconfirm'));
        };
        guard();
        await client.recovery(
          {
            requestId: id(),
            command: { type: 'registerMatch', grantId: g.grantId, grantVersion: g.grantVersion, epoch: b.epoch, match },
          },
          guard,
        );
        check(key);
      });
    },
    read: () => load(scope()),
    choose(key: string, g: Grant, local?: string, wait = false, privateOnly = false, after?: string) {
      check(key);
      const j = load(key);
      if (busy || j.queue.length) throw Error(t('confirmLastOperationFirst'));
      if (local) j.draft[g.grantId] = { local, version: g.grantVersion, wait, privateOnly, after };
      else delete j.draft[g.grantId];
      save(key, j);
    },
    clear(key: string) {
      check(key);
      if (busy) return;
      const j = load(key);
      j.draft = {};
      save(key, j);
    },
    confirm,
    retry(key: string) {
      return exclusive(key, async () => {
        const j = load(key);
        await flush(key, j);
      });
    },
    unshare(key: string, g: Grant) {
      return exclusive(key, async () => {
        const j = load(key);
        if (view().entitlement.tier !== 'pro') suspend(key, j);
        if (j.queue.some((x) => !['sync', 'unshare'].includes(x.request.command.type)))
          throw Error(t('confirmLastOperationFirst'));
        delete j.bindings[g.grantId];
        delete j.draft[g.grantId];
        j.queue = j.queue.filter((x) => x.request.command.type !== 'sync' || x.request.command.grantId !== g.grantId);
        j.queue.unshift({
          request: {
            requestId: id(),
            command: {
              type: 'unshare',
              nestId: g.nestId,
              rowId: g.rowId,
              grantId: g.grantId,
              expectedGrantVersion: g.grantVersion,
            },
          },
        });
        save(key, j);
        await drain(key, j);
        await client.refreshOverview();
      });
    },
  };
}
