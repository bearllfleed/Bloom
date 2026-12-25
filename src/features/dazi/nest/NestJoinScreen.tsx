/**
 * 加入搭子小窝页面（/dazi/join）：
 * 支持链接携带或手动输入邀请码，未登录时按需登录并保留邀请码，预览后一键加入。
 */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { NestJoinForm } from './NestForms';
import { useNestState } from './useNestClient';

export interface NestJoinScreenProps {
  initialToken?: string;
}

export function NestJoinScreen({ initialToken }: NestJoinScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useNestState();

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={t('nest.join.title')} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.scrollContent}>
            <NestJoinForm
              initialToken={initialToken}
              offline={state.offline}
              connected={state.connected}
              onJoined={(nestId) => router.replace({ pathname: '/dazi/[id]', params: { id: nestId, welcome: '1' } })}
              onCancel={() => router.back()}
            />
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
});
