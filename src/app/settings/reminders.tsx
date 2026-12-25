/**
 * 提醒检查（手绘水彩手账版）：权限、精确闹钟、厂商后台、晚间汇总、测试提醒、接下来的 10 条。
 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, formatMonthDay } from '@/domain/date';
import { reminderCopy } from '@/copy/phase2';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { notifications, type ExactAlarmState, type PermissionState } from '@/platform/notifications';
import { oemGuide, openAppSettings } from '@/platform/oem';
import { planNow, reminderService } from '@/services/reminderService';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { Collapsible } from '@/ui/components/Collapsible';
import { DotPaper } from '@/ui/components/DotPaper';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';
import { SketchBox, SketchRow, SketchUnderline, useSketchPalette } from '@/ui/windowJournal/SketchPrimitives';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

function whenLabel(date: string, time: string): string {
  const today = clock.today();
  if (date === today) return `${reminderCopy.today} ${time}`;
  if (date === addDays(today, 1)) return `${reminderCopy.tomorrow} ${time}`;
  return `${formatMonthDay(date)} ${time}`;
}

export default function ReminderCheckScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('settings');
  const sketch = useSketchPalette();
  const evening = usePrefs((s) => s.eveningSummary);
  const eveningTime = usePrefs((s) => s.eveningSummaryTime);
  const update = usePrefs((s) => s.update);
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  const [exact, setExact] = useState<ExactAlarmState>('unsupported');
  const [expanded, setExpanded] = useState(false);
  const [plan, setPlan] = useState(() => planNow());
  const guide = oemGuide();

  const refresh = () => {
    void notifications.permission().then(setPermission);
    void notifications.exactAlarm().then(setExact);
    setPlan(planNow());
  };

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, []);

  const problems =
    (permission !== 'granted' ? 1 : 0) + (exact === 'denied' ? 1 : 0) + (guide && permission === 'granted' ? 0 : 0);
  const upcoming = plan.notices.slice(0, 10);

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={reminderCopy.checkTitle} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <SketchBox radius={16} seed={140} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.heroCard}>
            <View style={styles.hero}>
              <SpotIllustration spot="alarm" size={68} />
              <View style={styles.heroText}>
                <AppText variant="title3">
                  {problems === 0 ? reminderCopy.ready : reminderCopy.problem(problems)}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {problems === 0 ? reminderCopy.readyDetail : reminderCopy.permissionOff}
                </AppText>
              </View>
            </View>
          </SketchBox>

          <SketchBox radius={16} seed={141} style={styles.listCard}>
            <SketchRow
              seed={142}
              icon={permission === 'granted' ? 'check' : 'alert'}
              label={reminderCopy.permission}
              value={permission === 'granted' ? reminderCopy.permissionOn : reminderCopy.permissionGo}
              valueTone={permission === 'granted' ? 'success' : 'warning'}
              onPress={
                permission === 'granted'
                  ? undefined
                  : () => {
                      const task = permission === 'denied' ? notifications.openSettings() : notifications.request();
                      void task.finally(refresh);
                    }
              }
            />
            {Platform.OS === 'android' && exact !== 'unsupported' ? (
              <SketchRow
                seed={143}
                icon={exact === 'granted' ? 'check' : 'alert'}
                label={reminderCopy.exact}
                value={exact === 'granted' ? reminderCopy.exactOn : reminderCopy.permissionGo}
                valueTone={exact === 'granted' ? 'success' : 'warning'}
                onPress={
                  exact === 'granted' ? undefined : () => void notifications.openExactAlarmSettings().finally(refresh)
                }
                showDivider
              />
            ) : null}
            {guide ? (
              <SketchRow
                seed={144}
                icon="battery"
                label={reminderCopy.background(guide.brand)}
                value={t('reminder.goSettings')}
                onPress={() => {
                  setExpanded((value) => !value);
                  void openAppSettings();
                }}
                showDivider
              />
            ) : null}
          </SketchBox>
          {guide ? (
            <Collapsible open={expanded} contentStyle={{ gap: space.md }}>
              {guide.steps.map((step, index) => (
                <AppText key={step} variant="caption" tone="secondary">
                  {index + 1}. {step}
                </AppText>
              ))}
            </Collapsible>
          ) : null}
          {Platform.OS === 'ios' ? (
            <AppText variant="caption" tone="muted">
              {reminderCopy.focusNote}
            </AppText>
          ) : null}

          <SketchBox radius={16} seed={145} style={styles.card}>
            <View style={styles.flag}>
              <View style={styles.flex}>
                <AppText variant="body">{reminderCopy.evening}</AppText>
                <AppText variant="caption" tone="secondary">
                  {eveningTime}
                </AppText>
              </View>
              <CandySwitch
                value={evening}
                accessibilityLabel={reminderCopy.evening}
                onValueChange={(value) => {
                  update({ eveningSummary: value });
                  reminderService.kick();
                }}
              />
            </View>
          </SketchBox>

          <CandyButton
            label={reminderCopy.test}
            variant="secondary"
            onPress={() => {
              void reminderService.sendTest();
              overlay.toast(reminderCopy.testToast);
            }}
          />

          <AppText variant="title3">{reminderCopy.upcoming}</AppText>
          <SketchBox radius={16} seed={146} style={styles.listCard}>
            {upcoming.length === 0 ? (
              <AppText variant="callout" tone="muted" style={styles.empty}>
                {reminderCopy.noneUpcoming}
              </AppText>
            ) : (
              upcoming.map((notice, idx) => (
                <View key={notice.id}>
                  {idx > 0 ? <SketchUnderline dashed seed={150 + idx} strokeWidth={1} style={styles.divider} /> : null}
                  <Pressable style={styles.notice}>
                    <AppText variant="callout" tone="secondary" style={styles.when}>
                      {whenLabel(notice.date, notice.time)}
                    </AppText>
                    <AppText variant="callout" numberOfLines={1} style={styles.flex}>
                      {notice.title}
                    </AppText>
                  </Pressable>
                </View>
              ))
            )}
          </SketchBox>
          {plan.coverageShort ? (
            <AppText variant="caption" tone="warning">
              {reminderCopy.crowded}
            </AppText>
          ) : null}
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.md, paddingBottom: space.giant },
  heroCard: { padding: 16 },
  card: { paddingHorizontal: 16, paddingVertical: 14 },
  listCard: { paddingVertical: 4 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  heroText: { flex: 1, gap: 2 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
  divider: { marginHorizontal: 14 },
  empty: { padding: 16 },
  notice: { flexDirection: 'row', gap: space.md, paddingHorizontal: 14, paddingVertical: 12 },
  when: { width: 108 },
});
