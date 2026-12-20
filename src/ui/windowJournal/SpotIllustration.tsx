/**
 * 手绘水粉小物件：优先渲染对应的水粉透明图，其他图标按同尺寸优雅回退 ProjectIcon。
 */
import { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { ProjectIcon } from '@/ui/icons/ProjectIcon';

import { resolveSpotObject, SPOT_OBJECTS, type SpotObjectId } from './assets';

export interface SpotIllustrationProps {
  /** 直接指定水粉物件 ID */
  spot?: SpotObjectId;
  /** 项目图标 ID（用于自动匹配或回退） */
  iconId?: string;
  /** 项目名称（辅助匹配水粉物件） */
  name?: string;
  size?: number;
}

export const SpotIllustration = memo(function SpotIllustration({
  spot,
  iconId,
  name,
  size = 48,
}: SpotIllustrationProps) {
  const matched = spot ?? resolveSpotObject(iconId, name);
  if (matched) {
    return (
      <View style={[styles.wrap, { width: size, height: size }]}>
        <Image
          source={SPOT_OBJECTS[matched]}
          style={{ width: size, height: size }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </View>
    );
  }
  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <ProjectIcon id={iconId ?? 'collect/star'} size={Math.round(size * 0.86)} />
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
