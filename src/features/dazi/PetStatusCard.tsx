/**
 * 可替换的猫狗文字状态组件，预留 3D 动作渲染接口（不引入真实 3D 资产或常驻动画循环）。
 * 严格遵循 docs/dazi/02-宠物与提醒.md：自动照料、无饥饿惩罚、同日一脚印、碰爪、阶段、休息与提醒偏好。
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { LocalTeam, Pet, Team } from '@/domain/dazi/contract';
import { stageOf } from '@/domain/dazi/rules';
import { useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { StickerCard } from '@/ui/components/StickerCard';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { daziCopy, petInfo } from './copy';

/** 预留 3D / 烘焙动作分镜 ID（对应 02-宠物与提醒.md A01–A08） */
export type Pet3DAction =
  | 'A01_firstMeet'
  | 'A02_idle'
  | 'A03_firstCheckin'
  | 'A04_autoClean'
  | 'A05_pawBump'
  | 'A06_reminderLetter'
  | 'A07_restResume'
  | 'A08_growth';

/** 预留给未来 3D 或烘焙动效渲染器的桥接接口 */
export interface PetMotionBridgeProps {
  pet: Pet;
  stage: string;
  footprints: number;
  action: Pet3DAction;
  resting: boolean;
  offline: boolean;
  onActionTriggered?: (action: Pet3DAction) => void;
}

export interface PetStatusCardProps {
  team: Team;
  local: LocalTeam;
  offline: boolean;
  onUpdatePreferences: (changes: Partial<Pick<LocalTeam, 'resting' | 'collapsed' | 'reminder'>>) => void;
  /** 可选自定义 3D / 立绘渲染器，默认使用轻量文字状态视图 */
  renderVisual?: (props: PetMotionBridgeProps) => ReactNode;
  onActionTriggered?: (action: Pet3DAction) => void;
}

export function resolvePetAction(team: Team, local: LocalTeam, offline: boolean): Pet3DAction {
  if (local.resting || team.phase === 'ended') return 'A07_restResume';
  if (!offline && team.todayCount >= 2) return 'A05_pawBump';
  if (team.todayCount === 1) return 'A03_firstCheckin';
  if (team.footprints === 0) return 'A01_firstMeet';
  if (offline) return 'A02_idle';
  return 'A04_autoClean';
}

export function resolvePetStatusText(team: Team, local: LocalTeam, offline: boolean): string {
  const info = petInfo[team.pet];
  if (team.phase === 'ended') return info.endedText;
  if (local.resting) return info.restText;
  if (!offline && team.todayCount >= 2) return info.pawBumpText;
  if (team.todayCount === 1) return info.checkinText;
  if (team.footprints === 0) return info.firstMeet;
  if (offline) return info.idleText;
  return info.autoCleanText;
}

