/**
 * 搭子小窝核心表单组件：
 * - NestProfileForm：零必填建窝 / 编辑小窝（自动随机小窝名、默认小猫、宠物名，无代称字段）；
 * - NestInviteView：仅创建者使用的邀请生成、系统分享与撤回；
 * - NestJoinForm：预览邀请并一键加入（无代称选择，支持未登录按需登录并保留邀请码）。
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';

import type { Nest, NestInvite, Pet } from '@/domain/dazi/nest';
import { openAccountAuthSheet } from '@/features/dazi/account/AccountAuthSheet';
import { useT } from '@/i18n';
import { ProButton, nestEntry } from '@/features/membership/entry';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { feedback } from '@/platform/feedback';
import { WindowScene } from '@/ui/windowJournal/WindowScene';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { UnderlineTabs } from '@/ui/components/UnderlineTabs';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space, type } from '@/ui/tokens';
import { SketchBox, SketchButton, SketchInputBox, useSketchPalette } from '@/ui/windowJournal/SketchPrimitives';

import {
  PET_NAME_MAX,
  RANDOM_PET_NAMES,
  RANDOM_TEAM_NAMES,
  TEAM_NAME_MAX,
  inviteShareContent,
  nestCopy,
  petSpeciesMeta,
  pickRandomChoice,
  validateNestProfile,
} from './copy';
import { normalizeInviteCode } from './inviteLinks';

export interface NestProfileFormValue {
  name: string;
  pet: Pet;
  petName: string;
}

export interface NestProfileFormProps {
  fullPage?: boolean;
  initialName?: string;
  initialPet?: Pet;
  initialPetName?: string;
  submitLabel: string;
  busy?: boolean;
  disabled?: boolean;
  helperText?: string;
  onSubmit: (value: NestProfileFormValue) => Promise<void> | void;
}

function NameField({
  label,
  value,
  maxLength,
  focused,
  onFocusChange,
  onChange,
  choices,
}: {
  label: string;
  value: string;
  maxLength: number;
  focused: boolean;
  onFocusChange: (focused: boolean) => void;
  onChange: (value: string) => void;
  choices: readonly string[];
}) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  return (
    <View>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
      <View style={[styles.inputWithDice, { borderBottomColor: focused ? colors.primary : colors.hairline }]}>
        <TextInput
          accessibilityLabel={label}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
          value={value}
          onChangeText={onChange}
          returnKeyType="done"
          maxLength={maxLength}
          placeholder={label}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          style={[type.title2, styles.input, { color: colors.text, minHeight: 50 }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('nest.forms.randomFieldA11y', { label })}
          style={({ pressed }) => [styles.dice, pressed && { opacity: 0.55 }]}
          onPress={() => {
            const next = pickRandomChoice(choices, value.trim());
            if (next === value) return;
            feedback.select();
            onChange(next);
          }}
        >
          <Icon name="dice" size={22} color={colors.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}

export function NestProfileForm({
  initialName,
  fullPage = false,
  initialPet = 'cat',
  initialPetName,
  submitLabel,
  busy = false,
  disabled = false,
  helperText,
  onSubmit,
}: NestProfileFormProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { width, height } = useWindowDimensions();
  const [name, setName] = useState(() => initialName?.trim() || RANDOM_TEAM_NAMES[0]);
  const [pet, setPet] = useState<Pet>(initialPet);
  const [petName, setPetName] = useState(() => initialPetName?.trim() || petSpeciesMeta[initialPet].defaultName);
  const [error, setError] = useState<string | null>(null);

  const [focusedField, setFocusedField] = useState<'petName' | 'name' | null>(null);
  const typing = focusedField !== null;
  const manualName = useRef(!!initialPetName);
  const selectPet = (nextPet: Pet) => {
    if (nextPet === pet) return;
    feedback.select();
    setPet(nextPet);
    if (!manualName.current) {
      setPetName(petSpeciesMeta[nextPet].defaultName);
    }
  };

  const handleSubmit = async () => {
    if (busy || disabled) return;
    const validation = validateNestProfile(name, petName);
    if (validation) {
      feedback.error('nest-name');
      setError(validation);
      return;
    }
    setError(null);
    await onSubmit({
      name: name.trim(),
      pet,
      petName: petName.trim(),
    });
  };

  return (
    <View style={[styles.formRoot, fullPage && { flexGrow: 1, gap: 22 }]}>
      <View style={styles.fieldGroup}>
        <View
          style={{ marginHorizontal: fullPage ? -inset.page : 0, overflow: 'hidden', borderRadius: fullPage ? 0 : 12 }}
        >
          <WindowScene
            kind={pet === 'cat' ? 'nest' : 'dog'}
            interactive={false}
            height={fullPage && !typing ? Math.round(Math.min(width * 0.62, height * 0.3, 300)) : undefined}
            maxHeight={125}
          />
        </View>
        <UnderlineTabs<Pet>
          layout="equal"
          value={pet}
          options={[
            { value: 'cat', label: petSpeciesMeta.cat.species },
            { value: 'dog', label: petSpeciesMeta.dog.species },
          ]}
          onChange={selectPet}
          style={styles.petTabs}
        />
      </View>
      <NameField
        label={t('nest.forms.petNameLabel')}
        value={petName}
        maxLength={PET_NAME_MAX}
        choices={RANDOM_PET_NAMES}
        focused={focusedField === 'petName'}
        onFocusChange={(focused) => setFocusedField((prev) => (focused ? 'petName' : prev === 'petName' ? null : prev))}
        onChange={(text) => {
          manualName.current = true;
          setPetName(text);
          setError(null);
        }}
      />
      <NameField
        label={t('nest.forms.nestNameLabel')}
        value={name}
        maxLength={TEAM_NAME_MAX}
        choices={RANDOM_TEAM_NAMES}
        focused={focusedField === 'name'}
        onFocusChange={(focused) => setFocusedField((prev) => (focused ? 'name' : prev === 'name' ? null : prev))}
        onChange={(text) => {
          setName(text);
          setError(null);
        }}
      />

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

      {!fullPage && pet !== initialPet ? (
        <AppText variant="caption" tone="secondary">
          {t('nest.forms.petChangeNotice')}
        </AppText>
      ) : null}
      {fullPage ? <View style={{ flexGrow: 1 }} /> : null}
      <SketchButton
        label={submitLabel}
        loading={busy}
        disabled={busy || disabled}
        onPress={() => void handleSubmit()}
      />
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
  const { t } = useT('dazi');
  const sketch = useSketchPalette();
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
        setError(t('nest.forms.noTokenRetry'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('nest.forms.inviteGenerateFailed'));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!offline) {
      void requestToken();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nest.id]);

  const shareToken = async () => {
    if (!token) return;
    try {
      await Share.share({
        ...inviteShareContent(nest, token, Platform.OS),
      });
    } catch {
      overlay.toast(t('nest.forms.shareCancelled'));
    }
  };

  const revokeToken = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await nestClient.send({ type: 'revokeInvite', nestId: nest.id });
      setToken(null);
      overlay.toast(t('nest.forms.inviteRevoked'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('nest.forms.revokeFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.formRoot}>
      <View style={styles.previewCard}>
        <View style={{ alignSelf: 'stretch', overflow: 'hidden', borderRadius: 14 }}>
          <WindowScene kind={nest.pet === 'dog' ? 'dog' : 'nest'} maxHeight={159} interactive={false} />
        </View>
        <AppText variant="title2" numberOfLines={1}>
          {nest.name}
        </AppText>

        {token ? (
          <SketchBox radius={14} seed={123} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.tokenBox}>
            <AppText
              variant="numberL"
              tone="link"
              selectable
              style={styles.tokenText}
              accessibilityLabel={t('nest.forms.inviteCodeA11y', { token })}
            >
              {token}
            </AppText>
            <AppText variant="caption" tone="muted" align="center">
              {t('nest.forms.longPressCopyHint', { rule: nestCopy.inviteRuleHint })}
            </AppText>
          </SketchBox>
        ) : (
          <AppText variant="caption" tone="muted" align="center">
            {offline
              ? t('nest.forms.offlineCannotInvite')
              : busy
                ? t('nest.forms.generatingInvite')
                : t('nest.forms.inviteRevokedState')}
          </AppText>
        )}
      </View>

      {error ? (
        <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger">
            {error}
          </AppText>
        </View>
      ) : null}

      {token ? (
        <SketchButton
          label={t('nest.forms.shareToFriends')}
          disabled={busy || offline}
          onPress={() => void shareToken()}
        />
      ) : (
        <SketchButton
          label={busy ? t('nest.forms.generatingShort') : t('nest.forms.generateNewInvite')}
          loading={busy}
          disabled={busy || offline}
          onPress={() => void requestToken()}
        />
      )}

      {token ? (
        <CandyButton
          label={t('nest.forms.revokeInvite')}
          variant="secondary"
          disabled={busy || offline}
          onPress={() => void revokeToken()}
        />
      ) : null}

      {onClose ? <CandyButton label={t('common.close')} variant="text" onPress={onClose} /> : null}
    </View>
  );
}

export interface NestJoinFormProps {
  initialToken?: string;
  offline: boolean;
  connected: boolean;
  onJoined: (nestId: string) => void;
  onCancel?: () => void;
}

interface PreviewMatch {
  token: string;
  invite: NestInvite;
}

export function NestJoinForm({ initialToken = '', offline, connected, onJoined, onCancel }: NestJoinFormProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const nickname = usePrefs((s) => s.nickname).trim();
  const normalizedInitialToken = normalizeInviteCode(initialToken);
  const [token, setToken] = useState(normalizedInitialToken);
  const [tokenFocused, setTokenFocused] = useState(false);
  const [previewMatch, setPreviewMatch] = useState<PreviewMatch | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyJoin, setBusyJoin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const previewSeqRef = useRef(0);
  const latestInputRef = useRef(normalizedInitialToken);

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
      if (nestClient.getState().accountMode) {
        openAccountAuthSheet({
          title: t('nest.forms.authToPreview'),
        });
        return;
      }
      setError(t('nest.forms.loginFirst'));
      return;
    }
    if (offline) {
      setError(t('nest.forms.offlineCannotPreview'));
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
        setError(t('nest.forms.inviteInvalidCheck'));
        return;
      }
      setPreviewMatch({ token: targetToken, invite: reply.preview });
    } catch (err) {
      if (!mountedRef.current || reqSeq !== previewSeqRef.current || latestInputRef.current.trim() !== targetToken) {
        return;
      }
      setPreviewMatch(null);
      setError(err instanceof Error ? err.message : t('nest.forms.inviteInvalidExpired'));
    } finally {
      if (mountedRef.current && reqSeq === previewSeqRef.current) {
        setBusyPreview(false);
      }
    }
  };

  useEffect(() => {
    const normalized = normalizeInviteCode(initialToken);
    const trimmed = normalized.trim();
    latestInputRef.current = normalized;
    setToken(normalized);
    if (!trimmed) {
      previewSeqRef.current += 1;
      setPreviewMatch(null);
      setBusyPreview(false);
      return;
    }
    if (connected && !offline) {
      void handlePreview(normalized);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialToken, connected, offline]);

  const handleJoin = async () => {
    if (!previewMatch || busyJoin || busyPreview) return;
    if (previewMatch.token !== latestInputRef.current.trim()) {
      setPreviewMatch(null);
      setError(t('nest.forms.inviteCodeModified'));
      return;
    }
    const boundToken = previewMatch.token;
    const boundName = previewMatch.invite.name;
    setBusyJoin(true);
    setError(null);
    try {
      const reply = await nestClient.send({
        type: 'join',
        token: boundToken,
        ...(nickname ? { nickname } : {}),
      });
      if (!mountedRef.current) return;
      const targetId = reply.nestId;
      if (targetId) {
        overlay.toast(t('nest.forms.welcomeJoinedToast', { name: boundName }));
        feedback.mutateSuccess();
        onJoined(targetId);
      } else {
        setError(t('nest.forms.joinedNoNestInfo'));
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : t('nest.forms.joinFailed'));
      }
    } finally {
      if (mountedRef.current) {
        setBusyJoin(false);
      }
    }
  };

  const accountState = nestClient.getState();
  const requiresPro = accountState.accountMode && accountState.connected && !accountState.pro;
  const activePreview = previewMatch && previewMatch.token === token.trim() ? previewMatch.invite : null;

  return (
    <View style={styles.formRoot}>
      {!activePreview ? (
        <>
          <View style={styles.fieldGroup}>
            <SpotIllustration spot="letter" size={74} />
            <AppText variant="caption" tone="secondary">
              {t('nest.forms.inviteCodeLabel')}
            </AppText>
            <SketchInputBox focused={tokenFocused} seed={124}>
              <TextInput
                value={token}
                onChangeText={(text) => {
                  const normalized = normalizeInviteCode(text);
                  latestInputRef.current = normalized;
                  previewSeqRef.current += 1;
                  setBusyPreview(false);
                  setToken(normalized);
                  if (previewMatch && normalized.trim() !== previewMatch.token) {
                    setPreviewMatch(null);
                  }
                  if (error) setError(null);
                }}
                maxLength={8}
                autoCapitalize="characters"
                autoCorrect={false}
                spellCheck={false}
                placeholder={t('nest.forms.inviteCodePlaceholder')}
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                onFocus={() => setTokenFocused(true)}
                onBlur={() => setTokenFocused(false)}
                onSubmitEditing={() => void handlePreview()}
                style={[type.callout, styles.input, { color: colors.text }]}
              />
            </SketchInputBox>
          </View>

          {error ? (
            <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
              <AppText variant="caption" tone="danger">
                {error}
              </AppText>
            </View>
          ) : null}

          <SketchButton
            label={
              !connected
                ? t('nest.forms.authToPreview')
                : busyPreview
                  ? t('nest.forms.previewing')
                  : t('nest.forms.previewInvite')
            }
            loading={busyPreview}
            disabled={!token.trim() || busyPreview || busyJoin || offline}
            onPress={() => void handlePreview()}
          />
        </>
      ) : (
        <View style={styles.formRoot}>
          <View style={styles.previewCard}>
            <View style={{ alignSelf: 'stretch', overflow: 'hidden', borderRadius: 14 }}>
              <WindowScene kind={activePreview.pet === 'dog' ? 'dog' : 'nest'} maxHeight={159} interactive={false} />
            </View>
            <AppText variant="callout" tone="secondary" align="center">
              {t('nest.forms.ownerInvitedYou', { owner: activePreview.ownerAlias })}
            </AppText>
            <AppText variant="title2" numberOfLines={1} align="center">
              {activePreview.name}
            </AppText>
            {!requiresPro && activePreview.memberCount !== undefined ? (
              <AppText variant="caption" tone="muted" align="center">
                {t('nest.forms.existingMembers', { count: activePreview.memberCount })}
              </AppText>
            ) : null}
          </View>

          {error ? (
            <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
              <AppText variant="caption" tone="danger">
                {error}
              </AppText>
            </View>
          ) : null}

          {requiresPro ? (
            <>
              <AppText variant="body" align="center">
                {t('common.proRequired')}
              </AppText>
              <ProButton
                entry={nestEntry('invite', nestClient, () => {
                  if (mountedRef.current) {
                    setPreviewMatch(null);
                    void handlePreview();
                  }
                })}
              />
            </>
          ) : (
            <SketchButton
              label={busyJoin ? t('nest.forms.joining') : t('nest.forms.joinNest')}
              loading={busyJoin}
              disabled={busyJoin || busyPreview || offline}
              onPress={() => void handleJoin()}
            />
          )}
          <CandyButton
            label={t('nest.forms.notNow')}
            variant="text"
            onPress={() => {
              if (onCancel) {
                onCancel();
                return;
              }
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
  fieldGroup: { gap: space.xs },
  inputWithDice: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  dice: { width: 48, height: 48, justifyContent: 'center', alignItems: 'flex-end', paddingRight: 6 },
  petTabs: { minHeight: 50 },
  input: { flex: 1, padding: 0, margin: 0 },
  previewCard: {
    alignItems: 'center',
    gap: space.xs + 2,
  },
  tokenBox: {
    alignItems: 'center',
    gap: space.xs,
    marginTop: space.xs,
    paddingHorizontal: 18,
    paddingVertical: 14,
    alignSelf: 'stretch',
  },
  tokenText: { letterSpacing: 1.5 },
  errorBanner: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
