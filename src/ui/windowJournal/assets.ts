/** 窗景、宠物肖像、心情、手绘物件与图鉴的静态资源。 */
import { isSpecialIcon } from '@/domain/membership/appearance';
import type { ImageSourcePropType } from 'react-native';

import { night } from '../tokens/palette';

export const WINDOW_SCENES = {
  today: require('../../../assets/window-journal/scene-today.webp') as ImageSourcePropType,
  dog: require('../../../assets/window-journal/scene-dog.webp') as ImageSourcePropType,
  memory: require('../../../assets/window-journal/scene-memory.webp') as ImageSourcePropType,
  nest: require('../../../assets/window-journal/scene-nest.webp') as ImageSourcePropType,
  focus: require('../../../assets/window-journal/scene-focus.webp') as ImageSourcePropType,
} as const;

export type WindowSceneKind = keyof typeof WINDOW_SCENES;

export interface SceneCoverTone {
  /** 与插画上沿自然衔接的顶栏取色背景 */
  topTint: string;
  /** 顶栏标题主色（确保与 topTint 高对比） */
  ink: string;
  /** 顶栏次要文字与箭头色 */
  subInk: string;
}

export interface SceneCoverTheme {
  light: SceneCoverTone;
  dark: SceneCoverTone;
}

/**
 * 各窗景插画的顶部取色与文字深浅适配表（方案 6）：
 * 取样自每幅水粉窗景上沿真实色温，用于通顶融边与滚动收敛回暖纸/暖炭灰。
 */
export const WINDOW_SCENE_THEMES: Record<WindowSceneKind, SceneCoverTheme> = {
  today: {
    light: { topTint: '#F4E4C6', ink: '#3A5438', subInk: '#5E4B39' },
    dark: { topTint: night.base, ink: night.text, subInk: night.textSecondary },
  },
  nest: {
    light: { topTint: '#E2E4C6', ink: '#2F432E', subInk: '#5B624B' },
    dark: { topTint: night.base, ink: night.text, subInk: night.textSecondary },
  },
  dog: {
    light: { topTint: '#E2E4C6', ink: '#2F432E', subInk: '#5B624B' },
    dark: { topTint: night.base, ink: night.text, subInk: night.textSecondary },
  },
  memory: {
    light: { topTint: '#E8DFC0', ink: '#352D26', subInk: '#665845' },
    dark: { topTint: night.base, ink: night.text, subInk: night.textSecondary },
  },
  focus: {
    light: { topTint: '#112A30', ink: '#FFF2D5', subInk: '#C6CAB6' },
    dark: { topTint: '#112A30', ink: '#FFF2D5', subInk: '#C6CAB6' },
  },
};

export function sceneCoverThemeOf(kind: WindowSceneKind, scheme: 'light' | 'dark'): SceneCoverTone {
  return WINDOW_SCENE_THEMES[kind][scheme];
}

