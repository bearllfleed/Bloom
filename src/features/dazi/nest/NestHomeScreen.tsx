/**
 * 搭子小窝独立路由壳屏幕（供 /dazi 与 /dazi/[id] 使用）：
 * 提供 TopBar 返回、消息铃铛与菜单按钮，内部委托给 NestHome 组件。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountEntryBanner } from '@/features/dazi/account/AccountEntryBanner';
import { isDaziEnabled } from '@/features/dazi/gate';
import { DotPaper } from '@/ui/components/DotPaper';
import { RoundIconButton, TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { nestCopy } from './copy';
import { useSeenMessageCheck } from './localDraft';
import { NestHome } from './NestHome';
import { useNestState } from './useNestClient';

export interface NestHomeScreenProps {
  initialNestId?: string;
  pendingShareProjectId?: string;
}

export function NestHomeScreen({ initialNestId, pendingShareProjectId }: NestHomeScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const state = useNestState();
  const isSeen = useSeenMessageCheck();
  const [action, setAction] = useState<'menu' | 'inbox' | undefined>(undefined);
  const [actionKey, setActionKey] = useState(0);

  const hasUnread = state.connected && state.nests.some((nest) => nest.messages.some((message) => !isSeen(message.id)));

  const triggerAction = (next: 'menu' | 'inbox') => {
    setAction(next);
    setActionKey((prev) => prev + 1);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar
        title={nestCopy.title}
        onBack={() => router.back()}
        right={
          <>
            <View style={styles.bellWrap}>
              <RoundIconButton icon="bell" label="搭子消息" onPress={() => triggerAction('inbox')} />
              {hasUnread ? <View style={[styles.unreadDot, { backgroundColor: colors.danger }]} /> : null}
            </View>
            <RoundIconButton icon="plus" label="搭子菜单" onPress={() => triggerAction('menu')} />
          </>
        }
      />
      <DotPaper>
        {isDaziEnabled() ? (
          <View style={styles.accountBannerWrap}>
            <AccountEntryBanner onPress={() => router.push('/dazi/account')} />
          </View>
        ) : null}
        <NestHome
          initialNestId={initialNestId}
          action={action}
          actionKey={actionKey}
          pendingShareProjectId={pendingShareProjectId}
          onGoToProject={(projectId) => router.push(`/project/${projectId}`)}
        />
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bellWrap: { position: 'relative' },
  unreadDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  accountBannerWrap: {
    paddingHorizontal: inset.page,
    paddingTop: space.sm,
  },
});
