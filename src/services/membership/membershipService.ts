import {
  decideAccess,
  isSnapshot,
  membershipStatus,
  type MembershipSnapshot,
  type ProCapability,
} from '@/domain/membership/entitlement';
import { clock } from '@/platform/clock';

/** 接入商店时由可信传输层提供核验结果。不可传入本地偏好、备份或未验签的持久化数据。 */
export type MembershipSource = (subject: string) => Promise<unknown>;

/** 会话内缓存。注销或切换订阅主体需调用 reset，丢弃旧会话尚未完成的请求。 */
export function createMembershipService(source: MembershipSource, now = clock.systemNow) {
  let snapshot: MembershipSnapshot | null = null;
  let subject = '';
  let session = 0;
  let pending: Promise<boolean> | undefined;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function scheduleExpiry() {
    clearTimeout(timer);
    if (snapshot && listeners.size) {
      const end =
        snapshot.status === 'subscribed' ? Math.min(snapshot.expiresAt, snapshot.cacheUntil) : snapshot.cacheUntil;
      const delay = end - now();
      if (delay > 0) timer = setTimeout(changed, Math.min(delay, 2147483647));
    }
  }
  function changed() {
    scheduleExpiry();
    for (const listener of listeners) listener();
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    if (listeners.size === 1) scheduleExpiry();
    return () => {
      listeners.delete(listener);
      if (!listeners.size) clearTimeout(timer);
    };
  }
  const status = () => membershipStatus(snapshot, now());

  function reset(nextSubject = '') {
    session++;
    subject = nextSubject;
    snapshot = null;
    pending = undefined;
    changed();
  }

  async function load(id: number, owner: string) {
    try {
      const value = await source(owner);
      if (session !== id || !isSnapshot(value, owner)) return false;
      const time = now();
      if (!Number.isSafeInteger(time) || value.verifiedAt > time || value.cacheUntil <= time) return false;
      if (snapshot && value.version <= snapshot.version) return false;
      snapshot = Object.freeze({ ...value });
      changed();
      return true;
    } catch {
      // 暂时失联保留最后一次核验结果，读时仍检查有效期。
      return false;
    }
  }

  function refresh() {
    if (!subject.trim()) return Promise.resolve(false);
    const id = session;
    pending ??= load(id, subject).finally(() => {
      if (id === session) pending = undefined;
    });
    return pending;
  }

  return {
    reset,
    refresh,
    status,
    subscribe,
    access: (capability: ProCapability) => decideAccess(status(), capability),
  };
}
