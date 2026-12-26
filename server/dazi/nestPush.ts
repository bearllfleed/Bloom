import type { DatabaseSync } from 'node:sqlite';
import { isAppLocale, type AppLocale } from '../../src/i18n/locale';
import { policyFor } from './recoveryPolicy';

export const pushAvailable = () => process.env.BLOOM_EXPO_PUSH_ENABLED === '1';

const DEFAULT_PUSH_LOCALE: AppLocale = 'zh-Hans';
const DEFAULT_TIME_ZONE = 'Asia/Shanghai';

const PUSH_COPY: Record<AppLocale, { title: string; body: string }> = {
  'zh-Hans': { title: '日芽', body: '小窝有新的互动，打开看看吧。' },
  'zh-Hant': { title: '日芽', body: '小窩有新的互動，打開看看吧。' },
  en: { title: 'Sunsprig', body: 'New activity in your nest. Tap to check it out.' },
};

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

/** 按指定 IANA 时区判断当前是否处于当地静默时段（22:00–07:59）。非法时区兜底 Asia/Shanghai。 */
export function isQuietHoursInZone(now: number, timeZone: string = DEFAULT_TIME_ZONE): boolean {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(now));
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    return hour < 8 || hour >= 22;
  } catch {
    const hour = Math.floor((now / 3600000 + 8) % 24);
    return hour < 8 || hour >= 22;
  }
}

export function pushCopyForLocale(locale: unknown): { title: string; body: string } {
  return isAppLocale(locale) ? PUSH_COPY[locale] : PUSH_COPY[DEFAULT_PUSH_LOCALE];
}

