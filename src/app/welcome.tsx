/**
 * 欢迎页（第 1 期 1-1）：首次启动或历史资料缺少昵称时展示。
 * 朵朵弹入挥手，标题、说明、输入框、按钮依次淡入上移（M10）；键盘弹出时朵朵缩小让出空间。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { trustCopy } from '@/copy/common';
import { welcomeCopy, meCopy } from '@/copy/project';
import { normalizeNickname } from '@/domain/nickname';
import { daziTrustCopy, isDaziEnabled } from '@/features/dazi/gate';
import { useT } from '@/i18n';
import { markChangelogSeen } from '@/services/changelogService';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SplitText } from '@/ui/components/SplitText';
import { TextField } from '@/ui/components/TextField';
import { WindowScene } from '@/ui/windowJournal/WindowScene';
import { useMotionReduced } from '@/ui/motion';
import { useKeyboardHeight } from '@/ui/motion/useKeyboardHeight';
import { inset, space } from '@/ui/tokens';

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useT('today');
  const update = usePrefs((s) => s.update);
  const [nickname, setNickname] = useState('');
  const reduced = useMotionReduced();
  const keyboard = useKeyboardHeight();
  const enter = (index: number) => (reduced ? undefined : FadeInDown.delay(200 + index * 80).duration(240));

  const name = normalizeNickname(nickname);
  const start = (recover = false) => {
    if (!name) return;
    markChangelogSeen();
    update({ nickname: name, onboarded: true });
    // 根导航会自动切回首页，找回小窝时再打开账号页。
    if (recover) router.push('/dazi/account?from=welcome');
  };

  return (
    <DotPaper style={{ paddingTop: insets.top }}>
      <KeyboardForm>
        <KeyboardScrollView
          contentContainerStyle={[styles.content, { paddingBottom: keyboard > 0 ? space.md : insets.bottom }]}
        >
          <Animated.View style={{ alignSelf: 'stretch', marginHorizontal: -(inset.page + 8) }}>
            <WindowScene kind="today" maxHeight={keyboard ? 100 : 230} interactive={false} />
          </Animated.View>
          <SplitText text={t('welcome.askName')} variant="title1" align="center" delayMs={140} charStaggerMs={42} />
          <Animated.View entering={enter(1)}>
            <AppText variant="body" tone="secondary" align="center">
              {isDaziEnabled() ? welcomeCopy.message : t('welcome.localMessage')}
            </AppText>
          </Animated.View>
          <Animated.View entering={enter(2)} style={styles.field}>
            <TextField
              accessibilityLabel={t('welcome.nicknameA11y')}
              paper
              value={nickname}
              onChangeText={setNickname}
              maxLength={meCopy.nicknameMax}
              placeholder={welcomeCopy.placeholder}
            />
          </Animated.View>
          <Animated.View entering={enter(3)} style={styles.field}>
            <CandyButton label={welcomeCopy.start} disabled={!name} onPress={() => start()} />
          </Animated.View>
          {isDaziEnabled() ? (
            <CandyButton
              label={t('welcome.recoverNest')}
              variant="text"
              size="sm"
              disabled={!name}
              onPress={() => start(true)}
            />
          ) : null}
          <AppText variant="caption" tone="muted" align="center">
            {isDaziEnabled() ? daziTrustCopy.localWithDazi : trustCopy.localOnly}
          </AppText>
        </KeyboardScrollView>
      </KeyboardForm>
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: inset.page + 8,
    gap: space.lg,
  },
  field: { alignSelf: 'stretch' },
});
