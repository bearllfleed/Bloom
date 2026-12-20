/**
 * 发起约定页（三种模式表单 + 绑定真实项目 + 预览分享范围）：
 * - 未配置或未连接时允许完整试选与预览，明确标注无上传；
 * - seconds 挑战在界面输入分钟，提交与校验按秒传输；
 * - 免费内测容量上限 3 人，无支付入口。
 */
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  aliases,
  themes,
  type Alias,
  type Choice,
  type Pet,
  type Plan,
  type Rule,
  type Theme,
} from '@/domain/dazi/contract';
import { compatible, validatePlan } from '@/domain/dazi/rules';
import { daziClient } from '@/services/dazi';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { Chip } from '@/ui/components/Chip';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { Stepper } from '@/ui/components/Stepper';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import {
  BETA_MAX_CAPACITY,
  CHALLENGE_LENGTHS,
  challengeUnitLabels,
  daziCopy,
  modeLabels,
  modeSummaries,
  petInfo,
} from './copy';
import { SharePreviewCard } from './SharePreviewCard';
import { useDaziState } from './useDaziClient';

export interface DaziCreateScreenProps {
  initialProjectId?: string;
  initialMode?: Rule['mode'];
}

export function buildRuleFromForm(params: {
  mode: Rule['mode'];
  theme: Theme;
  commonTarget: number;
  challengeLength: 7 | 14 | 21 | 30;
  challengeUnit: 'days' | 'seconds' | 'count';
  challengeDaysTarget: number;
  challengeMinutesText: string;
  challengeCountText: string;
}): Rule {
  if (params.mode === 'private') return { mode: 'private' };
  if (params.mode === 'common') {
    return { mode: 'common', theme: params.theme, target: params.commonTarget };
  }
  if (params.challengeUnit === 'days') {
    return {
      mode: 'challenge',
      theme: params.theme,
      length: params.challengeLength,
      unit: 'days',
      target: params.challengeDaysTarget,
    };
  }
  if (params.challengeUnit === 'seconds') {
    const mins = Number.parseInt(params.challengeMinutesText.trim(), 10);
    return {
      mode: 'challenge',
      theme: params.theme,
      length: params.challengeLength,
      unit: 'seconds',
      target: Number.isFinite(mins) ? mins * 60 : 0,
    };
  }
  const count = Number.parseInt(params.challengeCountText.trim(), 10);
  return {
    mode: 'challenge',
    theme: params.theme,
    length: params.challengeLength,
    unit: 'count',
    target: Number.isFinite(count) ? count : 0,
  };
}

