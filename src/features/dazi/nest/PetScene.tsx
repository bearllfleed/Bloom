import { memo, type ReactNode } from 'react';
import { View, StyleSheet } from 'react-native';
import type { Pet, Reaction } from '@/domain/dazi/nest';
import { translate, useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { WindowScene } from '@/ui/windowJournal/WindowScene';
import { NestPetAvatar } from '../project/NestPetAvatar';

export type NestPetVisualAction = 'idle' | 'happy' | 'pawBump' | 'rest' | 'petted';

/** 预留给未来 3D 或烘焙动效渲染器的桥接接口 */
export interface NestPetVisualProps {
  pet: Pet;
  petName: string;
  stage: string;
  footprints: number;
  action: NestPetVisualAction;
  reducedMotion: boolean;
  onPetPress?: () => void;
}

export const PetAvatarBadge = NestPetAvatar;
export function NestPetIllustration({ pet, size = 88 }: { pet: Pet; size?: number; showBody?: boolean }) {
  return <NestPetAvatar pet={pet} size={size} />;
}
const AVATAR_SWATCHES_LIGHT = ['#E2ECD6', '#F7DEC0', '#F5D5C6', '#EFE5C4', '#E9E2CE', '#E5E8CF'] as const;
const AVATAR_SWATCHES_DARK = ['#264239', '#4B3B2B', '#4A312E', '#443B28', '#333F3A', '#3B3A2C'] as const;

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function extractMemberNumber(trimmed: string): string | null {
  const prefixes = [
    translate('common.member', { ns: 'dazi', lng: 'zh-Hans' }),
    translate('common.member', { ns: 'dazi', lng: 'zh-Hant' }),
    translate('common.defaultBuddy', { ns: 'dazi', lng: 'zh-Hans' }),
    translate('common.defaultBuddy', { ns: 'dazi', lng: 'zh-Hant' }),
    translate('common.member', { ns: 'dazi', lng: 'en' }),
    translate('common.defaultBuddy', { ns: 'dazi', lng: 'en' }),
  ];
  const lower = trimmed.toLowerCase();
  for (const prefix of prefixes) {
    if (lower.startsWith(prefix.toLowerCase())) {
      const rest = trimmed.slice(prefix.length).trim();
      if (/^\d+$/.test(rest)) return rest;
    }
  }
  return null;
}

/** 成员圆形头像（按成员标识稳定配色，含清晰代称首字） */
export const MemberAvatar = memo(function MemberAvatar({
  memberId,
  alias,
  size = 28,
  ringColor,
  toneIndex,
}: {
  memberId: string;
  alias: string;
  size?: number;
  ringColor?: string;
  toneIndex?: number;
}) {
  const { colors, scheme } = useTheme();
  const palette = scheme === 'dark' ? AVATAR_SWATCHES_DARK : AVATAR_SWATCHES_LIGHT;
  const idx =
    typeof toneIndex === 'number' && toneIndex >= 0
      ? toneIndex % palette.length
      : hashString(`${memberId}:${alias}`) % palette.length;
  const trimmed = alias.trim();
  const num = extractMemberNumber(trimmed);
  const char = num ?? [...trimmed][0] ?? '·';

  return (
    <View
      style={[
        styles.memberAvatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette[idx],
          borderColor: ringColor ?? colors.card,
        },
      ]}
    >
      <AppText
        variant="micro"
        style={{
          fontSize: Math.max(10, Math.round(size * 0.44)),
          lineHeight: Math.max(13, Math.round(size * 0.52)),
          fontWeight: '700',
          color: colors.text,
        }}
      >
        {char}
      </AppText>
    </View>
  );
});

export interface PetSceneStageProps {
  pet: Pet;
  petName: string;
  subtitle: string;
  stage: string;
  footprints: number;
  action?: NestPetVisualAction;
  compact?: boolean;
  welcomeKey?: number;
  flowerKey?: number;
  topRight?: ReactNode;
  onPetPress?: () => void;
  renderPetVisual?: (props: NestPetVisualProps) => ReactNode;
}

export function PetSceneStage({
  pet,
  petName,
  subtitle,
  stage,
  footprints,
  action = 'idle',
  welcomeKey,
  flowerKey,
  topRight,
  onPetPress,
  renderPetVisual,
}: PetSceneStageProps) {
  const reducedMotion = useMotionReduced();
  const { t } = useT('dazi');
  return (
    <View>
      {renderPetVisual ? (
        renderPetVisual({ pet, petName, stage, footprints, action, reducedMotion, onPetPress })
      ) : (
        <WindowScene
          kind={pet === 'dog' ? 'dog' : 'nest'}
          welcomeTrigger={welcomeKey}
          petalTrigger={flowerKey}
          onPressPet={onPetPress}
          accessibilityLabel={t('nest.petScene.petA11y', { petName })}
        />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }}>
        <View style={{ flex: 1 }}>
          <AppText variant="title3">{petName}</AppText>
          <AppText variant="caption" tone="secondary">
            {subtitle}
          </AppText>
        </View>
        {topRight}
      </View>
    </View>
  );
}
const stamps = {
  highFive: 'clap',
  flower: 'poppy',
  remind: 'bell',
  petRemind: 'paws',
  paw: 'paws',
  encourage: 'letter',
} as const;
export const ReactionGlyph = memo(function ReactionGlyph({
  reaction,
  size = 24,
  pet,
}: {
  reaction: Reaction | 'paw';
  size?: number;
  pet?: Pet;
}) {
  if (pet && reaction === 'petRemind') return <NestPetAvatar pet={pet} size={size} />;
  return <SpotIllustration spot={stamps[reaction]} size={size} />;
});
const styles = StyleSheet.create({ memberAvatar: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 } });
