/**
 * 搭子小窝 5 层可互动宠物窗台舞台（第一期）：
 * - Layer 1：4:3 暖阳窗景底图（支持通顶融边 + 早午晚柔和环境光 + 未来小屋主题替换）
 * - Layer 2：软装垫子预留槽 + 今日碰爪窗台小橙花
 * - Layer 3：左窗边可点蜡封信封（未读微晃 + 红点，点开消息盒）
 * - Layer 4：可互动宠物（动态地面投影 + 6 姿态零闪切换 + 呼吸待机 + 未来头/颈/身穿戴挂点）
 *   · 分部位轻点（脑袋/爪子/肚子尾巴）+ 连点 3 次彩蛋撒花
 *   · 左右横搓抚摸（眯眼贴靠 + 呼噜/摇尾节律微震）
 *   · 按住 ~200ms 拎起自由拖拽挪位（悬空垂爪 + 惯性摇摆 + 软垫回弹落地）
 * - Layer 5：右侧可点可拖互动玩具（猫：红毛线球 / 边牧：复古小网球；拖动时宠物视线跟随，丢向宠物触发扑接！）
 * - 支持轻点右上角按钮或下滑窗台展开成半屏互动窗台，拖拽与扔球空间更充裕，上滑或点收起回归紧凑态。
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import type { NestAppearance, Pet, PetAccessorySlot } from '@/domain/dazi/nest';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { AppText } from '@/ui/components/AppText';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useAppActive, useScreenActiveEffect } from '@/ui/motion/screenActive';
import { idleMotionAllowed } from '@/ui/motion/idleState';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { SPOT_OBJECTS, sceneCoverThemeOf, type PetSpritePose } from '@/ui/windowJournal/assets';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { PoppyMark } from '@/ui/windowJournal/PoppyMark';

import { PetSpritePlayer } from './PetSpritePlayer';
import {
  PET_ACCESSORY_ANCHORS,
  SPECIES_INTERACTIVE_COPY,
  pickAutonomousPetAction,
  pickCycleLine,
  resolvePetAmbientState,
  resolvePetRoomSource,
  resolvePetToy,
  resolveTapZone,
  type PetAccessoryAnchor,
  type PetSituationInput,
} from './petStageConfig';

const STAGE_SPRING = { damping: 24, stiffness: 210, mass: 0.92 };
const EXPAND_DURATION_MS = 360;
const EXPAND_EASING = Easing.bezier(0.22, 1, 0.36, 1);
const LANDING_SPRING = { damping: 14, stiffness: 220, mass: 0.85 };
const COMBO_WINDOW_MS = 1350;
const AUTONOMOUS_MIN_DELAY_MS = 5600;
const AUTONOMOUS_JITTER_MS = 3800;
const USER_IDLE_COOLDOWN_MS = 4200;

type ParticleKind = 'heart' | 'petal' | 'spark';

interface StageParticle {
  id: number;
  kind: ParticleKind;
  x: number;
  y: number;
  dx: number;
  dy: number;
  rotate: number;
  delay: number;
  size: number;
}

export interface InteractivePetStageProps {
  pet: Pet;
  petName: string;
  /** 情境计算输入（早中晚、今日进度、碰爪、未读消息） */
  situation: PetSituationInput;
  /** 预留给未来小屋/垫子/穿戴配饰/道具的外观配置 */
  appearance?: NestAppearance;
  /** 通顶融边高度（状态栏 + 顶栏） */
  topBleed?: number;
  /** 紧凑态高度覆盖 */
  compactHeight?: number;
  /** 是否有搭子未读消息（驱动信封轻晃与红点） */
  hasUnreadMessages?: boolean;
  /** 外部送花/收花触发花瓣庆祝 */
  petalTrigger?: number;
  /** 外部新成员欢迎触发击掌庆祝 */
  welcomeTrigger?: number;
  /** 外部击掌触发 */
  clapTrigger?: number;
  /** 点击左侧信封时回调（打开小窝消息盒） */
  onPressMail?: () => void;
  /** 展开/收起半屏互动窗台回调 */
  onExpandedChange?: (expanded: boolean) => void;
  /** 正在拖拽宠物或玩具时通知外层 ScrollView 暂时锁滚，确保全向拖动丝滑不打架 */
  onInteractionLockChange?: (locked: boolean) => void;
  /** 未来软装垫子扩展渲染槽 */
  renderCushionLayer?: (props: { width: number; height: number; cushionId?: string }) => ReactNode;
  /** 未来穿戴配饰扩展渲染槽 */
  renderAccessory?: (props: {
    slot: PetAccessorySlot;
    itemId: string;
    anchor: PetAccessoryAnchor;
    petSize: number;
  }) => ReactNode;
}

/** 单颗轻盈浮升微粒子（爱心 / 橙花瓣 / 星光） */
const FloatingParticle = memo(function FloatingParticle({
  particle,
  reduced,
}: {
  particle: StageParticle;
  reduced: boolean;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    progress.value = withDelay(particle.delay, withTiming(1, { duration: 840, easing: Easing.out(Easing.quad) }));
  }, [particle.delay, progress, reduced]);

  const animStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const opacity = p === 0 ? 0 : Math.min(1, p * 4.5) * (1 - p);
    return {
      opacity,
      transform: [
        { translateX: particle.dx * p },
        { translateY: particle.dy * p },
        { rotate: `${particle.rotate * p}deg` },
        { scale: 0.65 + 0.45 * Math.sin(p * Math.PI) },
      ],
    };
  });

  if (reduced) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.particleHost,
        { left: particle.x - particle.size / 2, top: particle.y - particle.size / 2 },
        animStyle,
      ]}
    >
      {particle.kind === 'petal' ? (
        <PoppyMark size={particle.size} />
      ) : particle.kind === 'heart' ? (
        <Svg width={particle.size} height={particle.size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 20.5 C12 20.5 4.2 15.2 4.2 9.4 C4.2 6.6 6.4 4.5 9.0 4.5 C10.6 4.5 11.5 5.4 12 6.5 C12.5 5.4 13.4 4.5 15.0 4.5 C17.6 4.5 19.8 6.6 19.8 9.4 C19.8 15.2 12 20.5 12 20.5 Z"
            fill="#E07143"
            stroke="#8F3C1A"
            strokeWidth={1.3}
            strokeLinejoin="round"
          />
        </Svg>
      ) : (
        <Svg width={particle.size} height={particle.size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2.5 L14.1 9.5 L21.5 12 L14.1 14.5 L12 21.5 L9.9 14.5 L2.5 12 L9.9 9.5 Z"
            fill="#F4C462"
            stroke="#9B6E24"
            strokeWidth={1.1}
            strokeLinejoin="round"
          />
        </Svg>
      )}
    </Animated.View>
  );
});

/** 深夜打盹时轻缓浮升的 zZz */
const SnoozeMark = memo(function SnoozeMark({ reduced, color }: { reduced: boolean; color: string }) {
  const appActive = useAppActive();
  const drift = useSharedValue(0);

  useScreenActiveEffect(
    (screenActive) => {
      if (!idleMotionAllowed(reduced, appActive, screenActive)) {
        cancelAnimation(drift);
        drift.value = 0;
        return;
      }
      drift.value = withRepeat(withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, false);
      return () => cancelAnimation(drift);
    },
    [appActive, drift, reduced],
  );

  const animStyle = useAnimatedStyle(() => ({
    opacity: reduced ? 0.72 : Math.sin(drift.value * Math.PI) * 0.85,
    transform: [
      { translateY: reduced ? 0 : -14 * drift.value },
      { translateX: reduced ? 0 : 6 * drift.value },
      { scale: reduced ? 1 : 0.88 + 0.18 * drift.value },
    ],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.snoozeWrap, animStyle]}>
      <AppText variant="caption" color={color} style={styles.snoozeText}>
        zZz
      </AppText>
    </Animated.View>
  );
});

