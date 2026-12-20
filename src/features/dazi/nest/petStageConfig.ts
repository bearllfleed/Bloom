/**
 * 搭子互动宠物舞台的配置、情境推导、部位判定与未来穿戴/小屋挂点映射。
 * 纯逻辑模块，供 InteractivePetStage 与单元测试复用。
 */
import type { ImageSourcePropType } from 'react-native';

import type { Nest, NestAppearance, Pet, PetAccessorySlot } from '@/domain/dazi/nest';
import {
  PET_ROOMS,
  PET_SPRITES,
  PET_TOYS,
  type BuiltinPetRoomId,
  type PetSpritePose,
  type PetToyId,
} from '@/ui/windowJournal/assets';

export type PetTapZone = 'head' | 'paw' | 'belly';
export type PetTimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export type PetSituationKind = 'pawTouch' | 'unreadMail' | 'partnerDone' | 'bothIdle' | 'selfDone' | 'lateNight';

export interface PetAmbientState {
  timeOfDay: PetTimeOfDay;
  situation: PetSituationKind;
  basePose: PetSpritePose;
  /** 深夜打盹时在宠物旁浮现柔和 zZz */
  showSnooze: boolean;
  /** 今日碰爪或全员达标时在窗台多开一朵小橙花 */
  showBloom: boolean;
  /** 随早/午/晚叠加的柔和环境光纱（不反相、不脏色） */
  ambientTint: string;
  /** 氛围提示短句（点击空白或展开大舞台时可选轻吐一句） */
  situationLine: string;
}

/** 穿戴挂点（相对宠物容器 0..1 归一化坐标），供未来头饰/围巾/衣服自动跟随姿态与呼吸运动。 */
export interface PetAccessoryAnchor {
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
}

export type PetPoseAnchorMap = Record<PetAccessorySlot, PetAccessoryAnchor>;

export const PET_ACCESSORY_ANCHORS: Record<Pet, Record<PetSpritePose, PetPoseAnchorMap>> = {
  cat: {
    idle: {
      head: { x: 0.38, y: 0.34, scale: 1, rotationDeg: -2 },
      neck: { x: 0.39, y: 0.65, scale: 1, rotationDeg: 0 },
      body: { x: 0.56, y: 0.62, scale: 1, rotationDeg: 0 },
    },
    happy: {
      head: { x: 0.48, y: 0.22, scale: 1, rotationDeg: 2 },
      neck: { x: 0.48, y: 0.53, scale: 1, rotationDeg: 0 },
      body: { x: 0.52, y: 0.68, scale: 1, rotationDeg: 0 },
    },
    paw: {
      head: { x: 0.55, y: 0.21, scale: 1, rotationDeg: 3 },
      neck: { x: 0.54, y: 0.52, scale: 1, rotationDeg: 0 },
      body: { x: 0.56, y: 0.69, scale: 1, rotationDeg: 0 },
    },
    picked: {
      head: { x: 0.47, y: 0.16, scale: 0.96, rotationDeg: 0 },
      neck: { x: 0.48, y: 0.43, scale: 0.96, rotationDeg: 0 },
      body: { x: 0.51, y: 0.58, scale: 0.96, rotationDeg: 0 },
    },
    play: {
      head: { x: 0.39, y: 0.4, scale: 0.96, rotationDeg: -6 },
      neck: { x: 0.42, y: 0.67, scale: 0.96, rotationDeg: -4 },
      body: { x: 0.58, y: 0.64, scale: 0.96, rotationDeg: -6 },
    },
    sleep: {
      head: { x: 0.37, y: 0.53, scale: 0.92, rotationDeg: -10 },
      neck: { x: 0.43, y: 0.72, scale: 0.9, rotationDeg: -6 },
      body: { x: 0.6, y: 0.63, scale: 0.96, rotationDeg: 0 },
    },
  },
  dog: {
    idle: {
      head: { x: 0.37, y: 0.27, scale: 1, rotationDeg: -3 },
      neck: { x: 0.39, y: 0.63, scale: 1, rotationDeg: 0 },
      body: { x: 0.58, y: 0.61, scale: 1, rotationDeg: 0 },
    },
    happy: {
      head: { x: 0.45, y: 0.19, scale: 1, rotationDeg: 2 },
      neck: { x: 0.45, y: 0.52, scale: 1, rotationDeg: 0 },
      body: { x: 0.5, y: 0.68, scale: 1, rotationDeg: 0 },
    },
    paw: {
      head: { x: 0.54, y: 0.19, scale: 1, rotationDeg: 4 },
      neck: { x: 0.52, y: 0.51, scale: 1, rotationDeg: 0 },
      body: { x: 0.53, y: 0.69, scale: 1, rotationDeg: 0 },
    },
    picked: {
      head: { x: 0.54, y: 0.17, scale: 0.96, rotationDeg: 3 },
      neck: { x: 0.52, y: 0.44, scale: 0.96, rotationDeg: 0 },
      body: { x: 0.49, y: 0.59, scale: 0.96, rotationDeg: 0 },
    },
    play: {
      head: { x: 0.35, y: 0.44, scale: 0.96, rotationDeg: -8 },
      neck: { x: 0.39, y: 0.7, scale: 0.96, rotationDeg: -5 },
      body: { x: 0.59, y: 0.58, scale: 0.96, rotationDeg: -10 },
    },
    sleep: {
      head: { x: 0.35, y: 0.53, scale: 0.92, rotationDeg: -12 },
      neck: { x: 0.42, y: 0.72, scale: 0.9, rotationDeg: -6 },
      body: { x: 0.58, y: 0.6, scale: 0.96, rotationDeg: 0 },
    },
  },
};

