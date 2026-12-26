import type { NestClient, NestState, NestReply, NestBinding, NestChoice, NestAction } from '@/domain/dazi/nest';
import { translate } from '@/i18n/core';
import type { AccountClient } from './accountTypes';
import type { createManualRecovery } from './manualRecovery';

const t = (key: string) => translate(`service.accountNest.${key}`, { ns: 'dazi' });

export function createAccountNestClient(
  client: AccountClient,
  flow: ReturnType<typeof createManualRecovery>,
  scope: () => string,
  projects: () => NestChoice[],
  id: () => string,
  watch: (listener: () => void) => () => void,
): NestClient {
  const listeners = new Set<() => void>();
  let cached: NestState | undefined;
  let busy = false,
    offline = false,
    error: string | undefined;
  let device = client.getState().identity?.deviceId;
  function update() {
    const current = client.getState().identity?.deviceId;
    if (current !== device) {
      device = current;
      error = undefined;
      offline = false;
    }
    cached = undefined;
    for (const listener of listeners) listener();
  }
  // Ignore account spinner updates. Reading bindings opens the local journal.
  let previous = client.getState();
  client.subscribe(() => {
    const next = client.getState();
    const changed =
      next.identity !== previous.identity ||
      next.overview !== previous.overview ||
      next.error !== previous.error ||
      next.configured !== previous.configured;
    previous = next;
    if (changed) update();
  });
  watch(update);
  function getState(): NestState {
    if (cached) return cached;
    const { identity, overview: v, configured, error: accountError } = client.getState();
    const bindings: NestBinding[] = [];
    const pro = !!identity && v?.entitlement.tier === 'pro';
    if (pro && v && v.deviceRole === 'sync_owner') {
      try {
        const j = flow.read();
        for (const g of v.grants) {
          const b = j.bindings[g.grantId];
          if (
            !b ||
            b.version !== g.grantVersion ||
            b.epoch !== v.epoch ||
            g.acceptedEpoch !== v.epoch ||
            g.syncState !== 'active'
          )
            continue;
          const pending = j.queue.some(({ request: { command: c } }) => c.type === 'sync' && c.grantId === g.grantId);
          bindings.push({
            nestId: g.nestId,
            rowId: g.rowId,
            projectId: b.local,
            visibility: g.visibility,
            audienceScope: g.audienceScope,
            pending,
          });
        }
      } catch {
        /* Data replacement temporarily blocks access to the local journal. */
      }
    }
    cached = {
      accountMode: true,
      configured,
      connected: !!identity && !!v,
      offline,
      busy,
      pro,
      privacyNests:
        identity && v && !pro
          ? v.nests.map((n) => ({
              id: n.id,
              name: n.name,
              shares: v.grants
                .filter((g) => g.nestId === n.id)
                .map((g) => ({ rowId: g.rowId, name: g.visibility === 'private' ? undefined : g.name })),
            }))
          : undefined,
      allowReminders: v?.allowReminders ?? true,
      pushAvailable: v?.pushAvailable,
      pushEnabled: v?.pushEnabled,
      nests: pro && v ? v.nests : [],
      bindings,
      error: error ?? accountError ?? undefined,
    };
    return cached;
  }
  async function run<T>(task: () => Promise<T>, deleting = false, reportGlobalError = true): Promise<T> {
    if (busy) throw Error(t('updatingBusy'));
    const active = device;
    busy = true;
    error = undefined;
    update();
    try {
      const result = await task();
      if (active !== device && !(deleting && !device)) throw Error(t('accountSwitched'));
      offline = false;
      return result;
    } catch (e) {
      if (active === device && (e as { code?: string })?.code === 'ENTITLEMENT_REQUIRED')
        await client.refreshOverview().catch(() => {});
      if (active === device) {
        offline = (e as { kind?: string }).kind === 'network';
        if (reportGlobalError) {
          error = e instanceof Error ? e.message : t('updateFailed');
        }
      }
      throw e;
    } finally {
      busy = false;
      update();
    }
  }
  async function send(command: NestAction, customRequestId?: string): Promise<NestReply> {
    const { identity, overview } = client.getState();
    if (!identity || !overview) throw Error(t('loginRequired'));
    const key = scope();
    const guard = () => {
      if (key !== scope()) throw Error(t('scopeChanged'));
    };
    const result = await client.nest({ requestId: customRequestId ?? id(), command, epoch: overview.epoch! }, guard);
    guard();
    if (command.type === 'deleteAccount') await client.logout();
    else if (command.type !== 'preview') {
      await client.refreshOverview();
      guard();
    }
    const next = client.getState().overview;
    return {
      subject: identity.subject,
      pro: next?.entitlement.tier === 'pro',
      allowReminders: next?.allowReminders ?? true,
      nests: next?.entitlement.tier === 'pro' ? next.nests : [],
      ownKeys: [],
      ...result,
    };
  }
  return {
    getState,
    projects,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async connect() {
      throw Error(t('useEmailLogin'));
    },
    disconnect: () => client.logout(),
    async readMessages(ids) {
      const v = client.getState().overview;
      if (!v) return;
      const wanted = new Set(ids);
      const unread = v.nests.flatMap((n) => n.messages.filter((m) => !m.read && wanted.has(m.id)).map((m) => m.id));
      if (!unread.length) return;
      const key = scope();
      const guard = () => {
        if (key !== scope()) throw Error(t('accountSwitched'));
      };
      for (let i = 0; i < unread.length; i += 1000) {
        guard();
        await client.nest(
          { requestId: id(), epoch: v.epoch!, command: { type: 'readMessages', ids: unread.slice(i, i + 1000) } },
          guard,
        );
      }
      guard();
      await client.refreshOverview();
    },
    refresh: () => run(() => client.refreshOverview()),
    send: (command, customRequestId) =>
      run(() => send(command, customRequestId), command.type === 'deleteAccount', false),
    publish: (nestId, items) => run(() => flow.share(scope(), nestId, items, false), false, false),
    joinRow: (nestId, rowId) => {
      if (offline && !flow.pendingJoinFor(nestId, rowId)) {
        return Promise.reject(Error(t('offlineJoinRow')));
      }
      return run(() => flow.joinRow(scope(), nestId, rowId), false, false);
    },
    pendingJoinFor: (nestId, rowId) => flow.pendingJoinFor(nestId, rowId),
    setVisibility: (nestId, rowId, visibility, audienceScope) =>
      run(
        () => {
          const binding = getState().bindings.find((b) => b.nestId === nestId && b.rowId === rowId);
          if (!binding) throw Error(t('refreshAndRetry'));
          return flow.share(
            scope(),
            nestId,
            [{ projectId: binding.projectId, rowId, visibility, audienceScope }],
            true,
          );
        },
        false,
        false,
      ),
    unshare: (nestId, rowId) =>
      run(
        () => {
          const g = client.getState().overview?.grants.find((x) => x.nestId === nestId && x.rowId === rowId);
          if (!g) throw Error(t('shareChangedRefresh'));
          return flow.unshare(scope(), g);
        },
        false,
        false,
      ),
  };
}
