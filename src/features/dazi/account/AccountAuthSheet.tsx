/**
 * 搭子按需登录/注册半屏弹窗：
 * - 邮箱验证码登录与注册合并（未注册邮箱自动注册）；
 * - 验证成功后自动继续原操作（建窝 / 预览邀请 / 分享项目 / 进入小窝），取消则停留在原页。
 */
import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';

import { translate, useT } from '@/i18n';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { RoundIconButton } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { CODE_MAX_LENGTH, EMAIL_MAX_LENGTH, validateEmail, validateVerificationCode } from './copy';
import { accountClient } from './useAccountClient';

export interface OpenAccountAuthSheetOptions {
  title?: string;
  onAuthenticated?: () => void;
}

export function openAccountAuthSheet(options: OpenAccountAuthSheetOptions = {}): void {
  overlay.openSheet((close) => (
    <AccountAuthSheetBody
      title={options.title ?? translate('account.authSheet.defaultTitle', { ns: 'dazi' })}
      onAuthenticated={options.onAuthenticated}
      close={close}
    />
  ));
}

function AccountAuthSheetBody({
  title,
  onAuthenticated,
  close,
}: {
  title: string;
  onAuthenticated?: () => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  const handleRequestCode = async () => {
    if (busy || secondsLeft > 0) return;
    const checked = validateEmail(email);
    if (!checked.valid) {
      setError(checked.error);
      return;
    }
    Keyboard.dismiss();
    setError(null);
    setBusy(true);
    try {
      const res = await accountClient.requestCode(checked.email, 'auth');
      setChallengeId(res.challengeId);
      setSecondsLeft(Math.max(0, Math.ceil(res.retryAfterSeconds)));
      setCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('account.authSheet.requestCodeFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (busy || !challengeId) return;
    const checkedCode = validateVerificationCode(code);
    if (!checkedCode.valid) {
      setError(checkedCode.error);
      return;
    }
    Keyboard.dismiss();
    setError(null);
    setBusy(true);
    try {
      await accountClient.verifyCode(challengeId, checkedCode.code);
      close();
      onAuthenticated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('account.authSheet.verifyFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <View style={styles.headSpacer} />
        <AppText variant="title3" style={styles.headTitle} accessibilityRole="header">
          {title}
        </AppText>
        <RoundIconButton icon="close" label={t('common.close')} onPress={close} />
      </View>

      <TextInput
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          if (challengeId) setChallengeId(null);
          if (error) setError(null);
        }}
        editable={!busy}
        maxLength={EMAIL_MAX_LENGTH}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="emailAddress"
        placeholder={t('account.authSheet.emailPlaceholder')}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('account.authSheet.emailA11y')}
        returnKeyType="send"
        onSubmitEditing={() => void handleRequestCode()}
        style={[styles.input, { backgroundColor: colors.sunken, borderColor: colors.hairline, color: colors.text }]}
      />

      <View style={styles.codeRow}>
        <View style={styles.codeInput}>
          <TextInput
            value={code}
            onChangeText={(text) => {
              setCode(text);
              if (error) setError(null);
            }}
            editable={!busy}
            maxLength={CODE_MAX_LENGTH}
            keyboardType="number-pad"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="oneTimeCode"
            placeholder={t('account.authSheet.codePlaceholder')}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('account.authSheet.codeA11y')}
            returnKeyType="done"
            onSubmitEditing={() => void handleVerify()}
            style={[styles.input, { backgroundColor: colors.sunken, borderColor: colors.hairline, color: colors.text }]}
          />
        </View>
        <CandyButton
          label={secondsLeft > 0 ? `${secondsLeft}s` : t('account.authSheet.getCodeShort')}
          variant="secondary"
          size="md"
          disabled={busy || secondsLeft > 0 || !email.trim()}
          onPress={() => void handleRequestCode()}
        />
      </View>

      {error ? (
        <View style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger">
            {error}
          </AppText>
        </View>
      ) : null}

      <CandyButton
        label={t('account.authSheet.continue')}
        loading={busy}
        disabled={busy || !challengeId || !code.trim()}
        onPress={() => void handleVerify()}
      />

      <AppText variant="caption" tone="muted" align="center">
        {t('account.authSheet.autoRegisterHint')}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headSpacer: { width: 40 },
  headTitle: { flex: 1, textAlign: 'center' },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  codeInput: { flex: 1 },
  input: {
    minHeight: 46,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    fontSize: 16,
  },
  errorBox: {
    padding: space.sm,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