export interface SpeciesInteractiveCopy {
  toyId: PetToyId;
  toyLabel: string;
  headLines: readonly string[];
  pawLines: readonly string[];
  bellyLines: readonly string[];
  comboLines: readonly string[];
  rubLines: readonly string[];
  liftLine: string;
  dropLines: readonly string[];
  toyCatchLines: readonly string[];
  mailLines: readonly string[];
}

export const SPECIES_INTERACTIVE_COPY: Record<Pet, SpeciesInteractiveCopy> = {
  cat: {
    toyId: 'yarn',
    toyLabel: '红毛线球',
    headLines: ['把毛茸茸的脑袋往你手心里蹭了蹭', '舒服地眯起眼，耳朵轻轻抖了一下', '轻轻发出一小段呼噜声'],
    pawLines: ['抬起粉红肉垫和你击了个掌', '轻轻拍了拍你的指尖', '伸出白袜小爪递给你'],
    bellyLines: ['尾巴轻轻一甩，略带傲娇地看了你一眼', '缩了缩肚皮，偷偷踩了两下软垫', '翻了翻绒毛，好像有点痒'],
    comboLines: ['开心得原地扑腾了一下，撒出几片小花瓣！', '忍不住打了个滚，露出白花花的小肚皮！'],
    rubLines: ['呼噜呼噜…今天也要一起慢慢坚持呀', '被顺毛摸得好舒服，差点睡着啦', '蹭蹭你，窗台的阳光刚刚好'],
    liftLine: '哎呀，被轻轻抱起来啦',
    dropLines: ['软绵绵地落回格子毯上', '换个晒太阳的好位置坐下啦', '稳稳落地，踩了两下毯子'],
    toyCatchLines: [
      '一把按住红毛线球，得意地晃了晃尾巴！',
      '扑过去拨了拨毛线球，玩得好开心',
      '一爪拍回毛线球，还要再玩一次',
    ],
    mailLines: ['叼起窗边的信封，好像有搭子的新消息', '用小爪拍了拍信封，快拆开看看吧'],
  },
  dog: {
    toyId: 'ball',
    toyLabel: '小网球',
    headLines: ['折耳轻轻一弹，开心地蹭住你的手心', '亮晶晶地看着你，尾巴摇成小风扇', '眯着眼吐出一截小舌头笑了起来'],
    pawLines: ['干脆利落地递出大白爪和你击掌！', '“啪”地拍上你的手，超配合的边牧', '端正坐好，又递出另一只小白爪'],
    bellyLines: [
      '被挠得扭了扭身子，开心得直晃尾巴',
      '毛领一抖一抖，好像还想让你多摸会儿',
      '仰起小下巴，舒服得哼了一声',
    ],
    comboLines: ['兴奋得原地小跳起来，花瓣都跟着飞啦！', '边牧超开心！围着格子毯转了个小圈'],
    rubLines: ['尾巴摇成螺旋桨啦，今天一起加油！', '贴紧你的手心，有你在真安心', '摸得好舒服，随时准备陪你们打卡'],
    liftLine: '哇，悬空起飞啦！',
    dropLines: ['稳稳跳回格子毯，歪头看你', '换个新角落趴好，继续守着窗台', '软绵绵落地，摇了摇白尾尖'],
    toyCatchLines: [
      '精准扑接小网球！不愧是聪明边牧',
      '叼住网球又轻轻滚回你脚边，再来一球！',
      '一跃接住网球，尾巴翘得高高的',
    ],
    mailLines: ['耳朵一立，帮你把搭子的信叼过来啦', '用鼻子顶了顶信封，快看看搭子说了啥'],
  },
};

