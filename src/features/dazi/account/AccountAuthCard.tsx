/**
 * 搭子邮箱账号登录、注册与找回卡片：
 * - 登录、注册、找回三种模式各自独立（登录不自动注册，找回先确认并使其他设备全部退出，不删旧机本地记录）；
 * - 验证码倒计时、单处错误提示与本地测试环境诚实说明（不会误导用户去收真实邮件）。
 */
import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { useT } from '@/i18n';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { SegmentedControl, type SegmentOption } from '@/ui/components/SegmentedControl';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import {
  CODE_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  accountCopy,
  formatEpochDateTime,
  validateEmail,
  validateVerificationCode,
} from './copy';
import type { AccountAuthPurpose, CodeChallengeState } from './types';
import { accountClient } from './useAccountClient';

export interface AccountAuthCardProps {
  busy: boolean;
  serviceError?: string | null;
  onAuthenticated?: () => void;
}

export function AccountAuthCard({ busy, serviceError, onAuthenticated }: AccountAuthCardProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const [purpose, setPurpose] = useState<AccountAuthPurpose>('auth');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<CodeChallengeState | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [suppressServiceError, setSuppressServiceError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const authModeOptions: readonly SegmentOption<AccountAuthPurpose>[] = [
    { value: 'auth', label: accountCopy.authModeCopy.auth.tab },
    { value: 'recover', label: accountCopy.authModeCopy.recover.tab },
  ];

  const inFlight = busy || submitting;
  const modeCopy = accountCopy.authModeCopy[purpose];

  useEffect(() => {
    if (serviceError) {
      setSuppressServiceError(false);
    }
  }, [serviceError]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  const clearErrors = () => {
    if (localError) setLocalError(null);
    setSuppressServiceError(true);
  };

  const handleModeChange = (next: AccountAuthPurpose) => {
    if (inFlight || next === purpose) return;
    setPurpose(next);
    setChallenge(null);
    setCode('');
    setSecondsLeft(0);
    clearErrors();
  };

  const handleRequestCode = async () => {
    if (inFlight || secondsLeft > 0) return;
    const checked = validateEmail(email);
    if (!checked.valid) {
      setLocalError(checked.error);
      return;
    }
    Keyboard.dismiss();
    clearErrors();
    setSubmitting(true);
    try {
      const res = await accountClient.requestCode(checked.email, purpose);
      setChallenge({
        challengeId: res.challengeId,
        expiresAt: res.expiresAt,
        email: checked.email,
        purpose,
      });
      setSecondsLeft(Math.max(0, Math.ceil(res.retryAfterSeconds)));
      setCode('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('account.authCard.requestCodeFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCode = async () => {
    if (inFlight || !challenge) return;
    const checkedCode = validateVerificationCode(code);
    if (!checkedCode.valid) {
      setLocalError(checkedCode.error);
      return;
    }
    if (purpose === 'recover') {
      const confirmed = await overlay.confirm({
        title: accountCopy.recoverConfirmTitle,
        message: accountCopy.recoverConfirmMessage,
        confirmLabel: t('account.authCard.confirmRecover'),
        cancelLabel: t('common.cancel'),
      });
      if (!confirmed) return;
    }
    Keyboard.dismiss();
    clearErrors();
    setSubmitting(true);
    try {
      await accountClient.verifyCode(challenge.challengeId, checkedCode.code);
      setEmail('');
      setCode('');
      setChallenge(null);
      setSecondsLeft(0);
      onAuthenticated?.();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('account.authCard.verifyFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const shownError = localError ?? (suppressServiceError ? null : serviceError);

  return (
    <StickerCard>
      <View style={styles.root}>
        <AppText variant="title2" accessibilityRole="header">
          {t('account.authCard.header')}
        </AppText>

        <SegmentedControl underline options={authModeOptions} value={purpose} onChange={handleModeChange} />

        <View
          style={[
            styles.noticeBox,
            {
              backgroundColor: purpose === 'recover' ? colors.sunken : colors.accentSofter,
              borderColor: purpose === 'recover' ? colors.warning : colors.hairline,
            },
          ]}
        >
          <Icon
            name={purpose === 'recover' ? 'alert' : 'lock'}
            size={16}
            color={purpose === 'recover' ? colors.warning : colors.link}
          />
          <AppText variant="caption" tone={purpose === 'recover' ? 'warning' : 'secondary'} style={styles.noticeText}>
            {modeCopy.hint}
          </AppText>
        </View>

        <View style={styles.fieldGroup}>
          <AppText variant="callout">{t('account.authCard.emailLabel')}</AppText>
          <TextField
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              clearErrors();
            }}
            editable={!inFlight && !challenge}
            maxLength={EMAIL_MAX_LENGTH}
            countFrom={EMAIL_MAX_LENGTH + 1}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="emailAddress"
            placeholder="name@example.com"
            accessibilityLabel={t('account.authCard.emailA11y')}
            returnKeyType={challenge ? 'next' : 'send'}
            onSubmitEditing={() => {
              if (!challenge) void handleRequestCode();
            }}
          />
        </View>

        {!challenge ? (
          <CandyButton
            label={t('account.authCard.getCode')}
            loading={inFlight}
            disabled={inFlight || !email.trim()}
            onPress={() => void handleRequestCode()}
          />
        ) : (
          <View style={styles.challengeBox}>
            <View style={styles.challengeMeta}>
              <AppText variant="caption" tone="secondary" style={styles.flexText}>
                {t('account.authCard.codeValidUntil', { time: formatEpochDateTime(challenge.expiresAt) })}
              </AppText>
              <CandyButton
                label={t('account.authCard.changeEmail')}
                variant="text"
                size="sm"
                disabled={inFlight}
                onPress={() => {
                  setChallenge(null);
                  setCode('');
                  setSecondsLeft(0);
                  clearErrors();
                }}
              />
            </View>

            <View style={styles.fieldGroup}>
              <AppText variant="callout">{t('account.authCard.codeLabel')}</AppText>
              <TextField
                value={code}
                onChangeText={(text) => {
                  setCode(text);
                  clearErrors();
                }}
                editable={!inFlight}
                maxLength={CODE_MAX_LENGTH}
                countFrom={CODE_MAX_LENGTH + 1}
                keyboardType="number-pad"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="oneTimeCode"
                placeholder={t('account.authCard.codePlaceholder')}
                accessibilityLabel={t('account.authCard.codeA11y')}
                returnKeyType="done"
                onSubmitEditing={() => void handleVerifyCode()}
              />
            </View>

            <CandyButton
              label={modeCopy.submit}
              loading={inFlight}
              disabled={inFlight || !code.trim()}
              onPress={() => void handleVerifyCode()}
            />

            <CandyButton
              label={
                secondsLeft > 0
                  ? t('account.authCard.resendCountdown', { seconds: secondsLeft })
                  : t('account.authCard.resendCode')
              }
              variant="secondary"
              size="md"
              disabled={inFlight || secondsLeft > 0}
              onPress={() => void handleRequestCode()}
            />
          </View>
        )}

        {shownError ? (
          <View
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}
          >
            <AppText variant="caption" tone="danger">
              {shownError}
            </AppText>
          </View>
        ) : null}

        <AppText variant="caption" tone="muted">
          {accountCopy.localTestMailNote}
        </AppText>
      </View>
    </StickerCard>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.md },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    padding: space.sm + 2,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: { flex: 1 },
  fieldGroup: { gap: space.xs },
  challengeBox: { gap: space.sm },
  challengeMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  flexText: { flex: 1 },
  errorBox: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