export const InteractivePetStage = memo(function InteractivePetStage({
  pet,
  petName,
  situation,
  appearance,
  topBleed = 0,
  compactHeight: compactHeightProp,
  hasUnreadMessages = false,
  petalTrigger = 0,
  welcomeTrigger = 0,
  clapTrigger = 0,
  onPressMail,
  onExpandedChange,
  onInteractionLockChange,
  renderCushionLayer,
  renderAccessory,
}: InteractivePetStageProps) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { colors, scheme } = useTheme();
  const reduced = useMotionReduced();
  const appActive = useAppActive();
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const featherGradId = `ips-top-${rawId}`;

  const [stageWidth, setStageWidth] = useState(screenWidth);
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  const [overridePose, setOverridePose] = useState<PetSpritePose | null>(null);
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [particles, setParticles] = useState<StageParticle[]>([]);
  const [isLifted, setIsLifted] = useState(false);
  const [isRubbing, setIsRubbing] = useState(false);
  const compactHeight = compactHeightProp ?? Math.round(Math.min(screenWidth * 0.46, screenHeight * 0.23, 194));
  const expandedHeight = Math.round(Math.min(screenHeight * 0.5, screenWidth * 0.9, 428));
  const currentHeight = expanded ? expandedHeight : compactHeight;

  const petBoxSize = Math.round(Math.min(expandedHeight * 0.49, 192));
  const compactPetScale = Math.min(1, Math.round(Math.min(compactHeight * 0.74, 140)) / Math.max(1, petBoxSize));
  const toySize = 62;
  const compactToyScale = 48 / toySize;
  const letterSize = 72;
  const compactLetterScale = 56 / letterSize;

  const { t, locale } = useT('dazi');
  const coverTone = sceneCoverThemeOf(pet === 'dog' ? 'dog' : 'nest', scheme);
  const roomSource = resolvePetRoomSource(appearance);
  const toyMeta = useMemo(() => {
    void locale;
    return resolvePetToy(pet, appearance);
  }, [appearance, locale, pet]);
  const copy = SPECIES_INTERACTIVE_COPY[pet];
  const ambient = useMemo(() => {
    void locale;
    return resolvePetAmbientState(situation, scheme);
  }, [locale, scheme, situation]);
  const displayPose: PetSpritePose = overridePose ?? ambient.basePose;

  // Refs for timers, tap combos & line cycling
  const poseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const particleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoFinishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoStepRef = useRef(0);
  const lastUserInteractAtRef = useRef(0);
  const prevPoseRef = useRef<PetSpritePose>(displayPose);
  const tapComboRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const seqRef = useRef(0);
  const particleSeqRef = useRef(0);
  const lockedRef = useRef(false);

  const cancelAutonomousAction = useCallback(() => {
    if (autoFinishTimerRef.current) {
      clearTimeout(autoFinishTimerRef.current);
      autoFinishTimerRef.current = null;
    }
  }, []);

  const markUserInteracted = useCallback(() => {
    lastUserInteractAtRef.current = clock.now();
    cancelAutonomousAction();
  }, [cancelAutonomousAction]);

  const setInteractionLock = useCallback(
    (next: boolean) => {
      if (lockedRef.current === next) return;
      lockedRef.current = next;
      onInteractionLockChange?.(next);
    },
    [onInteractionLockChange],
  );

  useEffect(
    () => () => {
      if (poseTimerRef.current) clearTimeout(poseTimerRef.current);
      if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
      if (particleTimerRef.current) clearTimeout(particleTimerRef.current);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      if (autoFinishTimerRef.current) clearTimeout(autoFinishTimerRef.current);
      if (lockedRef.current) onInteractionLockChange?.(false);
    },
    [onInteractionLockChange],
  );

  // Shared animation values
  const expandProgressSV = useSharedValue(0);
  const pullPreviewSV = useSharedValue(0);
  const breathSV = useSharedValue(0);
  const isSleepingSV = useSharedValue(displayPose === 'sleep');
  const idleSwaySV = useSharedValue(0);
  const mailWiggleSV = useSharedValue(0);

  // Pet physics & transform shared values
  const petX = useSharedValue(0);
  const petY = useSharedValue(0);
  const petStartX = useSharedValue(0);
  const petStartY = useSharedValue(0);
  const petScaleX = useSharedValue(1);
  const petScaleY = useSharedValue(1);
  const petTilt = useSharedValue(0);
  const petFacingX = useSharedValue(1);
  const liftProgress = useSharedValue(0);
  const petGazeX = useSharedValue(0);
  const petGazeTilt = useSharedValue(0);

  // Toy physics & transform shared values (offset relative to its resting corner)
  const toyX = useSharedValue(0);
  const toyY = useSharedValue(0);
  const toyStartX = useSharedValue(0);
  const toyStartY = useSharedValue(0);
  const toyRotate = useSharedValue(0);
  const toyScale = useSharedValue(1);

  // One progress value drives the stage height, pet, props and bottom affordance together.
  useEffect(() => {
    const target = expanded ? 1 : 0;
    expandProgressSV.value = reduced
      ? target
      : withTiming(target, { duration: EXPAND_DURATION_MS, easing: EXPAND_EASING });
  }, [expandProgressSV, expanded, reduced]);

  useEffect(() => {
    isSleepingSV.value = displayPose === 'sleep';
  }, [displayPose, isSleepingSV]);

  // 姿态切换时补一次轻柔压缩回弹，让换姿像活物顺势调整坐姿而非生硬切图
  useEffect(() => {
    if (prevPoseRef.current === displayPose) return;
    prevPoseRef.current = displayPose;
    if (reduced || isLifted) return;
    petScaleX.value = withSequence(
      withTiming(1.045, { duration: 85, easing: Easing.out(Easing.quad) }),
      withSpring(1, springs.gentle),
    );
    petScaleY.value = withSequence(
      withTiming(0.955, { duration: 85, easing: Easing.out(Easing.quad) }),
      withSpring(1, springs.gentle),
    );
  }, [displayPose, isLifted, petScaleX, petScaleY, reduced]);

  // Continuous living breathing animation
  useScreenActiveEffect(
    (screenActive) => {
      if (!idleMotionAllowed(reduced, appActive, screenActive)) {
        cancelAnimation(breathSV);
        breathSV.value = 0;
        return;
      }
      const halfPeriod = displayPose === 'sleep' ? 2100 : 1650;
      breathSV.value = withRepeat(
        withSequence(
          withTiming(1, { duration: halfPeriod, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: halfPeriod, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        false,
      );
      return () => cancelAnimation(breathSV);
    },
    [appActive, breathSV, displayPose, reduced],
  );

  // Subtle periodic micro-perk when awake & idle so the pet feels quietly alive
  useScreenActiveEffect(
    (screenActive) => {
      if (!idleMotionAllowed(reduced, appActive, screenActive) || displayPose === 'sleep' || isLifted) {
        cancelAnimation(idleSwaySV);
        idleSwaySV.value = withTiming(0, { duration: 180 });
        return;
      }
      const timer = setInterval(() => {
        idleSwaySV.value = withSequence(
          withTiming(pet === 'dog' ? 3.2 : 2.1, { duration: 220, easing: Easing.out(Easing.quad) }),
          withTiming(pet === 'dog' ? -2.4 : -1.5, { duration: 240, easing: Easing.inOut(Easing.quad) }),
          withTiming(0, { duration: 280, easing: Easing.out(Easing.quad) }),
        );
      }, 7800);
      return () => clearInterval(timer);
    },
    [appActive, displayPose, idleSwaySV, isLifted, pet, reduced],
  );

  // Unread letter gentle jiggle
  useScreenActiveEffect(
    (screenActive) => {
      if (!hasUnreadMessages || !idleMotionAllowed(reduced, appActive, screenActive)) {
        cancelAnimation(mailWiggleSV);
        mailWiggleSV.value = 0;
        return;
      }
      const playWiggle = () => {
        mailWiggleSV.value = withSequence(
          withTiming(-5, { duration: 90 }),
          withTiming(5, { duration: 110 }),
          withTiming(-3.5, { duration: 100 }),
          withTiming(2.5, { duration: 90 }),
          withTiming(0, { duration: 110 }),
        );
      };
      playWiggle();
      const timer = setInterval(playWiggle, 4600);
      return () => clearInterval(timer);
    },
    [appActive, hasUnreadMessages, mailWiggleSV, reduced],
  );

  // Helpers: temporary pose, speech bubble, particles
  const showPoseTemporarily = useCallback((pose: PetSpritePose, durationMs = 1550) => {
    if (poseTimerRef.current) clearTimeout(poseTimerRef.current);
    setOverridePose(pose);
    poseTimerRef.current = setTimeout(() => {
      poseTimerRef.current = null;
      setOverridePose(null);
    }, durationMs);
  }, []);

  const showBubble = useCallback((text: string, durationMs = 2600) => {
    if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
    setBubbleText(text);
    bubbleTimerRef.current = setTimeout(() => {
      bubbleTimerRef.current = null;
      setBubbleText(null);
    }, durationMs);
  }, []);

  const spawnParticles = useCallback(
    (originX: number, originY: number, kind: ParticleKind, count: number) => {
      if (reduced) return;
      const next: StageParticle[] = [];
      for (let i = 0; i < count; i++) {
        const angle = count === 1 ? -Math.PI / 2 : -Math.PI * 0.85 + (Math.PI * 0.7 * i) / (count - 1);
        const dist = count === 1 ? 42 : 42 + (i % 3) * 16;
        particleSeqRef.current += 1;
        next.push({
          id: particleSeqRef.current,
          kind: count >= 5 && i % 2 === 1 ? 'heart' : kind,
          x: originX + (i - (count - 1) / 2) * 8,
          y: originY,
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist - 14,
          rotate: (i % 2 === 0 ? 1 : -1) * (18 + (i % 3) * 10),
          delay: i * 42,
          size: kind === 'petal' ? 22 : 18 + (i % 2) * 3,
        });
      }
      setParticles(next);
      if (particleTimerRef.current) clearTimeout(particleTimerRef.current);
      particleTimerRef.current = setTimeout(() => {
        particleTimerRef.current = null;
        setParticles([]);
      }, 1150);
    },
    [reduced],
  );

  // External triggers: flower sent/received, welcome new member, high-five
  useEffect(() => {
    if (petalTrigger <= 0) return;
    showPoseTemporarily('happy', 1800);
    spawnParticles(stageWidth * 0.52, currentHeight * 0.45, 'petal', 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petalTrigger]);

  useEffect(() => {
    if (welcomeTrigger <= 0) return;
    showPoseTemporarily('paw', 2000);
    spawnParticles(stageWidth * 0.5, currentHeight * 0.44, 'petal', 6);
    showBubble(t('petStage.stage.welcomeBubble', { petName }), 2800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [welcomeTrigger]);

  useEffect(() => {
    if (clapTrigger <= 0) return;
    showPoseTemporarily('paw', 1500);
    spawnParticles(stageWidth * 0.48, currentHeight * 0.46, 'spark', 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clapTrigger]);

  const toggleExpanded = useCallback(
    (next: boolean) => {
      if (next === expandedRef.current) return;
      expandedRef.current = next;
      feedback.select();
      setExpanded(next);
      onExpandedChange?.(next);
      if (next) {
        showBubble(ambient.situationLine, 2600);
      } else {
        // 收起时把可能拖偏太远的宠物和玩具温柔归回视野安全区
        const compactLimitX = Math.max(36, stageWidth * 0.16);
        const clampedX = Math.max(-compactLimitX, Math.min(compactLimitX, petX.value));
        petX.value = reduced ? clampedX : withSpring(clampedX, STAGE_SPRING);
        petY.value = reduced ? 0 : withSpring(0, STAGE_SPRING);
        toyX.value = reduced ? 0 : withSpring(0, STAGE_SPRING);
        toyY.value = reduced ? 0 : withSpring(0, STAGE_SPRING);
      }
    },
    [ambient.situationLine, onExpandedChange, petX, petY, reduced, showBubble, stageWidth, toyX, toyY],
  );

  // 1. Pet tap handler (region-aware + 3x combo celebration)
  const handlePetTapJS = useCallback(
    (localX: number, localY: number) => {
      markUserInteracted();
      const now = clock.now();
      const prev = tapComboRef.current;
      const nextCount = now - prev.lastAt <= COMBO_WINDOW_MS ? prev.count + 1 : 1;
      tapComboRef.current = { count: nextCount, lastAt: now };
      seqRef.current += 1;

      const visiblePetSize = expanded ? petBoxSize : petBoxSize * compactPetScale;
      const petCenterX = stageWidth / 2 + petX.value;
      const petTopY = currentHeight - visiblePetSize - (expanded ? 28 : 10) + petY.value;

      if (nextCount >= 3) {
        tapComboRef.current = { count: 0, lastAt: 0 };
        feedback.petTap('combo');
        showPoseTemporarily('play', 1800);
        if (!reduced) {
          petY.value = withSequence(
            withTiming(-24, { duration: 150, easing: Easing.out(Easing.quad) }),
            withSpring(0, LANDING_SPRING),
          );
          petTilt.value = withSequence(
            withTiming(-8, { duration: 95 }),
            withTiming(8, { duration: 110 }),
            withTiming(-5, { duration: 95 }),
            withSpring(0, springs.gentle),
          );
        }
        spawnParticles(petCenterX, petTopY + visiblePetSize * 0.3, 'petal', 7);
        showBubble(
          t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.comboLines, seqRef.current) }),
          2700,
        );
        return;
      }

      const normX = Math.max(0, Math.min(1, localX / Math.max(1, petBoxSize)));
      const normY = Math.max(0, Math.min(1, localY / Math.max(1, petBoxSize)));
      const zone = resolveTapZone(normX, normY);
      feedback.petTap(zone);

      if (zone === 'head') {
        showPoseTemporarily('happy', 1500);
        if (!reduced) {
          petScaleX.value = withSequence(withTiming(1.07, { duration: 95 }), withSpring(1, springs.gentle));
          petScaleY.value = withSequence(withTiming(0.91, { duration: 95 }), withSpring(1, springs.gentle));
        }
        spawnParticles(petCenterX, petTopY + visiblePetSize * 0.22, 'heart', 2);
        showBubble(t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.headLines, seqRef.current) }));
      } else if (zone === 'paw') {
        showPoseTemporarily('paw', 1550);
        if (!reduced) {
          petY.value = withSequence(withTiming(-11, { duration: 105 }), withSpring(0, LANDING_SPRING));
          petTilt.value = withSequence(withTiming(-5, { duration: 105 }), withSpring(0, springs.gentle));
        }
        spawnParticles(petCenterX - visiblePetSize * 0.14, petTopY + visiblePetSize * 0.45, 'spark', 3);
        showBubble(t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.pawLines, seqRef.current) }));
      } else {
        showPoseTemporarily(pet === 'dog' ? 'play' : 'happy', 1450);
        if (!reduced) {
          petTilt.value = withSequence(
            withTiming(-6, { duration: 85 }),
            withTiming(6, { duration: 95 }),
            withTiming(-3, { duration: 80 }),
            withSpring(0, springs.gentle),
          );
          petScaleX.value = withSequence(withTiming(1.05, { duration: 90 }), withSpring(1, springs.gentle));
          petScaleY.value = withSequence(withTiming(0.94, { duration: 90 }), withSpring(1, springs.gentle));
        }
        spawnParticles(petCenterX + visiblePetSize * 0.14, petTopY + visiblePetSize * 0.5, 'heart', 1);
        showBubble(t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.bellyLines, seqRef.current) }));
      }
    },
    [
      compactPetScale,
      copy,
      currentHeight,
      expanded,
      markUserInteracted,
      pet,
      petBoxSize,
      petName,
      petScaleX,
      petScaleY,
      petTilt,
      petX,
      petY,
      reduced,
      showBubble,
      showPoseTemporarily,
      spawnParticles,
      stageWidth,
      t,
    ],
  );

  // 2. Rubbing (petting) JS callbacks
  const handleRubStartJS = useCallback(() => {
    markUserInteracted();
    setInteractionLock(true);
    setIsRubbing(true);
    if (poseTimerRef.current) clearTimeout(poseTimerRef.current);
    setOverridePose('happy');
    feedback.petPurrTick();
  }, [markUserInteracted, setInteractionLock]);

  const handleRubTickJS = useCallback(() => {
    lastUserInteractAtRef.current = clock.now();
    if (feedback.petPurrTick()) {
      const visiblePetSize = expanded ? petBoxSize : petBoxSize * compactPetScale;
      const petCenterX = stageWidth / 2 + petX.value;
      const petTopY = currentHeight - visiblePetSize - (expanded ? 28 : 10) + petY.value;
      spawnParticles(petCenterX, petTopY + visiblePetSize * 0.22, 'heart', 1);
    }
  }, [compactPetScale, currentHeight, expanded, petBoxSize, petX, petY, spawnParticles, stageWidth]);

  const handleRubEndJS = useCallback(() => {
    lastUserInteractAtRef.current = clock.now();
    setInteractionLock(false);
    setIsRubbing(false);
    seqRef.current += 1;
    showPoseTemporarily('happy', 1350);
    showBubble(t('petStage.stage.bubbleSpeak', { petName, line: pickCycleLine(copy.rubLines, seqRef.current) }));
  }, [copy.rubLines, petName, setInteractionLock, showBubble, showPoseTemporarily, t]);

  // 3. Pick-up & drag repositioning JS callbacks
  const handleLiftStartJS = useCallback(() => {
    markUserInteracted();
    setInteractionLock(true);
    setIsLifted(true);
    if (poseTimerRef.current) clearTimeout(poseTimerRef.current);
    setOverridePose('picked');
    feedback.petLift();
    showBubble(t('petStage.stage.bubbleSpeak', { petName, line: copy.liftLine }), 1600);
  }, [copy.liftLine, markUserInteracted, petName, setInteractionLock, showBubble, t]);

  const handleLiftEndJS = useCallback(() => {
    lastUserInteractAtRef.current = clock.now();
    setInteractionLock(false);
    setIsLifted(false);
    feedback.petDrop();
    seqRef.current += 1;
    showPoseTemporarily('happy', 1400);
    const petCenterX = stageWidth / 2 + petX.value;
    const petBottomY = currentHeight - (expanded ? 32 : 16);
    spawnParticles(petCenterX, petBottomY, 'spark', 3);
    showBubble(t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.dropLines, seqRef.current) }));
  }, [
    copy.dropLines,
    currentHeight,
    expanded,
    petName,
    petX,
    setInteractionLock,
    showBubble,
    showPoseTemporarily,
    spawnParticles,
    stageWidth,
    t,
  ]);

  // 4. Toy interaction JS callbacks
  const handleToyDragStartJS = useCallback(() => {
    markUserInteracted();
    setInteractionLock(true);
    feedback.petToyBounce();
  }, [markUserInteracted, setInteractionLock]);

  const handleToyDropJS = useCallback(
    (caught: boolean) => {
      lastUserInteractAtRef.current = clock.now();
      setInteractionLock(false);
      seqRef.current += 1;
      if (caught) {
        feedback.petTap('paw');
        showPoseTemporarily('play', 1650);
        const visiblePetSize = expanded ? petBoxSize : petBoxSize * compactPetScale;
        const petCenterX = stageWidth / 2 + petX.value;
        const petTopY = currentHeight - visiblePetSize - (expanded ? 28 : 10);
        spawnParticles(petCenterX, petTopY + visiblePetSize * 0.35, 'petal', 4);
        showBubble(
          t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.toyCatchLines, seqRef.current) }),
          2600,
        );
      } else {
        feedback.petToyBounce();
      }
    },
    [
      compactPetScale,
      copy.toyCatchLines,
      currentHeight,
      expanded,
      petBoxSize,
      petName,
      petX,
      setInteractionLock,
      showBubble,
      showPoseTemporarily,
      spawnParticles,
      stageWidth,
      t,
    ],
  );

  // 5. Envelope tap handler
  const handleMailPress = useCallback(() => {
    feedback.select();
    seqRef.current += 1;
    showPoseTemporarily('happy', 1300);
    if (hasUnreadMessages) {
      showBubble(
        t('petStage.stage.bubbleAction', { petName, line: pickCycleLine(copy.mailLines, seqRef.current) }),
        2200,
      );
    }
    onPressMail?.();
  }, [copy.mailLines, hasUnreadMessages, onPressMail, petName, showBubble, showPoseTemporarily, t]);

  // Derived movement boundaries
  const maxPetOffsetX = Math.max(44, stageWidth * (expanded ? 0.28 : 0.19));
  const maxPetLiftUp = expanded ? Math.round(expandedHeight * 0.36) : Math.round(compactHeight * 0.32);

  // 自主生活小脑：宠物清醒且空闲时自己溜达换位、轻拨玩具、主动挥爪或歪头看信封
  useScreenActiveEffect(
    (screenActive) => {
      if (
        !idleMotionAllowed(reduced, appActive, screenActive) ||
        ambient.basePose === 'sleep' ||
        isLifted ||
        isRubbing
      ) {
        if (autoTimerRef.current) {
          clearTimeout(autoTimerRef.current);
          autoTimerRef.current = null;
        }
        cancelAutonomousAction();
        return;
      }

      let disposed = false;

      const scheduleNext = () => {
        if (disposed) return;
        const delay = AUTONOMOUS_MIN_DELAY_MS + Math.round(Math.random() * AUTONOMOUS_JITTER_MS);
        autoTimerRef.current = setTimeout(() => {
          if (disposed) return;
          const sinceUser = clock.now() - lastUserInteractAtRef.current;
          if (lockedRef.current || sinceUser < USER_IDLE_COOLDOWN_MS) {
            scheduleNext();
            return;
          }

          autoStepRef.current += 1;
          const action = pickAutonomousPetAction({
            step: autoStepRef.current,
            currentX: petX.value,
            maxOffsetX: maxPetOffsetX,
            hasUnreadMessages,
          });

          if (action.kind === 'wander') {
            const dx = action.targetX - petX.value;
            if (Math.abs(dx) > 6) {
              // 默认立绘朝左前方；向右挪窝时水平翻转面向行进方向
              petFacingX.value = dx > 0 ? -1 : 1;
            }
            setOverridePose('play');
            petX.value = withTiming(action.targetX, {
              duration: action.durationMs,
              easing: Easing.inOut(Easing.quad),
            });
            petY.value = withSequence(
              withTiming(-10, { duration: 130, easing: Easing.out(Easing.quad) }),
              withTiming(0, { duration: 130, easing: Easing.inOut(Easing.quad) }),
              withTiming(-9, { duration: 130, easing: Easing.out(Easing.quad) }),
              withTiming(0, { duration: 130, easing: Easing.inOut(Easing.quad) }),
              withTiming(-7, { duration: 130, easing: Easing.out(Easing.quad) }),
              withSpring(0, LANDING_SPRING),
            );
            petTilt.value = withSequence(
              withTiming(-4, { duration: 190 }),
              withTiming(4, { duration: 190 }),
              withTiming(-3, { duration: 190 }),
              withSpring(0, springs.gentle),
            );

            cancelAutonomousAction();
            autoFinishTimerRef.current = setTimeout(() => {
              autoFinishTimerRef.current = null;
              if (disposed || lockedRef.current) return;
              setOverridePose(null);
              // 落定后若停在右侧靠近玩具，顺手轻拨一下毛线球/小网球
              if (action.nudgeToy) {
                toyX.value = withSequence(
                  withTiming(-16, { duration: 180, easing: Easing.out(Easing.quad) }),
                  withSpring(0, LANDING_SPRING),
                );
                toyY.value = withSequence(
                  withTiming(-12, { duration: 130, easing: Easing.out(Easing.quad) }),
                  withSpring(0, LANDING_SPRING),
                );
                toyRotate.value = withTiming(toyRotate.value - 135, {
                  duration: 420,
                  easing: Easing.out(Easing.quad),
                });
              }
            }, action.durationMs + 40);
          } else if (action.kind === 'greet') {
            petFacingX.value = 1;
            showPoseTemporarily(action.pose, action.durationMs);
            petY.value = withSequence(
              withTiming(-8, { duration: 140, easing: Easing.out(Easing.quad) }),
              withSpring(0, LANDING_SPRING),
            );
          } else {
            petGazeX.value = withSequence(
              withTiming(action.leanX, { duration: 360, easing: Easing.out(Easing.quad) }),
              withDelay(Math.max(300, action.durationMs - 720), withSpring(0, springs.gentle)),
            );
            petGazeTilt.value = withSequence(
              withTiming(action.tiltDeg, { duration: 360, easing: Easing.out(Easing.quad) }),
              withDelay(Math.max(300, action.durationMs - 720), withSpring(0, springs.gentle)),
            );
          }

          scheduleNext();
        }, delay);
      };

      scheduleNext();
      return () => {
        disposed = true;
        if (autoTimerRef.current) {
          clearTimeout(autoTimerRef.current);
          autoTimerRef.current = null;
        }
        cancelAutonomousAction();
      };
    },
    [
      ambient.basePose,
      appActive,
      cancelAutonomousAction,
      hasUnreadMessages,
      isLifted,
      isRubbing,
      maxPetOffsetX,
      petFacingX,
      petGazeTilt,
      petGazeX,
      petTilt,
      petX,
      petY,
      reduced,
      showPoseTemporarily,
      toyRotate,
      toyX,
      toyY,
    ],
  );

  // Pet gestures composed with useCompetingGestures:
  // - Quick tap -> region tap (head/paw/belly + 3x combo)
  // - Quick horizontal stroke -> blissful rubbing & purring (does not fight vertical ScrollView)
  // - Brief hold (~200ms) + drag -> lift off cushion & reposition anywhere with inertia + soft drop
  const petTapGesture = useTapGesture({
    maxDuration: 240,
    maxDistance: 12,
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(handlePetTapJS, e.x, e.y);
    },
  });

  const petRubGesture = usePanGesture({
    activeOffsetX: [-10, 10],
    failOffsetY: [-18, 18],
    onActivate: () => {
      'worklet';
      scheduleOnRN(handleRubStartJS);
    },
    onUpdate: (e) => {
      'worklet';
      const lean = Math.max(-11, Math.min(11, e.translationX * 0.1 + e.changeX * 0.75));
      petTilt.value = lean;
      petScaleX.value = 1 + Math.min(0.06, Math.abs(e.changeX) * 0.006);
      petScaleY.value = 1 - Math.min(0.07, Math.abs(e.changeX) * 0.007);
      if (Math.abs(e.changeX) > 2.5) {
        scheduleOnRN(handleRubTickJS);
      }
    },
    onDeactivate: () => {
      'worklet';
      petTilt.value = withSpring(0, springs.gentle);
      petScaleX.value = withSpring(1, springs.gentle);
      petScaleY.value = withSpring(1, springs.gentle);
      scheduleOnRN(handleRubEndJS);
    },
  });

  const petLiftGesture = usePanGesture({
    activateAfterLongPress: 200,
    onActivate: () => {
      'worklet';
      petStartX.value = petX.value;
      petStartY.value = petY.value;
      liftProgress.value = withSpring(1, springs.soft);
      petY.value = withSpring(petStartY.value - 12, springs.soft);
      scheduleOnRN(handleLiftStartJS);
    },
    onUpdate: (e) => {
      'worklet';
      const nx = Math.max(-maxPetOffsetX, Math.min(maxPetOffsetX, petStartX.value + e.translationX));
      const ny = Math.max(-maxPetLiftUp, Math.min(20, petStartY.value - 12 + e.translationY));
      petX.value = nx;
      petY.value = ny;
      const sway = Math.max(-18, Math.min(18, -e.velocityX * 0.014));
      petTilt.value = sway;
    },
    onDeactivate: () => {
      'worklet';
      liftProgress.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.quad) });
      petTilt.value = withSpring(0, springs.gentle);
      petY.value = withSpring(0, LANDING_SPRING);
      // 软垫落地微压缩回弹
      petScaleX.value = withSequence(withDelay(90, withTiming(1.09, { duration: 85 })), withSpring(1, springs.gentle));
      petScaleY.value = withSequence(withDelay(90, withTiming(0.87, { duration: 85 })), withSpring(1, springs.gentle));
      scheduleOnRN(handleLiftEndJS);
    },
  });

  const petGesture = useCompetingGestures(petLiftGesture, petRubGesture, petTapGesture);

  // Toy gestures: drag freely across the stage (pet watches!) and toss/drop near pet to trigger pounce
  const toyRestCenterX = stageWidth - Math.round(stageWidth * 0.08) - toySize / 2;
  const toyRestCenterY = currentHeight - (expanded ? 34 : 16) - toySize / 2;

  const toyTapGesture = useTapGesture({
    maxDuration: 240,
    maxDistance: 12,
    onActivate: () => {
      'worklet';
      const towardsPetX = stageWidth / 2 + petX.value - toyRestCenterX;
      const hopX = Math.max(-stageWidth * 0.34, Math.min(stageWidth * 0.14, towardsPetX * 0.55));
      toyX.value = withSequence(
        withTiming(hopX, { duration: 220, easing: Easing.out(Easing.quad) }),
        withSpring(0, LANDING_SPRING),
      );
      toyY.value = withSequence(
        withTiming(-38, { duration: 150, easing: Easing.out(Easing.quad) }),
        withSpring(0, LANDING_SPRING),
      );
      toyRotate.value = withTiming(toyRotate.value - 260, { duration: 540, easing: Easing.out(Easing.quad) });
      petY.value = withSequence(
        withDelay(110, withTiming(-14, { duration: 120, easing: Easing.out(Easing.quad) })),
        withSpring(0, LANDING_SPRING),
      );
      scheduleOnRN(handleToyDropJS, true);
    },
  });

  const toyPanGesture = usePanGesture({
    minDistance: 6,
    onActivate: () => {
      'worklet';
      toyStartX.value = toyX.value;
      toyStartY.value = toyY.value;
      toyScale.value = withSpring(1.12, springs.soft);
      scheduleOnRN(handleToyDragStartJS);
    },
    onUpdate: (e) => {
      'worklet';
      const minTX = -(toyRestCenterX - toySize * 0.55);
      const maxTX = stageWidth - toyRestCenterX - toySize * 0.55;
      const minTY = -(toyRestCenterY - toySize * 0.7);
      const maxTY = 14;
      const nx = Math.max(minTX, Math.min(maxTX, toyStartX.value + e.translationX));
      const ny = Math.max(minTY, Math.min(maxTY, toyStartY.value + e.translationY));
      toyX.value = nx;
      toyY.value = ny;
      toyRotate.value = toyRotate.value + e.changeX * 2.2;

      // 宠物视线与身子轻微跟随空中玩具方向（拖到右侧时自然转身望向玩具）
      const toyWorldX = toyRestCenterX + nx;
      const petCenterX = stageWidth / 2 + petX.value;
      const dxToToy = toyWorldX - petCenterX;
      petGazeX.value = Math.max(-12, Math.min(12, dxToToy * 0.08));
      petGazeTilt.value = Math.max(-7, Math.min(7, dxToToy * 0.04));
      if (dxToToy > 30) {
        petFacingX.value = -1;
      } else if (dxToToy < -30) {
        petFacingX.value = 1;
      }
    },
    onDeactivate: (e) => {
      'worklet';
      toyScale.value = withSpring(1, springs.gentle);
      petGazeX.value = withSpring(0, springs.gentle);
      petGazeTilt.value = withSpring(0, springs.gentle);

      // 计算落点或甩球趋势是否靠近宠物
      const visiblePetSize = expanded ? petBoxSize : petBoxSize * compactPetScale;
      const projectedX = toyRestCenterX + toyX.value + e.velocityX * 0.14;
      const projectedY = toyRestCenterY + toyY.value + e.velocityY * 0.1;
      const petCenterX = stageWidth / 2 + petX.value;
      const petCenterY = currentHeight - visiblePetSize * 0.55 - (expanded ? 28 : 10);
      const dist = Math.hypot(projectedX - petCenterX, projectedY - petCenterY);
      const catchRadius = visiblePetSize * 0.78;
      const caught = dist <= catchRadius;

      if (caught) {
        // 宠物轻扑并把玩具拍弹回毯子一侧
        const lungeX = Math.max(-maxPetOffsetX, Math.min(maxPetOffsetX, petX.value + (projectedX - petCenterX) * 0.18));
        petX.value = withSpring(lungeX, LANDING_SPRING);
        petY.value = withSequence(
          withTiming(-16, { duration: 120, easing: Easing.out(Easing.quad) }),
          withSpring(0, LANDING_SPRING),
        );
        toyX.value = withSequence(
          withTiming(petCenterX - toyRestCenterX + (projectedX >= petCenterX ? 28 : -28), {
            duration: 130,
            easing: Easing.out(Easing.quad),
          }),
          withSpring(0, LANDING_SPRING),
        );
        toyY.value = withSequence(
          withTiming(-34, { duration: 150, easing: Easing.out(Easing.quad) }),
          withSpring(0, LANDING_SPRING),
        );
        toyRotate.value = withTiming(toyRotate.value + (e.velocityX >= 0 ? 280 : -280), {
          duration: 520,
          easing: Easing.out(Easing.quad),
        });
      } else {
        // 落在空处：带柔和惯性滚停并弹回安全毯面
        const minTX = -(toyRestCenterX - toySize * 0.65);
        const maxTX = 12;
        const rolledX = Math.max(minTX, Math.min(maxTX, toyX.value + e.velocityX * 0.12));
        toyX.value = withSpring(rolledX, LANDING_SPRING);
        toyY.value = withSpring(0, LANDING_SPRING);
        toyRotate.value = withTiming(toyRotate.value + e.velocityX * 0.22, {
          duration: 420,
          easing: Easing.out(Easing.quad),
        });
      }
      scheduleOnRN(handleToyDropJS, caught);
    },
  });

  const toyGesture = useCompetingGestures(toyPanGesture, toyTapGesture);

  // Stage backdrop pull-down to expand (only active when compact)
  const backdropExpandGesture = usePanGesture({
    enabled: !expanded,
    activeOffsetY: 28,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      pullPreviewSV.value = Math.max(0, Math.min(64, e.translationY * 0.55));
    },
    onDeactivate: (e) => {
      'worklet';
      pullPreviewSV.value = withSpring(0, springs.gentle);
      if (e.translationY > 36 || e.velocityY > 520) {
        scheduleOnRN(toggleExpanded, true);
      }
    },
  });

  const collapseHandlePanGesture = usePanGesture({
    enabled: expanded,
    activeOffsetY: -18,
    failOffsetX: [-28, 28],
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY < -24 || e.velocityY < -420) {
        scheduleOnRN(toggleExpanded, false);
      }
    },
  });

  const collapseHandleTapGesture = useTapGesture({
    enabled: expanded,
    maxDuration: 260,
    maxDistance: 12,
    onActivate: () => {
      'worklet';
      scheduleOnRN(toggleExpanded, false);
    },
  });

  const collapseHandleGesture = useCompetingGestures(collapseHandlePanGesture, collapseHandleTapGesture);

  // Animated styles
  const stageContainerAnimStyle = useAnimatedStyle(() => ({
    height: compactHeight + (expandedHeight - compactHeight) * expandProgressSV.value + pullPreviewSV.value,
  }));

  const petWrapperAnimStyle = useAnimatedStyle(() => {
    const baseScale = compactPetScale + (1 - compactPetScale) * expandProgressSV.value;
    // 底部锚点补偿，确保从紧凑放大到半屏时爪子始终贴着毛毯不浮空
    const bottomAnchorShift = ((1 - baseScale) * petBoxSize) / 2;
    const breathAmpY = isSleepingSV.value ? 0.032 : 0.024;
    const breathScaleY = 1 + breathSV.value * breathAmpY;
    const breathScaleX = 1 - breathSV.value * (breathAmpY * 0.45);
    return {
      transform: [
        { translateX: petX.value + petGazeX.value },
        { translateY: petY.value + bottomAnchorShift - 18 * expandProgressSV.value },
        { rotate: `${petTilt.value + petGazeTilt.value + idleSwaySV.value}deg` },
        { scaleX: baseScale * petScaleX.value * breathScaleX },
        { scaleY: baseScale * petScaleY.value * breathScaleY },
      ],
    };
  });

  const petFacingAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: petFacingX.value }],
  }));

  const shadowAnimStyle = useAnimatedStyle(() => {
    const baseScale = compactPetScale + (1 - compactPetScale) * expandProgressSV.value;
    const lift = liftProgress.value;
    const altFactor = Math.min(1, Math.max(0, -petY.value / 72));
    const liftMix = Math.max(lift, altFactor);
    return {
      opacity: 0.22 - liftMix * 0.14,
      transform: [
        { translateX: petX.value + petGazeX.value * 0.6 },
        { translateY: -20 * expandProgressSV.value },
        { scaleX: baseScale * (1 - liftMix * 0.36) },
        { scaleY: baseScale * (1 - liftMix * 0.28) },
      ],
    };
  });

  const toyAnimStyle = useAnimatedStyle(() => {
    const stageScale = compactToyScale + (1 - compactToyScale) * expandProgressSV.value;
    const bottomAnchorShift = ((1 - stageScale) * toySize) / 2;
    return {
      transform: [
        { translateX: toyX.value },
        { translateY: toyY.value + bottomAnchorShift - 18 * expandProgressSV.value },
        { rotate: `${toyRotate.value}deg` },
        { scale: stageScale * toyScale.value },
      ],
    };
  });

  const mailAnimStyle = useAnimatedStyle(() => {
    const stageScale = compactLetterScale + (1 - compactLetterScale) * expandProgressSV.value;
    const bottomAnchorShift = ((1 - stageScale) * letterSize) / 2;
    return {
      transform: [
        { translateY: bottomAnchorShift - 18 * expandProgressSV.value },
        { rotate: `${mailWiggleSV.value}deg` },
        { scale: stageScale },
      ],
    };
  });

  const bloomAnimStyle = useAnimatedStyle(() => {
    const scale = 22 / 28 + (1 - 22 / 28) * expandProgressSV.value;
    const compactTop = compactHeight * 0.2;
    const expandedTop = expandedHeight * 0.36;
    return {
      top: compactTop + (expandedTop - compactTop) * expandProgressSV.value,
      transform: [{ scale }],
    };
  });

  const collapseBarAnimStyle = useAnimatedStyle(() => ({
    opacity: expandProgressSV.value,
    transform: [{ translateY: (1 - expandProgressSV.value) * 8 }],
  }));

  const handleStageLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setStageWidth(w);
  }, []);

  const accessoryEntries = useMemo(() => {
    const map = appearance?.accessories;
    if (!map) return [];
    return (Object.entries(map) as [PetAccessorySlot, string | undefined][]).filter(
      (entry): entry is [PetAccessorySlot, string] => Boolean(entry[1]),
    );
  }, [appearance?.accessories]);

  const poseAnchors = PET_ACCESSORY_ANCHORS[pet][displayPose];

  const sceneBody = (
    <Animated.View
      onLayout={handleStageLayout}
      style={[styles.stageWrap, { backgroundColor: coverTone.topTint }, stageContainerAnimStyle]}
    >
      {/* Layer 1: 4:3 空窗景底图（仅在背景空白区域接收下滑展开，避免和宠物/玩具拖拽冲突） */}
      <GestureDetector gesture={backdropExpandGesture}>
        <View style={StyleSheet.absoluteFill}>
          <Image source={roomSource} style={styles.roomImage} resizeMode="cover" accessibilityIgnoresInvertColors />

          {/* 早/午/晚 & 深色模式的克制环境光纱 */}
          {ambient.ambientTint !== 'transparent' ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: ambient.ambientTint }]} />
          ) : null}

          {/* 通顶融边上沿柔和羽化 */}
          {topBleed > 0 ? (
            <View pointerEvents="none" style={styles.topFeather}>
              <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
                <Defs>
                  <LinearGradient id={featherGradId} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={coverTone.topTint} stopOpacity="1" />
                    <Stop offset="48%" stopColor={coverTone.topTint} stopOpacity="0.45" />
                    <Stop offset="100%" stopColor={coverTone.topTint} stopOpacity="0" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100" height="100" fill={`url(#${featherGradId})`} />
              </Svg>
            </View>
          ) : null}
        </View>
      </GestureDetector>

      {/* Layer 2: 未来软装垫子预留槽 */}
      {renderCushionLayer
        ? renderCushionLayer({ width: stageWidth, height: expandedHeight, cushionId: appearance?.cushionId })
        : null}

      {/* 今日碰爪窗台多开一朵小橙花 */}
      {ambient.showBloom ? (
        <Animated.View
          entering={reduced ? undefined : FadeIn.duration(340)}
          exiting={reduced ? undefined : FadeOut.duration(220)}
          pointerEvents="none"
          style={[styles.windowBloom, bloomAnimStyle]}
        >
          <PoppyMark size={28} rotation={-12} />
        </Animated.View>
      ) : null}

      {/* Layer 3: 左侧蜡封信封（可点击拆搭子消息） */}
      <Animated.View
        style={[
          styles.letterSlot,
          {
            left: Math.round(stageWidth * 0.055),
            bottom: 14,
            width: letterSize,
            height: letterSize,
          },
          mailAnimStyle,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hasUnreadMessages ? t('petStage.stage.openUnreadMail') : t('petStage.stage.openMail')}
          hitSlop={8}
          onPress={handleMailPress}
          style={({ pressed }) => [styles.propFill, pressed && styles.propPressed]}
        >
          <Image
            source={SPOT_OBJECTS.letter}
            style={styles.propFill}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
          {hasUnreadMessages ? (
            <View
              pointerEvents="none"
              style={[styles.mailDot, { backgroundColor: colors.petal, borderColor: colors.card }]}
            />
          ) : null}
        </Pressable>
      </Animated.View>

      {/* Layer 4: 水粉逐帧宠物层 */}
      <>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.petShadow,
            {
              width: Math.round(petBoxSize * 0.68),
              height: Math.round(petBoxSize * 0.14),
              bottom: 14,
              left: Math.round((stageWidth - petBoxSize * 0.68) / 2),
            },
            shadowAnimStyle,
          ]}
        />

        <GestureDetector gesture={petGesture}>
          <Animated.View
            accessible
            accessibilityRole="button"
            accessibilityLabel={t('petStage.stage.petA11y', { petName })}
            accessibilityHint={t('petStage.stage.petHint')}
            style={[
              styles.petSlot,
              {
                width: petBoxSize,
                height: petBoxSize,
                bottom: 10,
                left: Math.round((stageWidth - petBoxSize) / 2),
              },
              petWrapperAnimStyle,
            ]}
          >
            {/* 绘本逐帧精灵层（内置水平朝向翻转，保持外侧 zZz 文字始终正向） */}
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, petFacingAnimStyle]}>
              <PetSpritePlayer pet={pet} pose={displayPose} />

              {/* 未来穿戴挂点（头饰 / 围巾 / 衣服），自动跟随宠物呼吸、转身与拖拽摆动 */}
              {renderAccessory && accessoryEntries.length > 0
                ? accessoryEntries.map(([slot, itemId]) => {
                    const anchor = poseAnchors[slot];
                    return (
                      <View
                        key={slot}
                        pointerEvents="none"
                        style={[
                          styles.accessoryAnchor,
                          {
                            left: anchor.x * petBoxSize,
                            top: anchor.y * petBoxSize,
                            transform: [{ rotate: `${anchor.rotationDeg}deg` }, { scale: anchor.scale }],
                          },
                        ]}
                      >
                        {renderAccessory({ slot, itemId, anchor, petSize: petBoxSize })}
                      </View>
                    );
                  })
                : null}
            </Animated.View>

            {/* 深夜打盹 zZz */}
            {ambient.showSnooze && displayPose === 'sleep' ? (
              <SnoozeMark reduced={reduced} color={scheme === 'dark' ? colors.text : '#4A4035'} />
            ) : null}
          </Animated.View>
        </GestureDetector>

        {/* Layer 5: 右侧可点可拖玩具（猫：红毛线球 / 边牧：复古网球） */}
        <GestureDetector gesture={toyGesture}>
          <Animated.View
            accessible
            accessibilityRole="button"
            accessibilityLabel={t('petStage.stage.toyA11y', { toy: toyMeta.label })}
            accessibilityHint={t('petStage.stage.toyHint', { toy: toyMeta.label, petName })}
            style={[
              styles.toySlot,
              {
                width: toySize,
                height: toySize,
                right: Math.round(stageWidth * 0.075),
                bottom: 16,
              },
              toyAnimStyle,
            ]}
          >
            <Image
              source={toyMeta.source}
              style={styles.propFill}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          </Animated.View>
        </GestureDetector>
      </>

      {/* 浮升情绪微粒子 */}
      {particles.map((p) => (
        <FloatingParticle key={p.id} particle={p} reduced={reduced} />
      ))}

      {/* 手绘纸签对话气泡 */}
      {bubbleText ? (
        <Animated.View
          key={bubbleText}
          entering={reduced ? undefined : FadeIn.duration(timing.fast.duration)}
          exiting={reduced ? undefined : FadeOut.duration(180)}
          pointerEvents="none"
          style={[
            styles.bubblePill,
            {
              backgroundColor: scheme === 'dark' ? 'rgba(40, 40, 43, 0.94)' : 'rgba(255, 253, 247, 0.94)',
              borderColor: scheme === 'dark' ? 'rgba(244, 228, 198, 0.24)' : 'rgba(116, 98, 78, 0.26)',
            },
          ]}
        >
          <AppText variant="caption" color={colors.text} numberOfLines={2} align="center" style={styles.bubbleText}>
            {bubbleText}
          </AppText>
        </Animated.View>
      ) : null}

      {/* 右上角展开 / 收起半屏窗台按钮 */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? t('petStage.stage.collapseStage') : t('petStage.stage.expandStage')}
        accessibilityState={{ expanded }}
        hitSlop={8}
        onPress={() => toggleExpanded(!expandedRef.current)}
        style={({ pressed }) => [
          styles.expandBtn,
          {
            backgroundColor: scheme === 'dark' ? 'rgba(28, 28, 30, 0.78)' : 'rgba(255, 250, 240, 0.84)',
            borderColor: scheme === 'dark' ? 'rgba(244, 228, 198, 0.22)' : 'rgba(116, 98, 78, 0.22)',
          },
          pressed && styles.propPressed,
        ]}
      >
        <JournalIcon name={expanded ? 'collapse' : 'expand'} size={15} color={colors.text} />
        <AppText variant="micro" color={colors.text} style={styles.expandLabel}>
          {expanded ? t('common.collapse') : t('common.expand')}
        </AppText>
      </Pressable>

      {/* 半屏展开态底部轻引导。保持节点常驻，避免收起时重新布局。 */}
      <GestureDetector gesture={collapseHandleGesture}>
        <Animated.View
          accessible={expanded}
          accessibilityRole="button"
          accessibilityLabel={t('petStage.stage.collapseHalfStage')}
          accessibilityHint={t('petStage.stage.collapseHalfHint')}
          accessibilityElementsHidden={!expanded}
          importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
          pointerEvents={expanded ? 'auto' : 'none'}
          onAccessibilityTap={() => toggleExpanded(false)}
          style={[styles.collapseBar, collapseBarAnimStyle]}
        >
          <View
            style={[
              styles.collapsePillSurface,
              {
                backgroundColor: scheme === 'dark' ? 'rgba(28, 28, 30, 0.72)' : 'rgba(255, 250, 240, 0.80)',
              },
            ]}
          >
            <View style={[styles.grabber, { backgroundColor: colors.textMuted }]} />
            <AppText variant="micro" color={colors.textSecondary} numberOfLines={1}>
              {t('petStage.stage.halfGuide', { petName, toy: toyMeta.label })}
            </AppText>
          </View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );

  if (topBleed > 0) {
    return (
      <View style={[styles.bleedShell, { backgroundColor: coverTone.topTint }]}>
        <View pointerEvents="none" style={[styles.overscrollFill, { backgroundColor: coverTone.topTint }]} />
        <View style={{ height: topBleed, backgroundColor: coverTone.topTint }} />
        {sceneBody}
      </View>
    );
  }

  return sceneBody;
});

