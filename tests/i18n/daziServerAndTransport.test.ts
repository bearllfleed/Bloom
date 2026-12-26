import { DatabaseSync } from 'node:sqlite';

import { setCurrentLocale } from '@/i18n';
import { resolveDaziServerError } from '@/services/dazi/errorText';
import {
  configurePush,
  dispatchPush,
  isQuietHoursInZone,
  isValidTimeZone,
  pushCopyForLocale,
  installInbox,
} from '../../server/dazi/nestPush';
import { openDaziDatabase } from '../../server/dazi/db';

describe('M5: dazi server push localization, timezones, and error resolution', () => {
  afterEach(() => {
    setCurrentLocale('zh-Hans');
    delete process.env.BLOOM_EXPO_PUSH_ENABLED;
  });

  it('evaluates quiet hours according to each device timezone rather than fixed Beijing time', () => {
    // 2026-12-25 15:00 UTC = 23:00 Asia/Shanghai (quiet), 10:00 America/New_York (awake)
    const utc15 = Date.parse('2026-12-25T15:00:00Z');
    expect(isQuietHoursInZone(utc15, 'Asia/Shanghai')).toBe(true);
    expect(isQuietHoursInZone(utc15, 'America/New_York')).toBe(false);

    // 2026-12-25 04:00 UTC = 12:00 Asia/Shanghai (awake), 23:00 America/New_York prev day (quiet)
    const utc04 = Date.parse('2026-12-25T04:00:00Z');
    expect(isQuietHoursInZone(utc04, 'Asia/Shanghai')).toBe(false);
    expect(isQuietHoursInZone(utc04, 'America/New_York')).toBe(true);

    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Not/A_Zone')).toBe(false);
  });

  it('builds localized push copy for zh-Hans, zh-Hant, and en', () => {
    expect(pushCopyForLocale('zh-Hans')).toEqual({ title: '日芽', body: '小窝有新的互动，打开看看吧。' });
    expect(pushCopyForLocale('zh-Hant')).toEqual({ title: '日芽', body: '小窩有新的互動，打開看看吧。' });
    expect(pushCopyForLocale('en')).toEqual({
      title: 'Sunsprig',
      body: 'New activity in your nest. Tap to check it out.',
    });
    expect(pushCopyForLocale('unknown')).toEqual({ title: '日芽', body: '小窝有新的互动，打开看看吧。' });
  });

  it.each(['pro', 'free'])(
    'stores locale and timezone and delivers localized pushes only to Pro (%s)',
    async (tier) => {
      process.env.BLOOM_EXPO_PUSH_ENABLED = '1';
      const db: DatabaseSync = openDaziDatabase(':memory:');
      db.exec(`
      CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, account_id TEXT NOT NULL, revoked_at INTEGER);
      CREATE TABLE IF NOT EXISTS account_sessions(device_id TEXT NOT NULL, revoked_at INTEGER, refresh_expires_at INTEGER NOT NULL);
    `);
      installInbox(db);
      const now = Date.parse('2026-12-25T15:00:00Z'); // NY 10:00 AM (active), Beijing 23:00 (quiet)
      db.prepare('INSERT INTO accounts(id,subject,token_hash,tier,created_at) VALUES(?,?,?,?,?)').run(
        'acc1',
        'sub1',
        'hash1',
        tier,
        now,
      );
      db.prepare('INSERT INTO devices(id,account_id,revoked_at) VALUES(?,?,NULL)').run('dev1', 'acc1');
      db.prepare('INSERT INTO account_sessions(device_id,revoked_at,refresh_expires_at) VALUES(?,NULL,?)').run(
        'dev1',
        now + 3600000,
      );
      db.prepare(
        'INSERT INTO nests(id,owner_account_id,name,pet,pet_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
      ).run('nest1', 'acc1', 'Morning', 'cat', 'Mochi', now, now);
      db.prepare('INSERT INTO nest_members(id,nest_id,account_id,alias,owner,joined_at) VALUES(?,?,?,?,?,?)').run(
        'mem1',
        'nest1',
        'acc1',
        'Alex',
        1,
        now,
      );
      db.prepare('INSERT INTO nest_rows(id,nest_id,created_at) VALUES(?,?,?)').run('row1', 'nest1', now);

      expect(configurePush(db, 'acc1', 'dev1', 'ExponentPushToken[abcdef123456]', 'en', 'America/New_York')).toBe(true);
      db.prepare(
        'INSERT INTO nest_messages(id,nest_id,from_member_id,to_member_id,row_id,reaction,day,created_at) VALUES(?,?,?,?,?,?,?,?)',
      ).run('nmsg_1', 'nest1', 'mem1', 'mem1', 'row1', 'flower', '2026-12-25', now);

      const calls: { token: string; ticket: string | null; locale: string }[] = [];
      await dispatchPush(db, now, async (token, ticket, locale) => {
        calls.push({ token, ticket, locale });
        return { status: 'ok', id: 'ticket_1' };
      });

      expect(calls).toEqual(
        tier === 'pro' ? [{ token: 'ExponentPushToken[abcdef123456]', ticket: null, locale: 'en' }] : [],
      );
      db.close();
    },
  );

  it('resolves dazi server errors by code across locales without leaking raw Chinese to English users', () => {
    setCurrentLocale('en');
    expect(
      resolveDaziServerError({
        code: 'INVALID_CODE',
        raw: '验证码无效或已失效',
        sensitive: [],
        status: 400,
        scope: 'account',
      }),
    ).toBe('Invalid or expired code. Check it or request a new one.');

    expect(
      resolveDaziServerError({
        code: undefined,
        raw: '某些中文错误提示',
        sensitive: [],
        status: 409,
        scope: 'nest',
      }),
    ).toBe('Something changed on the server. Refresh and try again.');

    setCurrentLocale('zh-Hant');
    expect(
      resolveDaziServerError({
        code: 'RATE_LIMITED',
        raw: '请求过于频繁，请 30 秒后再试',
        sensitive: [],
        status: 429,
        scope: 'account',
      }),
    ).toBe('請求過於頻繁，請稍後再試');

    setCurrentLocale('zh-Hans');
    expect(
      resolveDaziServerError({
        code: 'RATE_LIMITED',
        raw: '请求过于频繁，请 30 秒后再试',
        sensitive: [],
        status: 429,
        scope: 'account',
      }),
    ).toBe('请求过于频繁，请 30 秒后再试');

    // Never reflect secrets even in zh-Hans
    expect(
      resolveDaziServerError({
        code: undefined,
        raw: '出错了 secret123 失败',
        sensitive: ['secret123'],
        status: 400,
        scope: 'account',
      }),
    ).toBe('请求未通过校验，请检查输入后重试');
  });
});
