import * as Linking from 'expo-linking';
import * as Sharing from 'expo-sharing';

export type SaveAnnualReviewImageResult = 'saved' | 'permission-denied';

const MEDIA_LIBRARY_UNAVAILABLE_MESSAGE = '当前版本缺少相册模块，请更新应用后重试';

function loadMediaLibrary(): typeof import('expo-media-library') {
  try {
    // Keep the native module out of the route's startup path. Development builds
    // created before expo-media-library was installed do not contain this module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-media-library') as typeof import('expo-media-library');
  } catch (error) {
    if (error instanceof Error && error.message.includes("Cannot find native module 'ExpoMediaLibraryNext'")) {
      throw new Error(MEDIA_LIBRARY_UNAVAILABLE_MESSAGE, { cause: error });
    }
    throw error;
  }
}

export const annualReviewImages = {
  async save(uri: string): Promise<SaveAnnualReviewImageResult> {
    const { Asset, requestPermissionsAsync } = loadMediaLibrary();
    const permission = await requestPermissionsAsync(true);
    if (!permission.granted) return 'permission-denied';
    await Asset.create(uri);
    return 'saved';
  },

  async share(uri: string): Promise<void> {
    if (!(await Sharing.isAvailableAsync())) {
      throw new Error('当前设备不支持系统分享');
    }
    await Sharing.shareAsync(uri, {
      dialogTitle: '分享年度回顾',
      mimeType: 'image/png',
      UTI: 'public.png',
    });
  },

  async openSettings(): Promise<void> {
    await Linking.openSettings();
  },
};
