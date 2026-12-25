import { defaultNestStorage } from '@/data/dazi/nestDb';
import { NestAccountRepo } from '@/data/dazi/nestRepo';
import { daziRestoreGate } from '@/data/dazi/restoreGate';
import { translate } from '@/i18n/core';
import { clock } from '@/platform/clock';
import { events } from '@/services/events';
import { projectService } from '@/services/projectService';
import { newId } from '@/utils/id';
import { accountClient } from './accountClient';
import { resolveAccountConfig } from './accountConfig';
import { createManualRecovery, emptyJournal, type RecoveryJournal } from './manualRecovery';
import { defaultEnsureDatasetKey, nestClient } from './nestLegacy';

export function recoveryScope() {
  const { identity, overview } = accountClient.getState();
  const origin = resolveAccountConfig().baseUrl;
  if (!identity || !origin || overview?.currentDeviceId !== identity.deviceId || daziRestoreGate.isBlocked())
    throw Error(translate('service.recoveryRuntime.waitRestore', { ns: 'dazi' }));
  return JSON.stringify(['recovery', origin, identity.subject, identity.deviceId, defaultEnsureDatasetKey()]);
}
let wake: (() => void) | undefined;
function journal(key: string, next?: RecoveryJournal) {
  const db = defaultNestStorage.open(key);
  try {
    const repo = new NestAccountRepo(db);
    if (next) {
      repo.setMeta('manual', JSON.stringify(next));
      if (next.queue.length) wake?.();
      return next;
    }
    const value = repo.getMeta('manual');
    return value ? (JSON.parse(value) as RecoveryJournal) : emptyJournal();
  } finally {
    db.closeSync();
  }
}
export const manualRecovery = createManualRecovery({
  client: accountClient,
  scope: recoveryScope,
  choices: () => nestClient.projects(),
  id: newId,
  load: journal,
  save: journal,
  createProject: (draft) => projectService.create(draft),
  getToday: () => clock.today(),
});

const listeners = new Set<() => void>();
export function watchRecovery(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function update() {
  for (const fn of listeners) fn();
}

export function startRecoverySync() {
  if (!resolveAccountConfig().configured) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let retryDelay = 2000;
  let checkedDate = '';
  async function tick() {
    if (stopped || daziRestoreGate.isBlocked() || !accountClient.getState().overview) return;
    if (manualRecovery.busy()) {
      schedule(700);
      return;
    }
    try {
      const key = recoveryScope();
      let j = journal(key);
      if (!j.queue.length) {
        await manualRecovery.autoSync(key);
        j = journal(key);
      }
      if (!j.queue.length && !Object.keys(j.bindings).length) return;
      if (
        accountClient.getState().overview?.serverDate !== clock.today() &&
        !j.queue.length &&
        checkedDate !== clock.today()
      ) {
        checkedDate = clock.today();
        await accountClient.refreshOverview();
        if (key !== recoveryScope()) return;
      }
      await manualRecovery.retry(key);
      retryDelay = 2000;
    } catch {
      if (!stopped && accountClient.getState().identity) {
        schedule(retryDelay);
        retryDelay = Math.min(60000, retryDelay * 2);
      }
    } finally {
      update();
    }
  }
  function schedule(delay = 400) {
    if (!stopped) {
      clearTimeout(timer);
      timer = setTimeout(() => void tick(), delay);
    }
  }
  wake = () => schedule(2500);
  let prev = accountClient.getState().overview;
  const unsub = accountClient.subscribe(() => {
    const current = accountClient.getState().overview;
    if (current !== prev) {
      prev = current;
      schedule();
    }
  });
  const data = events.subscribe((e) => {
    if (['projectChanged', 'projectsChanged', 'waterChanged', 'checkinChanged', 'dataReplaced'].includes(e.type)) {
      update();
      schedule();
    }
  });
  const gate = daziRestoreGate.register({
    onBegin() {
      clearTimeout(timer);
      update();
    },
    onEnd() {
      update();
      schedule();
    },
  });
  const time = clock.subscribe(() => {
    schedule();
    if (accountClient.getState().identity) void accountClient.refreshOverview().catch(() => {});
  });
  void accountClient
    .restore()
    .then(() => schedule())
    .catch(() => {});
  return () => {
    stopped = true;
    wake = undefined;
    clearTimeout(timer);
    data();
    gate();
    time();
    unsub();
  };
}
