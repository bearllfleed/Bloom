/**
 * 搭子一级页签视图（docs/window-journal/daily.jpg 右图）：
 * 集成顶部窝名、未读消息信封、更多菜单、悬浮底栏留白与点击我的项目回到今日。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTodayStore } from '@/stores/todayStore';
import { DotPaper } from '@/ui/components/DotPaper';

import { markMessagesSeen, useSeenMessageCheck } from './localDraft';
import { NestHome } from './NestHome';
import { useNestState } from './useNestClient';

export function NestTabView() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ nestId?: string }>();
  const state = useNestState();
  const isSeen = useSeenMessageCheck();
  const [action, setAction] = useState<'menu' | 'inbox' | undefined>(undefined);
  const [actionKey, setActionKey] = useState(0);

  const hasUnread =
    state.connected &&
    state.nests.some((nest) => nest.messages.some((message) => !message.read && !isSeen(message.id)));

  const handleInbox = useCallback(() => {
    if (!state.accountMode) {
      const ids = state.nests.flatMap((n) => n.messages.map((m) => m.id));
      if (ids.length > 0) markMessagesSeen(ids);
    }
    setAction('inbox');
    setActionKey((k) => k + 1);
  }, [state.accountMode, state.nests]);

  const handleMenu = useCallback(() => {
    setAction('menu');
    setActionKey((k) => k + 1);
  }, []);

  return (
    <DotPaper style={styles.root}>
      <NestHome
        initialNestId={typeof params.nestId === 'string' ? params.nestId : undefined}
        inTabBar
        topInset={insets.top}
        showInlineHeader
        hasUnreadMessages={hasUnread}
        onPressInbox={handleInbox}
        onPressMenu={handleMenu}
        action={action}
        actionKey={actionKey}
        onGoToProject={(projectId) => {
          useTodayStore.getState().focusOn(projectId);
          router.navigate('/');
        }}
      />
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