export function resolvePetRoomSource(appearance?: NestAppearance): ImageSourcePropType {
  const id = appearance?.roomId as BuiltinPetRoomId | undefined;
  if (id && id in PET_ROOMS) return PET_ROOMS[id];
  return PET_ROOMS['window-sunny'];
}

export function resolvePetSpriteSource(pet: Pet, pose: PetSpritePose): ImageSourcePropType {
  return PET_SPRITES[pet][pose];
}

export function resolvePetToy(
  pet: Pet,
  appearance?: NestAppearance,
): { id: PetToyId; source: ImageSourcePropType; label: string } {
  const override = appearance?.props?.right as PetToyId | undefined;
  const id: PetToyId = override && override in PET_TOYS ? override : SPECIES_INTERACTIVE_COPY[pet].toyId;
  return {
    id,
    source: PET_TOYS[id],
    label: id === 'yarn' ? '红毛线球' : '小网球',
  };
}

export function resolvePetTimeOfDay(hour: number): PetTimeOfDay {
  if (hour >= 6 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export interface PetSituationInput {
  pet: Pet;
  petName: string;
  hour: number;
  todayStr: string;
  pawDate?: string;
  hasUnreadMessages: boolean;
  selfDoneCount: number;
  partnerDoneCount: number;
  partnerDoneAlias?: string;
  totalParticipants: number;
}

/** 结合当前时段、今日打卡与搭子状态推导出宠物的自然绘本情境 */
export function resolvePetAmbientState(input: PetSituationInput, scheme: 'light' | 'dark'): PetAmbientState {
  const timeOfDay = resolvePetTimeOfDay(input.hour);
  const isNight = timeOfDay === 'night';
  const pawTouchedToday = Boolean(input.pawDate && input.pawDate === input.todayStr);

  // 随早/午/晚给窗景叠加极克制的自然光纱（深色模式更柔和）
  let ambientTint = 'transparent';
  if (scheme === 'dark') {
    ambientTint = isNight ? 'rgba(13, 30, 36, 0.42)' : 'rgba(17, 42, 48, 0.24)';
  } else if (timeOfDay === 'morning') {
    ambientTint = 'rgba(255, 246, 214, 0.12)';
  } else if (timeOfDay === 'evening') {
    ambientTint = 'rgba(229, 148, 86, 0.14)';
  } else if (isNight) {
    ambientTint = 'rgba(21, 40, 48, 0.34)';
  }

  if (pawTouchedToday) {
    return {
      timeOfDay,
      situation: 'pawTouch',
      basePose: isNight ? 'happy' : 'paw',
      showSnooze: false,
      showBloom: true,
      ambientTint,
      situationLine:
        input.pet === 'dog'
          ? `${input.petName}今天和你们碰爪啦，尾巴摇得停不下来`
          : `${input.petName}今天收到你们的共同碰爪，窗台多开了一朵花`,
    };
  }

  if (input.hasUnreadMessages) {
    return {
      timeOfDay,
      situation: 'unreadMail',
      basePose: 'idle',
      showSnooze: false,
      showBloom: false,
      ambientTint,
      situationLine:
        input.pet === 'dog'
          ? `${input.petName}守着窗边的信封，搭子给你留了消息`
          : `${input.petName}盯着左边的信封，好像有搭子的新消息`,
    };
  }

  if (input.partnerDoneCount > 0 && input.selfDoneCount === 0) {
    const who = input.partnerDoneAlias || '搭子';
    return {
      timeOfDay,
      situation: 'partnerDone',
      basePose: isNight ? 'sleep' : 'idle',
      showSnooze: isNight,
      showBloom: false,
      ambientTint,
      situationLine:
        input.pet === 'dog'
          ? `${who}今天已经达标啦，${input.petName}在等你一起碰爪`
          : `${who}今天先一步达标啦，${input.petName}在窗台等你`,
    };
  }

  if (isNight) {
    return {
      timeOfDay,
      situation: 'lateNight',
      basePose: 'sleep',
      showSnooze: true,
      showBloom: false,
      ambientTint,
      situationLine:
        input.pet === 'dog'
          ? `夜深了，${input.petName}蜷在格子毯上轻声打呼`
          : `夜深了，${input.petName}团成暖暖的一小团睡着了`,
    };
  }

  if (input.selfDoneCount > 0) {
    return {
      timeOfDay,
      situation: 'selfDone',
      basePose: 'happy',
      showSnooze: false,
      showBloom: false,
      ambientTint,
      situationLine:
        input.pet === 'dog'
          ? `今天已经迈出一步啦，${input.petName}为你摇摇尾巴`
          : `今天有好好照顾自己，${input.petName}替你开心`,
    };
  }

  const timeGreeting =
    timeOfDay === 'morning'
      ? input.pet === 'dog'
        ? `早安！${input.petName}已经准备好陪你们打卡啦`
        : `早安，${input.petName}在窗台晒着早太阳等你`
      : timeOfDay === 'evening'
        ? `${input.petName}在傍晚暖光里守着小窝`
        : input.pet === 'dog'
          ? `拍拍${input.petName}，或者把小网球扔给它玩吧`
          : `摸摸${input.petName}，或者拨一下旁边的红毛线球吧`;

  return {
    timeOfDay,
    situation: 'bothIdle',
    basePose: 'idle',
    showSnooze: false,
    showBloom: false,
    ambientTint,
    situationLine: timeGreeting,
  };
}

/** 按归一化坐标（0..1）将点击落点分成 脑袋 / 爪子 / 肚子与尾巴 三大热区 */
export function resolveTapZone(normX: number, normY: number): PetTapZone {
  if (normY <= 0.48) return 'head';
  if (normX <= 0.56 && normY >= 0.62) return 'paw';
  return 'belly';
}

export function pickCycleLine(lines: readonly string[], seq: number): string {
  if (lines.length === 0) return '';
  return lines[Math.abs(seq) % lines.length]!;
}

export type AutonomousPetAction =
  | { kind: 'wander'; targetX: number; nudgeToy: boolean; durationMs: number }
  | { kind: 'greet'; pose: 'happy' | 'paw'; durationMs: number }
  | { kind: 'curious'; leanX: number; tiltDeg: number; durationMs: number };

/**
 * 宠物待机时的轻自主行为决策（纯函数）：
 * - 在窗台左/中/右三个安全位间轮换小步挪窝，走到右侧靠近玩具时会顺手轻拨一下；
 * - 穿插主动挥爪、开心蹭蹭和好奇歪头（有未读信封时会偏向左窗信封张望）。
 */
export function pickAutonomousPetAction(params: {
  step: number;
  currentX: number;
  maxOffsetX: number;
  hasUnreadMessages: boolean;
}): AutonomousPetAction {
  const { step, currentX, maxOffsetX, hasUnreadMessages } = params;
  const safeMax = Math.max(24, maxOffsetX);
  const slot = Math.abs(step) % 4;

  if (hasUnreadMessages && slot === 0) {
    if (currentX > -safeMax * 0.35) {
      return {
        kind: 'wander',
        targetX: Math.round(-safeMax * 0.56),
        nudgeToy: false,
        durationMs: 780,
      };
    }
    return { kind: 'curious', leanX: -8, tiltDeg: -5.5, durationMs: 1700 };
  }

  if (slot === 0 || slot === 2) {
    // 选择与当前位置有一定距离的窗台落点，让挪窝肉眼清晰可见
    const candidates = [
      { x: Math.round(safeMax * 0.62), nudgeToy: true },
      { x: Math.round(-safeMax * 0.54), nudgeToy: false },
      { x: 0, nudgeToy: false },
    ];
    const farEnough = candidates.filter((c) => Math.abs(c.x - currentX) >= safeMax * 0.32);
    const pool = farEnough.length > 0 ? farEnough : candidates;
    const chosen = pool[Math.abs(step) % pool.length]!;
    return {
      kind: 'wander',
      targetX: chosen.x,
      nudgeToy: chosen.nudgeToy,
      durationMs: 780,
    };
  }

  if (slot === 1) {
    const pose: 'happy' | 'paw' = Math.abs(step) % 8 === 1 ? 'paw' : 'happy';
    return { kind: 'greet', pose, durationMs: pose === 'paw' ? 1650 : 1950 };
  }

  const lookRight = currentX <= 0;
  return {
    kind: 'curious',
    leanX: lookRight ? 7 : -7,
    tiltDeg: lookRight ? 5.2 : -5.2,
    durationMs: 1650,
  };
}

/** 从 Nest 汇总今日本人与搭子的达标情况 */
export function summarizeNestPetContext(
  nest: Pick<Nest, 'pet' | 'petName' | 'me' | 'members' | 'rows' | 'pawDate'>,
  opts: { hour: number; todayStr: string; hasUnreadMessages: boolean },
): PetSituationInput {
  let selfDoneCount = 0;
  let partnerDoneCount = 0;
  let partnerDoneId: string | undefined;
  let totalParticipants = 0;

  for (const row of nest.rows) {
    for (const p of row.participants) {
      if (p.syncState === 'paused') continue;
      totalParticipants += 1;
      const done = (p.progress?.percent ?? 0) >= 100;
      if (!done) continue;
      if (p.memberId === nest.me) {
        selfDoneCount += 1;
      } else {
        partnerDoneCount += 1;
        if (!partnerDoneId) partnerDoneId = p.memberId;
      }
    }
  }

  let partnerDoneAlias: string | undefined;
  if (partnerDoneId) {
    const idx = nest.members.findIndex((m) => m.id === partnerDoneId);
    if (idx >= 0) {
      const m = nest.members[idx]!;
      partnerDoneAlias = (m.nickname || m.alias || '').trim() || `成员 ${idx + 1}`;
    }
  }

  return {
    pet: nest.pet,
    petName: nest.petName,
    hour: opts.hour,
    todayStr: opts.todayStr,
    pawDate: nest.pawDate,
    hasUnreadMessages: opts.hasUnreadMessages,
    selfDoneCount,
    partnerDoneCount,
    partnerDoneAlias,
    totalParticipants,
  };
}
