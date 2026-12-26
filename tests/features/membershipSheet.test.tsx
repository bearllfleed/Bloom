import { act } from 'react';
import { createRoot } from 'test-renderer';
import { MembershipSheet } from '@/features/membership/MembershipSheet';
import { translate } from '@/i18n/core';

let mockDeveloper = true;
jest.mock('@/platform/appVariant', () => ({
  get isDevToolsEnabled() {
    return mockDeveloper;
  },
}));
jest.mock('@/platform/clock', () => ({ clock: { systemNow: () => 100 } }));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { toast: jest.fn() } }));
jest.mock('@/ui/components/KeyboardForm', () => ({ KeyboardScrollView: 'Scroll' }));
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'Row' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'Button' }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'Text' }));
jest.mock('@/ui/components/StickerCard', () => ({ StickerCard: 'Card' }));
jest.mock('@/ui/windowJournal/WindowScene', () => ({ WindowScene: 'Scene' }));

const label = (key: string) => translate('membership.' + key, { ns: 'settings' });
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  root = createRoot();
  mockDeveloper = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
});
function button(key: string) {
  return root.container.queryAll((n) => n.type === 'Button' && n.props.label === label(key))[0];
}
test('未接商店时不显示虚构价格或购买，关闭开发工具后无模拟入口', async () => {
  mockDeveloper = false;
  const close = jest.fn();
  await act(async () => root.render(<MembershipSheet entry={{ origin: 'me' }} close={close} />));
  expect(button('demo')).toBeUndefined();
  expect(button('select')).toBeUndefined();
  expect(root.container.queryAll((n) => n.type === 'Text' && n.props.children === label('notLive'))).toHaveLength(1);
  await act(async () => button('continue')!.props.onPress());
  expect(close).toHaveBeenCalledTimes(1);
});
test('演示不预选方案，恢复购买不会激活搭子或自动加入', async () => {
  const onVerified = jest.fn();
  const close = jest.fn();
  await act(async () =>
    root.render(<MembershipSheet entry={{ origin: 'invite', nestPro: false, onVerified }} close={close} />),
  );
  await act(async () => button('demo')!.props.onPress());
  expect(button('select')?.props.disabled).toBe(true);
  await act(async () => button('demoRestore')!.props.onPress());
  expect(root.container.queryAll((n) => n.type === 'Text' && n.props.children === label('demoSuccess'))).toHaveLength(
    1,
  );
  await act(async () => button('back')!.props.onPress());
  expect(close).not.toHaveBeenCalled();
  expect(onVerified).not.toHaveBeenCalled();
});
test('邀请入口只有服务端确认权益后才返回并重验邀请', async () => {
  const onVerified = jest.fn();
  const close = jest.fn();
  const refreshNest = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await act(async () =>
    root.render(
      <MembershipSheet entry={{ origin: 'invite', nestPro: false, onVerified, refreshNest }} close={close} />,
    ),
  );
  await act(async () => button('refresh')!.props.onPress());
  expect(onVerified).not.toHaveBeenCalled();
  await act(async () => button('refresh')!.props.onPress());
  expect(onVerified).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
});