export const ALBUM_PRINTS: Record<string, { source: ImageSourcePropType; backdrop: string; dominantLight: string }> = {
  A02: {
    source: require('../../../assets/window-journal/print-first-checkin.webp') as ImageSourcePropType,
    backdrop: '#5A4728',
    dominantLight: '#F9E79F',
  },
  A05: {
    source: require('../../../assets/window-journal/print-first-mood.webp') as ImageSourcePropType,
    backdrop: '#6B483D',
    dominantLight: '#F3C1AC',
  },
  A15: {
    source: require('../../../assets/window-journal/print-full-moon.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#284B57',
  },
  A01: {
    source: require('../../../assets/window-journal/print-first-project.webp') as ImageSourcePropType,
    backdrop: '#365047',
    dominantLight: '#CBE3EB',
  },
  A03: {
    source: require('../../../assets/window-journal/print-A03.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A04: {
    source: require('../../../assets/window-journal/print-A04.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A06: {
    source: require('../../../assets/window-journal/print-A06.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A07: {
    source: require('../../../assets/window-journal/print-A07.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A08: {
    source: require('../../../assets/window-journal/print-A08.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A09: {
    source: require('../../../assets/window-journal/print-A09.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A10: {
    source: require('../../../assets/window-journal/print-A10.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A11: {
    source: require('../../../assets/window-journal/print-A11.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A12: {
    source: require('../../../assets/window-journal/print-A12.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A13: {
    source: require('../../../assets/window-journal/print-A13.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A14: {
    source: require('../../../assets/window-journal/print-A14.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A16: {
    source: require('../../../assets/window-journal/print-A16.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#F7DEB1',
  },
  A17: {
    source: require('../../../assets/window-journal/print-A17.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A18: {
    source: require('../../../assets/window-journal/print-A18.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A19: {
    source: require('../../../assets/window-journal/print-A19.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A20: {
    source: require('../../../assets/window-journal/print-A20.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A21: {
    source: require('../../../assets/window-journal/print-A21.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A22: {
    source: require('../../../assets/window-journal/print-A22.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#F7DEB1',
  },
  A23: {
    source: require('../../../assets/window-journal/print-A23.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#F7DEB1',
  },
  A24: {
    source: require('../../../assets/window-journal/print-A24.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A25: {
    source: require('../../../assets/window-journal/print-A25.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A26: {
    source: require('../../../assets/window-journal/print-A26.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A27: {
    source: require('../../../assets/window-journal/print-A27.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A28: {
    source: require('../../../assets/window-journal/print-A28.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A29: {
    source: require('../../../assets/window-journal/print-A29.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A30: {
    source: require('../../../assets/window-journal/print-A30.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A31: {
    source: require('../../../assets/window-journal/print-A31.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A32: {
    source: require('../../../assets/window-journal/print-A32.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#F7DEB1',
  },
  A33: {
    source: require('../../../assets/window-journal/print-A33.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A34: {
    source: require('../../../assets/window-journal/print-A34.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A35: {
    source: require('../../../assets/window-journal/print-A35.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A36: {
    source: require('../../../assets/window-journal/print-A36.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A37: {
    source: require('../../../assets/window-journal/print-A37.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A38: {
    source: require('../../../assets/window-journal/print-A38.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A39: {
    source: require('../../../assets/window-journal/print-A39.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A40: {
    source: require('../../../assets/window-journal/print-A40.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A41: {
    source: require('../../../assets/window-journal/print-A41.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#F7DEB1',
  },
  A42: {
    source: require('../../../assets/window-journal/print-A42.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A43: {
    source: require('../../../assets/window-journal/print-A43.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A44: {
    source: require('../../../assets/window-journal/print-A44.webp') as ImageSourcePropType,
    backdrop: '#1C3640',
    dominantLight: '#F7DEB1',
  },
  A45: {
    source: require('../../../assets/window-journal/print-A45.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A46: {
    source: require('../../../assets/window-journal/print-A46.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A47: {
    source: require('../../../assets/window-journal/print-A47.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A48: {
    source: require('../../../assets/window-journal/print-A48.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A49: {
    source: require('../../../assets/window-journal/print-A49.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A50: {
    source: require('../../../assets/window-journal/print-A50.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A51: {
    source: require('../../../assets/window-journal/print-A51.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A52: {
    source: require('../../../assets/window-journal/print-A52.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A53: {
    source: require('../../../assets/window-journal/print-A53.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A54: {
    source: require('../../../assets/window-journal/print-A54.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A55: {
    source: require('../../../assets/window-journal/print-A55.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A56: {
    source: require('../../../assets/window-journal/print-A56.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A57: {
    source: require('../../../assets/window-journal/print-A57.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A58: {
    source: require('../../../assets/window-journal/print-A58.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A59: {
    source: require('../../../assets/window-journal/print-A59.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A60: {
    source: require('../../../assets/window-journal/print-A60.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A61: {
    source: require('../../../assets/window-journal/print-A61.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A62: {
    source: require('../../../assets/window-journal/print-A62.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A63: {
    source: require('../../../assets/window-journal/print-A63.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A64: {
    source: require('../../../assets/window-journal/print-A64.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A65: {
    source: require('../../../assets/window-journal/print-A65.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A66: {
    source: require('../../../assets/window-journal/print-A66.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A67: {
    source: require('../../../assets/window-journal/print-A67.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A68: {
    source: require('../../../assets/window-journal/print-A68.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A69: {
    source: require('../../../assets/window-journal/print-A69.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A70: {
    source: require('../../../assets/window-journal/print-A70.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A71: {
    source: require('../../../assets/window-journal/print-A71.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
  A72: {
    source: require('../../../assets/window-journal/print-A72.webp') as ImageSourcePropType,
    backdrop: '#48392B',
    dominantLight: '#F7DEB1',
  },
};

export const PET_PORTRAITS = {
  dog: require('../../../assets/window-journal/avatar-dog.webp') as ImageSourcePropType,
  cat: require('../../../assets/window-journal/avatar-cat.webp') as ImageSourcePropType,
} as const;

export const PET_ROOMS = {
  'window-sunny': require('../../../assets/window-journal/nest-room-sunny.webp') as ImageSourcePropType,
} as const;

export type BuiltinPetRoomId = keyof typeof PET_ROOMS;

export const PET_SPRITES = {
  cat: {
    idle: require('../../../assets/window-journal/pet-cat-idle.webp') as ImageSourcePropType,
    happy: require('../../../assets/window-journal/pet-cat-happy.webp') as ImageSourcePropType,
    paw: require('../../../assets/window-journal/pet-cat-paw.webp') as ImageSourcePropType,
    picked: require('../../../assets/window-journal/pet-cat-picked.webp') as ImageSourcePropType,
    play: require('../../../assets/window-journal/pet-cat-play.webp') as ImageSourcePropType,
    sleep: require('../../../assets/window-journal/pet-cat-sleep.webp') as ImageSourcePropType,
  },
  dog: {
    idle: require('../../../assets/window-journal/pet-dog-idle.webp') as ImageSourcePropType,
    happy: require('../../../assets/window-journal/pet-dog-happy.webp') as ImageSourcePropType,
    paw: require('../../../assets/window-journal/pet-dog-paw.webp') as ImageSourcePropType,
    picked: require('../../../assets/window-journal/pet-dog-picked.webp') as ImageSourcePropType,
    play: require('../../../assets/window-journal/pet-dog-play.webp') as ImageSourcePropType,
    sleep: require('../../../assets/window-journal/pet-dog-sleep.webp') as ImageSourcePropType,
  },
} as const;

export type PetSpritePose = keyof (typeof PET_SPRITES)['cat'];

export const PET_TOYS = {
  yarn: require('../../../assets/window-journal/toy-yarn.webp') as ImageSourcePropType,
  ball: require('../../../assets/window-journal/toy-ball.webp') as ImageSourcePropType,
} as const;

export type PetToyId = keyof typeof PET_TOYS;
export const MOOD_ART = {
  ecstatic: require('../../../assets/window-journal/mood-ecstatic.webp') as ImageSourcePropType,
  happy: require('../../../assets/window-journal/mood-happy.webp') as ImageSourcePropType,
  calm: require('../../../assets/window-journal/mood-calm.webp') as ImageSourcePropType,
  tired: require('../../../assets/window-journal/mood-tired.webp') as ImageSourcePropType,
  sad: require('../../../assets/window-journal/mood-sad.webp') as ImageSourcePropType,
} as const;
export const SPOT_OBJECTS = {
  balloon: require('../../../assets/window-journal/icon-balloon.webp') as ImageSourcePropType,
  clover: require('../../../assets/window-journal/icon-clover.webp') as ImageSourcePropType,
  crown: require('../../../assets/window-journal/icon-crown.webp') as ImageSourcePropType,
  diamond: require('../../../assets/window-journal/icon-diamond.webp') as ImageSourcePropType,
  heart: require('../../../assets/window-journal/icon-heart.webp') as ImageSourcePropType,
  rainbow: require('../../../assets/window-journal/icon-rainbow.webp') as ImageSourcePropType,
  rocket: require('../../../assets/window-journal/icon-rocket.webp') as ImageSourcePropType,
  star: require('../../../assets/window-journal/icon-star.webp') as ImageSourcePropType,
  trophy: require('../../../assets/window-journal/icon-trophy.webp') as ImageSourcePropType,
  briefcase: require('../../../assets/window-journal/icon-briefcase.webp') as ImageSourcePropType,
  'calendar-check': require('../../../assets/window-journal/icon-calendar-check.webp') as ImageSourcePropType,
  'coffee-off': require('../../../assets/window-journal/icon-coffee-off.webp') as ImageSourcePropType,
  hourglass: require('../../../assets/window-journal/icon-hourglass.webp') as ImageSourcePropType,
  lock: require('../../../assets/window-journal/icon-lock.webp') as ImageSourcePropType,
  mute: require('../../../assets/window-journal/icon-mute.webp') as ImageSourcePropType,
  'no-sugar': require('../../../assets/window-journal/icon-no-sugar.webp') as ImageSourcePropType,
  owl: require('../../../assets/window-journal/icon-owl.webp') as ImageSourcePropType,
  'phone-off': require('../../../assets/window-journal/icon-phone-off.webp') as ImageSourcePropType,
  target: require('../../../assets/window-journal/icon-target.webp') as ImageSourcePropType,
  'brush-teeth': require('../../../assets/window-journal/icon-brush-teeth.webp') as ImageSourcePropType,
  milk: require('../../../assets/window-journal/icon-milk.webp') as ImageSourcePropType,
  pill: require('../../../assets/window-journal/icon-pill.webp') as ImageSourcePropType,
  salad: require('../../../assets/window-journal/icon-salad.webp') as ImageSourcePropType,
  skincare: require('../../../assets/window-journal/icon-skincare.webp') as ImageSourcePropType,
  sun: require('../../../assets/window-journal/icon-sun.webp') as ImageSourcePropType,
  camera: require('../../../assets/window-journal/icon-camera.webp') as ImageSourcePropType,
  craft: require('../../../assets/window-journal/icon-craft.webp') as ImageSourcePropType,
  cupcake: require('../../../assets/window-journal/icon-cupcake.webp') as ImageSourcePropType,
  film: require('../../../assets/window-journal/icon-film.webp') as ImageSourcePropType,
  gamepad: require('../../../assets/window-journal/icon-gamepad.webp') as ImageSourcePropType,
  guitar: require('../../../assets/window-journal/icon-guitar.webp') as ImageSourcePropType,
  'music-disc': require('../../../assets/window-journal/icon-music-disc.webp') as ImageSourcePropType,
  palette: require('../../../assets/window-journal/icon-palette.webp') as ImageSourcePropType,
  bed: require('../../../assets/window-journal/icon-bed.webp') as ImageSourcePropType,
  broom: require('../../../assets/window-journal/icon-broom.webp') as ImageSourcePropType,
  'cat-bowl': require('../../../assets/window-journal/icon-cat-bowl.webp') as ImageSourcePropType,
  laundry: require('../../../assets/window-journal/icon-laundry.webp') as ImageSourcePropType,
  ledger: require('../../../assets/window-journal/icon-ledger.webp') as ImageSourcePropType,
  pan: require('../../../assets/window-journal/icon-pan.webp') as ImageSourcePropType,
  'piggy-bank': require('../../../assets/window-journal/icon-piggy-bank.webp') as ImageSourcePropType,
  'shopping-bag': require('../../../assets/window-journal/icon-shopping-bag.webp') as ImageSourcePropType,
  breath: require('../../../assets/window-journal/icon-breath.webp') as ImageSourcePropType,
  candle: require('../../../assets/window-journal/icon-candle.webp') as ImageSourcePropType,
  compass: require('../../../assets/window-journal/icon-compass.webp') as ImageSourcePropType,
  feather: require('../../../assets/window-journal/icon-feather.webp') as ImageSourcePropType,
  hug: require('../../../assets/window-journal/icon-hug.webp') as ImageSourcePropType,
  lotus: require('../../../assets/window-journal/icon-lotus.webp') as ImageSourcePropType,
  rain: require('../../../assets/window-journal/icon-rain.webp') as ImageSourcePropType,
  'smile-sun': require('../../../assets/window-journal/icon-smile-sun.webp') as ImageSourcePropType,
  'soft-cloud': require('../../../assets/window-journal/icon-soft-cloud.webp') as ImageSourcePropType,
  badminton: require('../../../assets/window-journal/icon-badminton.webp') as ImageSourcePropType,
  basketball: require('../../../assets/window-journal/icon-basketball.webp') as ImageSourcePropType,
  bicycle: require('../../../assets/window-journal/icon-bicycle.webp') as ImageSourcePropType,
  footprints: require('../../../assets/window-journal/icon-footprints.webp') as ImageSourcePropType,
  hiking: require('../../../assets/window-journal/icon-hiking.webp') as ImageSourcePropType,
  'jump-rope': require('../../../assets/window-journal/icon-jump-rope.webp') as ImageSourcePropType,
  swim: require('../../../assets/window-journal/icon-swim.webp') as ImageSourcePropType,
  bulb: require('../../../assets/window-journal/icon-bulb.webp') as ImageSourcePropType,
  chess: require('../../../assets/window-journal/icon-chess.webp') as ImageSourcePropType,
  globe: require('../../../assets/window-journal/icon-globe.webp') as ImageSourcePropType,
  graduate: require('../../../assets/window-journal/icon-graduate.webp') as ImageSourcePropType,
  headphones: require('../../../assets/window-journal/icon-headphones.webp') as ImageSourcePropType,
  laptop: require('../../../assets/window-journal/icon-laptop.webp') as ImageSourcePropType,
  pen: require('../../../assets/window-journal/icon-pen.webp') as ImageSourcePropType,
  letter: require('../../../assets/window-journal/obj-letter.webp') as ImageSourcePropType,
  clap: require('../../../assets/window-journal/obj-clap.webp') as ImageSourcePropType,
  bell: require('../../../assets/window-journal/obj-bell.webp') as ImageSourcePropType,
  paws: require('../../../assets/window-journal/obj-paws.webp') as ImageSourcePropType,
  dumbbell: require('../../../assets/window-journal/obj-dumbbell.webp') as ImageSourcePropType,
  apple: require('../../../assets/window-journal/obj-apple.webp') as ImageSourcePropType,
  tea: require('../../../assets/window-journal/obj-tea.webp') as ImageSourcePropType,
  watering: require('../../../assets/window-journal/obj-watering.webp') as ImageSourcePropType,
  house: require('../../../assets/window-journal/obj-house.webp') as ImageSourcePropType,
  chair: require('../../../assets/window-journal/obj-chair.webp') as ImageSourcePropType,
  folder: require('../../../assets/window-journal/obj-folder.webp') as ImageSourcePropType,
  pot: require('../../../assets/window-journal/obj-pot.webp') as ImageSourcePropType,
  plane: require('../../../assets/window-journal/obj-plane.webp') as ImageSourcePropType,
  alarm: require('../../../assets/window-journal/obj-alarm.webp') as ImageSourcePropType,
  books: require('../../../assets/window-journal/obj-books.webp') as ImageSourcePropType,
  landscape: require('../../../assets/window-journal/obj-landscape.webp') as ImageSourcePropType,
  diary: require('../../../assets/window-journal/obj-diary.webp') as ImageSourcePropType,
  water: require('../../../assets/window-journal/obj-water.webp') as ImageSourcePropType,
  book: require('../../../assets/window-journal/obj-book.webp') as ImageSourcePropType,
  sneaker: require('../../../assets/window-journal/obj-sneaker.webp') as ImageSourcePropType,
  mat: require('../../../assets/window-journal/obj-mat.webp') as ImageSourcePropType,
  moon: require('../../../assets/window-journal/obj-moon.webp') as ImageSourcePropType,
  poppy: require('../../../assets/window-journal/obj-poppy.webp') as ImageSourcePropType,
  notebook: require('../../../assets/window-journal/obj-notebook.webp') as ImageSourcePropType,
  cherries: require('../../../assets/window-journal/obj-cherries.webp') as ImageSourcePropType,
  coffee: require('../../../assets/window-journal/obj-coffee.webp') as ImageSourcePropType,
} as const;

export type SpotObjectId = keyof typeof SPOT_OBJECTS;

const ICON_TO_SPOT: Record<string, SpotObjectId> = {
  'collect/balloon': 'balloon',
  'collect/clover': 'clover',
  'collect/crown': 'crown',
  'collect/diamond': 'diamond',
  'collect/heart': 'heart',
  'collect/rainbow': 'rainbow',
  'collect/rocket': 'rocket',
  'collect/star': 'star',
  'collect/trophy': 'trophy',
  'habit/briefcase': 'briefcase',
  'habit/calendar-check': 'calendar-check',
  'habit/coffee-off': 'coffee-off',
  'habit/hourglass': 'hourglass',
  'habit/lock': 'lock',
  'habit/mute': 'mute',
  'habit/no-sugar': 'no-sugar',
  'habit/owl': 'owl',
  'habit/phone-off': 'phone-off',
  'habit/target': 'target',
  'health/brush-teeth': 'brush-teeth',
  'health/milk': 'milk',
  'health/pill': 'pill',
  'health/salad': 'salad',
  'health/skincare': 'skincare',
  'health/sun': 'sun',
  'hobby/camera': 'camera',
  'hobby/craft': 'craft',
  'hobby/cupcake': 'cupcake',
  'hobby/film': 'film',
  'hobby/gamepad': 'gamepad',
  'hobby/guitar': 'guitar',
  'hobby/music-disc': 'music-disc',
  'hobby/palette': 'palette',
  'life/bed': 'bed',
  'life/broom': 'broom',
  'life/cat-bowl': 'cat-bowl',
  'life/laundry': 'laundry',
  'life/ledger': 'ledger',
  'life/pan': 'pan',
  'life/piggy-bank': 'piggy-bank',
  'life/shopping-bag': 'shopping-bag',
  'mind/breath': 'breath',
  'mind/candle': 'candle',
  'mind/compass': 'compass',
  'mind/feather': 'feather',
  'mind/hug': 'hug',
  'mind/lotus': 'lotus',
  'mind/rain': 'rain',
  'mind/smile-sun': 'smile-sun',
  'mind/soft-cloud': 'soft-cloud',
  'sport/badminton': 'badminton',
  'sport/basketball': 'basketball',
  'sport/bicycle': 'bicycle',
  'sport/footprints': 'footprints',
  'sport/hiking': 'hiking',
  'sport/jump-rope': 'jump-rope',
  'sport/swim': 'swim',
  'study/bulb': 'bulb',
  'study/chess': 'chess',
  'study/globe': 'globe',
  'study/graduate': 'graduate',
  'study/headphones': 'headphones',
  'study/laptop': 'laptop',
  'study/pen': 'pen',
  'hobby/potted-plant': 'pot',
  'hobby/tea': 'tea',
  'life/dog-paw': 'paws',
  'life/watering-can': 'watering',
  'mind/love-letter': 'letter',
  'study/diary': 'diary',
  'health/water-cup': 'water',
  water: 'water',
  'study/book': 'book',
  'study/read': 'book',
  book: 'book',
  'sport/sneaker': 'sneaker',
  'sport/run': 'sneaker',
  'sport/walk': 'sneaker',
  'sport/dumbbell': 'dumbbell',
  'sport/yoga': 'mat',
  'sport/stretch': 'mat',
  'health/moon': 'moon',
  'health/sleep': 'moon',
  'health/alarm': 'alarm',

  'mind/flower': 'poppy',
  'collect/flower': 'poppy',
  'study/word-card': 'notebook',
  'study/note': 'notebook',
  'study/write': 'notebook',
  'habit/journal': 'notebook',
  'health/apple': 'apple',
  'health/fruit': 'cherries',
  'health/food': 'cherries',
  'habit/coffee': 'coffee',
  'health/tea': 'tea',
};

/** 按图标 ID 或项目名称智能匹配手绘水粉物件；未命中返回 null 以优雅回退矢量图标 */
export function resolveSpotObject(iconId?: string, projectName?: string): SpotObjectId | null {
  if (iconId && isSpecialIcon(iconId)) return null;
  // 早期未选图标的项目统一存为星星，保留其按常用名称识别物件的展示。
  if (iconId === 'collect/star' && projectName?.trim()) {
    const matched = resolveSpotObject(undefined, projectName);
    if (matched) return matched;
  }
  if (iconId && ICON_TO_SPOT[iconId]) return ICON_TO_SPOT[iconId];
  const name = (projectName ?? '').trim();
  if (!name) return null;
  if (/浇水|浇花|澆水|澆花|\bwater(ing)?\s+plant/i.test(name)) return 'watering';
  if (/水|饮|飲|\b(water|hydrat)/i.test(name)) return 'water';
  if (/读|书|讀|書|\b(read|book)/i.test(name)) return 'book';
  if (/步|跑|走|\b(walk|run|jog|steps)/i.test(name)) return 'sneaker';
  if (/拉伸|瑜伽|运动|健身|锻炼|運動|鍛鍊|\b(stretch|yoga|workout|gym|exercise|fitness)/i.test(name)) return 'mat';
  if (/睡|晚安|早起|冥想|\b(sleep|bedtime|wake|meditat)/i.test(name)) return 'moon';
  if (/花|浇|澆|植物|\b(flower|plant|garden)/i.test(name)) return 'poppy';
  if (/记|词|写|学|笔记|日记|記|詞|寫|學|筆記|日記|\b(journal|diary|write|study|vocab|note)/i.test(name))
    return 'notebook';
  if (/果|吃|蔬|餐|饭|飯|\b(fruit|veggie|eat|meal|salad)/i.test(name)) return 'cherries';
  if (name.includes('茶') || /\btea\b/i.test(name)) return 'tea';
  if (/咖啡|\bcoffee\b/i.test(name)) return 'coffee';
  return null;
}
