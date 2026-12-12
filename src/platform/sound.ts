import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';

import { usePrefs } from '@/stores/prefsStore';

const clips = {
  primary: require('../../assets/audio/primary.wav'),
  tabToday: require('../../assets/audio/tab.wav'),
  tabProjects: require('../../assets/audio/tab-projects.wav'),
  tabStats: require('../../assets/audio/tab-stats.wav'),
  tabAchievements: require('../../assets/audio/tab-achievements.wav'),
  tabMe: require('../../assets/audio/tab-me.wav'),
  checkIn: require('../../assets/audio/feedback.wav'),
  undo: require('../../assets/audio/undo.wav'),
  perfectDay: require('../../assets/audio/perfect-day.wav'),
  badge: require('../../assets/audio/badge.wav'),
};

type Cue = keyof typeof clips;
const players = new Map<Cue, AudioPlayer>();
let mode: Promise<void> | undefined;
const requests = new Map<string, symbol>();

export function releaseSounds() {
  requests.clear();
  for (const player of players.values()) player.release();
  players.clear();
  mode = undefined;
}

function enabled() {
  return usePrefs.getState().sound && AppState.currentState === 'active';
}

export async function playSound(cue: Cue): Promise<void> {
  if (!enabled()) return;
  const channel = cue.startsWith('tab') ? 'tab' : cue === 'undo' ? 'checkIn' : cue;
  const current = Symbol(cue);
  requests.set(channel, current);
  try {
    mode ??= setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    await mode;
    if (requests.get(channel) !== current || !enabled()) return;
    if (cue === 'undo') players.get('checkIn')?.pause();
    let player = players.get(cue);
    if (player) {
      await player.seekTo(0);
    } else {
      player = createAudioPlayer(clips[cue]);
      players.set(cue, player);
    }
    if (requests.get(channel) === current && enabled()) player.play();
  } catch {
    if (requests.get(channel) === current) releaseSounds();
  }
}
