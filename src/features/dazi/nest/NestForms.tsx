/**
 * 搭子小窝核心表单组件：
 * - NestProfileForm：创建 / 编辑 / 本机草拟团队名称（<=12字）、猫狗、宠物名（<=8字）与代称；
 * - NestInviteView：生成一次性 24 小时邀请码、系统分享、复制与撤回；
 * - NestJoinForm：输入邀请码预览小窝信息、隐私告知与选择代称加入。
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';

import { aliases } from '@/domain/dazi/contract';
import type { Alias, Nest, NestInvite, Pet } from '@/domain/dazi/nest';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { Chip } from '@/ui/components/Chip';
import { TextField } from '@/ui/components/TextField';
import { RoundIconButton } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import {
  PET_NAME_MAX,
  RANDOM_PET_NAMES,
  RANDOM_TEAM_NAMES,
  TEAM_NAME_MAX,
  formatBeijingExpiry,
  nestCopy,
  petSpeciesMeta,
  pickRandomChoice,
  validateNestProfile,
} from './copy';
import { MemberAvatar, NestPetIllustration } from './PetScene';

export interface NestProfileFormValue {
  name: string;
  pet: Pet;
  petName: string;
  alias: Alias;
}

export interface NestProfileFormProps {
  initialName?: string;
  initialPet?: Pet;
  initialPetName?: string;
  initialAlias?: Alias;
  showAlias?: boolean;
  submitLabel: string;
  busy?: boolean;
  disabled?: boolean;
  helperText?: string;
  onSubmit: (value: NestProfileFormValue) => Promise<void> | void;
}

export function NestProfileForm({
  initialName = '',
  initialPet = 'cat',
  initialPetName,
  initialAlias = aliases[0],
  showAlias = true,
  submitLabel,
  busy = false,
  disabled = false,
  helperText,
  onSubmit,
}: NestProfileFormProps) {
  const { colors } = useTheme();
  const [name, setName] = useState(initialName);
  const [pet, setPet] = useState<Pet>(initialPet);
  const [petName, setPetName] = useState(initialPetName ?? petSpeciesMeta[initialPet].defaultName);
  const [alias, setAlias] = useState<Alias>(initialAlias);
  const [error, setError] = useState<string | null>(null);

  const selectPet = (nextPet: Pet) => {
    setPet(nextPet);
    if (petName === petSpeciesMeta.cat.defaultName || petName === petSpeciesMeta.dog.defaultName) {
      setPetName(petSpeciesMeta[nextPet].defaultName);
    }
  };

  const handleSubmit = async () => {
    if (busy || disabled) return;
    const validation = validateNestProfile(name, petName);
    if (validation) {
      setError(validation);
      return;
    }
    setError(null);
    await onSubmit({
      name: name.trim(),
      pet,
      petName: petName.trim(),
      alias,
    });
  };

  return (
    <View style={styles.formRoot}>
      <View style={styles.fieldGroup}>
        <AppText variant="callout" style={styles.labelStrong}>
          团队名称
        </AppText>
        <View style={styles.inputWithDice}>
          <View style={styles.flexField}>
            <TextField
              value={name}
              onChangeText={(text) => {
                setName(text);
                if (error) setError(null);
              }}
              maxLength={TEAM_NAME_MAX}
              placeholder="给小窝取个名字（最多 12 字）"
            />
          </View>
          <RoundIconButton
            icon="dice"
            label="随机团队名称"
            onPress={() => {
              setName(pickRandomChoice(RANDOM_TEAM_NAMES, name.trim()));
              if (error) setError(null);
            }}
          />
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <AppText variant="callout" style={styles.labelStrong}>
          选择一起养的宠物
        </AppText>
        <View style={styles.petPickerRow}>
          {(['cat', 'dog'] as const).map((kind) => {
            const selected = pet === kind;
            return (
              <Pressable
                key={kind}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={petSpeciesMeta[kind].species}
                onPress={() => selectPet(kind)}
                style={[
                  styles.petOptionCard,
                  {
                    backgroundColor: selected ? colors.accentSofter : colors.sunken,
                    borderColor: selected ? colors.accent : colors.hairline,
                  },
                ]}
              >
                <NestPetIllustration pet={kind} size={92} showBody />
                <AppText variant="callout" tone={selected ? 'link' : 'primary'} style={styles.labelStrong}>
                  {petSpeciesMeta[kind].species}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <AppText variant="callout" style={styles.labelStrong}>
          宠物名字
        </AppText>
        <View style={styles.inputWithDice}>
          <View style={styles.flexField}>
            <TextField
              value={petName}
              onChangeText={(text) => {
                setPetName(text);
                if (error) setError(null);
              }}
              maxLength={PET_NAME_MAX}
              placeholder="宠物名字（最多 8 字）"
            />
          </View>
          <RoundIconButton
            icon="dice"
            label="随机宠物名字"
            onPress={() => {
              setPetName(pickRandomChoice(RANDOM_PET_NAMES, petName.trim()));
              if (error) setError(null);
            }}
          />
        </View>
      </View>

      {showAlias ? (
        <View style={styles.fieldGroup}>
          <AppText variant="callout" style={styles.labelStrong}>
            我在小窝里的代称
          </AppText>
          <View style={styles.chipWrap}>
            {aliases.map((item) => (
              <Chip key={item} label={item} selected={alias === item} onPress={() => setAlias(item)} />
            ))}
          </View>
        </View>
      ) : null}

      {helperText ? (
        <AppText variant="caption" tone="muted">
          {helperText}
        </AppText>
      ) : null}

      {error ? (
        <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger">
            {error}
          </AppText>
        </View>
      ) : null}

      <CandyButton label={submitLabel} loading={busy} disabled={busy || disabled} onPress={() => handleSubmit()} />
    </View>
  );
}

export interface NestInviteViewProps {
  nest: Nest;
  offline: boolean;
  onClose?: () => void;
}

export function NestInviteView({ nest, offline, onClose }: NestInviteViewProps) {
  const { colors } = useTheme();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestToken = async () => {
    if (busy || offline) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await nestClient.send({ type: 'invite', nestId: nest.id });
      if (reply.token) {
        setToken(reply.token);
      } else {
        setError('未获取到邀请码，请稍后重试');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成邀请码失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!offline) {
      void requestToken();
    }
    // 仅在打开当前小窝邀请页且在线时生成一次新码
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nest.id]);

  const shareToken = async () => {
    if (!token) return;
    const inviteLink = `bloom://dazi/join?token=${encodeURIComponent(token)}`;
    try {
      await Share.share({
        message: `我在 Bloom「${nest.name}」小窝养了「${nest.petName}」，一起来各自打卡吧！\n点击打开加入（先预览再确认）：${inviteLink}\n若无法直接打开，请前往 Bloom → 搭子 → 输入邀请码：\n${token}`,
      });
    } catch {
      overlay.toast('已取消分享');
    }
  };

  const revokeToken = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await nestClient.send({ type: 'revokeInvite', nestId: nest.id });
      setToken(null);
      overlay.toast('已撤回当前邀请码');
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤回失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.formRoot}>
      <View style={[styles.previewCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
        <NestPetIllustration pet={nest.pet} size={96} showBody />
        <AppText variant="title2" numberOfLines={1}>
          {nest.name}
        </AppText>
        <AppText variant="caption" tone="secondary" align="center">
          {nest.petName} 等朋友来，一起做喜欢的事。
        </AppText>

        {token ? (
          <View style={styles.tokenBox}>
            <AppText
              variant="numberL"
              tone="link"
              selectable
              style={styles.tokenText}
              accessibilityLabel={`邀请码 ${token}`}
            >
              {token}
            </AppText>
            <AppText variant="caption" tone="secondary" align="center">
              长按上方邀请码即可复制
            </AppText>
          </View>
        ) : (
          <AppText variant="caption" tone="muted" align="center">
            {offline ? '当前离线，连网后可生成新邀请码' : busy ? '正在生成邀请码…' : '暂未生成新邀请码'}
          </AppText>
        )}
      </View>

      <AppText variant="caption" tone="muted">
        {nestCopy.inviteRuleHint}
      </AppText>

      {error ? (
        <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger">
            {error}
          </AppText>
        </View>
      ) : null}

      {token ? (
        <CandyButton label="系统分享" disabled={busy || offline} onPress={() => void shareToken()} />
      ) : (
        <CandyButton
          label={busy ? '生成中…' : '生成邀请码'}
          loading={busy}
          disabled={busy || offline}
          onPress={() => void requestToken()}
        />
      )}

      <CandyButton
        label="撤回当前邀请码"
        variant="secondary"
        disabled={busy || offline}
        onPress={() => void revokeToken()}
      />

      {onClose ? <CandyButton label="稍后再说" variant="text" onPress={onClose} /> : null}
    </View>
  );
}

export interface NestJoinFormProps {
  initialToken?: string;
  offline: boolean;
  connected: boolean;
  onJoined: (nestId: string) => void;
}

interface PreviewMatch {
  token: string;
  invite: NestInvite;
}

export function NestJoinForm({ initialToken = '', offline, connected, onJoined }: NestJoinFormProps) {
  const { colors } = useTheme();
  const [token, setToken] = useState(initialToken);
  const [alias, setAlias] = useState<Alias>(aliases[1] ?? aliases[0]);
  const [previewMatch, setPreviewMatch] = useState<PreviewMatch | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyJoin, setBusyJoin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const previewSeqRef = useRef(0);
  const latestInputRef = useRef(initialToken);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handlePreview = async (rawToken = latestInputRef.current) => {
    const targetToken = rawToken.trim();
    if (!targetToken || busyJoin) return;
    if (!connected) {
      setError('请先连接搭子测试身份后再查看邀请');
      return;
    }
    if (offline) {
      setError('当前离线，连网后才能查看邀请内容');
      return;
    }
    const reqSeq = ++previewSeqRef.current;
    setBusyPreview(true);
    setError(null);
    try {
      const reply = await nestClient.send({ type: 'preview', token: targetToken });
      if (!mountedRef.current || reqSeq !== previewSeqRef.current || latestInputRef.current.trim() !== targetToken) {
        return;
      }
      if (!reply.preview) {
        setPreviewMatch(null);
        setError('未找到有效邀请，请核对邀请码');
        return;
      }
      setPreviewMatch({ token: targetToken, invite: reply.preview });
    } catch (err) {
      if (!mountedRef.current || reqSeq !== previewSeqRef.current || latestInputRef.current.trim() !== targetToken) {
        return;
      }
      setPreviewMatch(null);
      setError(err instanceof Error ? err.message : '邀请码无效或已过期');
    } finally {
      if (mountedRef.current && reqSeq === previewSeqRef.current) {
        setBusyPreview(false);
      }
    }
  };

  useEffect(() => {
    const trimmed = initialToken.trim();
    latestInputRef.current = initialToken;
    setToken(initialToken);
    if (!trimmed) {
      previewSeqRef.current += 1;
      setPreviewMatch(null);
      setBusyPreview(false);
      return;
    }
    if (connected && !offline) {
      void handlePreview(initialToken);
    }
    // 路由携带邀请码进入或连接恢复后，按最新 initialToken 发起预览
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialToken, connected, offline]);

  const handleJoin = async () => {
    if (!previewMatch || busyJoin || busyPreview) return;
    if (previewMatch.token !== latestInputRef.current.trim()) {
      setPreviewMatch(null);
      setError('邀请码已修改，请重新查看邀请内容');
      return;
    }
    const boundToken = previewMatch.token;
    const boundName = previewMatch.invite.name;
    setBusyJoin(true);
    setError(null);
    try {
      const reply = await nestClient.send({ type: 'join', token: boundToken, alias });
      if (!mountedRef.current) return;
      const targetId = reply.nestId;
      if (targetId) {
        overlay.toast(`欢迎加入「${boundName}」`);
        onJoined(targetId);
      } else {
        setError('加入后未返回小窝信息，请刷新后查看');
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : '加入失败，请稍后重试');
      }
    } finally {
      if (mountedRef.current) {
        setBusyJoin(false);
      }
    }
  };

  const activePreview = previewMatch && previewMatch.token === token.trim() ? previewMatch.invite : null;

  return (
    <View style={styles.formRoot}>
      <View style={styles.fieldGroup}>
        <AppText variant="callout" style={styles.labelStrong}>
          邀请码
        </AppText>
        <TextField
          value={token}
          onChangeText={(text) => {
            latestInputRef.current = text;
            previewSeqRef.current += 1;
            setBusyPreview(false);
            setToken(text);
            if (previewMatch && text.trim() !== previewMatch.token) {
              setPreviewMatch(null);
            }
            if (error) setError(null);
          }}
          maxLength={64}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          placeholder="输入朋友发来的邀请码（区分大小写）"
          onSubmitEditing={() => void handlePreview()}
        />
      </View>

      {error ? (
        <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger">
            {error}
          </AppText>
        </View>
      ) : null}

      {!activePreview ? (
        <CandyButton
          label={busyPreview ? '查看中…' : '查看邀请'}
          loading={busyPreview}
          disabled={!token.trim() || busyPreview || busyJoin || !connected || offline}
          onPress={() => void handlePreview()}
        />
      ) : (
        <View style={styles.formRoot}>
          <View style={[styles.previewCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
            <NestPetIllustration pet={activePreview.pet} size={96} showBody />
            <AppText variant="title2" numberOfLines={1}>
              {activePreview.name}
            </AppText>
            <View style={styles.ownerRow}>
              <MemberAvatar memberId={`owner:${activePreview.ownerAlias}`} alias={activePreview.ownerAlias} size={26} />
              <AppText variant="callout" tone="secondary">
                {activePreview.ownerAlias} 和 {activePreview.petName} 等你加入
              </AppText>
            </View>
            <AppText variant="caption" tone="muted">
              有效期至 {formatBeijingExpiry(activePreview.expiresAt)}
            </AppText>
          </View>

          <AppText variant="caption" tone="secondary">
            {nestCopy.joinDisclosure}
          </AppText>

          <View style={styles.fieldGroup}>
            <AppText variant="callout" style={styles.labelStrong}>
              选择我在小窝中的代称
            </AppText>
            <View style={styles.chipWrap}>
              {aliases.map((item) => (
                <Chip key={item} label={item} selected={alias === item} onPress={() => setAlias(item)} />
              ))}
            </View>
          </View>

          <CandyButton
            label={busyJoin ? '加入中…' : `以「${alias}」的身份加入`}
            loading={busyJoin}
            disabled={busyJoin || busyPreview || offline}
            onPress={() => void handleJoin()}
          />
          <CandyButton
            label="换一个邀请码"
            variant="text"
            onPress={() => {
              previewSeqRef.current += 1;
              setBusyPreview(false);
              setPreviewMatch(null);
              setError(null);
            }}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  formRoot: { gap: space.md },
  fieldGroup: { gap: space.sm },
  labelStrong: { fontWeight: '600' },
  inputWithDice: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flexField: { flex: 1 },
  petPickerRow: { flexDirection: 'row', gap: space.md },
  petOptionCard: {
    flex: 1,
    borderRadius: radius.card,
    borderWidth: 1.5,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    gap: space.xs,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  previewCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: inset.card,
    alignItems: 'center',
    gap: space.sm,
  },
  tokenBox: { alignItems: 'center', gap: space.xs, marginTop: space.xs },
  tokenText: { letterSpacing: 2 },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  errorBanner: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
