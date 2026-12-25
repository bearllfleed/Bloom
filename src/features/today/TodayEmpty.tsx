/**
 * 今日页空状态（docs/window-journal/interaction.md 3.1）：
 * - 首次无项目：「今天想做点什么？」+ 喝水、阅读、散步、早睡 四个手绘物件入口 + 自定义；
 * - 休息日：「今天没有安排」+ 「查看计划」。
 */
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { EMPTY_STATE_TEMPLATE_IDS, templateById } from '@/copy/templates';
import { todayCopy } from '@/copy/today';
import { useT } from '@/i18n';
import type { DayEmptyReason } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

export function TodayEmpty({ reason, isToday }: { reason: Exclude<DayEmptyReason, null>; isToday: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useT('today');

  if (reason === 'noProjects') {
    return (
      <View style={styles.root}>
        <AppText variant="title2" style={styles.heading}>
          {t('empty.prompt')}
        </AppText>
        <View style={styles.list}>
          {EMPTY_STATE_TEMPLATE_IDS.map((id) => {
            const template = templateById(id);
            if (!template) return null;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={t('empty.templateA11y', { name: template.name, summary: template.summary })}
                onPress={() => router.push({ pathname: '/project/new', params: { template: id } })}
                style={({ pressed }) => [
                  styles.templateRow,
                  { borderBottomColor: colors.hairline },
                  pressed && styles.pressed,
                ]}
              >
                <SpotIllustration iconId={template.iconId} name={template.name} size={46} />
                <View style={styles.templateText}>
                  <AppText variant="title3">{template.name}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {template.summary}
                  </AppText>
                </View>
                <View style={[styles.startPill, { backgroundColor: colors.accentSoft }]}>
                  <AppText variant="caption" color={colors.primary} style={styles.startPillText}>
                    {t('empty.tryTemplate')}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.customWrap}>
          <CandyButton
            label={t('empty.customButton')}
            variant="secondary"
            size="md"
            onPress={() => router.push('/project/new')}
          />
        </View>
      </View>
    );
  }

  if (reason === 'restDay') {
    return (
      <View style={styles.restBox}>
        <SpotIllustration spot="coffee" size={56} />
        <AppText variant="title3" align="center">
          {isToday ? t('empty.restTodayTitle') : t('empty.restOtherTitle')}
        </AppText>
        <AppText variant="caption" tone="secondary" align="center">
          {isToday ? t('empty.restTodaySubtitle') : todayCopy.emptyRestDayOther}
        </AppText>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/projects')}
          style={[styles.planLink, { backgroundColor: colors.accentSoft }]}
        >
          <AppText variant="callout" color={colors.primary} style={styles.startPillText}>
            {t('empty.viewPlan')}
          </AppText>
          <JournalIcon name="right" size={15} color={colors.primary} />
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.restBox}>
      <AppText variant="callout" tone="secondary" align="center">
        {todayCopy.emptyBeforeAll}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: space.md,
    gap: space.sm,
  },
  heading: {
    marginBottom: space.xs,
  },
  list: {
    width: '100%',
  },
  templateRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  templateText: {
    flex: 1,
    gap: 2,
  },
  startPill: {
    minWidth: 64,
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startPillText: {
    fontWeight: '600',
  },
  customWrap: {
    marginTop: space.sm,
  },
  restBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    gap: space.sm,
  },
  planLink: {
    marginTop: space.xs,
    minHeight: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pressed: {
    opacity: 0.68,
  },
});
