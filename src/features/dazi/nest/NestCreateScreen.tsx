/**
 * 创建搭子小窝页面（/dazi/create）：
 * - 自动预填默认小窝名、小猫和宠物名，零必填即可创建并邀请；
 * - 未登录时按需弹出统一登录窗，登录后自动继续创建；
 * - 创建成功后自动发起邀请并拉起系统分享，取消分享仍保留小窝。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openAccountAuthSheet } from '@/features/dazi/account/AccountAuthSheet';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { ProButton, nestEntry } from '@/features/membership/entry';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { inviteShareContent } from './copy';
import { NestProfileForm, type NestProfileFormValue } from './NestForms';
import { openNestInviteSheet } from './NestSheets';
import { useNestState } from './useNestClient';

export interface NestCreateScreenProps {
  initialProjectId?: string;
}

export function NestCreateScreen({ initialProjectId }: NestCreateScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useNestState();
  const nickname = usePrefs((s) => s.nickname).trim();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const executeCreate = async (value: NestProfileFormValue) => {
    const currentState = nestClient.getState();
    if (!currentState.connected) {
      if (currentState.accountMode) {
        openAccountAuthSheet({
          title: t('nest.create.authTitle'),
          onAuthenticated: () => {
            void executeCreate(value);
          },
        });
        return;
      }
      setError(t('nest.create.loginFirst'));
      return;
    }

    if (currentState.offline) {
      setError(t('nest.create.offlineCannotCreate'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const reply = await nestClient.send({
        type: 'create',
        name: value.name,
        pet: value.pet,
        petName: value.petName,
        ...(nickname ? { nickname } : {}),
      });
      feedback.mutateSuccess();
      const createdId = reply.nestId;
      if (createdId) {
        router.replace({ pathname: '/dazi/[id]', params: { id: createdId } });
        if (initialProjectId) {
          openNestProjects({
            mode: 'add',
            nestId: createdId,
            projectId: initialProjectId,
            onInvite: openNestInviteSheet,
          });
        } else {
          const retryInvite = () => {
            const current = nestClient.getState();
            const nest = current.nests.find((item) => item.id === createdId);
            if (nest) openNestInviteSheet(nest, current.offline);
            else overlay.toast(t('nest.create.reinviteInMenu'));
          };
          try {
            const inviteReply = await nestClient.send({ type: 'invite', nestId: createdId });
            if (!inviteReply.token) throw new Error(t('nest.create.inviteUnavailable'));
            const result = await Share.share({
              ...inviteShareContent({ name: value.name, petName: value.petName }, inviteReply.token, Platform.OS),
            });
            if (result?.action === Share.dismissedAction)
              overlay.toast(t('nest.create.createdToast', { name: value.name }));
          } catch {
            overlay.toast(t('nest.create.createdInviteNotSent'), {
              actionLabel: t('nest.create.reinviteAction'),
              onAction: retryInvite,
              durationMs: 6000,
            });
          }
        }
      } else {
        router.replace('/dazi');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('nest.create.createFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={t('nest.create.title')} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.cardBody}>
              {error ? (
                <View style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
                  <AppText variant="caption" tone="danger">
                    {error}
                  </AppText>
                </View>
              ) : null}

              {state.connected && state.accountMode && !state.pro ? (
                <>
                  <AppText variant="body">{t('common.proRequired')}</AppText>
                  <ProButton entry={nestEntry('nest', nestClient)} />
                </>
              ) : (
                <NestProfileForm
                  fullPage
                  submitLabel={initialProjectId ? t('nest.create.submitWithProject') : t('nest.create.submitAndInvite')}
                  busy={busy}
                  disabled={state.connected && state.offline}
                  onSubmit={executeCreate}
                />
              )}
            </View>
          </KeyboardScrollView>
        </KeyboardForm>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: inset.page,
    gap: space.md,
    paddingBottom: space.md,
  },
  cardBody: { flexGrow: 1, gap: space.md },
  errorBox: {
    padding: space.sm,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