export function PetStatusCard({
  team,
  local,
  offline,
  onUpdatePreferences,
  renderVisual,
  onActionTriggered,
}: PetStatusCardProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const info = petInfo[team.pet];
  const stage = stageOf(team.footprints);
  const action = resolvePetAction(team, local, offline);
  const statusText = resolvePetStatusText(team, local, offline);
  const collapsed = Boolean(local.collapsed);
  const resting = Boolean(local.resting);
  const reminder = Boolean(local.reminder);

  if (collapsed) {
    return (
      <StickerCard>
        <View style={styles.collapsedRow}>
          <View style={styles.collapsedText}>
            <AppText variant="title3">
              {t('v1.petCard.collapsedTitle', { species: info.species, name: info.name, stage })}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {t('v1.petCard.collapsedMeta', {
                footprints: team.footprints,
                resting: resting ? t('v1.petCard.collapsedResting') : '',
              })}
            </AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('v1.petCard.expandA11y')}
            onPress={() => onUpdatePreferences({ collapsed: false })}
            style={[styles.pillButton, { backgroundColor: colors.accentSofter }]}
          >
            <AppText variant="callout" tone="link">
              {t('common.expand')}
            </AppText>
          </Pressable>
        </View>
      </StickerCard>
    );
  }

  return (
    <StickerCard>
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <AppText variant="title2">{t('v1.petCard.title', { species: info.species, name: info.name })}</AppText>
          <AppText variant="caption" tone="secondary">
            {t('v1.petCard.subtitle', { stage, footprints: team.footprints })}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('v1.petCard.collapseA11y')}
          hitSlop={8}
          onPress={() => onUpdatePreferences({ collapsed: true })}
          style={[styles.pillButton, { backgroundColor: colors.sunken }]}
        >
          <AppText variant="caption" tone="secondary">
            {t('common.collapse')}
          </AppText>
        </Pressable>
      </View>

      {renderVisual ? (
        renderVisual({
          pet: team.pet,
          stage,
          footprints: team.footprints,
          action,
          resting,
          offline,
          onActionTriggered,
        })
      ) : (
        <View style={[styles.stageBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
          <View style={styles.badgeRow}>
            <View style={[styles.tag, { backgroundColor: colors.accentSoft }]}>
              <AppText variant="caption" tone="link">
                {team.pet === 'cat' ? t('v1.petCard.catNestStatus') : t('v1.petCard.dogNestStatus')}
              </AppText>
            </View>
          </View>
          <AppText variant="body">{statusText}</AppText>
          {!offline && team.todayCount >= 2 ? (
            <View style={[styles.highlightBar, { backgroundColor: colors.accentSofter }]}>
              <Icon name="star" size={16} color={colors.link} />
              <AppText variant="callout" tone="link" style={styles.flexText}>
                {t('v1.petCard.pawBumpBanner', { count: team.todayCount })}
              </AppText>
            </View>
          ) : null}
          {!offline && team.weekTogether ? (
            <View style={[styles.highlightBar, { backgroundColor: colors.card }]}>
              <Icon name="success" size={16} color={colors.success} />
              <AppText variant="caption" tone="success" style={styles.flexText}>
                {t('v1.petCard.weekTogetherBanner')}
              </AppText>
            </View>
          ) : null}
        </View>
      )}

      <AppText variant="caption" tone="muted" style={styles.note}>
        {daziCopy.petAutoCareNotice}
      </AppText>

      {team.phase !== 'ended' ? (
        <View style={[styles.prefs, { borderTopColor: colors.hairline }]}>
          <View style={styles.prefRow}>
            <View style={styles.prefText}>
              <AppText variant="body">{t('v1.petCard.restToday')}</AppText>
              <AppText variant="caption" tone="muted">
                {t('v1.petCard.restTodayHint')}
              </AppText>
            </View>
            <CandySwitch
              value={resting}
              onValueChange={(next) => {
                onUpdatePreferences({ resting: next });
                onActionTriggered?.('A07_restResume');
              }}
              accessibilityLabel={t('v1.petCard.restToday')}
            />
          </View>
          <View style={styles.prefRow}>
            <View style={styles.prefText}>
              <AppText variant="body">{t('v1.petCard.reminderToggle', { petName: info.name })}</AppText>
              <AppText variant="caption" tone="muted">
                {daziCopy.reminderNotice}
              </AppText>
              <AppText variant="caption" tone="link">
                {t('v1.petCard.reminderPreview', { preview: daziCopy.reminderLockScreenPreview })}
              </AppText>
            </View>
            <CandySwitch
              value={reminder}
              onValueChange={(next) => {
                onUpdatePreferences({ reminder: next });
                if (next) onActionTriggered?.('A06_reminderLetter');
              }}
              accessibilityLabel={t('v1.petCard.reminderA11y', { petName: info.name })}
            />
          </View>
        </View>
      ) : null}
    </StickerCard>
  );
}

const styles = StyleSheet.create({
  collapsedRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  collapsedText: { flex: 1, gap: 2 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  titleBlock: { flex: 1, gap: 2 },
  pillButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    borderRadius: radius.pill(36),
    justifyContent: 'center',
  },
  stageBox: {
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space.sm,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.small },
  highlightBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.small,
  },
  flexText: { flex: 1 },
  note: { marginTop: space.sm },
  prefs: {
    marginTop: space.md,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: space.md,
  },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  prefText: { flex: 1, gap: 2 },
});
