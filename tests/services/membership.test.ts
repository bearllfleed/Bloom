import { bindAppearanceAccess, hasAppearancePro } from '@/stores/appearanceAccess';
import { canSaveIcon, effectiveAppearance, specialIcons } from '@/domain/membership/appearance';
import { billingPeriods, proCapabilities, isSnapshot, type MembershipStatus } from '@/domain/membership/entitlement';
import { createMembershipService } from '@/services/membership/membershipService';
import { createDevelopmentSource } from '@/services/membership/development';
import * as variant from '@/platform/appVariant';

jest.mock('@/platform/clock', () => ({ clock: { systemNow: () => 100 } }));
jest.mock('@/platform/appVariant', () => ({ __esModule: true, isDevToolsEnabled: true }));

const pro = {
  subject: 'a',
  version: 1,
  verifiedAt: 90,
  cacheUntil: 200,
  expiresAt: 180,
  status: 'subscribed',
  period: 'monthly',
  autoRenew: true,
};

test.each(billingPeriods)('%s 同权，取消续期仍可使用至截止时刻', async (period) => {
  let time = 100;
  const service = createMembershipService(
    async () => ({ ...pro, period, autoRenew: false }),
    () => time,
  );
  service.reset('a');
  expect(await service.refresh()).toBe(true);
  expect(service.status()).toBe('cancelled');
  for (const capability of proCapabilities)
    expect(service.access(capability)).toBe(capability === 'dazi.access' ? 'verifyOnline' : 'allowed');
  time = 180;
  expect(service.status()).toBe('expired');
  expect(service.access('yearbook.generate')).toBe('requiresPro');
});

test.each([
  { period: 'trial' },
  { period: 'permanent' },
  { autoRenew: 1 },
  { subject: 'b' },
  { version: -1 },
  { expiresAt: Infinity },
  { expiresAt: 90 },
  { cacheUntil: 90 },
  { status: 'pro' },
])('拒绝错误快照 %j', (patch) => {
  expect(isSnapshot({ ...pro, ...patch }, 'a')).toBe(false);
});

test('离线仅在可信时间窗口内复用，失败不抹掉有效权益', async () => {
  let time = 100;
  const source = jest
    .fn()
    .mockResolvedValueOnce({ ...pro, cacheUntil: 120 })
    .mockRejectedValue(Error('offline'));
  const service = createMembershipService(source, () => time);
  expect(await service.refresh()).toBe(false);
  service.reset('a');
  await service.refresh();
  expect(await service.refresh()).toBe(false);
  expect(service.access('appearance.themes')).toBe('allowed');
  for (time of [89, 120, NaN]) expect(service.access('appearance.themes')).toBe('refresh');
});

test.each(['refunded', 'revoked', 'expired', 'free'])('%s 后拒绝旧授权重放', async (status) => {
  const source = jest
    .fn()
    .mockResolvedValueOnce(pro)
    .mockResolvedValueOnce({ ...pro, version: 2, status })
    .mockResolvedValue(pro);
  const service = createMembershipService(source);
  service.reset('a');
  await service.refresh();
  expect(service.status()).toBe('active');
  await service.refresh();
  expect(await service.refresh()).toBe(false);
  expect(service.status()).toBe(status);
  for (const capability of proCapabilities) expect(service.access(capability)).toBe('requiresPro');
});

test('同一会话合并并发刷新，旧请求不能覆盖重新登录后的结果', async () => {
  let finish!: (s: unknown) => void;
  const source = jest
    .fn()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValue({ ...pro, status: 'free' });
  const service = createMembershipService(source);
  service.reset('a');
  const stale = service.refresh();
  expect(service.refresh()).toBe(stale);
  service.reset();
  service.reset('a');
  await service.refresh();
  finish({ ...pro, version: 10 });
  expect(await stale).toBe(false);
  expect(service.status()).toBe('free');
  expect(source).toHaveBeenCalledTimes(2);
});