function ensurePushDeviceColumns(db: DatabaseSync) {
  const cols = (db.prepare('PRAGMA table_info(nest_push_devices)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('locale')) {
    db.exec(`ALTER TABLE nest_push_devices ADD COLUMN locale TEXT NOT NULL DEFAULT '${DEFAULT_PUSH_LOCALE}'`);
  }
  if (!cols.includes('time_zone')) {
    db.exec(`ALTER TABLE nest_push_devices ADD COLUMN time_zone TEXT NOT NULL DEFAULT '${DEFAULT_TIME_ZONE}'`);
  }
}

export function installInbox(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS nest_reads(message_id TEXT PRIMARY KEY REFERENCES nest_messages(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS nest_push_devices(
 device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
 account_id TEXT NOT NULL REFERENCES accounts(id), token TEXT UNIQUE NOT NULL,
 locale TEXT NOT NULL DEFAULT '${DEFAULT_PUSH_LOCALE}',
 time_zone TEXT NOT NULL DEFAULT '${DEFAULT_TIME_ZONE}');
 CREATE TABLE IF NOT EXISTS nest_push_queue(
 message_id TEXT NOT NULL REFERENCES nest_messages(id) ON DELETE CASCADE,
 device_id TEXT NOT NULL REFERENCES nest_push_devices(device_id) ON DELETE CASCADE,
 due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,ticket TEXT, PRIMARY KEY(message_id,device_id));
 CREATE INDEX IF NOT EXISTS nest_push_due ON nest_push_queue(due);
 CREATE TRIGGER IF NOT EXISTS nest_push_logout AFTER UPDATE OF revoked_at ON devices WHEN NEW.revoked_at IS NOT NULL BEGIN
 DELETE FROM nest_push_devices WHERE device_id=NEW.id; END;
 DROP TRIGGER IF EXISTS nest_push_enqueue;
 CREATE TRIGGER nest_push_enqueue AFTER INSERT ON nest_messages BEGIN
 INSERT INTO nest_push_queue(message_id,device_id,due)
 SELECT NEW.id,d.device_id,NEW.created_at FROM nest_push_devices d JOIN nest_members m ON d.account_id=m.account_id
 WHERE m.id=NEW.to_member_id; END;
 CREATE TRIGGER IF NOT EXISTS nest_push_read AFTER INSERT ON nest_reads BEGIN
 DELETE FROM nest_push_queue WHERE message_id=NEW.message_id AND ticket IS NULL; END;
 `);
  ensurePushDeviceColumns(db);
}

export function markRead(db: DatabaseSync, id: string, ids: string[]) {
  const mark = db.prepare(
    'INSERT OR IGNORE INTO nest_reads SELECT msg.id FROM nest_messages msg JOIN nest_members m ON m.id=msg.to_member_id WHERE m.account_id=? AND msg.id=?',
  );
  for (const key of ids) mark.run(id, key);
}

export function configurePush(
  db: DatabaseSync,
  id: string,
  device: string,
  token: unknown,
  locale?: unknown,
  timeZone?: unknown,
) {
  if (
    token !== null &&
    (!pushAvailable() || typeof token !== 'string' || !/^(Expo|Exponent)PushToken\[[\w-]{8,256}\]$/.test(token))
  )
    return false;
  if (locale !== undefined && !isAppLocale(locale)) return false;
  if (timeZone !== undefined && !isValidTimeZone(timeZone)) return false;

  if (token === null) db.prepare('DELETE FROM nest_push_devices WHERE device_id=?').run(device);
  else {
    const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : DEFAULT_PUSH_LOCALE;
    const resolvedZone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
    db.prepare('DELETE FROM nest_push_devices WHERE token=? AND device_id<>?').run(token, device);
    db.prepare(
      `INSERT INTO nest_push_devices(device_id,account_id,token,locale,time_zone) VALUES(?,?,?,?,?)
       ON CONFLICT(device_id) DO UPDATE SET token=excluded.token,locale=excluded.locale,time_zone=excluded.time_zone`,
    ).run(device, id, token, resolvedLocale, resolvedZone);
  }
  return true;
}

type Delivery = { status: string; id?: string; details?: { error?: string } };
type Job = {
  message_id: string;
  device_id: string;
  attempts: number;
  ticket: string | null;
  token: string;
  locale: string;
  time_zone: string;
  subject: string;
  allowed: number;
  created_at: number;
  reaction: string;
  active: number;
};

export async function expoDelivery(
  token: string,
  ticket: string | null,
  locale: AppLocale = DEFAULT_PUSH_LOCALE,
): Promise<Delivery | undefined> {
  const access = process.env.BLOOM_EXPO_ACCESS_TOKEN;
  const copy = pushCopyForLocale(locale);
  const response = await fetch('https://exp.host/--/api/v2/push/' + (ticket ? 'getReceipts' : 'send'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: 'Bearer ' + access } : {}) },
    body: JSON.stringify(
      ticket
        ? { ids: [ticket] }
        : {
            to: token,
            title: copy.title,
            body: copy.body,
            data: { kind: 'dazi' },
            ttl: 300,
            channelId: 'bloom-dazi',
          },
    ),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('push transport');
  const { data } = (await response.json()) as { data: Delivery & Record<string, Delivery> };
  return ticket ? data[ticket] : data;
}

// Claim one job before network I/O. A revoked device, deleted interaction or opened inbox cancels pending delivery.
export async function dispatchPush(db: DatabaseSync, now: number, deliver = expoDelivery) {
  if (!pushAvailable()) return;
  const job = db
    .prepare(
      `SELECT q.*,p.token,p.locale,p.time_zone,a.subject,m.created_at,m.reaction,coalesce(pref.allow_reminders,1) allowed,
 a.tier='pro' AND EXISTS(SELECT 1 FROM account_sessions s WHERE s.device_id=q.device_id AND s.revoked_at IS NULL AND s.refresh_expires_at>?) active
 FROM nest_push_queue q JOIN nest_push_devices p USING(device_id) JOIN accounts a ON p.account_id=a.id
 JOIN nest_messages m ON m.id=q.message_id LEFT JOIN nest_preferences pref ON pref.account_id=p.account_id
 WHERE q.due<=? ORDER BY q.due LIMIT 1`,
    )
    .get(now, now) as Job | undefined;
  if (!job) return;
  const keys = [job.message_id, job.device_id];
  const remove = () => db.prepare('DELETE FROM nest_push_queue WHERE message_id=? AND device_id=?').run(...keys);
  const policy = policyFor(job.subject);
  if (
    !job.active ||
    job.attempts >= 5 ||
    now - job.created_at > 86400000 ||
    (!job.ticket &&
      (isQuietHoursInZone(now, job.time_zone) ||
        now - job.created_at > 300000 ||
        !policy.readRecovery ||
        policy.stopWrites ||
        process.env.BLOOM_DISABLE_TAKEOVER === '1' ||
        (!job.allowed && ['remind', 'petRemind'].includes(job.reaction))))
  ) {
    remove();
    return;
  }
  if (
    !db
      .prepare('UPDATE nest_push_queue SET attempts=attempts+1,due=? WHERE message_id=? AND device_id=? AND due<=?')
      .run(now + Math.max(15000, 5000 * 2 ** job.attempts), ...keys, now).changes
  )
    return;
  const locale: AppLocale = isAppLocale(job.locale) ? job.locale : DEFAULT_PUSH_LOCALE;
  const result = await deliver(job.token, job.ticket, locale).catch(() => undefined);
  if (!result || result.details?.error === 'MessageRateExceeded') return;
  if (result.details?.error === 'DeviceNotRegistered')
    db.prepare('DELETE FROM nest_push_devices WHERE device_id=? AND token=?').run(job.device_id, job.token);
  if (!job.ticket && result.status === 'ok' && result.id) {
    db.prepare('UPDATE nest_push_queue SET ticket=?,due=?,attempts=0 WHERE message_id=? AND device_id=?').run(
      result.id,
      now + 900000,
      ...keys,
    );
  } else remove();
}
