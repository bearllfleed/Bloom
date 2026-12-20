import { inviteShareContent } from '@/features/dazi/nest/copy';
import {
  inviteAppUrl,
  invitePublicUrl,
  inviteShareUrl,
  inviteStoreUrls,
  normalizeInviteCode,
} from '@/features/dazi/nest/inviteLinks';

const originalInviteOrigin = process.env.EXPO_PUBLIC_INVITE_ORIGIN;
const originalIosStore = process.env.EXPO_PUBLIC_IOS_STORE_URL;
const originalAndroidStore = process.env.EXPO_PUBLIC_ANDROID_STORE_URL;

afterEach(() => {
  if (originalInviteOrigin === undefined) delete process.env.EXPO_PUBLIC_INVITE_ORIGIN;
  else process.env.EXPO_PUBLIC_INVITE_ORIGIN = originalInviteOrigin;
  if (originalIosStore === undefined) delete process.env.EXPO_PUBLIC_IOS_STORE_URL;
  else process.env.EXPO_PUBLIC_IOS_STORE_URL = originalIosStore;
  if (originalAndroidStore === undefined) delete process.env.EXPO_PUBLIC_ANDROID_STORE_URL;
  else process.env.EXPO_PUBLIC_ANDROID_STORE_URL = originalAndroidStore;
});

test('邀请码统一为 8 位大写英文字母和数字', () => {
  expect(normalizeInviteCode('ab-cd 12_34extra')).toBe('ABCD1234');
  expect(inviteAppUrl('ab-cd 12_34')).toBe('bloom://dazi/join?token=ABCD1234');
});

test('公开邀请只接受纯 HTTPS 域名，配置后系统分享使用落地页链接', () => {
  process.env.EXPO_PUBLIC_INVITE_ORIGIN = 'https://invite.riya.example';

  expect(invitePublicUrl('ABCD1234')).toBe('https://invite.riya.example/invite/?token=ABCD1234');
  expect(inviteShareUrl('ABCD1234')).toBe('https://invite.riya.example/invite/?token=ABCD1234');
  expect(invitePublicUrl('ABCD1234', 'http://invite.riya.example')).toBeNull();
  expect(invitePublicUrl('ABCD1234', 'https://invite.riya.example/path')).toBeNull();

  expect(inviteShareContent({ name: '两个小懒蛋', petName: '饭团' }, 'abcd1234', 'ios')).toEqual({
    title: '两个小懒蛋邀请你加入日芽',
    message: '来「日芽」和我一起养饭团吧 🐾\n邀请码 ABCD1234',
    url: 'https://invite.riya.example/invite/?token=ABCD1234',
  });
  expect(inviteShareContent({ name: '两个小懒蛋', petName: '饭团' }, 'abcd1234', 'android').message).toContain(
    'https://invite.riya.example/invite/?token=ABCD1234',
  );
});

test('未配置 HTTPS 落地页时只分享邀请码，不把自定义协议交给微信', () => {
  delete process.env.EXPO_PUBLIC_INVITE_ORIGIN;

  expect(inviteShareUrl('ABCD1234')).toBeNull();
  expect(inviteShareContent({ name: '两个小懒蛋', petName: '饭团' }, 'abcd1234', 'ios')).toEqual({
    title: '两个小懒蛋邀请你加入日芽',
    message: '来「日芽」和我一起养饭团吧 🐾\n邀请码 ABCD1234',
  });
  expect(inviteShareContent({ name: '两个小懒蛋', petName: '饭团' }, 'abcd1234', 'android')).toEqual({
    title: '两个小懒蛋邀请你加入日芽',
    message: '来「日芽」和我一起养饭团吧 🐾\n邀请码 ABCD1234',
  });
});

test('应用商店配置允许完整 HTTPS 详情页链接', () => {
  process.env.EXPO_PUBLIC_IOS_STORE_URL = 'https://apps.apple.com/cn/app/id123456789?pt=1';
  process.env.EXPO_PUBLIC_ANDROID_STORE_URL = 'https://store.example.com/apps/com.bloom.habit?source=invite';

  expect(inviteStoreUrls()).toEqual({
    ios: 'https://apps.apple.com/cn/app/id123456789?pt=1',
    android: 'https://store.example.com/apps/com.bloom.habit?source=invite',
  });
});
