import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';

import {
  playSound,
  releaseSounds,
  setSoundFocusRunning,
  setSoundScreenReaderForTest,
  stopSounds,
} from '@/platform/sound';

let mockEnabled = true;
let mockNow = 1000;

jest.mock('@/stores/prefsStore', () => ({ usePrefs: { getState: () => ({ sound: mockEnabled, haptics: false }) } }));
jest.mock('@/platform/monotonicNow', () => ({ monotonicNow: () => mockNow }));
jest.mock('react-native', () => ({
  AppState: { currentState: 'active' },
  AccessibilityInfo: {
    isScreenReaderEnabled: jest.fn().mockResolvedValue(false),
    addEventListener: jest.fn(),
  },
}));
jest.mock('expo-audio', () => ({ createAudioPlayer: jest.fn(), setAudioModeAsync: jest.fn() }));

const player = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(), release: jest.fn() };

beforeEach(() => {
  jest.resetAllMocks();
  mockEnabled = true;
  mockNow = 1000;
  AppState.currentState = 'active';
  setSoundFocusRunning(false);
  setSoundScreenReaderForTest(false);
  jest.mocked(setAudioModeAsync).mockResolvedValue(undefined);
  jest.mocked(createAudioPlayer).mockReturnValue(player as unknown as AudioPlayer);
});

afterEach(releaseSounds);

it('音效关闭、应用在后台、读屏开启或专注运行时按规则静默', async () => {
  mockEnabled = false;
  await playSound('bloom');
  mockEnabled = true;
  AppState.currentState = 'background';
  await playSound('fullWindow');
  AppState.currentState = 'active';
  setSoundScreenReaderForTest(true);
  await playSound('bloom');
  setSoundScreenReaderForTest(false);
  setSoundFocusRunning(true);
  await playSound('bloom');
  expect(setAudioModeAsync).not.toHaveBeenCalled();
  expect(createAudioPlayer).not.toHaveBeenCalled();

  // 专注运行期间灯息仍可播放
  await playSound('lampOut');
  expect(player.play).toHaveBeenCalledTimes(1);
});

it('同级普通音 350ms 内节流，高优先级满窗/灯息可立即打断低优先级尾音', async () => {
  expect(await playSound('bloom')).toBe(true);
  mockNow += 100;
  expect(await playSound('sendFlower')).toBe(false);
  // 满窗优先级高于开花，可打断并播放
  expect(await playSound('fullWindow')).toBe(true);
  expect(player.pause).toHaveBeenCalledTimes(1);
  expect(player.play).toHaveBeenCalledTimes(2);
});

it('stopSounds 立即停掉尾音并作废尚未准备完成的音效', async () => {
  await playSound('bloom');
  stopSounds();
  expect(player.pause).toHaveBeenCalledTimes(1);

  mockNow += 500;
  const pending = playSound('fullWindow');
  stopSounds();
  expect(await pending).toBe(false);
  expect(player.play).toHaveBeenCalledTimes(1);
});

it('遵循静音并复用播放器从头播放，释放后清空', async () => {
  await playSound('bloom');
  mockNow += 500;
  await playSound('bloom');
  expect(setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
  expect(createAudioPlayer).toHaveBeenCalledTimes(1);
  expect(player.seekTo).toHaveBeenCalledWith(0);
  expect(player.play).toHaveBeenCalledTimes(2);
  releaseSounds();
  expect(player.release).toHaveBeenCalledTimes(1);
});

it('音频初始化失败不阻断操作，下次可重试', async () => {
  jest.mocked(setAudioModeAsync).mockRejectedValueOnce(new Error('unavailable'));
  expect(await playSound('openPrint')).toBe(false);
  expect(player.play).not.toHaveBeenCalled();
  mockNow += 500;
  expect(await playSound('openPrint')).toBe(true);
  expect(player.play).toHaveBeenCalledTimes(1);
});
