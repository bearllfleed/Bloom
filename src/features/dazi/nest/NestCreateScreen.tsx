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
import { feedback } from '@/platform/feedback';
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
  const state = useNestState();
  const nickname = usePrefs((s) => s.nickname).trim();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const executeCreate = async (value: NestProfileFormValue) => {
    const currentState = nestClient.getState();
    if (!currentState.connected) {
      if (currentState.accountMode) {
        openAccountAuthSheet({
          title: '登录后创建小窝',
          onAuthenticated: () => {
            void executeCreate(value);
          },
        });
        return;
      }
      setError('请先登录搭子账号');
      return;
    }

    if (currentState.offline) {
      setError('当前离线，联网后才能创建小窝');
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
            else overlay.toast('请在小窝的更多菜单中重新邀请');
          };
          try {
            const inviteReply = await nestClient.send({ type: 'invite', nestId: createdId });
            if (!inviteReply.token) throw new Error('邀请暂时不可用');
            const result = await Share.share({
              ...inviteShareContent({ name: value.name, petName: value.petName }, inviteReply.token, Platform.OS),
            });
            if (result?.action === Share.dismissedAction) overlay.toast('小窝「' + value.name + '」已建好');
          } catch {
            overlay.toast('小窝已建好，邀请未发出', {
              actionLabel: '重新邀请',
              onAction: retryInvite,
              durationMs: 6000,
            });
          }
        }
      } else {
        router.replace('/dazi');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建小窝失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar plain title="创建小窝" onBack={() => router.back()} />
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

              <NestProfileForm
                fullPage
                submitLabel={initialProjectId ? '创建并分享项目' : '创建并邀请'}
                busy={busy}
                disabled={state.connected && state.offline}
                onSubmit={executeCreate}
              />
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
