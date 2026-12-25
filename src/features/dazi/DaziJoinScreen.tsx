/**
 * 加入小队页（内测手动输入邀请码 → 预览约定与分享范围 → 选择代称并申请）：
 * - 不读取剪贴板，不自动消费邀请；
 * - 申请前明确说明发给发起人的字段，个人项目与历史不上传；
 * - 受邀加入免费。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { aliases, type Alias, type InvitePreview } from '@/domain/dazi/contract';
import { useT } from '@/i18n';
import { daziClient } from '@/services/dazi';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { Chip } from '@/ui/components/Chip';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { daziCopy, describePlanShort, displayAlias } from './copy';
import { SharePreviewCard } from './SharePreviewCard';
import { useDaziState } from './useDaziClient';

export function DaziJoinScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useDaziState();

  const [token, setToken] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [alias, setAlias] = useState<Alias>(aliases[1]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const inspectInvite = async () => {
    const cleaned = token.trim();
    if (!cleaned || loading) return;
    Keyboard.dismiss();
    setLoading(true);
    setErrorText(null);
    try {
      const reply = await daziClient.send({ type: 'preview', token: cleaned });
      if (!reply.preview) {
        setErrorText(t('v1.join.inviteUnavailable'));
        setPreview(null);
      } else {
        setPreview(reply.preview);
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : t('v1.join.inviteUnavailable'));
      setPreview(null);
    } finally {
      setLoading(false);
    }
  };

  const applyToTeam = async () => {
    const cleaned = token.trim();
    if (!cleaned || !preview || loading) return;
    Keyboard.dismiss();
    setLoading(true);
    setErrorText(null);
    try {
      const reply = await daziClient.send({ type: 'apply', token: cleaned, alias });
      overlay.toast(t('v1.join.appliedToast'));
      if (reply.teamId) {
        router.replace(`/dazi/${reply.teamId}`);
      } else {
        router.back();
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : t('v1.join.applyFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={t('v1.join.title')} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.content}>
            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{t('v1.join.inputTitle')}</AppText>
                <AppText variant="caption" tone="secondary">
                  {t('v1.join.inputHint', { freeNote: daziCopy.freeForInvitee })}
                </AppText>
                <TextField
                  value={token}
                  onChangeText={(next) => {
                    setToken(next);
                    if (preview) setPreview(null);
                    if (errorText) setErrorText(null);
                  }}
                  maxLength={256}
                  countFrom={257}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={t('v1.join.inputPlaceholder')}
                  onSubmitEditing={() => void inspectInvite()}
                />
                {errorText ? (
                  <AppText variant="caption" tone="danger">
                    {errorText}
                  </AppText>
                ) : null}
                <CandyButton
                  label={t('v1.join.inspectButton')}
                  variant={preview ? 'secondary' : 'primary'}
                  disabled={!token.trim() || !state.connected || state.offline || loading}
                  loading={loading && !preview}
                  onPress={() => void inspectInvite()}
                />
              </View>
            </StickerCard>

            {preview ? (
              <>
                <StickerCard>
                  <View style={styles.section}>
                    <AppText variant="title3">{t('v1.join.previewTitle')}</AppText>
                    <AppText variant="body">
                      {t('v1.join.ownerAlias', { alias: displayAlias(preview.ownerAlias) })}
                    </AppText>
                    <AppText variant="callout" tone="secondary">
                      {describePlanShort(preview)}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {t('v1.join.previewNote', { freeNote: daziCopy.freeForInvitee })}
                    </AppText>
                  </View>
                </StickerCard>

                <StickerCard>
                  <View style={styles.section}>
                    <AppText variant="title3">{t('v1.join.chooseAliasTitle')}</AppText>
                    <View style={styles.chipWrap}>
                      {aliases.map((item) => (
                        <Chip
                          key={item}
                          label={displayAlias(item)}
                          selected={alias === item}
                          onPress={() => setAlias(item)}
                        />
                      ))}
                    </View>
                    <AppText variant="caption" tone="secondary">
                      {daziCopy.applyDisclosure(alias)}
                    </AppText>
                  </View>
                </StickerCard>

                <SharePreviewCard alias={alias} rule={preview.rule} pet={preview.pet} />

                <CandyButton
                  label={t('v1.join.applyButton')}
                  disabled={loading || state.offline}
                  loading={loading}
                  onPress={() => void applyToTeam()}
                />
              </>
            ) : null}
          </KeyboardScrollView>
        </KeyboardForm>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.lg, paddingBottom: space.giant },
  section: { gap: space.md },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});
