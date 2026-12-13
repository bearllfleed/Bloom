/**
 * 分享范围预览卡片（「别人眼中的我」）：
 * 在发起、申请与最终确认前清楚展示对方可见字段、不发送字段及推断提醒。
 */
import { StyleSheet, View } from 'react-native';

import type { Alias, Pet, Rule } from '@/domain/dazi/contract';
import { percent } from '@/domain/dazi/rules';
import { AppText } from '@/ui/components/AppText';
import { StickerCard } from '@/ui/components/StickerCard';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { daziCopy, petInfo } from './copy';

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
  const petName = petInfo[pet].name;
  if (rule.mode === 'private') {
    const samplePct = percent(Math.min(2, weeklyDays), weeklyDays);
    return {
      visibleExample: `「${alias}　${samplePct}%」和宠物「${petName}」的共同状态`,
      hiddenNote: '不发送个人项目名、每日明细、个人目标天数、备注或心情；仅同步约定日是否有记录及每周百分比。',
    };
  }
  if (rule.mode === 'common') {
    const sampleDays = Math.min(2, rule.target);
    return {
      visibleExample: `「一起${rule.theme} · ${alias} · 本周 ${sampleDays}/${rule.target} 天」`,
      hiddenNote: '公共主题已说明习惯方向；不发送本机项目名、精确打卡时间、备注或地点。',
    };
  }
  if (rule.unit === 'days') {
    const sampleDays = Math.min(3, rule.target);
    return {
      visibleExample: `「${rule.theme} ${rule.length} 天挑战 · ${alias} · ${sampleDays}/${rule.target} 天」`,
      hiddenNote: '公开你在挑战期内的有效出发天数，不发送本机项目名或每日备注。',
    };
  }
  if (rule.unit === 'seconds') {
    const targetMins = Math.round(rule.target / 60);
    const sampleMins = Math.min(30, targetMins);
    return {
      visibleExample: `「${rule.theme}合记 ${targetMins} 分钟 · ${alias} 贡献 ${sampleMins} 分钟」`,
      hiddenNote: '公开你在挑战期内的累计分钟数与单位，不发送本机项目名、专注备注或精确时间段。',
    };
  }
  const sampleCount = Math.min(2, rule.target);
  return {
    visibleExample: `「${rule.theme}合记 ${rule.target} 次 · ${alias} 贡献 ${sampleCount} 次」`,
    hiddenNote: '公开你在挑战期内的累计次数与单位，不发送本机项目名或备注。',
  };
}

export function SharePreviewCard(props: SharePreviewCardProps) {
  const { colors } = useTheme();
  const { visibleExample, hiddenNote } = buildSharePreviewLines(props);

  return (
    <StickerCard>
      <View style={styles.root}>
        <AppText variant="title3">别人眼中的我（分享范围预览）</AppText>
        <View style={[styles.previewBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
          <AppText variant="callout" tone="link">
            {visibleExample}
          </AppText>
          {props.projectName ? (
            <AppText variant="caption" tone="muted">
              仅本机可见：已选项目「{props.projectName}」
              {props.rule.mode === 'private' && props.weeklyDays ? `（每周目标 ${props.weeklyDays} 天）` : ''}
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
