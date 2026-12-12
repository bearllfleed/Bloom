import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export interface WaterSample {
  id: string;
  at: number;
  ml: number;
}

export interface WaterPage {
  samples: WaterSample[];
  deleted: string[];
  cursor: string;
  hasMore: boolean;
}

interface WaterBridge {
  isAvailable(): boolean;
  storageDirectory(create: boolean): string | null;
  requestRead(): Promise<boolean>;
  readPage(startMs: number, cursor: string | null): Promise<WaterPage | null>;
}

let bridge: WaterBridge | null | undefined;

export function waterBridge() {
  if (Platform.OS !== 'ios') return null;
  if (bridge === undefined) bridge = requireOptionalNativeModule<WaterBridge>('BloomWater');
  return bridge;
}

export function canReadWater() {
  return Constants.expoConfig?.extra?.enableHealthKit === true && waterBridge()?.isAvailable() === true;
}