export function DaziCreateScreen({ initialProjectId, initialMode }: DaziCreateScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const state = useDaziState();
  const choices = useMemo<Choice[]>(() => daziClient.projects(), []);

  const [mode, setMode] = useState<Rule['mode']>(initialMode ?? 'private');
  const [theme, setTheme] = useState<Theme>('运动');
  const [commonTarget, setCommonTarget] = useState(3);
  const [challengeLength, setChallengeLength] = useState<7 | 14 | 21 | 30>(14);
  const [challengeUnit, setChallengeUnit] = useState<'days' | 'seconds' | 'count'>('days');
  const [challengeDaysTarget, setChallengeDaysTarget] = useState(9);
  const [challengeMinutesText, setChallengeMinutesText] = useState('600');
  const [challengeCountText, setChallengeCountText] = useState('20');
  const [capacity, setCapacity] = useState(2);
  const [pet, setPet] = useState<Pet>('cat');
  const [alias, setAlias] = useState<Alias>('小满');
  const [weeklyDays, setWeeklyDays] = useState(3);
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>(initialProjectId);
  const [submitting, setSubmitting] = useState(false);

  const rule = useMemo(
    () =>
      buildRuleFromForm({
        mode,
        theme,
        commonTarget,
        challengeLength,
        challengeUnit,
        challengeDaysTarget,
        challengeMinutesText,
        challengeCountText,
      }),
    [
      challengeCountText,
      challengeDaysTarget,
      challengeLength,
      challengeMinutesText,
      challengeUnit,
      commonTarget,
      mode,
      theme,
    ],
  );

  const plan: Plan = useMemo(() => ({ rule, pet, capacity }), [capacity, pet, rule]);
  const planError = useMemo(() => validatePlan(plan, BETA_MAX_CAPACITY), [plan]);

  const selectedChoice = choices.find((item) => item.id === selectedProjectId);
  const selectedProjectCompatible =
    selectedChoice && !selectedChoice.unavailable && compatible(rule, selectedChoice.kind);

  const canCreateOnline = state.configured && state.connected && !state.offline;

  const submitCreate = async () => {
    if (planError || submitting) return;
    Keyboard.dismiss();
    if (!state.configured) {
      overlay.toast('未配置服务，当前仅限本机试选预览，未上传任何内容');
      return;
    }
    if (!state.connected) {
      overlay.toast('请先在搭子首页输入测试身份码连接后再发起');
      router.back();
      return;
    }
    setSubmitting(true);
    try {
      const reply = await daziClient.send({ type: 'create', plan, alias });
      if (reply.teamId) {
        router.replace({
          pathname: '/dazi/[id]',
          params: {
            id: reply.teamId,
            ...(selectedProjectCompatible && selectedChoice ? { projectId: selectedChoice.id } : {}),
            ...(mode === 'private' ? { weeklyDays: String(weeklyDays) } : {}),
          },
        });
      } else {
        router.back();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '发起失败，请稍后重试';
      overlay.toast(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title="发起新约定" onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.content}>
            {!canCreateOnline ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="callout" tone="warning">
                    {!state.configured
                      ? '本机试选模式（未配置服务 · 无上传）'
                      : !state.connected
                        ? '未连接测试身份码（当前仅本机预览 · 无上传）'
                        : '当前离线，联网后可发起小队'}
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    你可以自由切换三种模式、选择宠物并查看「别人眼中的我」分享预览。
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">1. 选择约定模式</AppText>
                <SegmentedControl
                  underline
                  options={[
                    { value: 'private', label: modeLabels.private },
                    { value: 'common', label: modeLabels.common },
                    { value: 'challenge', label: modeLabels.challenge },
                  ]}
                  value={mode}
                  onChange={setMode}
                />
                <AppText variant="caption" tone="secondary">
                  {modeSummaries[mode]}
                </AppText>

                {mode !== 'private' ? (
                  <View style={styles.subSection}>
                    <AppText variant="callout">预设主题</AppText>
                    <View style={styles.chipWrap}>
                      {themes.map((item) => (
                        <Chip key={item} label={item} selected={theme === item} onPress={() => setTheme(item)} />
                      ))}
                    </View>
                  </View>
                ) : null}

                {mode === 'common' ? (
                  <View style={styles.rowBetween}>
                    <View style={styles.flexText}>
                      <AppText variant="body">每人每周出发天数</AppText>
                      <AppText variant="caption" tone="muted">
                        1–7 天，同一天多次记录只算 1 天
                      </AppText>
                    </View>
                    <Stepper
                      value={commonTarget}
                      min={1}
                      max={7}
                      unit="天"
                      accessibilityLabel="每人每周出发天数"
                      onChange={setCommonTarget}
                    />
                  </View>
                ) : null}

                {mode === 'challenge' ? (
                  <View style={styles.subSection}>
                    <AppText variant="callout">挑战天数</AppText>
                    <View style={styles.chipWrap}>
                      {CHALLENGE_LENGTHS.map((len) => (
                        <Chip
                          key={len}
                          label={`${len} 天`}
                          selected={challengeLength === len}
                          onPress={() => {
                            setChallengeLength(len);
                            if (challengeDaysTarget > len) setChallengeDaysTarget(len);
                          }}
                        />
                      ))}
                    </View>

                    <AppText variant="callout">结算方式</AppText>
                    <View style={styles.chipWrap}>
                      {(['days', 'seconds', 'count'] as const).map((unit) => (
                        <Chip
                          key={unit}
                          label={challengeUnitLabels[unit]}
                          selected={challengeUnit === unit}
                          onPress={() => setChallengeUnit(unit)}
                        />
                      ))}
                    </View>

                    {challengeUnit === 'days' ? (
                      <View style={styles.rowBetween}>
                        <View style={styles.flexText}>
                          <AppText variant="body">每人需达标天数</AppText>
                          <AppText variant="caption" tone="muted">
                            1–{challengeLength} 天，不可互相代打
                          </AppText>
                        </View>
                        <Stepper
                          value={challengeDaysTarget}
                          min={1}
                          max={challengeLength}
                          unit="天"
                          accessibilityLabel="每人需达标天数"
                          onChange={setChallengeDaysTarget}
                        />
                      </View>
                    ) : null}

                    {challengeUnit === 'seconds' ? (
                      <View style={styles.subSection}>
                        <AppText variant="callout">团队目标时长（输入分钟，10–10,000）</AppText>
                        <TextField
                          value={challengeMinutesText}
                          onChangeText={(text) => setChallengeMinutesText(text.replace(/[^0-9]/g, ''))}
                          keyboardType="number-pad"
                          maxLength={5}
                          placeholder="例如 600"
                        />
                        <AppText variant="caption" tone="muted">
                          提交时将自动按整秒传输（仅兼容计时类个人项目）
                        </AppText>
                      </View>
                    ) : null}

                    {challengeUnit === 'count' ? (
                      <View style={styles.subSection}>
                        <AppText variant="callout">团队目标次数（1–1,000）</AppText>
                        <TextField
                          value={challengeCountText}
                          onChangeText={(text) => setChallengeCountText(text.replace(/[^0-9]/g, ''))}
                          keyboardType="number-pad"
                          maxLength={4}
                          placeholder="例如 20"
                        />
                        <AppText variant="caption" tone="muted">
                          仅兼容计次类个人项目
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </StickerCard>

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">2. 宠物、人数与我的预设代称</AppText>
                <View style={styles.chipWrap}>
                  {(['cat', 'dog'] as const).map((item) => (
                    <Chip
                      key={item}
                      label={`${petInfo[item].species}「${petInfo[item].name}」`}
                      selected={pet === item}
                      onPress={() => setPet(item)}
                    />
                  ))}
                </View>
                <AppText variant="caption" tone="secondary">
                  {petInfo[pet].trait} · 猫狗同等免费，不会挨饿或退级。
                </AppText>

                <View style={styles.rowBetween}>
                  <View style={styles.flexText}>
                    <AppText variant="body">小队人数上限（含自己）</AppText>
                    <AppText variant="caption" tone="muted">
                      内测免费 2–{BETA_MAX_CAPACITY} 人，至少 2 人确认即可开始约定
                    </AppText>
                  </View>
                  <Stepper
                    value={capacity}
                    min={2}
                    max={BETA_MAX_CAPACITY}
                    unit="人"
                    accessibilityLabel="小队人数上限"
                    onChange={setCapacity}
                  />
                </View>

                <View style={styles.subSection}>
                  <AppText variant="callout">队内预设代称（不公开本机昵称）</AppText>
                  <View style={styles.chipWrap}>
                    {aliases.map((item) => (
                      <Chip key={item} label={item} selected={alias === item} onPress={() => setAlias(item)} />
                    ))}
                  </View>
                </View>
              </View>
            </StickerCard>

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">3. 预选本机项目（确认后才生效，只公开进度）</AppText>
                <AppText variant="caption" tone="secondary">
                  个人项目名与记录仅保留在本机。健康关联项目或单位不匹配的项目不可绑定。
                </AppText>
                {choices.length === 0 ? (
                  <AppText variant="caption" tone="muted">
                    暂无可选个人项目。你也可以先发起小队，稍后在个人侧新建项目再绑定确认。
                  </AppText>
                ) : (
                  <View style={styles.chipWrap}>
                    {choices.map((item) => {
                      const isCompatible = !item.unavailable && compatible(rule, item.kind);
                      const disabledReason = item.unavailable ?? '当前模式不支持此项目单位';
                      return (
                        <Chip
                          key={item.id}
                          label={item.name}
                          selected={selectedProjectId === item.id && isCompatible}
                          disabled={!isCompatible}
                          onPress={() => setSelectedProjectId(item.id)}
                          onDisabledPress={() => overlay.toast(disabledReason)}
                        />
                      );
                    })}
                  </View>
                )}

                {mode === 'private' ? (
                  <View style={styles.rowBetween}>
                    <View style={styles.flexText}>
                      <AppText variant="body">我的每周目标天数（仅本机）</AppText>
                      <AppText variant="caption" tone="muted">
                        用于计算百分比，不发送给搭子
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
              alias={alias}
              rule={rule}
              pet={pet}
              weeklyDays={weeklyDays}
              projectName={selectedProjectCompatible ? selectedChoice?.name : undefined}
            />

            <AppText variant="caption" tone="muted">
              {daziCopy.beijingTimeNotice}
            </AppText>

            {planError ? (
              <AppText variant="caption" tone="danger">
                {planError}
              </AppText>
            ) : null}

            <CandyButton
              label={
                !state.configured
                  ? '仅本机试选（未配置服务）'
                  : !state.connected
                    ? '先连接内测身份后发起'
                    : '创建小队并生成邀请'
              }
              disabled={Boolean(planError) || submitting || (state.connected && state.offline)}
              loading={submitting}
              onPress={() => void submitCreate()}
            />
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
  subSection: { gap: space.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  flexText: { flex: 1, gap: 2 },
});
