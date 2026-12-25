/**
 * 内测身份连接卡片：
 * 登录前明确解释个人记录留本机与约定同步范围；测试身份码支持安全输入与显隐切换，不回显敏感信息。
 */
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';

import { useT } from '@/i18n';
import { daziClient } from '@/services/dazi';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

import { daziCopy } from './copy';

export interface IdentityConnectCardProps {
  busy: boolean;
  error?: string;
}

export function IdentityConnectCard({ busy, error }: IdentityConnectCardProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const [code, setCode] = useState('');
  const [hidden, setHidden] = useState(true);

  const submit = async () => {
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    Keyboard.dismiss();
    try {
      await daziClient.connect(trimmed);
      setCode('');
    } catch {
      // 错误状态由 daziClient.getState().error 统一展示
    }
  };

  return (
    <StickerCard>
      <View style={styles.root}>
        <AppText variant="title2">{daziCopy.connectTitle}</AppText>
        <AppText variant="body" tone="secondary">
          {daziCopy.connectPrivacy}
        </AppText>

        <View style={styles.labelRow}>
          <AppText variant="callout">{daziCopy.connectCodeLabel}</AppText>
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
          onChangeText={setCode}
          maxLength={128}
          countFrom={129}
          secureTextEntry={hidden}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          placeholder={daziCopy.connectCodePlaceholder}
          onSubmitEditing={() => void submit()}
        />

        <AppText variant="caption" tone="muted">
          {daziCopy.connectCodeHint}
        </AppText>

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
            <AppText variant="caption" tone="danger">
              {error}
            </AppText>
          </View>
        ) : null}

        <CandyButton
          label={busy ? daziCopy.connecting : daziCopy.connectAction}
          loading={busy}
          disabled={!code.trim() || busy}
          onPress={() => void submit()}
        />
      </View>
    </StickerCard>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.md },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  errorBox: {
    padding: space.sm,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
