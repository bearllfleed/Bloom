/**
 * 搭子小窝独立路由壳屏幕（供 /dazi 与 /dazi/[id] 使用）：
 * 提供 TopBar 返回、有小窝时展示消息铃铛与更多菜单，内部委托给 NestHome 组件。
 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { DotPaper } from '@/ui/components/DotPaper';
import { RoundIconButton } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';

import { useSeenMessageCheck } from './localDraft';
import { NestHome } from './NestHome';
import { useNestState } from './useNestClient';

export interface NestHomeScreenProps {
  inbox?: boolean;
  welcome?: boolean;
  initialNestId?: string;
  pendingShareProjectId?: string;
}

export function NestHomeScreen({ inbox, welcome, initialNestId, pendingShareProjectId }: NestHomeScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useNestState();
  const isSeen = useSeenMessageCheck();
  const [action, setAction] = useState<'menu' | 'inbox' | undefined>(undefined);
  const [actionKey, setActionKey] = useState(0);

  const showNestActions = state.connected && state.nests.length > 0;
  const hasUnread =
    showNestActions &&
    state.nests.some((nest) => nest.messages.some((message) => !message.read && !isSeen(message.id)));

  const triggerAction = (next: 'menu' | 'inbox') => {
    setAction(next);
    setActionKey((prev) => prev + 1);
  };

  useEffect(() => {
    if (!inbox || !state.connected || state.busy) return;
    router.setParams({ inbox: undefined });
    triggerAction('inbox');
  }, [inbox, state.connected, state.busy, router]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <DotPaper>
        <NestHome
          backButton={<RoundIconButton icon="back" label={t('common.back')} onPress={() => router.back()} />}
          topInset={insets.top}
          showInlineHeader
          hasUnreadMessages={hasUnread}
          onPressInbox={() => triggerAction('inbox')}
          onPressMenu={() => triggerAction('menu')}
          initialNestId={initialNestId}
          welcome={welcome}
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
});
