/**
 * 搭子 V2 测试身份连接卡片：
 * 说明本机个人数据与小窝汇总分享边界，支持安全输入测试身份码并调用 nestClient.connect。
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';

import { useT } from '@/i18n';
import { nestClient } from '@/services/dazi/nestClient';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { nestCopy } from './copy';

export interface NestIdentityCardProps {
  busy: boolean;
  error?: string;
  compact?: boolean;
  onConnected?: () => void;
}

export function NestIdentityCard({ busy, error, compact = false, onConnected }: NestIdentityCardProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const [code, setCode] = useState('');
  const [hidden, setHidden] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);

  if (nestClient.getState().accountMode)
    return (
      <StickerCard>
        <View style={styles.root}>
          <AppText variant="title3">{t('nest.identity.title')}</AppText>
          <AppText variant="callout" tone="secondary">
            {t('nest.identity.body')}
          </AppText>
          <CandyButton label={t('nest.identity.signInButton')} onPress={() => router.push('/dazi/account')} />
        </View>
      </StickerCard>
    );
  const submit = async () => {
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    Keyboard.dismiss();
    setLocalError(null);
    try {
      await nestClient.connect(trimmed);
      setCode('');
      onConnected?.();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('nest.identity.connectFailed'));
    }
  };

  const shownError = localError ?? error;

  const content = (
    <View style={styles.root}>
      {!compact ? <AppText variant="title2">{nestCopy.connectTitle}</AppText> : null}
      <AppText variant="callout" tone="secondary">
        {nestCopy.connectPrivacy}
      </AppText>

      <View style={styles.labelRow}>
        <AppText variant="callout">{nestCopy.connectCodeLabel}</AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? t('nest.identity.showCodeA11y') : t('nest.identity.hideCodeA11y')}
          hitSlop={8}
          onPress={() => setHidden((prev) => !prev)}
        >
          <AppText variant="caption" tone="link">
            {hidden ? t('common.show') : t('common.hide')}
          </AppText>
        </Pressable>
      </View>

      <TextField
        value={code}
        onChangeText={(text) => {
          setCode(text);
          if (localError) setLocalError(null);
        }}
        maxLength={128}
        countFrom={129}
        secureTextEntry={hidden}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
        placeholder={nestCopy.connectCodePlaceholder}
        onSubmitEditing={() => void submit()}
      />

      <AppText variant="caption" tone="muted">
        {nestCopy.connectCodeHint}
      </AppText>

      {shownError ? (
        <View style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger">
            {shownError}
          </AppText>
        </View>
      ) : null}

      <CandyButton
        label={busy ? nestCopy.connecting : nestCopy.connectAction}
        loading={busy}
        disabled={!code.trim() || busy}
        onPress={() => void submit()}
      />
    </View>
  );

  if (compact) return content;
  return <StickerCard>{content}</StickerCard>;
}

const styles = StyleSheet.create({
  root: { gap: space.md },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  errorBox: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
