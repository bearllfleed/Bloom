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

import { daziCopy, describePlanShort } from './copy';
import { SharePreviewCard } from './SharePreviewCard';
import { useDaziState } from './useDaziClient';

export function DaziJoinScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const state = useDaziState();

  const [token, setToken] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [alias, setAlias] = useState<Alias>('小雨');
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
        setErrorText('这份邀请已不可用，请让朋友重新邀请');
        setPreview(null);
      } else {
        setPreview(reply.preview);
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : '这份邀请已不可用，请让朋友重新邀请');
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
      overlay.toast('已发出申请，等发起人确认是你');
      if (reply.teamId) {
        router.replace(`/dazi/${reply.teamId}`);
      } else {
        router.back();
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : '申请失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title="加入搭子小队" onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView contentContainerStyle={styles.content}>
            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">输入朋友发来的邀请码</AppText>
                <AppText variant="caption" tone="secondary">
                  内测通过手动粘贴邀请码加入，不会自动读取剪贴板。{daziCopy.freeForInvitee}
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
                  placeholder="粘贴朋友分享的邀请码"
                  onSubmitEditing={() => void inspectInvite()}
                />
                {errorText ? (
                  <AppText variant="caption" tone="danger">
                    {errorText}
                  </AppText>
                ) : null}
                <CandyButton
                  label="查看约定内容"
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
                    <AppText variant="title3">邀请详情</AppText>
                    <AppText variant="body">发起人代称：{preview.ownerAlias}</AppText>
                    <AppText variant="callout" tone="secondary">
                      {describePlanShort(preview)}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {daziCopy.freeForInvitee} · 申请后需由发起人核对熟人，并由全员最终确认才会开始约定。
                    </AppText>
                  </View>
                </StickerCard>

                <StickerCard>
                  <View style={styles.section}>
                    <AppText variant="title3">选择你的队内代称</AppText>
                    <View style={styles.chipWrap}>
                      {aliases.map((item) => (
                        <Chip key={item} label={item} selected={alias === item} onPress={() => setAlias(item)} />
                      ))}
                    </View>
                    <AppText variant="caption" tone="secondary">
                      {daziCopy.applyDisclosure(alias)}
                    </AppText>
                  </View>
                </StickerCard>

                <SharePreviewCard alias={alias} rule={preview.rule} pet={preview.pet} />

                <CandyButton
                  label="申请加入小队"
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