const styles = StyleSheet.create({
  bleedShell: {
    width: '100%',
    position: 'relative',
  },
  overscrollFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -260,
    height: 262,
  },
  stageWrap: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  roomImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  topFeather: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '22%',
  },
  windowBloom: {
    position: 'absolute',
    left: '28%',
  },
  letterSlot: {
    position: 'absolute',
    zIndex: 4,
  },
  petShadow: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: '#483622',
    zIndex: 5,
  },
  petSlot: {
    position: 'absolute',
    zIndex: 6,
  },
  accessoryAnchor: {
    position: 'absolute',
  },
  snoozeWrap: {
    position: 'absolute',
    right: '10%',
    top: '10%',
  },
  snoozeText: {
    fontWeight: '700',
    letterSpacing: 1,
  },
  toySlot: {
    position: 'absolute',
    zIndex: 7,
  },
  propFill: {
    width: '100%',
    height: '100%',
  },
  propPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.94 }],
  },
  mailDot: {
    position: 'absolute',
    top: 6,
    right: 4,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.8,
  },
  particleHost: {
    position: 'absolute',
    zIndex: 9,
  },
  bubblePill: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    maxWidth: '72%',
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    zIndex: 10,
  },
  bubbleText: {
    fontWeight: '500',
  },
  expandBtn: {
    position: 'absolute',
    top: 10,
    right: 12,
    height: 30,
    width: 58,
    paddingHorizontal: 8,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 11,
  },
  expandLabel: {
    fontWeight: '600',
  },
  collapseBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 6,
    alignItems: 'center',
    zIndex: 10,
  },
  collapsePillSurface: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    alignItems: 'center',
    gap: 3,
  },
  grabber: {
    width: 28,
    height: 3,
    borderRadius: 2,
    opacity: 0.55,
  },
});
