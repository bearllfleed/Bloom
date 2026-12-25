/**
 * 搭子首页（我的 → 搭子）：
 * - 已连接且有真实队伍时优先展示队伍与快捷操作；
 * - 未连接或尚无队伍时以温暖的场景引入和三种模式卡片为主，点模式直达对应预选；
 * - 未配置服务仅以简短本机预览说明提示无上传，不含面向用户的研发术语。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Rule, Team } from '@/domain/dazi/contract';
import { stageOf } from '@/domain/dazi/rules';
import { useT } from '@/i18n';
import { daziClient } from '@/services/dazi';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { ListRow } from '@/ui/components/ListRow';
import { StickerCard } from '@/ui/components/StickerCard';
import { RoundIconButton, TopBar } from '@/ui/components/TopBar';
import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { BETA_MAX_TEAMS, daziCopy, describeRule, modeExamples, modeLabels, petInfo, phaseLabels } from './copy';
import { daziTrustCopy } from './gate';
import { IdentityConnectCard } from './IdentityConnectCard';
import { useDaziState } from './useDaziClient';

const modeCards: readonly { mode: Rule['mode']; icon: UiIconName }[] = [
  { mode: 'private', icon: 'lock' },
  { mode: 'common', icon: 'calendar' },
  { mode: 'challenge', icon: 'flame' },
];

function TeamSummaryCard({ team, resting, onPress }: { team: Team; resting: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const pet = petInfo[team.pet];
  const stage = stageOf(team.footprints);
  const confirmedCount = team.members.filter((m) => m.status === 'confirmed').length;
  const applyingCount = team.members.filter((m) => m.status === 'applying').length;

  return (
    <StickerCard
      onPress={onPress}
      accessibilityLabel={t('v1.home.teamCardA11y', { petName: pet.name, phase: phaseLabels[team.phase] })}
    >
      <View style={styles.teamCard}>
        <View style={styles.teamTopRow}>
          <View style={styles.teamTitleWrap}>
            <AppText variant="title3" numberOfLines={1}>
              {t('v1.home.teamCardTitle', {
                species: pet.species,
                petName: pet.name,
                mode: modeLabels[team.rule.mode],
              })}
            </AppText>
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              {describeRule(team.rule)}
            </AppText>
          </View>
          <View
            style={[
              styles.phaseBadge,
              {
                backgroundColor:
                  team.phase === 'active' ? colors.accentSoft : team.phase === 'forming' ? colors.sunken : colors.weak,
              },
            ]}
          >
            <AppText variant="caption" tone={team.phase === 'active' ? 'link' : 'secondary'}>
              {phaseLabels[team.phase]}
            </AppText>
          </View>
        </View>
        <View style={styles.teamMetaRow}>
          <AppText variant="caption" tone="muted">
            {t('v1.home.stageFootprints', { stage, footprints: team.footprints })}
          </AppText>
          <AppText variant="caption" tone="muted">
            {team.phase === 'forming'
              ? `${t('v1.home.formingMeta', { confirmed: confirmedCount, total: team.members.length })}${applyingCount > 0 ? t('v1.home.formingApplying', { count: applyingCount }) : ''}`
              : `${t('v1.home.activeMeta', { members: team.members.length, capacity: team.capacity })}${resting ? t('v1.home.restingSuffix') : ''}`}
          </AppText>
        </View>
      </View>
    </StickerCard>
  );
}

function ModeIntroSection({ onSelectMode }: { onSelectMode: (mode: Rule['mode']) => void }) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  return (
    <>
      <StickerCard>
        <View style={styles.hero}>
          <View style={styles.heroHeader}>
            <View style={[styles.heroIcon, { backgroundColor: colors.accentSoft }]}>
              <Icon name="star" size={22} color={colors.link} />
            </View>
            <View style={[styles.betaPill, { backgroundColor: colors.accentSofter }]}>
              <AppText variant="caption" tone="link">
                {daziCopy.betaBadge}
              </AppText>
            </View>
          </View>
          <AppText variant="title1">{daziCopy.heroTitle}</AppText>
          <AppText variant="body" tone="secondary">
            {daziCopy.heroSubtitle}
          </AppText>
          <AppText variant="caption" tone="muted">
            {daziTrustCopy.localWithDazi}
          </AppText>
        </View>
      </StickerCard>

      <AppText variant="caption" tone="muted" style={styles.sectionLabel}>
        {t('v1.home.pickModeHeading')}
      </AppText>

      <View style={styles.modeList}>
        {modeCards.map(({ mode, icon }) => (
          <StickerCard
            key={mode}
            onPress={() => onSelectMode(mode)}
            accessibilityLabel={t('v1.home.modeCardA11y', { label: modeLabels[mode], example: modeExamples[mode] })}
          >
            <View style={styles.modeRow}>
              <View style={[styles.modeIconBox, { backgroundColor: colors.accentSofter }]}>
                <Icon name={icon} size={20} color={colors.link} />
              </View>
              <View style={styles.modeText}>
                <AppText variant="title3">{modeLabels[mode]}</AppText>
                <AppText variant="caption" tone="secondary">
                  {modeExamples[mode]}
                </AppText>
              </View>
              <Icon name="chevron-right" size={18} color={colors.textMuted} />
            </View>
          </StickerCard>
        ))}
      </View>
    </>
  );
}

export function DaziHomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useDaziState();
  const [memorialOpen, setMemorialOpen] = useState(false);

  const activeTeams = state.teams.filter((t) => t.phase !== 'ended');
  const endedTeams = state.teams.filter((t) => t.phase === 'ended');
  const ownedActiveCount = activeTeams.filter((t) => t.members.some((m) => m.id === t.me && m.owner)).length;
  const reachedCreateLimit = ownedActiveCount >= BETA_MAX_TEAMS;
  const hasRealTeams = state.connected && (activeTeams.length > 0 || endedTeams.length > 0);

  const openMode = (mode: Rule['mode']) => {
    router.push({ pathname: '/dazi/create', params: { mode } });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar
        title={daziCopy.title}
        onBack={() => router.back()}
        right={
          state.connected ? (
            <RoundIconButton icon="repeat" label={daziCopy.refreshAction} onPress={() => void daziClient.refresh()} />
          ) : null
        }
      />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.content}>
            {state.connected && state.offline ? (
              <StickerCard>
                <View style={styles.section}>
                  <View style={styles.alertRow}>
                    <Icon name="alert" size={18} color={colors.warning} />
                    <AppText variant="title3" tone="warning">
                      {daziCopy.offlineTitle}
                    </AppText>
                  </View>
                  <AppText variant="caption" tone="secondary">
                    {daziCopy.offlineBody}
                  </AppText>
                  <CandyButton
                    label={daziCopy.retryAction}
                    variant="secondary"
                    size="sm"
                    loading={state.busy}
                    onPress={() => void daziClient.refresh()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {state.connected && state.pendingRevocations > 0 ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="callout" tone="warning">
                    {daziCopy.pendingRevocationsWarning(state.pendingRevocations)}
                  </AppText>
                  <CandyButton
                    label={t('v1.home.retryRevocations')}
                    variant="secondary"
                    size="sm"
                    loading={state.busy}
                    onPress={() => void daziClient.refresh()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {state.connected && state.error ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="caption" tone="danger">
                    {state.error}
                  </AppText>
                  <CandyButton
                    label={daziCopy.retryAction}
                    variant="secondary"
                    size="sm"
                    onPress={() => void daziClient.refresh()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {hasRealTeams ? (
              <>
                <AppText variant="caption" tone="muted" style={styles.sectionLabel}>
                  {daziCopy.activeSection}
                </AppText>

                {activeTeams.length === 0 ? (
                  <StickerCard>
                    <View style={styles.emptyBox}>
                      <AppText variant="title3" align="center">
                        {daziCopy.emptyTeamsTitle}
                      </AppText>
                      <AppText variant="caption" tone="secondary" align="center">
                        {daziCopy.emptyTeamsHint}
                      </AppText>
                    </View>
                  </StickerCard>
                ) : (
                  activeTeams.map((team) => (
                    <TeamSummaryCard
                      key={team.id}
                      team={team}
                      resting={Boolean(state.local[team.id]?.resting)}
                      onPress={() => router.push(`/dazi/${team.id}`)}
                    />
                  ))
                )}

                <View style={styles.actions}>
                  <CandyButton
                    label={daziCopy.createAction}
                    disabled={reachedCreateLimit}
                    onPress={() => router.push('/dazi/create')}
                  />
                  {reachedCreateLimit ? (
                    <AppText variant="caption" tone="muted" align="center">
                      {t('v1.home.betaCreateLimitReached')}
                    </AppText>
                  ) : null}
                  <CandyButton
                    label={daziCopy.joinAction}
                    variant="secondary"
                    onPress={() => router.push('/dazi/join')}
                  />
                </View>

                {endedTeams.length > 0 ? (
                  <View style={styles.memorialWrap}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={daziCopy.memorialSection}
                      onPress={() => setMemorialOpen((open) => !open)}
                      style={styles.memorialHeader}
                    >
                      <AppText variant="caption" tone="muted">
                        {t('v1.home.memorialHeader', { section: daziCopy.memorialSection, count: endedTeams.length })}
                      </AppText>
                      <Icon name={memorialOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
                    </Pressable>
                    {memorialOpen
                      ? endedTeams.map((team) => (
                          <TeamSummaryCard
                            key={team.id}
                            team={team}
                            resting={false}
                            onPress={() => router.push(`/dazi/${team.id}`)}
                          />
                        ))
                      : null}
                  </View>
                ) : null}

                <AppText variant="caption" tone="muted" align="center">
                  {daziCopy.betaLimitHint}
                </AppText>

                <StickerCard padding={0}>
                  <ListRow
                    icon="lock"
                    label={daziCopy.privacyEntry}
                    value={
                      state.pendingRevocations > 0
                        ? t('v1.home.pendingRevocationsBadge', { count: state.pendingRevocations })
                        : undefined
                    }
                    valueTone="warning"
                    onPress={() => router.push('/dazi/privacy')}
                  />
                </StickerCard>
              </>
            ) : (
              <>
                <ModeIntroSection onSelectMode={openMode} />

                {state.connected ? (
                  <>
                    <CandyButton
                      label={daziCopy.joinAction}
                      variant="secondary"
                      onPress={() => router.push('/dazi/join')}
                    />
                    <StickerCard padding={0}>
                      <ListRow
                        icon="lock"
                        label={daziCopy.privacyEntry}
                        value={
                          state.pendingRevocations > 0
                            ? t('v1.home.pendingRevocationsBadge', { count: state.pendingRevocations })
                            : undefined
                        }
                        valueTone="warning"
                        onPress={() => router.push('/dazi/privacy')}
                      />
                    </StickerCard>
                  </>
                ) : state.configured ? (
                  <IdentityConnectCard busy={state.busy} error={state.error} />
                ) : (
                  <StickerCard>
                    <View style={styles.section}>
                      <AppText variant="callout">{daziCopy.unconfiguredTitle}</AppText>
                      <AppText variant="caption" tone="secondary">
                        {daziCopy.unconfiguredBody}
                      </AppText>
                    </View>
                  </StickerCard>
                )}

                <AppText variant="caption" tone="muted" align="center">
                  {daziCopy.betaLimitHint}
                </AppText>
              </>
            )}
          </KeyboardScrollView>
        </KeyboardForm>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.lg, paddingBottom: space.giant },
  hero: { gap: space.sm },
  heroHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  betaPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.small },
  modeList: { gap: space.sm },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  modeIconBox: {
    width: 38,
    height: 38,
    borderRadius: radius.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeText: { flex: 1, gap: 2 },
  section: { gap: space.sm },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  actions: { gap: space.sm },
  sectionLabel: { marginLeft: 4, marginBottom: -8 },
  emptyBox: { paddingVertical: space.md, gap: space.xs, alignItems: 'center' },
  teamCard: { gap: space.sm },
  teamTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  teamTitleWrap: { flex: 1, gap: 4 },
  phaseBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.small },
  teamMetaRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.xs },
  memorialWrap: { gap: space.sm },
  memorialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
});
