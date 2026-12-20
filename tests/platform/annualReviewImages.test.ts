import { annualReviewImages } from '@/platform/annualReviewImages';

const mockRequestPermissions = jest.fn();
const mockAssetCreate = jest.fn();
const mockMediaLibraryModuleLoaded = jest.fn();
const mockIsAvailable = jest.fn();
const mockShareAsync = jest.fn();
const mockOpenSettings = jest.fn();

jest.mock('expo-media-library', () => {
  mockMediaLibraryModuleLoaded();
  return {
    requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissions(...args),
    Asset: { create: (...args: unknown[]) => mockAssetCreate(...args) },
  };
});

jest.mock('expo-sharing', () => ({
  isAvailableAsync: (...args: unknown[]) => mockIsAvailable(...args),
  shareAsync: (...args: unknown[]) => mockShareAsync(...args),
}));

jest.mock('expo-linking', () => ({
  openSettings: (...args: unknown[]) => mockOpenSettings(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAssetCreate.mockResolvedValue({ id: 'asset-1' });
  mockIsAvailable.mockResolvedValue(true);
  mockShareAsync.mockResolvedValue(undefined);
  mockOpenSettings.mockResolvedValue(undefined);
});

test('加载年度回顾图片服务时不提前加载原生相册模块', () => {
  expect(mockMediaLibraryModuleLoaded).not.toHaveBeenCalled();
});

test('保存年度回顾只请求写入权限并通过 Asset.create 写入相册', async () => {
  mockRequestPermissions.mockResolvedValue({ granted: true });

  await expect(annualReviewImages.save('file:///annual-review.png')).resolves.toBe('saved');
  expect(mockRequestPermissions).toHaveBeenCalledWith(true);
  expect(mockAssetCreate).toHaveBeenCalledWith('file:///annual-review.png');
});

test('照片权限被拒绝时不写入相册', async () => {
  mockRequestPermissions.mockResolvedValue({ granted: false });

  await expect(annualReviewImages.save('file:///annual-review.png')).resolves.toBe('permission-denied');
  expect(mockAssetCreate).not.toHaveBeenCalled();
});

test('年度回顾以 PNG 文件打开系统分享', async () => {
  await annualReviewImages.share('file:///annual-review.png');

  expect(mockShareAsync).toHaveBeenCalledWith('file:///annual-review.png', {
    dialogTitle: '分享年度回顾',
    mimeType: 'image/png',
    UTI: 'public.png',
  });
});

test('系统分享不可用时返回可读错误，并支持打开应用设置', async () => {
  mockIsAvailable.mockResolvedValue(false);

  await expect(annualReviewImages.share('file:///annual-review.png')).rejects.toThrow('当前设备不支持系统分享');
  expect(mockShareAsync).not.toHaveBeenCalled();

  await annualReviewImages.openSettings();
  expect(mockOpenSettings).toHaveBeenCalledTimes(1);
});
