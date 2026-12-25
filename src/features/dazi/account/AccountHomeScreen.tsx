/** 搭子账号页。登录后小窝和分享项目会自动切换到当前手机同步。 */
import { type Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { RecoveryNest } from '@/domain/dazi/recoveryContract';
import { companionDaysOf, stageSummaryOf } from '@/features/dazi/nest/copy';
import { MemberAvatar, PetAvatarBadge, ReactionGlyph } from '@/features/dazi/nest/PetScene';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { AccountAuthCard } from './AccountAuthCard';
import { accountCopy } from './copy';
import { accountClient, useAccountState } from './useAccountClient';

export interface AccountHomeScreenProps {
  from?: string;
}

function NestCard({ nest, onPress }: { nest: RecoveryNest; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const days = companionDaysOf(nest.createdAt, clock.now());
  const stage = stageSummaryOf(nest.footprints);
  const meMember = nest.members.find((m) => m.id === nest.me);
  const myRoleLabel = meMember?.owner ? t('common.owner') : t('common.member');

  return (
    <StickerCard
      onPress={onPress}
      accessibilityLabel={t('account.home.nestCardA11y', {
        name: nest.name,
        members: nest.members.length,
        footprints: nest.footprints,
        count: nest.members.length,
      })}
      accessibilityHint={t('account.home.nestCardHint')}
    >
      <View style={styles.nestCard}>
        <View style={styles.nestTopRow}>
          <PetAvatarBadge pet={nest.pet} size={36} />
          <View style={styles.nestTitleCol}>
            <View style={styles.nestNameRow}>
              <AppText variant="title3" numberOfLines={1} style={styles.nestName}>
                {nest.name}
              </AppText>
            </View>
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              {t('account.home.nestPetSummary', { petName: nest.petName, days, stage: stage.name })}
            </AppText>
          </View>
          <Icon name="chevron-right" size={18} color={colors.textMuted} />
        </View>

        <View style={[styles.nestMetaRow, { borderTopColor: colors.hairline }]}>
          <View style={styles.avatarRow}>
            {nest.members.slice(0, 4).map((m, idx) => (
              <View key={m.id} style={idx > 0 ? styles.avatarOverlap : undefined}>
                <MemberAvatar memberId={m.id} alias={m.alias} size={24} />
              </View>
            ))}
            <AppText variant="caption" tone="secondary" style={styles.memberCountText}>
              {t('account.home.nestMembersRole', {
                count: nest.members.length,
                role: myRoleLabel,
              })}
            </AppText>
          </View>

          <View style={styles.nestCounters}>
            <View style={styles.counterItem}>
              <ReactionGlyph reaction="paw" size={15} />
              <AppText variant="caption" tone="secondary">
                {t('common.footprintsCount', { count: nest.footprints })}
              </AppText>
            </View>
            <AppText variant="caption" tone="muted">
              {t('account.home.nestCounts', { rows: nest.rows.length, messages: nest.messages.length })}
            </AppText>
          </View>
        </View>
      </View>
    </StickerCard>
  );
}

export function AccountHomeScreen({ from }: AccountHomeScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { width: windowWidth } = useWindowDimensions();
  const state = useAccountState();
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    void accountClient.restore();
  }, []);

  const handleRetry = useCallback(async () => {
    setActionError(null);
    if (!state.identity) {
      await accountClient.restore();
      return;
    }
    setRefreshing(true);
    try {
      await accountClient.refreshOverview();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('account.home.refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  }, [state.identity, t]);

  const handleLogout = useCallback(async () => {
    if (loggingOut || state.busy) return;
    const confirmed = await overlay.confirm({
      title: accountCopy.logoutConfirmTitle,
      message: accountCopy.logoutConfirmMessage,
      confirmLabel: t('account.home.logoutConfirmLabel'),
      cancelLabel: t('common.cancel'),
    });
    if (!confirmed) return;
    setActionError(null);
    setLoggingOut(true);
    try {
      await accountClient.logout();
      overlay.toast(t('account.home.loggedOutToast'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('account.home.logoutFailed'));
    } finally {
      setLoggingOut(false);
    }
  }, [loggingOut, state.busy, t]);

  const shownError = actionError ?? state.error;
  const compactButtons = windowWidth < 360;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={accountCopy.title} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              state.configured && state.identity ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void handleRetry()}
                  tintColor={colors.accent}
                />
              ) : undefined
            }
          >
            {state.restoring && !state.identity ? (
              <StickerCard>
                <View style={styles.centerBox} accessibilityLiveRegion="polite">
                  <ActivityIndicator size="large" color={colors.accent} />
                  <AppText variant="title3" align="center">
                    {accountCopy.restoringLabel}
                  </AppText>
                  <AppText variant="caption" tone="secondary" align="center">
                    {t('account.home.restoringSub')}
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            {!state.restoring && !state.configured ? (
              <StickerCard>
                <View style={styles.stack}>
                  <View style={styles.centerMini}>
                    <SpotIllustration spot="letter" size={96} />
                  </View>
                  <AppText variant="title3" align="center">
                    {accountCopy.unconfiguredTitle}
                  </AppText>
                  <AppText variant="callout" tone="secondary" align="center">
                    {accountCopy.unconfiguredBody}
                  </AppText>
                  <AppText variant="caption" tone="muted" align="center">
                    {accountCopy.separationNote}
                  </AppText>
                  {from === 'welcome' ? (
                    <View style={styles.actionStack}>
                      <CandyButton
                        label={t('account.home.importBackup')}
                        variant="secondary"
                        onPress={() => router.push('/settings/backup')}
                      />
                      <CandyButton
                        label={t('account.home.continueOffline')}
                        variant="text"
                        onPress={() => router.back()}
                      />
                    </View>
                  ) : null}
                </View>
              </StickerCard>
            ) : null}

            {shownError && state.configured && (state.identity || state.restoring) ? (
              <StickerCard>
                <View style={styles.errorRow} accessibilityLiveRegion="polite" accessibilityRole="alert">
                  <Icon name="alert" size={18} color={colors.danger} />
                  <View style={styles.errorTextCol}>
                    <AppText variant="callout" tone="danger">
                      {shownError}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {accountCopy.offlineRetryHint}
                    </AppText>
                  </View>
                  <CandyButton
                    label={t('common.retry')}
                    size="sm"
                    variant="secondary"
                    disabled={refreshing || state.busy || state.restoring}
                    onPress={() => void handleRetry()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {state.configured && !state.restoring && !state.identity ? (
              <>
                <AccountAuthCard
                  busy={state.busy}
                  serviceError={shownError}
                  onAuthenticated={() => setActionError(null)}
                />

                {from === 'welcome' ? (
                  <View style={compactButtons ? styles.actionStack : styles.actionRow}>
                    <CandyButton
                      label={t('account.home.importBackup')}
                      variant="secondary"
                      size="md"
                      style={compactButtons ? undefined : styles.flexButton}
                      onPress={() => router.push('/settings/backup')}
                    />
                    <CandyButton
                      label={t('account.home.continueOffline')}
                      variant="text"
                      size="md"
                      onPress={() => router.back()}
                    />
                  </View>
                ) : null}
              </>
            ) : null}

            {state.configured && state.identity ? (
              <>
                <StickerCard>
                  <View style={styles.stack}>
                    <View style={styles.identityHeader}>
                      <View style={styles.identityCol}>
                        <AppText variant="caption" tone="muted">
                          {t('account.home.currentEmail')}
                        </AppText>
                        <AppText variant="title3" numberOfLines={1}>
                          {state.identity.maskedEmail}
                        </AppText>
                      </View>
                      <View style={[styles.pill, { backgroundColor: colors.accentSofter }]}>
                        <AppText variant="caption" tone="link">
                          {t('account.home.loggedIn')}
                        </AppText>
                      </View>
                    </View>

                    <AppText variant="caption" tone="secondary">
                      {t('account.home.autoSyncNote')}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {accountCopy.separationNote}
                    </AppText>

                    {state.overview?.epoch !== undefined ? (
                      <CandyButton label={t('account.home.enterNest')} onPress={() => router.navigate('/dazi')} />
                    ) : null}
                    <View style={compactButtons ? styles.actionStack : styles.actionRow}>
                      <CandyButton
                        label={t('account.home.devicesButton', { count: state.overview?.devices.length ?? 0 })}
                        variant="secondary"
                        size="md"
                        style={compactButtons ? undefined : styles.flexButton}
                        onPress={() => router.push('/dazi/devices')}
                      />
                      <CandyButton
                        label={t('account.home.switchOrLogout')}
                        variant="text"
                        size="md"
                        loading={loggingOut}
                        disabled={loggingOut || state.busy}
                        onPress={() => void handleLogout()}
                      />
                    </View>
                  </View>
                </StickerCard>

                {!state.overview ? (
                  <StickerCard>
                    <View style={styles.centerBox}>
                      <SpotIllustration spot="letter" size={88} />
                      <AppText variant="title3" align="center">
                        {accountCopy.overviewMissingTitle}
                      </AppText>
                      <AppText variant="callout" tone="secondary" align="center">
                        {accountCopy.overviewMissingBody}
                      </AppText>
                      <CandyButton
                        label={t('account.home.reloadNests')}
                        size="md"
                        loading={refreshing || state.busy}
                        onPress={() => void handleRetry()}
                      />
                    </View>
                  </StickerCard>
                ) : state.overview.nests.length === 0 ? (
                  <StickerCard>
                    <View style={styles.centerBox}>
                      <SpotIllustration spot="letter" size={96} />
                      <AppText variant="title3" align="center">
                        {accountCopy.emptyNestsTitle}
                      </AppText>
                      <AppText variant="callout" tone="secondary" align="center">
                        {accountCopy.emptyNestsBody}
                      </AppText>
                      <CandyButton
                        label={t('account.home.refreshNests')}
                        variant="secondary"
                        size="md"
                        loading={refreshing || state.busy}
                        onPress={() => void handleRetry()}
                      />
                    </View>
                  </StickerCard>
                ) : (
                  <View style={styles.nestsSection}>
                    <View style={styles.sectionHeader}>
                      <AppText variant="title3" accessibilityRole="header">
                        {t('account.home.myNestsTitle', { count: state.overview.nests.length })}
                      </AppText>
                      <CandyButton
                        label={t('common.refresh')}
                        variant="text"
                        size="sm"
                        disabled={refreshing || state.busy}
                        onPress={() => void handleRetry()}
                      />
                    </View>
                    {state.overview.nests.map((nest) => (
                      <NestCard
                        key={nest.id}
                        nest={nest}
                        onPress={() =>
                          router.push({
                            pathname: '/dazi/[id]',
                            params: { id: nest.id },
                          } as unknown as Href)
                        }
                      />
                    ))}
                  </View>
                )}

                {from === 'welcome' ? (
                  <View style={styles.actionStack}>
                    <CandyButton
                      label={t('account.home.importBackup')}
                      variant="secondary"
                      onPress={() => router.push('/settings/backup')}
                    />
                    <CandyButton label={t('account.home.backHome')} variant="text" onPress={() => router.back()} />
                  </View>
                ) : null}
              </>
            ) : null}
          </KeyboardScrollView>
        </KeyboardForm>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    padding: inset.page,
    gap: space.md,
    paddingBottom: space.giant,
  },
  stack: { gap: space.sm },
  centerBox: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  centerMini: { alignItems: 'center', paddingVertical: space.xs },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill(24) },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  errorTextCol: { flex: 1, minWidth: 160, gap: 2 },
  identityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  identityCol: { flex: 1, gap: 2 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginTop: space.xs },
  actionStack: { gap: space.sm, marginTop: space.xs },
  flexButton: { flex: 1 },
  nestsSection: { gap: space.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  nestCard: { gap: space.md },
  nestTopRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  nestTitleCol: { flex: 1, gap: 4 },
  nestNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  nestName: { flexShrink: 1 },
  nestMetaRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    gap: space.sm,
  },
  avatarRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  avatarOverlap: { marginLeft: -6 },
  memberCountText: { marginLeft: space.sm },
  nestCounters: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  counterItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
