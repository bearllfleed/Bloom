/**
 * 应用内短音引擎（docs/window-journal/feedback.md）：
 * - 窗边日记短音、小窝互动音效及柔和系统提醒试听；
 * - 全局同时最多播放一段短音，不排队追播；高优先级可打断低优先级尾音；
 * - 尊重偏好开关、前台状态、系统静音/混音、读屏静音与专注静默规则；
 * - 短音加载超过 200ms 自动放弃，绝不阻塞操作。
 */
import type { AudioPlayer } from 'expo-audio';
import { AccessibilityInfo, AppState } from 'react-native';

import { usePrefs } from '@/stores/prefsStore';

import { monotonicNow } from './monotonicNow';

const clips = {
  bloom: require('../../assets/audio/bloom.wav'),
  fullWindow: require('../../assets/audio/full-window.wav'),
  lampOut: require('../../assets/audio/lamp-out.wav'),
  highFive: require('../../assets/audio/high-five.wav'),
  sendFlower: require('../../assets/audio/send-flower.wav'),
  openPrint: require('../../assets/audio/open-print.wav'),
  /** 仅用于「提醒设置 → 柔和提醒音」显式试听，不覆盖系统通知资源 */
  softReminder: require('../../assets/audio/primary.wav'),
};

export type SoundCue = keyof typeof clips;

const CUE_PRIORITY: Record<SoundCue, number> = {
  softReminder: 1,
  highFive: 2,
  sendFlower: 2,
  openPrint: 2,
  bloom: 2,
  fullWindow: 3,
  lampOut: 4,
};

const NORMAL_SOUND_MIN_GAP_MS = 350;
const LOAD_TIMEOUT_MS = 200;

const players = new Map<SoundCue, AudioPlayer>();
let modePromise: Promise<void> | undefined;
let activeToken: symbol | null = null;
let activeCue: SoundCue | null = null;
let lastSoundAt = -NORMAL_SOUND_MIN_GAP_MS;
let screenReaderEnabled = false;
let focusRunning = false;

function initScreenReaderWatcher() {
  if (typeof AccessibilityInfo?.isScreenReaderEnabled !== 'function') return;
  AccessibilityInfo.isScreenReaderEnabled()
    .then((v) => {
      screenReaderEnabled = Boolean(v);
    })
    .catch(() => {});
  AccessibilityInfo.addEventListener?.('screenReaderChanged', (v) => {
    screenReaderEnabled = Boolean(v);
    if (screenReaderEnabled) stopSounds();
  });
}
initScreenReaderWatcher();

/** 供专注服务同步当前是否处于专注运行态：运行期间其他应用内短音静默 */
export function setSoundFocusRunning(running: boolean): void {
  focusRunning = running;
}

/** 仅供测试注入读屏状态 */
export function setSoundScreenReaderForTest(enabled: boolean): void {
  screenReaderEnabled = enabled;
}

function isPlaybackAllowed(cue: SoundCue, bypassFocusMute: boolean): boolean {
  if (!usePrefs.getState().sound) return false;
  if (AppState?.currentState && AppState.currentState !== 'active') return false;
  if (screenReaderEnabled && cue !== 'softReminder') return false;
  if (focusRunning && !bypassFocusMute && cue !== 'lampOut' && cue !== 'softReminder') return false;
  return true;
}

/** 立即停止当前尾音并作废尚未开始的准备请求（撤销、切页、退后台、关开关时调用） */
export function stopSounds(): void {
  activeToken = null;
  if (activeCue) {
    try {
      players.get(activeCue)?.pause();
    } catch {
      // 忽略释放态异常
    }
    activeCue = null;
  }
}

export function releaseSounds(): void {
  stopSounds();
  for (const player of players.values()) {
    try {
      player.release();
    } catch {
      // 忽略已释放对象
    }
  }
  players.clear();
  modePromise = undefined;
  lastSoundAt = -NORMAL_SOUND_MIN_GAP_MS;
}

export interface PlaySoundOptions {
  /** 开关从关到开试听等显式场景可跳过间隔限频 */
  bypassThrottle?: boolean;
  /** 允许在专注运行态播放 */
  bypassFocusMute?: boolean;
}

function loadExpoAudio(): typeof import('expo-audio') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-audio') as typeof import('expo-audio');
}

export async function playSound(cue: SoundCue, options: PlaySoundOptions = {}): Promise<boolean> {
  if (!isPlaybackAllowed(cue, Boolean(options.bypassFocusMute))) return false;

  const now = monotonicNow();
  const nextPriority = CUE_PRIORITY[cue];
  const prevPriority = activeCue ? CUE_PRIORITY[activeCue] : 0;
  const isUpgrade = nextPriority > prevPriority;

  if (!options.bypassThrottle && !isUpgrade && now - lastSoundAt < NORMAL_SOUND_MIN_GAP_MS) {
    return false;
  }

  // 全局单槽：立即停止较低或同级尾音，避免重叠
  if (activeCue) {
    try {
      players.get(activeCue)?.pause();
    } catch {
      // ignore
    }
  }

  const token = Symbol(cue);
  activeToken = token;
  activeCue = cue;
  const startedAt = monotonicNow();

  try {
    const audio = loadExpoAudio();
    modePromise ??= audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    await modePromise;
    if (activeToken !== token || !isPlaybackAllowed(cue, Boolean(options.bypassFocusMute))) return false;
    if (monotonicNow() - startedAt > LOAD_TIMEOUT_MS) return false;

    let player = players.get(cue);
    if (player) {
      await player.seekTo(0);
    } else {
      player = audio.createAudioPlayer(clips[cue]);
      players.set(cue, player);
    }

    if (activeToken !== token || !isPlaybackAllowed(cue, Boolean(options.bypassFocusMute))) return false;
    if (monotonicNow() - startedAt > LOAD_TIMEOUT_MS) return false;

    lastSoundAt = monotonicNow();
    player.play();
    return true;
  } catch {
    if (activeToken === token) releaseSounds();
    return false;
  }
}
