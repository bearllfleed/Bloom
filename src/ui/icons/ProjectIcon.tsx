/**
 * 项目贴纸图标：支持贴纸白边、深色模式自动浅描边与灰度模式（已收敛掉常驻待机循环）。
 */
import { useTheme } from '@/ui/theme/ThemeProvider';

import { projectIcons, type ProjectIconId } from './generated/projectIcons';

export type { ProjectIconId };

export interface ProjectIconProps {
  id: string;
  size?: number;
  sticker?: boolean;
  mono?: boolean;
  idle?: boolean;
}

const FALLBACK: ProjectIconId = 'collect/star';

export function isProjectIconId(id: string): id is ProjectIconId {
  return id in projectIcons;
}

export function ProjectIcon({ id, size = 44, sticker = false, mono = false }: ProjectIconProps) {
  const { scheme } = useTheme();
  const iconId = isProjectIconId(id) ? id : FALLBACK;
  const Component = projectIcons[iconId];
  const outline = sticker ? '#FFFFFF' : scheme === 'dark' ? 'rgba(241,243,242,0.85)' : undefined;
  return <Component size={size} outline={outline} mono={mono} />;
}
