import { act } from 'react';
import { createRoot } from 'test-renderer';
import { AppearanceSheet } from '@/features/appearance/AppearanceSheet';
import { openMembership } from '@/features/membership/entry';
import { translate } from '@/i18n/core';
import { setAppearanceDemo } from '@/stores/appearanceAccess';

const mockUpdate = jest.fn();
jest.mock('@/stores/prefsStore', () => ({
  usePrefs: () => ({ themeColor: 'sage', checkinEffect: 'classic', update: mockUpdate }),
}));
jest.mock('@/features/membership/entry', () => ({ openMembership: jest.fn() }));
jest.mock('@/platform/appVariant', () => ({ isDevToolsEnabled: true }));
jest.mock('@/ui/components/KeyboardForm', () => ({ KeyboardScrollView: 'Scroll' }));
jest.mock('@/ui/components/ListRow', () => ({ ListRow: 'Row' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'Button' }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'Text' }));
jest.mock('@/ui/components/StickerCard', () => ({ StickerCard: 'Card' }));
jest.mock('@/ui/components/PetalBurst', () => ({ PetalBurst: 'Burst' }));
jest.mock('@/ui/icons/ProProjectIcon', () => ({ ProProjectIcon: 'Icon' }));
jest.mock('@/ui/motion', () => ({ useMotionReduced: () => false }));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  ThemePreview: 'Preview',
  useTheme: () => ({ colors: {}, scheme: 'light' }),
}));

test('免费局部预览不保存，跳转会员中心后保留选择，获得权限仍需主动应用', async () => {
  const root = createRoot();
  const close = jest.fn();
  const dev = jest.replaceProperty(globalThis, '__DEV__', true);
  const press = async (key: string) => {
    const text = translate(key, { ns: 'settings' });
    const button = root.container.queryAll((n) => n.type === 'Button' && n.props.label.includes(text))[0];
    expect(button).toBeDefined();
    await act(async () => button!.props.onPress());
  };
  try {
    await act(async () => root.render(<AppearanceSheet close={close} />));
    await press('personal.dark');
    await press('personal.sea');
    await press('personal.leaves');
    const sample = root.container.queryAll((n) => n.type === 'Preview')[0];
    expect(sample?.props).toMatchObject({ scheme: 'dark', id: 'sea' });
    await press('membership.learn');
    expect(openMembership).toHaveBeenCalledWith({ origin: 'appearance' });
    expect(close).not.toHaveBeenCalled();
    await press('personal.demo');
    expect(mockUpdate).not.toHaveBeenCalled();
    await press('personal.apply');
    expect(mockUpdate).toHaveBeenCalledWith({ themeColor: 'sea', checkinEffect: 'leaves' });
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    setAppearanceDemo(false);
    dev.restore();
  }
});
