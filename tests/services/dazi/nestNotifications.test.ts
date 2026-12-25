import { setNestPush, startNestNotifications } from '@/services/dazi/nestNotifications';
import { nestPushToken, onNestTokenChange } from '@/platform/nestPush';

const mockNest = jest.fn(async () => ({}));
const mockRefresh = jest.fn(async () => {});
let mockDevice = 'phone';
let mockEnabled = false;
let mockListener: () => void;
jest.mock('@/utils/id', () => ({ newId: () => 'request' }));
jest.mock('@/services/dazi/accountConfig', () => ({ resolveAccountConfig: () => ({ configured: true }) }));
jest.mock('@/services/dazi/accountClient', () => ({
  accountClient: {
    getState: () => ({
      identity: { deviceId: mockDevice },
      overview: { pushEnabled: mockEnabled, pushAvailable: true, epoch: 1 },
    }),
    nest: (...args: unknown[]) => Reflect.apply(mockNest, null, args),
    refreshOverview: () => mockRefresh(),
    restore: async () => {},
    subscribe: (fn: () => void) => {
      mockListener = fn;
      return jest.fn();
    },
  },
}));
jest.mock('@/platform/nestPush', () => ({
  nestPushToken: jest.fn(),
  onNestTokenChange: jest.fn(),
  supportsNestPush: true,
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockDevice = 'phone';
  mockEnabled = false;
});
it('M7 未开启时启动不取令牌，显式开启才请求权限，关闭不再调系统权限', async () => {
  const stop = startNestNotifications();
  expect(nestPushToken).not.toHaveBeenCalled();
  jest.mocked(nestPushToken).mockResolvedValue('synthetic');
  await setNestPush(true);
  expect(nestPushToken).toHaveBeenCalledWith(true, undefined);
  expect(mockNest).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        type: 'push',
        token: 'synthetic',
        locale: 'zh-Hans',
        timeZone: expect.any(String),
      }),
    }),
    expect.any(Function),
  );
  await setNestPush(false);
  expect(nestPushToken).toHaveBeenCalledTimes(1);
  expect(mockNest).toHaveBeenLastCalledWith(
    expect.objectContaining({ command: { type: 'push', token: null } }),
    expect.any(Function),
  );
  stop?.();
});
it('M7 等待系统权限期间切号，不给新账号登记旧设备', async () => {
  jest.mocked(nestPushToken).mockImplementationOnce(async () => {
    mockDevice = 'new';
    return 'synthetic';
  });
  await expect(setNestPush(true)).rejects.toThrow('账号或通知设置已变化');
  expect(mockNest).not.toHaveBeenCalled();
});
it('M7 已订阅设备更新令牌不弹窗，取消订阅后停止监听', async () => {
  mockEnabled = true;
  const remove = jest.fn();
  jest.mocked(onNestTokenChange).mockReturnValue(remove);
  jest.mocked(nestPushToken).mockResolvedValue('synthetic');
  const stop = startNestNotifications();
  await Promise.resolve();
  expect(nestPushToken).toHaveBeenCalledWith(false, undefined);
  const native = { type: 'ios' as const, data: 'synthetic-token' };
  jest.mocked(onNestTokenChange).mock.calls[0]![0](native);
  await Promise.resolve();
  expect(nestPushToken).toHaveBeenLastCalledWith(false, native);
  mockEnabled = false;
  mockListener();
  stop?.();
  expect(remove).toHaveBeenCalledTimes(1);
});
