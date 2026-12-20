/**
 * 项目图标徽：圆形浅色底 + 贴纸图标（今日卡片 48/44、记录列表等）。
 */
import { validColor, customColor } from '@/ui/tokens/customColor';
import { memo } from 'react';
import { View } from 'react-native';

import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { projectColors, type ProjectColorId } from '@/ui/tokens';

export interface ProjectBadgeProps {
  iconId: string;
  name?: string;
  colorId: string;
  size?: number;
  mono?: boolean;
}

export function projectColorOf(colorId: string) {
  if (validColor(colorId)) return customColor(colorId);
  return projectColors[(colorId in projectColors ? colorId : 'strawberry') as ProjectColorId];
}

export const ProjectBadge = memo(function ProjectBadge({ iconId, name, size = 48, mono = false }: ProjectBadgeProps) {
  return (
    <View style={{ opacity: mono ? 0.6 : 1 }}>
      <SpotIllustration name={name} iconId={iconId} size={size} />
    </View>
  );
});
