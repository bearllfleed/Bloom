/**
 * 分享范围预览卡片（「别人眼中的我」）：
 * 在发起、申请与最终确认前清楚展示对方可见字段、不发送字段及推断提醒。
 */
import { StyleSheet, View } from 'react-native';

import type { Alias, Pet, Rule } from '@/domain/dazi/contract';
import { percent } from '@/domain/dazi/rules';
import { translate, useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { StickerCard } from '@/ui/components/StickerCard';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { daziCopy, displayAlias, displayTheme, petInfo } from './copy';

export interface SharePreviewCardProps {
  alias: Alias;
  rule: Rule;
  pet: Pet;
  weeklyDays?: number;
  projectName?: string;
}

export function buildSharePreviewLines(props: SharePreviewCardProps): {
  visibleExample: string;
  hiddenNote: string;
} {
  const { alias, rule, pet, weeklyDays = 3 } = props;
  const shownAlias = displayAlias(alias);
  const petName = petInfo[pet].name;
  const tp = (key: string, opts?: Record<string, unknown>) =>
    translate(`v1.sharePreview.${key}`, { ns: 'dazi', ...opts });

  if (rule.mode === 'private') {
    const samplePct = percent(Math.min(2, weeklyDays), weeklyDays);
    return {
      visibleExample: tp('privateVisible', { alias: shownAlias, pct: samplePct, petName }),
      hiddenNote: tp('privateHidden'),
    };
  }
  const shownTheme = displayTheme(rule.theme);
  if (rule.mode === 'common') {
    const sampleDays = Math.min(2, rule.target);
    return {
      visibleExample: tp('commonVisible', {
        theme: shownTheme,
        alias: shownAlias,
        sample: sampleDays,
        target: rule.target,
      }),
      hiddenNote: tp('commonHidden'),
    };
  }
  if (rule.unit === 'days') {
    const sampleDays = Math.min(3, rule.target);
    return {
      visibleExample: tp('challengeDaysVisible', {
        theme: shownTheme,
        length: rule.length,
        alias: shownAlias,
        sample: sampleDays,
        target: rule.target,
      }),
      hiddenNote: tp('challengeDaysHidden'),
    };
  }
  if (rule.unit === 'seconds') {
    const targetMins = Math.round(rule.target / 60);
    const sampleMins = Math.min(30, targetMins);
    return {
      visibleExample: tp('challengeMinutesVisible', {
        theme: shownTheme,
        target: targetMins,
        alias: shownAlias,
        sample: sampleMins,
      }),
      hiddenNote: tp('challengeMinutesHidden'),
    };
  }
  const sampleCount = Math.min(2, rule.target);
  return {
    visibleExample: tp('challengeCountVisible', {
      theme: shownTheme,
      target: rule.target,
      alias: shownAlias,
      sample: sampleCount,
    }),
    hiddenNote: tp('challengeCountHidden'),
  };
}

export function SharePreviewCard(props: SharePreviewCardProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { visibleExample, hiddenNote } = buildSharePreviewLines(props);

  return (
    <StickerCard>
      <View style={styles.root}>
        <AppText variant="title3">{t('v1.sharePreview.title')}</AppText>
        <View style={[styles.previewBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
          <AppText variant="callout" tone="link">
            {visibleExample}
          </AppText>
          {props.projectName ? (
            <AppText variant="caption" tone="muted">
              {t('v1.sharePreview.localOnlyProject', {
                name: props.projectName,
                weekly:
                  props.rule.mode === 'private' && props.weeklyDays
                    ? t('v1.sharePreview.localOnlyWeekly', { days: props.weeklyDays })
                    : '',
              })}
            </AppText>
          ) : null}
        </View>
        <AppText variant="caption" tone="secondary">
          {hiddenNote}
        </AppText>
        <AppText variant="caption" tone="warning">
          {daziCopy.inferenceWarning}
        </AppText>
        {props.rule.mode !== 'challenge' || props.rule.unit === 'days' ? (
          <AppText variant="caption" tone="muted">
            {daziCopy.departureDayNote}
          </AppText>
        ) : null}
      </View>
    </StickerCard>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.sm },
  previewBox: {
    padding: space.md,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
});
