import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';

import { playSound, releaseSounds } from '@/platform/sound';

let mockEnabled = true;
jest.mock('@/stores/prefsStore', () => ({ usePrefs: { getState: () => ({ sound: mockEnabled, haptics: false }) } }));
jest.mock('react-native', () => ({ AppState: { currentState: 'active' } }));
jest.mock('expo-audio', () => ({ createAudioPlayer: jest.fn(), setAudioModeAsync: jest.fn() }));

const player = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(), release: jest.fn() };

beforeEach(() => {
  jest.resetAllMocks();
  mockEnabled = true;
  AppState.currentState = 'active';
  jest.mocked(setAudioModeAsync).mockResolvedValue(undefined);
  jest.mocked(createAudioPlayer).mockReturnValue(player as unknown as AudioPlayer);
});

afterEach(releaseSounds);

it('音效关闭或应用在后台时不启动音频', async () => {
  mockEnabled = false;
  await playSound('primary');
  await playSound('tabToday');
  await playSound('checkIn');
  mockEnabled = true;
  AppState.currentState = 'background';
  await playSound('badge');
  expect(setAudioModeAsync).not.toHaveBeenCalled();
  expect(createAudioPlayer).not.toHaveBeenCalled();
});

it('切换标签时不吞掉已触发的打卡声，快速连切只播放最新一次', async () => {
  await Promise.all([playSound('checkIn'), playSound('tabToday'), playSound('tabProjects')]);
  expect(createAudioPlayer).toHaveBeenCalledTimes(2);
  expect(player.play).toHaveBeenCalledTimes(2);
  await playSound('tabProjects');
  expect(createAudioPlayer).toHaveBeenCalledTimes(2);
  expect(player.seekTo).toHaveBeenCalledWith(0);
  expect(player.play).toHaveBeenCalledTimes(3);
});

it('撤销会停掉打卡尾音，并取消还在准备中的打卡声', async () => {
  await playSound('checkIn');
  await Promise.all([playSound('checkIn'), playSound('undo')]);
  expect(player.pause).toHaveBeenCalledTimes(1);
  expect(player.play).toHaveBeenCalledTimes(2);
});

it('关闭触感后仍播放，遵循静音并复用播放器从头播放', async () => {
  await playSound('checkIn');
  await playSound('checkIn');
  expect(setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
  expect(createAudioPlayer).toHaveBeenCalledTimes(1);
  expect(player.seekTo).toHaveBeenCalledWith(0);
  expect(player.play).toHaveBeenCalledTimes(2);
  releaseSounds();
  expect(player.release).toHaveBeenCalledTimes(1);
});

it('准备音频期间关闭开关，重新开启也不会补播之前的提示音', async () => {
  const pending = playSound('perfectDay');
  releaseSounds();
  await pending;
  expect(player.play).not.toHaveBeenCalled();
});

it('音频初始化失败不阻断操作，下次可重试', async () => {
  jest.mocked(setAudioModeAsync).mockRejectedValueOnce(new Error('unavailable'));
  await playSound('badge');
  expect(player.play).not.toHaveBeenCalled();
  await playSound('badge');
  expect(player.play).toHaveBeenCalledTimes(1);
});
