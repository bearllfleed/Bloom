import { memo } from 'react';
import { Image } from 'react-native';
import type { MoodFace } from '@/domain/mood';
import { MOOD_ART } from '@/ui/windowJournal/assets';

export interface MoodFaceIconProps {
  face: MoodFace;
  size?: number;
  idle?: boolean;
}
export const MoodFaceIcon = memo(function MoodFaceIcon({ face, size = 52 }: MoodFaceIconProps) {
  return (
    <Image
      source={MOOD_ART[face]}
      resizeMode="contain"
      style={{ width: size, height: size }}
      accessibilityIgnoresInvertColors
      accessible={false}
    />
  );
});
