import { Image, type ImageSourcePropType } from 'react-native';

import { PET_SPRITES, SPOT_OBJECTS } from '@/ui/windowJournal/assets';

import type { DuoduoAccessory } from './Duoduo';

// 沿用旧头像的存储 ID，让已选头像和导入的备份都能直接显示对应插画。
export const PROFILE_AVATARS = [
  { id: 'plain', name: '窗台橙花', source: SPOT_OBJECTS.pot },
  { id: 'strawHat', name: '小花猫', source: PET_SPRITES.cat.happy },
  { id: 'headband', name: '运动鞋', source: SPOT_OBJECTS.sneaker },
  { id: 'headphones', name: '耳机', source: SPOT_OBJECTS.headphones },
  { id: 'glasses', name: '红皮书', source: SPOT_OBJECTS.book },
  { id: 'flower', name: '微光星', source: SPOT_OBJECTS.star },
  { id: 'scarf', name: '小牧犬', source: PET_SPRITES.dog.happy },
  { id: 'gradCap', name: '学士帽', source: SPOT_OBJECTS.graduate },
] as const satisfies readonly { id: DuoduoAccessory; name: string; source: ImageSourcePropType }[];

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
