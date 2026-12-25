import { Image, type ImageSourcePropType } from 'react-native';

import { translate } from '@/i18n/core';
import { PET_SPRITES, SPOT_OBJECTS } from '@/ui/windowJournal/assets';

import type { DuoduoAccessory } from './Duoduo';

// 沿用旧头像的存储 ID，让已选头像和导入的备份都能直接显示对应插画。
const AVATAR_META: readonly { id: DuoduoAccessory; source: ImageSourcePropType }[] = [
  { id: 'plain', source: SPOT_OBJECTS.pot },
  { id: 'strawHat', source: PET_SPRITES.cat.happy },
  { id: 'headband', source: SPOT_OBJECTS.sneaker },
  { id: 'headphones', source: SPOT_OBJECTS.headphones },
  { id: 'glasses', source: SPOT_OBJECTS.book },
  { id: 'flower', source: SPOT_OBJECTS.star },
  { id: 'scarf', source: PET_SPRITES.dog.happy },
  { id: 'gradCap', source: SPOT_OBJECTS.graduate },
];

export const PROFILE_AVATARS: readonly { id: DuoduoAccessory; readonly name: string; source: ImageSourcePropType }[] =
  AVATAR_META.map((item) => ({
    ...item,
    get name() {
      return translate(`avatars.${item.id}`, { ns: 'common' });
    },
  }));

export function DuoduoAvatar({ avatarId, size = 56 }: { avatarId: string; size?: number }) {
  const avatar = PROFILE_AVATARS.find((item) => item.id === avatarId) ?? PROFILE_AVATARS[0];
  return (
    <Image
      source={avatar.source}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
      style={{ width: size, height: size }}
    />
  );
}
