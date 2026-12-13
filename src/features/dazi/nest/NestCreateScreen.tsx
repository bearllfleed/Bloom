/**
 * 创建搭子小窝页面（/dazi/create）：
 * - 支持先给团队和猫/狗宠物命名（带随机命名与字数限制）；
 * - 若携带 projectId 且创建成功，导航到新建小窝并调用 openNestProjects({ mode: 'add', nestId, projectId })；
 * - 未配置/未连接时允许先在本机草拟名称与宠物，不假造已联网创建。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { getLocalNestDraft, resetLocalNestDraft, setLocalNestDraft } from './localDraft';
import { NestProfileForm } from './NestForms';
import { NestIdentityCard } from './NestIdentityCard';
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
  const draft = getLocalNestDraft();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (value: {
    name: string;
    pet: 'cat' | 'dog';
    petName: string;
    alias: typeof draft.alias;
  }) => {
    if (!state.connected) {
      setLocalNestDraft(value);
      overlay.toast('已在本机保存草拟小窝，连接测试身份后可正式创建');
      router.back();
      return;
    }

    if (state.offline) {
      setError('当前处于离线状态，连网后才能创建小窝');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const reply = await nestClient.send({
        type: 'create',
        alias: value.alias,
        name: value.name,
        pet: value.pet,
        petName: value.petName,
      });
      resetLocalNestDraft();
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
          overlay.toast(`小窝「${value.name}」已建好`);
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
      <TopBar title="创建搭子" onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.scrollContent}>
            {!state.connected && state.configured ? <NestIdentityCard busy={state.busy} error={state.error} /> : null}

            {!state.configured ? (
              <StickerCard>
                <AppText variant="callout" tone="secondary">
                  当前未配置搭子测试服务，可先在本机草拟小窝名称与宠物形象。
                </AppText>
              </StickerCard>
            ) : null}

            <StickerCard>
              <View style={styles.cardBody}>
                {error ? (
                  <View style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
                    <AppText variant="caption" tone="danger">
                      {error}
                    </AppText>
                  </View>
                ) : null}

                <NestProfileForm
                  initialName={draft.customized ? draft.name : ''}
                  initialPet={draft.pet}
                  initialPetName={draft.petName}
                  initialAlias={draft.alias}
                  submitLabel={state.connected ? '创建小窝' : '保存本机草稿'}
                  busy={busy}
                  disabled={state.connected && state.offline}
                  helperText={
                    initialProjectId
                      ? '建好小窝后，你可以预览确认再分享所选的个人项目。'
                      : '不必先选项目，创建后可随时邀请朋友或自行添加项目。'
                  }
                  onSubmit={handleCreate}
                />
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
  scrollContent: {
    padding: inset.page,
    gap: space.md,
    paddingBottom: space.giant,
  },
  cardBody: { gap: space.md },
  errorBox: {
    padding: space.sm,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
