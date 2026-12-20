import { memo } from 'react';
import { Image } from 'react-native';
import type { Pet } from '@/domain/dazi/nest';
import { PET_PORTRAITS } from '@/ui/windowJournal/assets';
export interface NestPetAvatarProps {
  pet: Pet;
  size?: number;
}
export const NestPetAvatar = memo(function NestPetAvatar({ pet, size = 24 }: NestPetAvatarProps) {
  return (
    <Image
      source={PET_PORTRAITS[pet]}
      style={{ width: size, height: size, borderRadius: size > 42 ? 12 : size / 2 }}
      accessibilityIgnoresInvertColors
      accessible={false}
    />
  );
});
