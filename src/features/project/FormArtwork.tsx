import { Image } from 'react-native';

import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

const pictures = {
  journal: require('../../../assets/window-journal/form-journal.webp'),
  lemon: require('../../../assets/window-journal/form-lemon.webp'),
  clock: require('../../../assets/window-journal/form-clock.webp'),
};

export function presentationForUnit(unit: string) {
  if (/^(毫升|杯|升|ml|mL|L)$/.test(unit.trim())) return { spot: 'water', subject: '喝水' } as const;
  if (/页|章|词/.test(unit)) return { spot: 'book', subject: '阅读' } as const;
  if (/公里|步|米/.test(unit)) return { spot: 'sneaker', subject: '运动' } as const;
  return { spot: undefined, subject: '目标' } as const;
}

interface FormArtworkProps {
  iconId: string;
  name: string;
  mode: 'amount' | 'duration' | 'count';
  unit: string;
  size: number;
}

/** 外页和目标面板共用项目插画。仅未指定项目时才用计量方式推断。 */
export function FormArtwork({ iconId, name, mode, unit, size }: FormArtworkProps) {
  const generic = iconId === 'collect/star' && !name.trim();
  const spot = generic && mode === 'amount' ? presentationForUnit(unit).spot : undefined;
  if (spot === 'water' || iconId === 'health/water-cup') return <Picture picture="lemon" size={size} />;
  if (generic && mode === 'duration') return <Picture picture="clock" size={size} />;
  if (generic && !spot) return <Picture picture="journal" size={size} />;
  return <SpotIllustration spot={spot} iconId={iconId} name={name} size={size} />;
}

function Picture({ picture, size }: { picture: keyof typeof pictures; size: number }) {
  return (
    <Image source={pictures[picture]} resizeMode="contain" style={{ width: size, height: size }} accessible={false} />
  );
}
