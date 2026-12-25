/**
 * 搭子小窝（小队详情页）：
 * - 严格按 API 实际返回的 Team 与 LocalTeam 状态渲染，不造假数据；
 * - 定时刷新仅在小窝前台可见且在线时运行（30 秒），离屏或切后台立即停止；
 * - 支持待确认阶段邀请码生成/系统分享/撤回、申请审核、绑定真实项目与逐人确认；
 * - 支持进行中/结算中/已结束的宠物状态、进度与击掌、跳回原个人打卡路径、隐私退出/撤回/解散/拉黑二次确认。
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Binding, Choice, Person, Team } from '@/domain/dazi/contract';
import { compatible, endDate, startDate } from '@/domain/dazi/rules';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { daziClient } from '@/services/dazi';
import { overlay } from '@/stores/overlayQueue';
import { useTodayStore } from '@/stores/todayStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { Chip } from '@/ui/components/Chip';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { Stepper } from '@/ui/components/Stepper';
import { StickerCard } from '@/ui/components/StickerCard';
import { RoundIconButton, TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import {
  daziCopy,
  describeRule,
  displayAlias,
  formatBeijingDateTime,
  formatDurationSeconds,
  formatMemberValue,
  petInfo,
  phaseLabels,
} from './copy';
import { PetStatusCard } from './PetStatusCard';
import { SharePreviewCard } from './SharePreviewCard';
import { findLocalTeam, findTeam, useDaziState } from './useDaziClient';

export const NEST_REFRESH_INTERVAL_MS = 30_000;

export interface DaziTeamScreenProps {
  teamId: string;
  initialProjectId?: string;
  initialWeeklyDays?: number;
}

function aliasOf(team: Team, memberId: string): string {
  const raw = team.members.find((m) => m.id === memberId)?.alias;
  return raw ? displayAlias(raw) : memberId;
}

export function DaziTeamScreen({ teamId, initialProjectId, initialWeeklyDays }: DaziTeamScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useDaziState();
  const team = findTeam(state, teamId);
  const local = findLocalTeam(state, teamId);
  const choices = useMemo<Choice[]>(() => daziClient.projects(), []);

  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>(
    local.binding?.projectId ?? initialProjectId,
  );
  const [weeklyDays, setWeeklyDays] = useState<number>(local.binding?.weeklyDays ?? initialWeeklyDays ?? 3);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [selectedSuccessorId, setSelectedSuccessorId] = useState<string | undefined>(team?.succession?.myVote);
  const [actionBusy, setActionBusy] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const [isForeground, setIsForeground] = useState(AppState.currentState === 'active');

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      if (state.connected && !state.offline) {
        void daziClient.refresh();
      }
      return () => {
        setIsFocused(false);
      };
    }, [state.connected, state.offline]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setIsForeground(next === 'active');
    });
    return () => sub.remove();
  }, []);

  // 仅在小窝页前台可见、已连接且非已结束状态时每 30 秒刷新
  useEffect(() => {
    if (!isFocused || !isForeground || !state.connected || state.offline || !team || team.phase === 'ended') {
      return;
    }
    const timer = setInterval(() => {
      void daziClient.refresh();
    }, NEST_REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isFocused, isForeground, state.connected, state.offline, team]);

  if (!team) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
        <TopBar title={t('v1.team.fallbackTitle')} onBack={() => router.back()} />
        <EmptyState
          message={state.connected ? t('v1.team.emptyLeft') : t('v1.team.emptyDisconnected')}
          mood="puzzled"
        />
      </View>
    );
  }

  const me = team.members.find((m) => m.id === team.me);
  const isOwner = Boolean(me?.owner);
  const pet = petInfo[team.pet];
  const applyingMembers = team.members.filter((m) => m.status === 'applying');
  const activeRoster = team.members.filter((m) => m.status === 'approved' || m.status === 'confirmed');
  const hasSuccession = Boolean(team.succession && team.phase !== 'ended' && activeRoster.length >= 2);
  const scoringStoppedBySolo =
    !state.offline && team.phase !== 'forming' && team.phase !== 'ended' && activeRoster.length < 2;
  const canClearProgress = team.phase === 'active' || team.phase === 'settling';
  const currentSuccessorId = selectedSuccessorId ?? team.succession?.myVote;
  const selectedChoice = choices.find((item) => item.id === selectedProjectId);
  const selectedChoiceValid = Boolean(
    selectedChoice && !selectedChoice.unavailable && compatible(team.rule, selectedChoice.kind),
  );
  const bindingChanged = Boolean(
    selectedChoice &&
    (local.binding?.projectId !== selectedChoice.id ||
      (team.rule.mode === 'private' && (local.binding?.weeklyDays ?? 3) !== weeklyDays)),
  );
  const boundProject = choices.find((item) => item.id === local.binding?.projectId);

  const previewStart = team.start ?? startDate(team.rule, clock.now());
  const previewEnd = team.end ?? endDate(team.rule, previewStart);

  const runCommand = async (task: () => Promise<unknown>, successToast?: string) => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await task();
      if (successToast) overlay.toast(successToast);
    } catch (error) {
      overlay.toast(error instanceof Error ? error.message : t('v1.team.actionFailed'));
    } finally {
      setActionBusy(false);
    }
  };

  const generateInvite = () =>
    void runCommand(async () => {
      const reply = await daziClient.send({ type: 'invite', teamId: team.id });
      if (reply.token) {
        setInviteToken(reply.token);
        overlay.toast(t('v1.team.inviteGeneratedToast'));
      }
    });

  const shareInviteCode = async () => {
    if (!inviteToken) return;
    try {
      await Share.share({
        message: t('v1.team.inviteShareMessage', { petName: pet.name, token: inviteToken }),
      });
    } catch {
      overlay.toast(t('v1.team.shareCancelled'));
    }
  };

  const revokeInvite = () =>
    void runCommand(async () => {
      await daziClient.send({ type: 'revokeInvite', teamId: team.id });
      setInviteToken(null);
    }, t('v1.team.inviteRevokedToast'));

  const confirmJoin = () => {
    if (!selectedChoice || !selectedChoiceValid) {
      overlay.toast(t('v1.team.selectCompatibleProject'));
      return;
    }
    const binding: Binding =
      team.rule.mode === 'private' ? { projectId: selectedChoice.id, weeklyDays } : { projectId: selectedChoice.id };
    void runCommand(() => daziClient.confirm(team.id, team.version, binding), t('v1.team.confirmedToast'));
  };

  const goCheckIn = () => {
    const projectId = local.binding?.projectId;
    if (!projectId) {
      overlay.toast(t('v1.team.unboundCheckInToast'));
      router.navigate('/');
      return;
    }
    useTodayStore.getState().focusOn(projectId);
    router.navigate('/');
  };

  const handleStopSharing = async () => {
    const ok = await overlay.confirm({
      title: t('v1.team.stopTitle'),
      message: t('v1.team.stopMessage'),
      confirmLabel: t('v1.team.stopConfirm'),
      cancelLabel: t('v1.team.stopCancel'),
    });
    if (!ok) return;
    await runCommand(() => daziClient.stop(team.id), t('v1.team.stoppedToast'));
  };

  const handleClearProgress = async () => {
    const extra = team.rule.mode === 'challenge' ? t('v1.team.clearChallengeExtra') : t('v1.team.clearWeeklyExtra');
    const ok = await overlay.confirm({
      title: t('v1.team.clearTitle'),
      message: t('v1.team.clearMessage', { extra }),
      confirmLabel: t('v1.team.clearConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    await runCommand(
      () => daziClient.send({ type: 'clear', teamId: team.id }),
      state.offline ? t('v1.team.clearOfflineToast') : t('v1.team.clearOnlineToast'),
    );
  };

  const handleVoteOwner = async () => {
    if (!team.succession || !currentSuccessorId) {
      overlay.toast(t('v1.team.selectSuccessorFirst'));
      return;
    }
    const candidate = activeRoster.find((m) => m.id === currentSuccessorId);
    if (!candidate) {
      overlay.toast(t('v1.team.successorNotInRoster'));
      return;
    }
    const candidateAlias = displayAlias(candidate.alias);
    const ok = await overlay.confirm({
      title: t('v1.team.voteOwnerTitle', { alias: candidateAlias }),
      message: t('v1.team.voteOwnerMessage'),
      confirmLabel: t('v1.team.voteOwnerConfirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    await runCommand(
      () =>
        daziClient.send({
          type: 'voteOwner',
          teamId: team.id,
          memberId: candidate.id,
          version: team.version,
        }),
      t('v1.team.voteOwnerToast', { alias: candidateAlias }),
    );
  };

  const handleLeaveTeam = async () => {
    const challengeNote =
      team.rule.mode === 'challenge' && (team.phase === 'active' || team.phase === 'settling')
        ? t('v1.team.leaveChallengeNote')
        : t('v1.team.leaveWeeklyNote');
    const ok = await overlay.confirm({
      title: t('v1.team.leaveTitle'),
      message: t('v1.team.leaveMessage', { note: challengeNote }),
      confirmLabel: t('v1.team.leaveConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    await runCommand(
      async () => {
        await daziClient.send({ type: 'leave', teamId: team.id });
        router.back();
      },
      state.offline ? t('v1.team.leaveOfflineToast') : t('v1.team.leaveOnlineToast'),
    );
  };

  const handleDisbandTeam = async () => {
    const ok = await overlay.confirm({
      title: t('v1.team.disbandTitle'),
      message: t('v1.team.disbandMessage'),
      confirmLabel: t('v1.team.disbandConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    await runCommand(async () => {
      await daziClient.send({ type: 'disband', teamId: team.id });
      router.back();
    }, t('v1.team.disbandToast'));
  };

  const handleRemoveMember = async (member: Person) => {
    const ok = await overlay.confirm({
      title: t('v1.team.removeTitle', { alias: displayAlias(member.alias) }),
      message: t('v1.team.removeMessage'),
      confirmLabel: t('v1.team.removeConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    await runCommand(
      () => daziClient.send({ type: 'remove', teamId: team.id, memberId: member.id }),
      t('v1.team.rosterUpdatedToast'),
    );
  };

  const handleBlockMember = async (member: Person) => {
    const ok = await overlay.confirm({
      title: t('v1.team.blockTitle', { alias: displayAlias(member.alias) }),
      message: t('v1.team.blockMessage'),
      confirmLabel: t('v1.team.blockConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    await runCommand(async () => {
      await daziClient.send({ type: 'block', teamId: team.id, memberId: member.id });
      router.back();
    }, t('v1.team.blockedToast'));
  };

  const challengeTeamTotal =
    team.rule.mode === 'challenge' && team.rule.unit !== 'days'
      ? team.members.reduce((sum, item) => sum + (item.value ?? 0), 0)
      : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar
        title={t('v1.team.topBarTitle', { petName: pet.name })}
        onBack={() => router.back()}
        right={
          <RoundIconButton icon="repeat" label={daziCopy.refreshAction} onPress={() => void daziClient.refresh()} />
        }
      />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.content}>
            {state.offline ? (
              <StickerCard>
                <View style={styles.section}>
                  <View style={styles.rowInline}>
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

            {state.pendingRevocations > 0 ? (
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

            {local.pending ? (
              <StickerCard>
                <AppText variant="caption" tone="warning">
                  {t('v1.team.pendingLocalSync')}
                </AppText>
              </StickerCard>
            ) : null}

            <StickerCard>
              <View style={styles.section}>
                <View style={styles.rowBetween}>
                  <AppText variant="title3" style={styles.flexText}>
                    {describeRule(team.rule)}
                  </AppText>
                  <View style={[styles.phasePill, { backgroundColor: colors.accentSoft }]}>
                    <AppText variant="caption" tone="link">
                      {phaseLabels[team.phase]}
                    </AppText>
                  </View>
                </View>
                <AppText variant="caption" tone="secondary">
                  {previewEnd
                    ? t('v1.team.dateRange', { start: previewStart, end: previewEnd, version: team.version })
                    : t('v1.team.startDateOnly', { start: previewStart, version: team.version })}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {daziCopy.beijingTimeNotice}
                </AppText>
              </View>
            </StickerCard>

            {scoringStoppedBySolo ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="title3" tone="warning">
                    {t('v1.team.soloStoppedTitle')}
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    {t('v1.team.soloStoppedBody')}
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            {hasSuccession && team.succession ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="title3">{t('v1.team.successionTitle')}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {t('v1.team.successionDeadline', { time: formatBeijingDateTime(team.succession.until) })}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {t('v1.team.successionRule')}
                  </AppText>
                  <AppText variant="callout" tone="link">
                    {t('v1.team.successionMyVote', {
                      choice: team.succession.myVote
                        ? aliasOf(team, team.succession.myVote)
                        : t('v1.team.successionNotSelected'),
                    })}
                  </AppText>
                  <View style={styles.chipWrap}>
                    {activeRoster.map((member) => {
                      const shown = displayAlias(member.alias);
                      return (
                        <Chip
                          key={`succ-${member.id}`}
                          label={member.id === team.me ? t('v1.team.aliasSelfSuffix', { alias: shown }) : shown}
                          selected={currentSuccessorId === member.id}
                          onPress={() => setSelectedSuccessorId(member.id)}
                        />
                      );
                    })}
                  </View>
                  <CandyButton
                    label={t('v1.team.confirmSuccessor')}
                    disabled={!currentSuccessorId || actionBusy || state.offline}
                    loading={actionBusy}
                    onPress={() => void handleVoteOwner()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {team.phase === 'forming' ? (
              <>
                {me?.status === 'applying' ? (
                  <StickerCard>
                    <View style={styles.section}>
                      <AppText variant="title3">{t('v1.team.waitingApprovalTitle')}</AppText>
                      <AppText variant="body" tone="secondary">
                        {t('v1.team.waitingApprovalBody', { alias: displayAlias(me.alias) })}
                      </AppText>
                      <CandyButton
                        label={t('v1.team.refreshApproval')}
                        variant="secondary"
                        size="sm"
                        loading={state.busy}
                        onPress={() => void daziClient.refresh()}
                      />
                      <CandyButton
                        label={t('v1.team.cancelApplication')}
                        variant="text"
                        disabled={actionBusy}
                        onPress={() => void handleLeaveTeam()}
                      />
                    </View>
                  </StickerCard>
                ) : (
                  <>
                    {isOwner && !hasSuccession ? (
                      <StickerCard>
                        <View style={styles.section}>
                          <AppText variant="title3">{t('v1.team.inviteSectionTitle')}</AppText>
                          <AppText variant="caption" tone="secondary">
                            {t('v1.team.inviteSectionHint', { capacity: team.capacity })}
                          </AppText>
                          {inviteToken ? (
                            <View
                              style={[
                                styles.tokenBox,
                                { backgroundColor: colors.sunken, borderColor: colors.hairline },
                              ]}
                            >
                              <AppText variant="caption" tone="muted">
                                {t('v1.team.currentInviteLabel')}
                              </AppText>
                              <AppText variant="callout" selectable>
                                {inviteToken}
                              </AppText>
                            </View>
                          ) : null}
                          <View style={styles.buttonRow}>
                            <CandyButton
                              label={inviteToken ? t('v1.team.regenerateInvite') : t('v1.team.generateInvite')}
                              size="sm"
                              disabled={actionBusy || state.offline || activeRoster.length >= team.capacity}
                              onPress={generateInvite}
                              style={styles.flexBtn}
                            />
                            {inviteToken ? (
                              <CandyButton
                                label={t('v1.team.systemShare')}
                                variant="secondary"
                                size="sm"
                                onPress={() => void shareInviteCode()}
                                style={styles.flexBtn}
                              />
                            ) : null}
                          </View>
                          <CandyButton
                            label={t('v1.team.revokeInvite')}
                            variant="text"
                            size="sm"
                            disabled={actionBusy || state.offline}
                            onPress={revokeInvite}
                          />
                        </View>
                      </StickerCard>
                    ) : null}

                    {isOwner && applyingMembers.length > 0 ? (
                      <StickerCard>
                        <View style={styles.section}>
                          <AppText variant="title3">
                            {t('v1.team.pendingApplicationsTitle', { count: applyingMembers.length })}
                          </AppText>
                          <AppText variant="caption" tone="muted">
                            {t('v1.team.pendingApplicationsHint')}
                          </AppText>
                          {applyingMembers.map((member) => {
                            const shown = displayAlias(member.alias);
                            return (
                              <View key={member.id} style={[styles.memberRow, { borderTopColor: colors.hairline }]}>
                                <AppText variant="body" style={styles.flexText}>
                                  {shown}
                                </AppText>
                                <CandyButton
                                  label={t('v1.team.approve')}
                                  size="sm"
                                  disabled={actionBusy || state.offline}
                                  onPress={() =>
                                    void runCommand(
                                      () => daziClient.send({ type: 'approve', teamId: team.id, memberId: member.id }),
                                      t('v1.team.approvedToast', { alias: shown }),
                                    )
                                  }
                                />
                                <CandyButton
                                  label={t('v1.team.reject')}
                                  variant="secondary"
                                  size="sm"
                                  disabled={actionBusy || state.offline}
                                  onPress={() => void handleRemoveMember(member)}
                                />
                              </View>
                            );
                          })}
                        </View>
                      </StickerCard>
                    ) : null}

                    <StickerCard>
                      <View style={styles.section}>
                        <AppText variant="title3">
                          {t('v1.team.rosterTitle', { current: activeRoster.length, capacity: team.capacity })}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          {t('v1.team.rosterHint')}
                        </AppText>
                        {activeRoster.map((member) => {
                          const shown = displayAlias(member.alias);
                          return (
                            <View key={member.id} style={[styles.memberRow, { borderTopColor: colors.hairline }]}>
                              <View style={styles.flexText}>
                                <AppText variant="body">
                                  {member.id === team.me ? t('v1.team.aliasSelfSuffix', { alias: shown }) : shown}
                                  {member.owner ? t('v1.team.ownerSuffix') : ''}
                                </AppText>
                                <AppText variant="caption" tone={member.status === 'confirmed' ? 'success' : 'muted'}>
                                  {member.status === 'confirmed'
                                    ? t('v1.team.statusConfirmed')
                                    : t('v1.team.statusPending')}
                                </AppText>
                              </View>
                              {isOwner && !member.owner ? (
                                <CandyButton
                                  label={t('v1.team.remove')}
                                  variant="text"
                                  size="sm"
                                  disabled={actionBusy || state.offline}
                                  onPress={() => void handleRemoveMember(member)}
                                />
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    </StickerCard>

                    {me ? (
                      <>
                        <StickerCard>
                          <View style={styles.section}>
                            <AppText variant="title3">{t('v1.team.bindSectionTitle')}</AppText>
                            <AppText variant="caption" tone="secondary">
                              {t('v1.team.bindSectionHint')}
                            </AppText>
                            {choices.length === 0 ? (
                              <AppText variant="caption" tone="warning">
                                {t('v1.team.noLocalProjects')}
                              </AppText>
                            ) : (
                              <View style={styles.chipWrap}>
                                {choices.map((item) => {
                                  const ok = !item.unavailable && compatible(team.rule, item.kind);
                                  const reason = item.unavailable ?? t('v1.team.unitMismatch');
                                  return (
                                    <Chip
                                      key={item.id}
                                      label={item.name}
                                      selected={selectedProjectId === item.id && ok}
                                      disabled={!ok}
                                      onPress={() => setSelectedProjectId(item.id)}
                                      onDisabledPress={() => overlay.toast(reason)}
                                    />
                                  );
                                })}
                              </View>
                            )}
                            {team.rule.mode === 'private' ? (
                              <View style={styles.rowBetween}>
                                <View style={styles.flexText}>
                                  <AppText variant="body">{t('v1.create.myWeeklyDays')}</AppText>
                                  <AppText variant="caption" tone="muted">
                                    {t('v1.team.myWeeklyDaysHint')}
                                  </AppText>
                                </View>
                                <Stepper
                                  value={weeklyDays}
                                  min={1}
                                  max={7}
                                  unit={t('common.daysUnit')}
                                  accessibilityLabel={t('v1.create.myWeeklyDaysA11y')}
                                  onChange={setWeeklyDays}
                                />
                              </View>
                            ) : null}
                          </View>
                        </StickerCard>

                        <SharePreviewCard
                          alias={me.alias}
                          rule={team.rule}
                          pet={team.pet}
                          weeklyDays={weeklyDays}
                          projectName={selectedChoiceValid ? selectedChoice?.name : undefined}
                        />

                        <CandyButton
                          label={
                            hasSuccession
                              ? t('v1.team.confirmDisabledSuccession')
                              : me.status === 'confirmed'
                                ? bindingChanged
                                  ? t('v1.team.confirmUpdateBinding')
                                  : t('v1.team.confirmWaitingOthers')
                                : t('v1.team.confirmAgreeJoin')
                          }
                          disabled={
                            hasSuccession ||
                            (me.status === 'confirmed' && !bindingChanged) ||
                            !selectedChoiceValid ||
                            actionBusy ||
                            state.offline
                          }
                          loading={actionBusy}
                          onPress={confirmJoin}
                        />
                      </>
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <>
                <PetStatusCard
                  team={team}
                  local={local}
                  offline={state.offline}
                  onUpdatePreferences={(changes) => void daziClient.preferences(team.id, changes)}
                />

                <StickerCard>
                  <View style={styles.section}>
                    <AppText variant="title3">{t('v1.team.progressSectionTitle')}</AppText>
                    <AppText variant="caption" tone="muted">
                      {daziCopy.noManualCheckinNotice}
                    </AppText>

                    {!state.offline && challengeTeamTotal !== null && team.rule.mode === 'challenge' ? (
                      <View
                        style={[
                          styles.challengeBanner,
                          { backgroundColor: colors.accentSofter, borderColor: colors.hairline },
                        ]}
                      >
                        <AppText variant="callout" tone="link">
                          {team.rule.unit === 'seconds'
                            ? t('v1.team.teamTotalSeconds', {
                                achieved: formatDurationSeconds(challengeTeamTotal),
                                target: formatDurationSeconds(team.rule.target),
                              })
                            : t('v1.team.teamTotalCount', {
                                achieved: challengeTeamTotal,
                                target: team.rule.target,
                              })}
                        </AppText>
                        {challengeTeamTotal >= team.rule.target ? (
                          <AppText variant="caption" tone="success">
                            {t('v1.team.goalReachedSettling')}
                          </AppText>
                        ) : null}
                      </View>
                    ) : null}

                    {!state.offline && team.received.length > 0 ? (
                      <View style={[styles.receivedBar, { backgroundColor: colors.sunken }]}>
                        <Icon name="star" size={16} color={colors.link} />
                        <AppText variant="caption" tone="secondary" style={styles.flexText}>
                          {t('v1.team.receivedHighFive', {
                            names: team.received.map((id) => aliasOf(team, id)).join(t('common.listSeparator')),
                          })}
                        </AppText>
                      </View>
                    ) : null}

                    {team.members
                      .filter((m) => !state.offline || m.id === team.me)
                      .map((member) => {
                        const isSelf = member.id === team.me;
                        const sentToday = team.sent.includes(member.id);
                        const shown = displayAlias(member.alias);
                        return (
                          <View key={member.id} style={[styles.memberRow, { borderTopColor: colors.hairline }]}>
                            <View style={styles.flexText}>
                              <AppText variant="body">
                                {isSelf ? t('v1.team.aliasSelfSuffix', { alias: shown }) : shown}
                              </AppText>
                              <AppText variant="callout" tone="link">
                                {local.stopped && isSelf
                                  ? t('v1.team.stoppedNewContribution')
                                  : formatMemberValue(team.rule, member.value)}
                              </AppText>
                              {isSelf && boundProject ? (
                                <AppText variant="caption" tone="muted">
                                  {t('v1.team.localBoundProject', {
                                    name: boundProject.name,
                                    weekly:
                                      team.rule.mode === 'private' && local.binding?.weeklyDays
                                        ? t('v1.team.localBoundWeekly', { days: local.binding.weeklyDays })
                                        : '',
                                  })}
                                </AppText>
                              ) : null}
                            </View>
                            {!isSelf &&
                            !scoringStoppedBySolo &&
                            team.phase !== 'ended' &&
                            !state.offline &&
                            member.value !== undefined ? (
                              <CandyButton
                                label={sentToday ? t('v1.team.highFiveSent') : t('v1.team.highFive')}
                                variant="secondary"
                                size="sm"
                                disabled={sentToday || actionBusy}
                                onPress={() =>
                                  void runCommand(
                                    () =>
                                      daziClient.send({
                                        type: 'highFive',
                                        teamId: team.id,
                                        memberId: member.id,
                                      }),
                                    t('v1.team.highFiveSentToast', { alias: shown }),
                                  )
                                }
                              />
                            ) : null}
                          </View>
                        );
                      })}

                    {state.offline ? (
                      <AppText variant="caption" tone="muted">
                        {t('v1.team.offlineHiddenOthers')}
                      </AppText>
                    ) : null}

                    {team.phase !== 'ended' ? (
                      <CandyButton
                        label={
                          boundProject
                            ? t('v1.team.goCheckInBound', { name: boundProject.name })
                            : t('v1.team.goCheckInToday')
                        }
                        onPress={goCheckIn}
                      />
                    ) : null}
                  </View>
                </StickerCard>
              </>
            )}

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{t('v1.team.privacySectionTitle')}</AppText>
                <AppText variant="caption" tone="muted">
                  {t('v1.team.privacySectionHint')}
                </AppText>

                {canClearProgress ? (
                  <>
                    <CandyButton
                      label={local.stopped ? t('v1.team.stoppedNewContribution') : t('v1.team.stopNewContribution')}
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(local.stopped) || actionBusy}
                      onPress={() => void handleStopSharing()}
                    />
                    <CandyButton
                      label={t('v1.team.clearProgressButton')}
                      variant="danger"
                      size="sm"
                      disabled={actionBusy}
                      onPress={() => void handleClearProgress()}
                    />
                  </>
                ) : null}

                {team.members
                  .filter((m) => m.id !== team.me && m.status !== 'applying')
                  .map((member) => (
                    <CandyButton
                      key={`block-${member.id}`}
                      label={t('v1.team.blockMember', { alias: displayAlias(member.alias) })}
                      variant="text"
                      size="sm"
                      disabled={actionBusy || state.offline}
                      onPress={() => void handleBlockMember(member)}
                    />
                  ))}

                <CandyButton
                  label={t('v1.team.leaveTeam')}
                  variant="danger"
                  size="sm"
                  disabled={actionBusy}
                  onPress={() => void handleLeaveTeam()}
                />

                {isOwner ? (
                  <CandyButton
                    label={t('v1.team.disbandTeam')}
                    variant="danger"
                    size="sm"
                    disabled={actionBusy}
                    onPress={() => void handleDisbandTeam()}
                  />
                ) : null}
              </View>
            </StickerCard>
          </KeyboardScrollView>
        </KeyboardForm>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.lg, paddingBottom: space.giant },
  section: { gap: space.md },
  rowInline: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  flexText: { flex: 1, gap: 2 },
  phasePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.small },
  tokenBox: {
    padding: space.md,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  buttonRow: { flexDirection: 'row', gap: space.sm },
  flexBtn: { flex: 1 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  challengeBanner: {
    padding: space.md,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  receivedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    padding: space.sm,
    borderRadius: radius.small,
  },
});
