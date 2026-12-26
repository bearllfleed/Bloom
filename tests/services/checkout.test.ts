import { billingPeriods, type MembershipStatus } from '@/domain/membership/entitlement';
import { createCheckout, type SubscriptionStore } from '@/services/membership/checkout';
import { createPreview } from '@/services/membership/preview';

jest.mock('@/platform/clock', () => ({ clock: { systemNow: () => 100 } }));
jest.mock('@/platform/appVariant', () => ({ isDevToolsEnabled: true }));

const offers = billingPeriods.map((period, i) => ({ id: 'store-' + i, period, price: '€' + (i + 1), cycle: period }));
function setup() {
  const store: jest.Mocked<SubscriptionStore> = {
    products: jest.fn().mockResolvedValue([...offers].reverse()),
    purchase: jest.fn().mockResolvedValue('completed'),
    reconcile: jest.fn().mockResolvedValue('completed'),
    restore: jest.fn().mockResolvedValue('completed'),
    open: jest.fn(),
  };
  const status = jest.fn<MembershipStatus, []>().mockReturnValue('free');
  const refresh = jest.fn(async () => {
    status.mockReturnValue('active');
    return true;
  });
  return { store, status, refresh, flow: createCheckout(store, { status, refresh }) };
}
test('商店本地价格按周期排序，无默认方案，连点只提交选中商品一次', async () => {
  const { store, flow, refresh } = setup();
  await flow.load();
  expect(flow.getState().offers).toEqual(offers);
  await flow.submit('purchase');
  expect(store.purchase).not.toHaveBeenCalled();
  flow.select('store-2');
  await Promise.all([flow.submit('purchase'), flow.submit('purchase'), flow.submit('restore')]);
  expect(store.purchase).toHaveBeenCalledTimes(1);
  expect(store.purchase).toHaveBeenCalledWith('store-2');
  expect(store.restore).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(flow.getState().phase).toBe('verified');
});
test.each(['unknown', 'active', 'cancelled'] as const)('%s 禁止发起新订阅', async (state) => {
  const { flow, store, status } = setup();
  status.mockReturnValue(state);
  await flow.load();
  flow.select('store-0');
  await flow.submit('purchase');
  expect(store.purchase).not.toHaveBeenCalled();
});
test('缺商品、重复商品、空白价格或服务不可用时不使用兜底价格，仍可恢复', async () => {
  const { flow, store } = setup();
  store.products
    .mockResolvedValueOnce(offers.slice(1))
    .mockResolvedValueOnce([offers[0], offers[0], offers[2]])
    .mockResolvedValueOnce(offers.map((o) => ({ ...o, price: ' ' })))
    .mockRejectedValueOnce(Error());
  for (let i = 0; i < 4; i++) {
    await flow.load();
    expect(flow.getState()).toMatchObject({ phase: 'unavailable', offers: [] });
  }
  await flow.submit('restore');
  expect(flow.getState().phase).toBe('verified');
});
test.each(['pending', 'network', 'unverified'] as const)('%s 保留原订单，重新核验前不允许再购买', async (mode) => {
  const { flow, store, refresh } = setup();
  if (mode === 'pending') store.purchase.mockResolvedValueOnce('pending');
  if (mode === 'network') store.purchase.mockRejectedValueOnce(Error());
  if (mode === 'unverified') refresh.mockResolvedValueOnce(false);
  await flow.load();
  flow.select('store-0');
  await flow.submit('purchase');
  expect(flow.getState().phase).toBe(mode === 'pending' ? 'pending' : 'unverified');
  await flow.load();
  flow.select('store-1');
  await flow.submit('purchase');
  expect(store.purchase).toHaveBeenCalledTimes(1);
  await flow.submit('reconcile');
  expect(flow.getState().phase).toBe('verified');
});
test('取消及恢复无记录均不授予权益', async () => {
  const { flow, store, refresh } = setup();
  store.purchase.mockResolvedValueOnce('cancelled');
  store.restore.mockResolvedValueOnce('notFound');
  await flow.load();
  flow.select('store-1');
  await flow.submit('purchase');
  expect(flow.getState().phase).toBe('cancelled');
  await flow.submit('restore');
  expect(flow.getState().phase).toBe('notFound');
  expect(refresh).not.toHaveBeenCalled();
});
test('开发演示状态不在不同实例间共享，非开发构建无法创建演示', async () => {
  const preview = createPreview(billingPeriods)!;
  await preview.checkout.load();
  preview.checkout.select('monthly');
  await preview.checkout.submit('purchase');
  expect(preview.checkout.getState().phase).toBe('verified');
  expect(createPreview(billingPeriods)?.checkout.getState().phase).toBe('idle');
  const dev = jest.replaceProperty(globalThis, '__DEV__', false);
  try {
    expect(createPreview(billingPeriods)).toBeNull();
  } finally {
    dev.restore();
  }
});

test('恢复核验失败不能凭旧缓存宣布恢复成功', async () => {
  const { flow, status, refresh } = setup();
  status.mockReturnValue('active');
  refresh.mockResolvedValueOnce(false);
  await flow.submit('restore');
  expect(flow.getState().phase).toBe('unverified');
});
