/**
 * 水粉宠物静态姿态层。
 * 猫和边牧都预挂六张单帧图片，通过透明度切换姿态，避免切图闪烁。
 */
import { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import type { Pet } from '@/domain/dazi/nest';
import { PET_SPRITES, type PetSpritePose } from '@/ui/windowJournal/assets';

export const ALL_PET_POSES: readonly PetSpritePose[] = ['idle', 'happy', 'paw', 'picked', 'play', 'sleep'];

export interface PetSpritePlayerProps {
  pet: Pet;
  pose: PetSpritePose;
}

export const PetSpritePlayer = memo(function PetSpritePlayer({ pet, pose }: PetSpritePlayerProps) {
  return (
    <View pointerEvents="none" style={styles.root}>
      {ALL_PET_POSES.map((poseKey) => (
        <Image
          key={`${pet}-${poseKey}`}
          source={PET_SPRITES[pet][poseKey]}
          fadeDuration={0}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
          style={[styles.staticSprite, { opacity: pose === poseKey ? 1 : 0 }]}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
  },
  staticSprite: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
});
