/**
 * 应用配置（技术方案 3、15）。构建类型由环境变量 EXPO_PUBLIC_APP_VARIANT 决定：
 * - development：开发版，包名带 .dev 后缀，含组件陈列、时间旅行等开发工具；
 * - preview：内测版，包名带 .preview 后缀；
 * - production：正式版。
 * 三种构建包名不同，可以同时装在一台手机上互不覆盖。
 * 包名中的 com.bloom.habit 为占位，开通 Apple 开发者账号后替换成自己的反向域名，之后不要再改。
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

type Variant = 'development' | 'preview' | 'production';

const variant: Variant = (process.env.EXPO_PUBLIC_APP_VARIANT as Variant | undefined) ?? 'development';
const BASE_ID = 'com.bloom.habit';
const suffix = variant === 'production' ? '' : `.${variant === 'development' ? 'dev' : 'preview'}`;
const displayName = variant === 'production' ? '日芽' : variant === 'preview' ? '日芽 内测' : '日芽 开发';
const displayNameHant = variant === 'production' ? '日芽' : variant === 'preview' ? '日芽 測試' : '日芽 開發';
const displayNameEn = variant === 'production' ? 'Sunsprig' : variant === 'preview' ? 'Sunsprig Beta' : 'Sunsprig Dev';

const PAPER = '#FFFAF0';
const NIGHT = '#1C1C1E';
const ACCENT = '#405B3F';
const enableRemoteNotifications = process.env.BLOOM_LOCAL_IOS_PERSONAL_TEAM !== '1';
const enableHealthKit = process.env.BLOOM_ENABLE_HEALTHKIT === '1' && enableRemoteNotifications;

function inviteLinkUrl(): URL | null {
  const raw = process.env.EXPO_PUBLIC_INVITE_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname !== '/' && url.pathname !== '')
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

const inviteLink = inviteLinkUrl();

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: displayName,
  slug: 'bloom',
  scheme: 'bloom',
  version: '0.2.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/images/icon.png',
  backgroundColor: PAPER,
  locales: {
    'zh-Hans': {
      ios: {
        CFBundleDisplayName: displayName,
        CFBundleName: displayName,
        NSPhotoLibraryUsageDescription: '允许日芽访问相册，给心情配上照片。',
        NSPhotoLibraryAddUsageDescription: '允许日芽将年度回顾保存到相册。',
        NSCameraUsageDescription: '允许日芽使用相机，拍一张照片记下此刻的心情。',
        ...(enableHealthKit ? { NSHealthShareUsageDescription: '日芽仅读取饮水量，用于你选择的饮水项目。' } : {}),
      },
      android: {
        app_name: displayName,
      },
    },
    'zh-Hant': {
      ios: {
        CFBundleDisplayName: displayNameHant,
        CFBundleName: displayNameHant,
        NSPhotoLibraryUsageDescription: '允許日芽存取相簿，為心情配上照片。',
        NSPhotoLibraryAddUsageDescription: '允許日芽將年度回顧儲存到相簿。',
        NSCameraUsageDescription: '允許日芽使用相機，拍一張照片記下此刻的心情。',
        ...(enableHealthKit ? { NSHealthShareUsageDescription: '日芽僅讀取飲水量，用於你選擇的飲水項目。' } : {}),
      },
      android: {
        app_name: displayNameHant,
      },
    },
    en: {
      ios: {
        CFBundleDisplayName: displayNameEn,
        CFBundleName: displayNameEn,
        NSPhotoLibraryUsageDescription: 'Allow Sunsprig to access your Photos to attach pictures to mood entries.',
        NSPhotoLibraryAddUsageDescription: 'Allow Sunsprig to save your Year in Review poster to Photos.',
        NSCameraUsageDescription: 'Allow Sunsprig to use the camera to capture a photo for your mood journal.',
        ...(enableHealthKit
          ? { NSHealthShareUsageDescription: 'Sunsprig only reads water intake for your linked hydration habit.' }
          : {}),
      },
      android: {
        app_name: displayNameEn,
      },
    },
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: BASE_ID + suffix,
    buildNumber: '2',
    appleTeamId: '9849JR8DZU',
    ...(inviteLink ? { associatedDomains: [`applinks:${inviteLink.host}`] } : {}),
    ...(enableHealthKit ? { entitlements: { 'com.apple.developer.healthkit': true } } : {}),
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      ITSAppUsesNonExemptEncryption: false,
      ...(enableHealthKit ? { NSHealthShareUsageDescription: '日芽仅读取饮水量，用于你选择的饮水项目。' } : {}),
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: '日芽备份',
          CFBundleTypeRole: 'Editor',
          LSHandlerRank: 'Owner',
          LSItemContentTypes: ['com.bloom.habit.backup'],
        },
      ],
      UTExportedTypeDeclarations: [
        {
          UTTypeIdentifier: 'com.bloom.habit.backup',
          UTTypeDescription: '日芽备份',
          UTTypeConformsTo: ['public.data', 'public.archive'],
          UTTypeTagSpecification: {
            'public.filename-extension': ['bloom'],
            'public.mime-type': 'application/x-bloom-backup',
          },
        },
      ],
    },
  },
  android: {
    package: BASE_ID + suffix,
    versionCode: 2,
    permissions: [
      'android.permission.INTERNET',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.VIBRATE',
      'android.permission.SCHEDULE_EXACT_ALARM',
      'android.permission.USE_EXACT_ALARM',
    ],
    intentFilters: [
      ...(inviteLink
        ? [
            {
              action: 'VIEW' as const,
              autoVerify: true,
              data: [{ scheme: 'https', host: inviteLink.hostname, pathPrefix: '/invite' }],
              category: ['DEFAULT' as const, 'BROWSABLE' as const],
            },
          ]
        : []),
      {
        action: 'VIEW',
        autoVerify: false,
        data: [
          { scheme: 'content', mimeType: 'application/x-bloom-backup' },
          { scheme: 'file', mimeType: 'application/x-bloom-backup' },
          { scheme: 'content', pathPattern: '.*\\.bloom' },
          { scheme: 'file', pathPattern: '.*\\.bloom' },
        ],
        category: ['DEFAULT', 'BROWSABLE'],
      },
    ],
    adaptiveIcon: {
      backgroundColor: '#567054',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    './modules/bloom-widgets/plugin.js',
    [
      'expo-audio',
      {
        microphonePermission: false,
        recordAudioAndroid: false,
        enableBackgroundRecording: false,
        enableBackgroundPlayback: false,
      },
    ],
    'expo-asset',
    'expo-router',
    'expo-status-bar',
    'expo-sqlite',
    [
      'expo-secure-store',
      {
        configureAndroidBackup: true,
        faceIDPermission: false,
      },
    ],
    'expo-font',
    'expo-sharing',
    [
      'expo-notifications',
      {
        color: ACCENT,
        sounds: ['./assets/audio/primary.wav'],
        enableRemoteNotifications,
      },
    ],
    [
      'expo-localization',
      {
        supportedLocales: ['zh-Hans', 'zh-Hant', 'en'],
        allowDynamicLocaleChangesAndroid: true,
        supportsRTL: false,
      },
    ],
    [
      'expo-media-library',
      {
        photosPermission: false,
        savePhotosPermission: '允许日芽将年度回顾保存到相册。',
        isAccessMediaLocationEnabled: false,
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 160,
        resizeMode: 'contain',
        backgroundColor: PAPER,
        dark: { image: './assets/images/splash-icon-dark.png', backgroundColor: NIGHT },
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: '允许日芽访问相册，给心情配上照片。',
        cameraPermission: '允许日芽使用相机，拍一张照片记下此刻的心情。',
        microphonePermission: false,
      },
    ],
    ['expo-file-system', { enableFileSharing: true, supportsOpeningDocumentsInPlace: true }],
    [
      'expo-build-properties',
      {
        ios: { deploymentTarget: '17.0', buildReactNativeFromSource: true },
        android: { minSdkVersion: 26 },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    ...config.extra,
    enableRemoteNotifications,
    appVariant: variant,
    enableHealthKit,
  },
});
