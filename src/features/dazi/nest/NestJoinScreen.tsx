/**
 * 加入搭子小窝页面（/dazi/join）：
 * 支持通过路由携带或手动输入邀请码，先预览团队与宠物信息、明确隐私范围后再确认加入。
 */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { nestCopy } from './copy';
import { NestJoinForm } from './NestForms';
import { NestIdentityCard } from './NestIdentityCard';
import { useNestState } from './useNestClient';

export interface NestJoinScreenProps {
  initialToken?: string;
}

export function NestJoinScreen({ initialToken }: NestJoinScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const state = useNestState();

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title="加入搭子小窝" onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.scrollContent}>
            {!state.configured ? (
              <StickerCard>
                <View style={styles.stack}>
                  <AppText variant="title3">{nestCopy.unconfiguredTitle}</AppText>
                  <AppText variant="callout" tone="secondary">
                    当前未配置搭子测试服务，无法向服务器校验邀请码。你可以先返回本机小窝草拟名称与宠物。
                  </AppText>
                </View>
              </StickerCard>
            ) : !state.connected ? (
              <NestIdentityCard busy={state.busy} error={state.error} />
            ) : null}

            <StickerCard>
              <NestJoinForm
                initialToken={initialToken}
                offline={state.offline}
                connected={state.connected}
                onJoined={(nestId) => router.replace({ pathname: '/dazi/[id]', params: { id: nestId } })}
              />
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
  stack: { gap: space.sm },
});
