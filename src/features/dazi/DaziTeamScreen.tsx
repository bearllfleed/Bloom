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
  return team.members.find((m) => m.id === memberId)?.alias ?? memberId;
}

export function DaziTeamScreen({ teamId, initialProjectId, initialWeeklyDays }: DaziTeamScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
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
        <TopBar title="搭子小窝" onBack={() => router.back()} />
        <EmptyState
          message={state.connected ? '这个小队已离开或不存在' : '请先在搭子首页连接内测身份'}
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
      overlay.toast(error instanceof Error ? error.message : '操作未成功，请稍后重试');
    } finally {
      setActionBusy(false);
    }
  };

  const generateInvite = () =>
    void runCommand(async () => {
      const reply = await daziClient.send({ type: 'invite', teamId: team.id });
      if (reply.token) {
        setInviteToken(reply.token);
        overlay.toast('已生成新的邀请码，上一份已失效');
      }
    });

  const shareInviteCode = async () => {
    if (!inviteToken) return;
    try {
      await Share.share({
        message: `我在 Bloom 搭子（封闭验证）建了个小队，想和你一起养「${pet.name}」。\n打开 Bloom → 我的 → 搭子 → 输入邀请码加入：\n${inviteToken}`,
      });
    } catch {
      overlay.toast('已取消分享');
    }
  };

  const revokeInvite = () =>
    void runCommand(async () => {
      await daziClient.send({ type: 'revokeInvite', teamId: team.id });
      setInviteToken(null);
    }, '已撤回当前邀请码');

  const confirmJoin = () => {
    if (!selectedChoice || !selectedChoiceValid) {
      overlay.toast('请先选择一个符合当前规则的本机项目');
      return;
    }
    const binding: Binding =
      team.rule.mode === 'private' ? { projectId: selectedChoice.id, weeklyDays } : { projectId: selectedChoice.id };
    void runCommand(() => daziClient.confirm(team.id, team.version, binding), '已确认加入条件');
  };

  const goCheckIn = () => {
    const projectId = local.binding?.projectId;
    if (!projectId) {
      overlay.toast('当前未绑定个人项目，请先前往今日页打卡');
      router.navigate('/');
      return;
    }
    useTodayStore.getState().focusOn(projectId);
    router.navigate('/');
  };

  const handleStopSharing = async () => {
    const ok = await overlay.confirm({
      title: '停止新贡献分享？',
      message: '停止后本机不再向小队发送新记录，已确认的既有成绩保留，你的个人项目和打卡记录不受影响。',
      confirmLabel: '停止分享',
      cancelLabel: '再想想',
    });
    if (!ok) return;
    await runCommand(() => daziClient.stop(team.id), '已停止新贡献分享');
  };

  const handleClearProgress = async () => {
    const extra =
      team.rule.mode === 'challenge'
        ? '限时挑战中清除进度视为退赛，本次挑战会提前收尾。'
        : '本轮内清除后不能自动恢复。';
    const ok = await overlay.confirm({
      title: '清除已分享进度并停止上报？',
      message: `将清除你在本轮已分享的成绩并停止上报。${extra}你的个人本地记录不会被删除。`,
      confirmLabel: '确认清除',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    await runCommand(
      () => daziClient.send({ type: 'clear', teamId: team.id }),
      state.offline ? '已在本机停止，待联网后向服务器确认清除' : '已清除本轮分享进度',
    );
  };

  const handleVoteOwner = async () => {
    if (!team.succession || !currentSuccessorId) {
      overlay.toast('请先选择一位在队正式成员作为新队主');
      return;
    }
    const candidate = activeRoster.find((m) => m.id === currentSuccessorId);
    if (!candidate) {
      overlay.toast('所选成员不在当前正式名单中');
      return;
    }
    const ok = await overlay.confirm({
      title: `同意由「${candidate.alias}」接任队主？`,
      message: '需全队正式成员一致选择同一人后才会生效；期间暂不可发邀请或开始约定，7 天内无接任将自动归档。',
      confirmLabel: '确认选择',
      cancelLabel: '取消',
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
      `已提交接任选择：${candidate.alias}`,
    );
  };

  const handleLeaveTeam = async () => {
    const challengeNote =
      team.rule.mode === 'challenge' && (team.phase === 'active' || team.phase === 'settling')
        ? '限时挑战中退出会使本次挑战提前收尾，不宣布全员成功。'
        : '退出后若少于 2 人将停止计分。';
    const ok = await overlay.confirm({
      title: '退出这个搭子小队？',
      message: `退出后将撤销你的共享授权并清除本机队内缓存。${challengeNote}你的个人项目与打卡记录完全保留，不受影响。`,
      confirmLabel: '确认退出',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    await runCommand(
      async () => {
        await daziClient.send({ type: 'leave', teamId: team.id });
        router.back();
      },
      state.offline ? '已记为待联网退出' : '已退出小队',
    );
  };

  const handleDisbandTeam = async () => {
    const ok = await overlay.confirm({
      title: '解散这个小队？',
      message: '解散后将终止全员访问并撤回待发邀请，不会删除任何人的个人项目或打卡记录。',
      confirmLabel: '确认解散',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    await runCommand(async () => {
      await daziClient.send({ type: 'disband', teamId: team.id });
      router.back();
    }, '已解散小队');
  };

  const handleRemoveMember = async (member: Person) => {
    const ok = await overlay.confirm({
      title: `移除「${member.alias}」？`,
      message: '移除后名单版本将更新，剩余成员需要重新确认后才会开始约定。',
      confirmLabel: '确认移除',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    await runCommand(() => daziClient.send({ type: 'remove', teamId: team.id, memberId: member.id }), '已更新名单');
  };

  const handleBlockMember = async (member: Person) => {
    const ok = await overlay.confirm({
      title: `拉黑「${member.alias}」？`,
      message: '拉黑后双方不能再互相邀请或互动，并将一并离开共同小队。你的个人记录不受影响。',
      confirmLabel: '确认拉黑',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    await runCommand(async () => {
      await daziClient.send({ type: 'block', teamId: team.id, memberId: member.id });
      router.back();
    }, '已拉黑并离开共同小队');
  };

  const challengeTeamTotal =
    team.rule.mode === 'challenge' && team.rule.unit !== 'days'
      ? team.members.reduce((sum, item) => sum + (item.value ?? 0), 0)
      : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar
        title={`${pet.name}小窝`}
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
                    label="立即重试撤回"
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
                  有本机新记录待同步，连网后自动更新小队进度与脚印。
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
                  {previewEnd ? `约定日期：${previewStart} 至 ${previewEnd}` : `开始日期：${previewStart}`}
                  {` · 名单版本 v${team.version}`}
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
                    当前少于 2 人，已停止计分
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    小队计分与提醒已暂停，宠物保留当前外观。你的个人打卡记录与已保存纪念不受影响。
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            {hasSuccession && team.succession ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="title3">原队主已离开，请选择接任队主</AppText>
                  <AppText variant="caption" tone="secondary">
                    截止时间：{formatBeijingDateTime(team.succession.until)}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    所有在队正式成员全票同意同一人（含本人）后生效。期间暂停发送邀请与开始约定，可随时退出；7
                    天内未达成一致将自动归档。
                  </AppText>
                  <AppText variant="callout" tone="link">
                    本人当前选择：
                    {team.succession.myVote ? aliasOf(team, team.succession.myVote) : '尚未选择'}
                  </AppText>
                  <View style={styles.chipWrap}>
                    {activeRoster.map((member) => (
                      <Chip
                        key={`succ-${member.id}`}
                        label={member.id === team.me ? `${member.alias}（我）` : member.alias}
                        selected={currentSuccessorId === member.id}
                        onPress={() => setSelectedSuccessorId(member.id)}
                      />
                    ))}
                  </View>
                  <CandyButton
                    label="确认选择接任人"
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
                      <AppText variant="title3">等待发起人核对熟人</AppText>
                      <AppText variant="body" tone="secondary">
                        你已用代称「{me.alias}」发出申请。发起人批准后，你需要在此查看最终名单并主动点「同意并加入」。
                      </AppText>
                      <CandyButton
                        label="刷新审核状态"
                        variant="secondary"
                        size="sm"
                        loading={state.busy}
                        onPress={() => void daziClient.refresh()}
                      />
                      <CandyButton
                        label="取消申请"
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
                          <AppText variant="title3">邀请熟人加入（仅用户主动分享）</AppText>
                          <AppText variant="caption" tone="secondary">
                            内测免费最多 {team.capacity} 人，每次生成新邀请码都会使上一份失效，24 小时过期。
                          </AppText>
                          {inviteToken ? (
                            <View
                              style={[
                                styles.tokenBox,
                                { backgroundColor: colors.sunken, borderColor: colors.hairline },
                              ]}
                            >
                              <AppText variant="caption" tone="muted">
                                当前邀请码（发给朋友手动粘贴加入）：
                              </AppText>
                              <AppText variant="callout" selectable>
                                {inviteToken}
                              </AppText>
                            </View>
                          ) : null}
                          <View style={styles.buttonRow}>
                            <CandyButton
                              label={inviteToken ? '重发新码' : '生成邀请码'}
                              size="sm"
                              disabled={actionBusy || state.offline || activeRoster.length >= team.capacity}
                              onPress={generateInvite}
                              style={styles.flexBtn}
                            />
                            {inviteToken ? (
                              <CandyButton
                                label="系统分享"
                                variant="secondary"
                                size="sm"
                                onPress={() => void shareInviteCode()}
                                style={styles.flexBtn}
                              />
                            ) : null}
                          </View>
                          <CandyButton
                            label="撤回已发邀请码"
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
                          <AppText variant="title3">待核对的申请（{applyingMembers.length}）</AppText>
                          <AppText variant="caption" tone="muted">
                            请先在线下核对代称确认是认识的朋友。批准或移除会更新名单版本，已确认成员需重新确认。
                          </AppText>
                          {applyingMembers.map((member) => (
                            <View key={member.id} style={[styles.memberRow, { borderTopColor: colors.hairline }]}>
                              <AppText variant="body" style={styles.flexText}>
                                {member.alias}
                              </AppText>
                              <CandyButton
                                label="批准"
                                size="sm"
                                disabled={actionBusy || state.offline}
                                onPress={() =>
                                  void runCommand(
                                    () => daziClient.send({ type: 'approve', teamId: team.id, memberId: member.id }),
                                    `已批准「${member.alias}」`,
                                  )
                                }
                              />
                              <CandyButton
                                label="拒绝"
                                variant="secondary"
                                size="sm"
                                disabled={actionBusy || state.offline}
                                onPress={() => void handleRemoveMember(member)}
                              />
                            </View>
                          ))}
                        </View>
                      </StickerCard>
                    ) : null}

                    <StickerCard>
                      <View style={styles.section}>
                        <AppText variant="title3">
                          当前名单（{activeRoster.length}/{team.capacity}）
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          至少 2 名已批准成员全部确认后自动开始约定，可不足人数上限；开始后本轮不加人。
                        </AppText>
                        {activeRoster.map((member) => (
                          <View key={member.id} style={[styles.memberRow, { borderTopColor: colors.hairline }]}>
                            <View style={styles.flexText}>
                              <AppText variant="body">
                                {member.alias}
                                {member.id === team.me ? '（我）' : ''}
                                {member.owner ? ' · 队主' : ''}
                              </AppText>
                              <AppText variant="caption" tone={member.status === 'confirmed' ? 'success' : 'muted'}>
                                {member.status === 'confirmed' ? '已确认' : '待确认'}
                              </AppText>
                            </View>
                            {isOwner && !member.owner ? (
                              <CandyButton
                                label="移除"
                                variant="text"
                                size="sm"
                                disabled={actionBusy || state.offline}
                                onPress={() => void handleRemoveMember(member)}
                              />
                            ) : null}
                          </View>
                        ))}
                      </View>
                    </StickerCard>

                    {me ? (
                      <>
                        <StickerCard>
                          <View style={styles.section}>
                            <AppText variant="title3">绑定我的本机项目并确认加入</AppText>
                            <AppText variant="caption" tone="secondary">
                              只公开约定进度，不公开个人项目名与目标天数；历史记录不导入，开始前可随时重选本机项目。
                            </AppText>
                            {choices.length === 0 ? (
                              <AppText variant="caption" tone="warning">
                                暂无可用个人项目，请先去「项目」新建一个符合规则的项目。
                              </AppText>
                            ) : (
                              <View style={styles.chipWrap}>
                                {choices.map((item) => {
                                  const ok = !item.unavailable && compatible(team.rule, item.kind);
                                  const reason = item.unavailable ?? '单位不匹配当前约定';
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
                                  <AppText variant="body">我的每周目标天数（仅本机）</AppText>
                                  <AppText variant="caption" tone="muted">
                                    不发送给搭子，仅用于计算百分比
                                  </AppText>
                                </View>
                                <Stepper
                                  value={weeklyDays}
                                  min={1}
                                  max={7}
                                  unit="天"
                                  accessibilityLabel="我的每周目标天数"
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
                              ? '选定新队主前暂不可开始'
                              : me.status === 'confirmed'
                                ? bindingChanged
                                  ? '更新绑定并重新确认'
                                  : '已确认（等待其他成员）'
                                : '同意并加入'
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
                    <AppText variant="title3">本轮进度与击掌</AppText>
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
                          团队累计：
                          {team.rule.unit === 'seconds'
                            ? `${formatDurationSeconds(challengeTeamTotal)} / ${formatDurationSeconds(team.rule.target)}`
                            : `${challengeTeamTotal} / ${team.rule.target} 次`}
                        </AppText>
                        {challengeTeamTotal >= team.rule.target ? (
                          <AppText variant="caption" tone="success">
                            已达到目标，待结算窗口结束后封存
                          </AppText>
                        ) : null}
                      </View>
                    ) : null}

                    {!state.offline && team.received.length > 0 ? (
                      <View style={[styles.receivedBar, { backgroundColor: colors.sunken }]}>
                        <Icon name="star" size={16} color={colors.link} />
                        <AppText variant="caption" tone="secondary" style={styles.flexText}>
                          今天收到击掌：{team.received.map((id) => aliasOf(team, id)).join('、')}
                        </AppText>
                      </View>
                    ) : null}

                    {team.members
                      .filter((m) => !state.offline || m.id === team.me)
                      .map((member) => {
                        const isSelf = member.id === team.me;
                        const sentToday = team.sent.includes(member.id);
                        return (
                          <View key={member.id} style={[styles.memberRow, { borderTopColor: colors.hairline }]}>
                            <View style={styles.flexText}>
                              <AppText variant="body">
                                {member.alias}
                                {isSelf ? '（我）' : ''}
                              </AppText>
                              <AppText variant="callout" tone="link">
                                {local.stopped && isSelf
                                  ? '已停止新贡献分享'
                                  : formatMemberValue(team.rule, member.value)}
                              </AppText>
                              {isSelf && boundProject ? (
                                <AppText variant="caption" tone="muted">
                                  本机绑定：{boundProject.name}
                                  {team.rule.mode === 'private' && local.binding?.weeklyDays
                                    ? ` · 每周 ${local.binding.weeklyDays} 天`
                                    : ''}
                                </AppText>
                              ) : null}
                            </View>
                            {!isSelf &&
                            !scoringStoppedBySolo &&
                            team.phase !== 'ended' &&
                            !state.offline &&
                            member.value !== undefined ? (
                              <CandyButton
                                label={sentToday ? '已击掌' : '击掌'}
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
                                    `已给「${member.alias}」送出击掌`,
                                  )
                                }
                              />
                            ) : null}
                          </View>
                        );
                      })}

                    {state.offline ? (
                      <AppText variant="caption" tone="muted">
                        离线时已隐藏其他成员进度，重连后自动恢复展示。
                      </AppText>
                    ) : null}

                    {team.phase !== 'ended' ? (
                      <CandyButton
                        label={boundProject ? `去打卡（${boundProject.name}）` : '去今日页打卡'}
                        onPress={goCheckIn}
                      />
                    ) : null}
                  </View>
                </StickerCard>
              </>
            )}

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">隐私与小队管理</AppText>
                <AppText variant="caption" tone="muted">
                  任何停止、清除、退出或解散操作都不会删除你的个人项目或打卡历史。
                </AppText>

                {canClearProgress ? (
                  <>
                    <CandyButton
                      label={local.stopped ? '已停止新贡献分享' : '停止新贡献分享'}
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(local.stopped) || actionBusy}
                      onPress={() => void handleStopSharing()}
                    />
                    <CandyButton
                      label="清除本轮已分享进度"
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
                      label={`拉黑「${member.alias}」`}
                      variant="text"
                      size="sm"
                      disabled={actionBusy || state.offline}
                      onPress={() => void handleBlockMember(member)}
                    />
                  ))}

                <CandyButton
                  label="退出小队"
                  variant="danger"
                  size="sm"
                  disabled={actionBusy}
                  onPress={() => void handleLeaveTeam()}
                />

                {isOwner ? (
                  <CandyButton
                    label="解散小队"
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