test('模拟授权仅在启用开发工具的开发构建内生效', async () => {
  let state: MembershipStatus = 'active';
  const source = createDevelopmentSource(
    () => state,
    () => 100,
  );
  const enabled = jest.replaceProperty(variant, 'isDevToolsEnabled', true);
  const dev = jest.replaceProperty(globalThis, '__DEV__', true);
  try {
    expect(await source('a')).toMatchObject({ status: 'subscribed' });
    state = 'refunded';
    expect(await source('a')).toMatchObject({ status: 'refunded' });
    state = 'active';
    enabled.replaceValue(false);
    expect(await source('a')).toBeNull();
    enabled.replaceValue(true);
    dev.replaceValue(false);
    expect(await source('a')).toBeNull();
  } finally {
    jest.restoreAllMocks();
  }
});

test('自动续期跨周期必须刷新，不直接引导重复购买', async () => {
  let time = 100;
  const service = createMembershipService(
    async () => pro,
    () => time,
  );
  service.reset('a');
  await service.refresh();
  time = 180;
  expect(service.status()).toBe('unknown');
  expect(service.access('yearbook.customize')).toBe('refresh');
});

test('拒绝其他账号和过期或未来的快照，切换账号立即清除本地权益', async () => {
  const source = jest
    .fn()
    .mockResolvedValueOnce(pro)
    .mockResolvedValueOnce(pro)
    .mockResolvedValueOnce({ ...pro, subject: 'b', cacheUntil: 100 })
    .mockResolvedValueOnce({ ...pro, subject: 'b', verifiedAt: 101 });
  const service = createMembershipService(source);
  service.reset('a');
  expect(await service.refresh()).toBe(true);
  service.reset('b');
  expect(service.status()).toBe('unknown');
  for (let n = 0; n < 3; n++) expect(await service.refresh()).toBe(false);
  expect(service.access('dazi.access')).toBe('refresh');
});

test.each([120, 200])('核验缓存截止 %i，订阅或缓存先到期时通知外观回退', async (cacheUntil) => {
  jest.useFakeTimers();
  let now = 100;
  const service = createMembershipService(
    async () => ({ ...pro, cacheUntil }),
    () => now,
  );
  const release = bindAppearanceAccess(service);
  const observed: boolean[] = [];
  const unsubscribe = service.subscribe(() => observed.push(hasAppearancePro()));
  try {
    service.reset('a');
    await service.refresh();
    expect(effectiveAppearance('dew', 'leaves', hasAppearancePro())).toEqual({ theme: 'dew', effect: 'leaves' });
    now = Math.min(cacheUntil, pro.expiresAt);
    jest.advanceTimersByTime(now - 100);
    expect(observed.slice(-2)).toEqual([true, false]);
    expect(effectiveAppearance('dew', 'leaves', hasAppearancePro())).toEqual({ theme: 'sage', effect: 'classic' });
  } finally {
    unsubscribe();
    release();
    jest.useRealTimers();
  }
});

test('备份中的未知外观回退，动效关闭在免费状态仍生效', () => {
  expect(effectiveAppearance('unknown', 'unknown', true)).toEqual({ theme: 'sage', effect: 'classic' });
  expect(effectiveAppearance('sea', 'off', false)).toEqual({ theme: 'sage', effect: 'off' });
});
test.each(specialIcons)('到期允许保留原图标 %s，禁止新增和换用其他专属图标', (id) => {
  expect(canSaveIcon(id, id, false)).toBe(true);
  expect(canSaveIcon(id, undefined, false)).toBe(false);
  expect(
    canSaveIcon(
      id,
      specialIcons.find((i) => i !== id),
      false,
    ),
  ).toBe(false);
  expect(canSaveIcon('collect/star', id, false)).toBe(true);
  expect(canSaveIcon(id, undefined, true)).toBe(true);
});
