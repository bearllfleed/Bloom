/**
 * 项目贴纸图标：支持贴纸白边、深色模式自动浅描边与灰度模式（已收敛掉常驻待机循环）。
 */
import { useTheme } from '@/ui/theme/ThemeProvider';

import { isSpecialIcon, type SpecialIcon } from '@/domain/membership/appearance';
import { ProProjectIcon } from './ProProjectIcon';
import { projectIcons, type ProjectIconId as StandardId } from './generated/projectIcons';

export type ProjectIconId = StandardId | SpecialIcon;

export interface ProjectIconProps {
  id: string;
  size?: number;
  sticker?: boolean;
  mono?: boolean;
  idle?: boolean;
}

const FALLBACK: ProjectIconId = 'collect/star';

export function isProjectIconId(id: string): id is ProjectIconId {
  return isSpecialIcon(id) || Object.prototype.hasOwnProperty.call(projectIcons, id);
}

export function ProjectIcon({ id, size = 44, sticker = false, mono = false }: ProjectIconProps) {
  const { scheme } = useTheme();
  const iconId = isProjectIconId(id) ? id : FALLBACK;

  const outline = sticker ? '#FFFFFF' : scheme === 'dark' ? 'rgba(241,243,242,0.85)' : undefined;
  if (isSpecialIcon(iconId)) return <ProProjectIcon id={iconId} size={size} mono={mono} outline={outline} />;
  const Component = projectIcons[iconId];
  return <Component size={size} outline={outline} mono={mono} />;
}
