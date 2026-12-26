/** 我的 · 个人资料和分组设置。 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { trustCopy } from '@/copy/common';
import { backupCopy, mePhaseCopy } from '@/copy/phase2';
import { meCopy } from '@/copy/project';
import { useT } from '@/i18n';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { accountClient, useAccountState } from '@/features/dazi/account/useAccountClient';
import { daziTrustCopy, isDaziEnabled } from '@/features/dazi/gate';
import { openMembership } from '@/features/membership/entry';
import { openProfileSheet } from '@/features/settings/ProfileSheet';
import { isDevToolsEnabled } from '@/platform/appVariant';
import { notifications } from '@/platform/notifications';
import { backupService } from '@/services/backupService';
import { companionDays } from '@/services/lifecycleService';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { ListRow } from '@/ui/components/ListRow';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { DuoduoAvatar } from '@/ui/illustrations/DuoduoAvatar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

function DaziAccountRow({ onPress }: { onPress: () => void }) {
  const { t } = useT('settings');
  const accountState = useAccountState();
  useEffect(() => {
    void accountClient.restore();
  }, []);
  const value = !accountState.configured
    ? t('prefs.daziDisabled')
    : accountState.restoring
      ? t('prefs.daziChecking')
      : accountState.identity
        ? accountState.identity.maskedEmail
        : t('prefs.daziSignIn');
  return (
    <ListRow
      icon="lock"
      label={t('prefs.daziAccount')}
      value={value}
      valueTone={accountState.identity ? 'link' : 'secondary'}
      onPress={onPress}
      showDivider
    />
  );
}

export default function MeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useT('settings');
  const account = useAccountState();
  const nestPro = account.identity && account.overview ? account.overview.entitlement?.tier === 'pro' : undefined;
  const { width } = useWindowDimensions();
  const compact = width <= 360;
  const nickname = usePrefs((s) => s.nickname);
  const avatarId = usePrefs((s) => s.avatarId);
  const days = useLiveQuery(companionDays, [], ['clock']);
  const backup = useLiveQuery(() => backupService.status(), [], ['backup', 'clock']);
  const [reminderProblem, setReminderProblem] = useState(false);

  useEffect(() => {
    void notifications.permission().then((state) => setReminderProblem(state !== 'granted'));
  }, []);

  return (
    <DotPaper>
      <TopBar title={t('me.title')} onBack={() => router.back()} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: compact ? inset.compactPage : inset.page, paddingBottom: insets.bottom + space.giant },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${meCopy.editTitle}，${nickname || meCopy.noNickname}，${meCopy.companion(days)}，${meCopy.edit}`}
          onPress={openProfileSheet}
          style={({ pressed }) => [styles.profile, { borderBottomColor: colors.hairline }, pressed && styles.pressed]}
        >
          <DuoduoAvatar avatarId={avatarId} size={compact ? 72 : 88} />
          <View style={styles.profileText}>
            <AppText variant="title2" numberOfLines={2}>
              {nickname || meCopy.noNickname}
            </AppText>
            <AppText variant="callout" tone="secondary">
              {meCopy.companion(days)}
            </AppText>
          </View>
          <View style={styles.edit}>
            <AppText variant="callout" tone="link">
              {meCopy.edit}
            </AppText>
            <Icon name="chevron-right" size={16} color={colors.link} />
          </View>
        </Pressable>
        {isDaziEnabled() ? (
          <ListRow
            icon="star"
            label={t('membership.title')}
            value={t(nestPro ? 'membership.enabled' : 'membership.me')}
            onPress={() =>
              openMembership({
                origin: 'me',
                nestPro,
                refreshNest: account.identity
                  ? async () => {
                      await accountClient.refreshOverview();
                      return accountClient.getState().overview?.entitlement.tier === 'pro';
                    }
                  : undefined,
              })
            }
          />
        ) : null}

        <View>
          <AppText tone="secondary" variant="callout" accessibilityRole="header" style={styles.sectionLabel}>
            {t('me.sectionDaily')}
          </AppText>
          <ListRow
            icon="settings"
            label={mePhaseCopy.preferences}
            onPress={() => router.push('/settings/preferences')}
          />
          <ListRow
            icon="bell"
            label={mePhaseCopy.reminders}
            value={reminderProblem ? t('me.reminderOff') : t('me.reminderReady')}
            valueTone={reminderProblem ? 'warning' : 'secondary'}
            onPress={() => router.push('/settings/reminders')}
            showDivider
          />
        </View>

        <View>
          <AppText tone="secondary" variant="callout" accessibilityRole="header" style={styles.sectionLabel}>
            {t('me.sectionDataAccount')}
          </AppText>
          <ListRow
            icon="cloud"
            label={mePhaseCopy.backup}
            value={backup.due ? backupCopy.due : backup.label}
            valueTone={backup.due ? 'warning' : 'secondary'}
            onPress={() => router.push('/settings/backup')}
          />
          {isDaziEnabled() ? <DaziAccountRow onPress={() => router.push('/dazi/account')} /> : null}
        </View>

        <ListRow showDivider icon="star" label={meCopy.about} onPress={() => router.push('/settings/about')} />

        {isDevToolsEnabled ? (
          <View>
            <AppText variant="callout" tone="secondary" accessibilityRole="header" style={styles.sectionLabel}>
              {meCopy.devTools}
            </AppText>
            <ListRow icon="settings" label={t('me.devGallery')} onPress={() => router.push('/dev/gallery')} />
            <ListRow icon="photo" label={t('me.devIcons')} onPress={() => router.push('/dev/icons')} showDivider />
            <ListRow
              icon="hourglass"
              label={t('me.devTimeTravel')}
              onPress={() => router.push('/dev/time-travel')}
              showDivider
            />
          </View>
        ) : null}

        <AppText variant="caption" tone="muted" align="center" style={styles.trust}>
          {isDaziEnabled() ? daziTrustCopy.localWithDazi : trustCopy.localOnly}
        </AppText>
      </ScrollView>
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingTop: space.md, gap: space.xl },
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingBottom: space.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  profileText: { flex: 1, gap: space.xs },
  edit: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  pressed: { opacity: 0.65 },
  sectionLabel: { marginBottom: space.xs, fontWeight: '600' },
  trust: { marginTop: space.sm },
});
