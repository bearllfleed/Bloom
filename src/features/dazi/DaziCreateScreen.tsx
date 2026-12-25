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
import { useT } from '@/i18n';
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
  displayAlias,
  displayTheme,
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
  const { t } = useT('dazi');
  const state = useDaziState();
  const choices = useMemo<Choice[]>(() => daziClient.projects(), []);

  const [mode, setMode] = useState<Rule['mode']>(initialMode ?? 'private');
  const [theme, setTheme] = useState<Theme>(themes[0]);
  const [commonTarget, setCommonTarget] = useState(3);
  const [challengeLength, setChallengeLength] = useState<7 | 14 | 21 | 30>(14);
  const [challengeUnit, setChallengeUnit] = useState<'days' | 'seconds' | 'count'>('days');
  const [challengeDaysTarget, setChallengeDaysTarget] = useState(9);
  const [challengeMinutesText, setChallengeMinutesText] = useState('600');
  const [challengeCountText, setChallengeCountText] = useState('20');
  const [capacity, setCapacity] = useState(2);
  const [pet, setPet] = useState<Pet>('cat');
  const [alias, setAlias] = useState<Alias>(aliases[0]);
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
      overlay.toast(t('v1.create.unconfiguredToast'));
      return;
    }
    if (!state.connected) {
      overlay.toast(t('v1.create.connectFirstToast'));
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
      const message = error instanceof Error ? error.message : t('v1.create.createFailed');
      overlay.toast(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={t('v1.create.title')} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.content}>
            {!canCreateOnline ? (
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="callout" tone="warning">
                    {!state.configured
                      ? t('v1.create.bannerUnconfigured')
                      : !state.connected
                        ? t('v1.create.bannerDisconnected')
                        : t('v1.create.bannerOffline')}
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    {t('v1.create.bannerSub')}
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{t('v1.create.step1Title')}</AppText>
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
                    <AppText variant="callout">{t('v1.create.presetTheme')}</AppText>
                    <View style={styles.chipWrap}>
                      {themes.map((item) => (
                        <Chip
                          key={item}
                          label={displayTheme(item)}
                          selected={theme === item}
                          onPress={() => setTheme(item)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}

                {mode === 'common' ? (
                  <View style={styles.rowBetween}>
                    <View style={styles.flexText}>
                      <AppText variant="body">{t('v1.create.weeklyDaysLabel')}</AppText>
                      <AppText variant="caption" tone="muted">
                        {t('v1.create.weeklyDaysHint')}
                      </AppText>
                    </View>
                    <Stepper
                      value={commonTarget}
                      min={1}
                      max={7}
                      unit={t('common.daysUnit')}
                      accessibilityLabel={t('v1.create.weeklyDaysLabel')}
                      onChange={setCommonTarget}
                    />
                  </View>
                ) : null}

                {mode === 'challenge' ? (
                  <View style={styles.subSection}>
                    <AppText variant="callout">{t('v1.create.challengeLength')}</AppText>
                    <View style={styles.chipWrap}>
                      {CHALLENGE_LENGTHS.map((len) => (
                        <Chip
                          key={len}
                          label={t('v1.create.daysOption', { len })}
                          selected={challengeLength === len}
                          onPress={() => {
                            setChallengeLength(len);
                            if (challengeDaysTarget > len) setChallengeDaysTarget(len);
                          }}
                        />
                      ))}
                    </View>

                    <AppText variant="callout">{t('v1.create.settlementMethod')}</AppText>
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
                          <AppText variant="body">{t('v1.create.eachTargetDays')}</AppText>
                          <AppText variant="caption" tone="muted">
                            {t('v1.create.eachTargetDaysHint', { length: challengeLength })}
                          </AppText>
                        </View>
                        <Stepper
                          value={challengeDaysTarget}
                          min={1}
                          max={challengeLength}
                          unit={t('common.daysUnit')}
                          accessibilityLabel={t('v1.create.eachTargetDays')}
                          onChange={setChallengeDaysTarget}
                        />
                      </View>
                    ) : null}

                    {challengeUnit === 'seconds' ? (
                      <View style={styles.subSection}>
                        <AppText variant="callout">{t('v1.create.teamTargetMinutes')}</AppText>
                        <TextField
                          value={challengeMinutesText}
                          onChangeText={(text) => setChallengeMinutesText(text.replace(/[^0-9]/g, ''))}
                          keyboardType="number-pad"
                          maxLength={5}
                          placeholder={t('v1.create.minutesPlaceholder')}
                        />
                        <AppText variant="caption" tone="muted">
                          {t('v1.create.minutesHint')}
                        </AppText>
                      </View>
                    ) : null}

                    {challengeUnit === 'count' ? (
                      <View style={styles.subSection}>
                        <AppText variant="callout">{t('v1.create.teamTargetCount')}</AppText>
                        <TextField
                          value={challengeCountText}
                          onChangeText={(text) => setChallengeCountText(text.replace(/[^0-9]/g, ''))}
                          keyboardType="number-pad"
                          maxLength={4}
                          placeholder={t('v1.create.countPlaceholder')}
                        />
                        <AppText variant="caption" tone="muted">
                          {t('v1.create.countHint')}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </StickerCard>

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{t('v1.create.step2Title')}</AppText>
                <View style={styles.chipWrap}>
                  {(['cat', 'dog'] as const).map((item) => (
                    <Chip
                      key={item}
                      label={t('v1.create.petOption', { species: petInfo[item].species, name: petInfo[item].name })}
                      selected={pet === item}
                      onPress={() => setPet(item)}
                    />
                  ))}
                </View>
                <AppText variant="caption" tone="secondary">
                  {t('v1.create.petTraitNote', { trait: petInfo[pet].trait })}
                </AppText>

                <View style={styles.rowBetween}>
                  <View style={styles.flexText}>
                    <AppText variant="body">{t('v1.create.capacityLabel')}</AppText>
                    <AppText variant="caption" tone="muted">
                      {t('v1.create.capacityHint', { max: BETA_MAX_CAPACITY })}
                    </AppText>
                  </View>
                  <Stepper
                    value={capacity}
                    min={2}
                    max={BETA_MAX_CAPACITY}
                    unit={t('common.peopleUnit')}
                    accessibilityLabel={t('v1.create.capacityA11y')}
                    onChange={setCapacity}
                  />
                </View>

                <View style={styles.subSection}>
                  <AppText variant="callout">{t('v1.create.presetAliasLabel')}</AppText>
                  <View style={styles.chipWrap}>
                    {aliases.map((item) => (
                      <Chip
                        key={item}
                        label={displayAlias(item)}
                        selected={alias === item}
                        onPress={() => setAlias(item)}
                      />
                    ))}
                  </View>
                </View>
              </View>
            </StickerCard>

            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{t('v1.create.step3Title')}</AppText>
                <AppText variant="caption" tone="secondary">
                  {t('v1.create.step3Hint')}
                </AppText>
                {choices.length === 0 ? (
                  <AppText variant="caption" tone="muted">
                    {t('v1.create.noProjectsHint')}
                  </AppText>
                ) : (
                  <View style={styles.chipWrap}>
                    {choices.map((item) => {
                      const isCompatible = !item.unavailable && compatible(rule, item.kind);
                      const disabledReason = item.unavailable ?? t('v1.create.unitIncompatible');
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
                      <AppText variant="body">{t('v1.create.myWeeklyDays')}</AppText>
                      <AppText variant="caption" tone="muted">
                        {t('v1.create.myWeeklyDaysHint')}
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
                  ? t('v1.create.submitUnconfigured')
                  : !state.connected
                    ? t('v1.create.submitDisconnected')
                    : t('v1.create.submitCreate')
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
