/**
 * 搭子小窝底部弹层集合：
 * - 小窝切换、小窝菜单（···）、搭子消息（🔔）、成员管理、共同回忆、
 *   互动与自定义消息（支持自由输入/改写预设/本机常用语增删改/失败保留草稿幂等重试）、
 *   互动偏好、编辑小窝、邀请朋友（仅创建者）、输入邀请码。
 */
import { router } from 'expo-router';
import { Fragment, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';

import {
  encouragements,
  MAX_CUSTOM_MESSAGE_LEN,
  MEMBER_INBOX,
  type Nest,
  type NestMessage,
  type NestRow,
  type NestState,
  type Participant,
  type Reaction,
} from '@/domain/dazi/nest';
import { openAccountAuthSheet } from '@/features/dazi/account/AccountAuthSheet';
import { addDays, formatMonthDay } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { translate, useT } from '@/i18n';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CountUpText } from '@/ui/components/CountUpText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { ListRow } from '@/ui/components/ListRow';
import { RoundIconButton } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space, type } from '@/ui/tokens';
import { SketchBox, SketchButton, SketchInputBox, useSketchPalette } from '@/ui/windowJournal/SketchPrimitives';

import {
  QUICK_REACTIONS,
  companionDaysOf,
  formatMessageBody,
  formatParticipantPreview,
  memberAliasOf,
  nestCopy,
  petSpeciesMeta,
  rowDisplayMeta,
} from './copy';
import { addCustomPhrase, deleteCustomPhrase, updateCustomPhrase, useCustomPhrases } from './customPhrases';
import { markMessagesSeen } from './localDraft';
import { NestInviteView, NestJoinForm, NestProfileForm } from './NestForms';
import { MemberAvatar, PetAvatarBadge, ReactionGlyph } from './PetScene';

function makeDraftRequestId(): string {
  return `draft_${clock.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function SheetHeader({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
  const { t } = useT('dazi');
  return (
    <View style={styles.sheetHead}>
      {onBack ? <RoundIconButton icon="back" label={t('common.back')} onPress={onBack} /> : null}
      <AppText variant="title2" numberOfLines={2} style={styles.headTitle} accessibilityRole="header">
        {title}
      </AppText>
      <RoundIconButton icon="close" label={t('common.close')} onPress={onClose} />
    </View>
  );
}

function sheetMaxHeight(windowHeight: number): number {
  return Math.max(240, Math.min(480, windowHeight * 0.62));
}

/** 1. 小窝切换弹层（多窝时出现） */
export function openNestSwitcherSheet({
  nests,
  activeNestId,
  onOpenCreate,
  onOpenJoin,
  onSelect,
}: {
  nests: readonly Nest[];
  activeNestId: string;
  onOpenCreate?: () => void;
  onOpenJoin?: () => void;
  onSelect: (nestId: string) => void;
}): void {
  const t = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'dazi', ...opts });
  overlay.openSheet((close) => (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.switchTitle')} onClose={close} />
      <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 345 }}>
        {nests.map((item, idx) => {
          const selected = item.id === activeNestId;
          return (
            <ListRow
              key={item.id}
              label={item.name}
              leading={<PetAvatarBadge pet={item.pet} size={52} />}
              detail={t('nest.sheets.switchDetail', { petName: item.petName, count: item.members.length })}
              valueTone={selected ? 'link' : 'secondary'}
              showDivider={idx > 0}
              right={
                selected ? (
                  <AppText tone="link" variant="title3">
                    {t('nest.sheets.currentBadge')}
                  </AppText>
                ) : (
                  <View />
                )
              }
              onPress={() => {
                if (selected) {
                  close();
                  return;
                }
                feedback.select();
                onSelect(item.id);
                close();
              }}
            />
          );
        })}
      </ScrollView>
      <View style={styles.sheetHead}>
        {onOpenCreate ? (
          <View style={styles.flexText}>
            <ListRow
              label={t('nest.sheets.createNest')}
              icon="plus"
              right={<View />}
              onPress={() => {
                close();
                onOpenCreate();
              }}
            />
          </View>
        ) : null}
        {onOpenJoin ? (
          <View style={styles.flexText}>
            <ListRow
              label={t('nest.sheets.joinNest')}
              icon="import"
              right={<View />}
              onPress={() => {
                close();
                onOpenJoin();
              }}
            />
          </View>
        ) : null}
      </View>
    </View>
  ));
}

/** 2. 顶部菜单弹层（···）：整合当前小窝管理与新建/加入小窝 */
export function openNestMenuSheet({
  state,
  currentNest,
  onOpenCreate,
  onOpenJoin,
  onFilterMember,
}: {
  state: NestState;
  currentNest?: Nest;
  onOpenCreate: () => void;
  onOpenJoin: () => void;
  onFilterMember?: (memberId: string) => void;
}): void {
  if (!state.connected) {
    if (state.accountMode) {
      openAccountAuthSheet({ title: translate('account.authSheet.defaultTitle', { ns: 'dazi' }) });
    }
    return;
  }
  if (currentNest) {
    openNestManageSheet({
      nest: currentNest,
      state,
      onFilterMember: onFilterMember ?? (() => {}),
      onOpenCreate,
      onOpenJoin,
    });
    return;
  }
  const t = (key: string) => translate(key, { ns: 'dazi' });
  overlay.openSheet((close) => (
    <View style={styles.sheetRoot}>
      <SheetHeader title={nestCopy.title} onClose={close} />
      <View style={styles.cardList}>
        <ListRow
          icon="plus"
          label={t('nest.sheets.createNest')}
          onPress={() => {
            close();
            onOpenCreate();
          }}
        />
        <ListRow
          icon="import"
          label={t('nest.home.haveInviteCode')}
          showDivider
          onPress={() => {
            close();
            onOpenJoin();
          }}
        />
      </View>
    </View>
  ));
}

/** 3. 搭子消息收件箱弹层 */
export function openNestInboxSheet({
  state,
  onSelectNest,
}: {
  state: NestState;
  onSelectNest: (nestId: string, rowId?: string) => void;
}): void {
  const allMessages: { nest: Nest; message: NestMessage }[] = [];
  for (const nest of state.nests) {
    for (const message of nest.messages) {
      allMessages.push({ nest, message });
    }
  }
  allMessages.sort((a, b) => b.message.date.localeCompare(a.message.date));
  if (allMessages.length > 0) {
    const ids = allMessages.map((item) => item.message.id);
    if (state.accountMode) {
      void nestClient
        .readMessages?.(ids)
        .catch(() => overlay.toast(translate('nest.sheets.readSyncFailed', { ns: 'dazi' })));
    } else {
      markMessagesSeen(ids);
    }
  }

  overlay.openSheet((close) => (
    <InboxSheetBody state={state} items={allMessages} onSelectNest={onSelectNest} close={close} />
  ));
}

function messageDay(date: string) {
  const today = clock.today();
  if (date === today) return translate('nest.sheets.today', { ns: 'dazi' });
  if (date === addDays(today, -1)) return translate('nest.sheets.yesterday', { ns: 'dazi' });
  return date.slice(0, 4) === today.slice(0, 4) ? formatMonthDay(date as LocalDate) : date;
}
function InboxSheetBody({
  state,
  items,
  onSelectNest,
  close,
}: {
  state: NestState;
  items: readonly { nest: Nest; message: NestMessage }[];
  onSelectNest: (nestId: string, rowId?: string) => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { height } = useWindowDimensions();

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.inboxTitle')} onClose={close} />
      {!state.connected ? (
        <View style={styles.stack}>
          <AppText variant="body" tone="secondary">
            {t('nest.sheets.inboxLoginPrompt')}
          </AppText>
          <SketchButton
            label={t('nest.sheets.inboxLoginButton')}
            onPress={() => {
              close();
              openAccountAuthSheet();
            }}
          />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.stack}>
          <AppText variant="body" tone="secondary" align="center">
            {state.offline ? t('nest.sheets.inboxOfflineEmpty') : t('nest.sheets.inboxEmpty')}
          </AppText>
          <View style={{ alignSelf: 'center' }}>
            <SpotIllustration spot="letter" size={70} />
          </View>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: sheetMaxHeight(height) }}
          contentContainerStyle={styles.scrollBody}
        >
          {items.map(({ nest, message }, index) => {
            const fromAlias = memberAliasOf(nest, message.from);
            const row = nest.rows.find((r) => r.id === message.rowId);
            const rowTitle = row ? rowDisplayMeta(row, nest.me).title : '';
            const subLine = rowTitle ? nest.name + ' · ' + rowTitle : nest.name;
            return (
              <Fragment key={nest.id + ':' + message.id}>
                {items[index - 1]?.message.date !== message.date ? (
                  <AppText variant="callout" tone="secondary">
                    {messageDay(message.date)}
                  </AppText>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${fromAlias}${formatMessageBody(message, nest.petName)}`}
                  onPress={() => {
                    onSelectNest(nest.id, row?.id);
                    if (!row && message.rowId !== MEMBER_INBOX) overlay.toast(t('nest.sheets.shareEndedToast'));
                    close();
                  }}
                  style={[styles.rowCard, { borderColor: colors.hairline }]}
                >
                  <ReactionGlyph reaction={message.reaction} pet={nest.pet} size={36} />
                  <View style={styles.rowCardText}>
                    <AppText variant="callout">
                      {fromAlias}
                      {formatMessageBody(message, nest.petName)}
                    </AppText>
                    <AppText variant="caption" tone="muted" numberOfLines={1}>
                      {subLine}
                    </AppText>
                  </View>
                  <Icon name="chevron-right" size={16} color={colors.textMuted} />
                </Pressable>
              </Fragment>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/** 4. 邀请朋友弹层（仅创建者可用） */
export function openNestInviteSheet(nest: Nest, offline: boolean): void {
  const isOwner = Boolean(nest.members.find((m) => m.id === nest.me)?.owner);
  if (!isOwner) return;
  overlay.openSheet((close) => <InviteSheetWrapper nest={nest} offline={offline} close={close} />);
}

function InviteSheetWrapper({ nest, offline, close }: { nest: Nest; offline: boolean; close: () => void }) {
  const { height } = useWindowDimensions();
  const { t } = useT('dazi');
  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.inviteTitle')} onClose={close} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: sheetMaxHeight(height) }}
        contentContainerStyle={styles.scrollBody}
      >
        <NestInviteView nest={nest} offline={offline} onClose={close} />
      </ScrollView>
    </View>
  );
}

/** 5. 编辑小窝弹层（仅创建者可用） */
export function openNestEditSheet(nest: Nest, offline: boolean): void {
  overlay.openSheet((close) => <EditSheetBody nest={nest} offline={offline} close={close} />);
}

function EditSheetBody({ nest, offline, close }: { nest: Nest; offline: boolean; close: () => void }) {
  const { height } = useWindowDimensions();
  const { t } = useT('dazi');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.editTitle')} onClose={close} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: sheetMaxHeight(height) }}
        contentContainerStyle={styles.scrollBody}
      >
        {offline ? (
          <AppText variant="caption" tone="warning">
            {t('nest.sheets.offlineCannotSave')}
          </AppText>
        ) : null}
        {error ? (
          <AppText variant="caption" tone="danger">
            {error}
          </AppText>
        ) : null}
        <NestProfileForm
          initialName={nest.name}
          initialPet={nest.pet}
          initialPetName={nest.petName}
          submitLabel={t('common.save')}
          busy={busy}
          disabled={offline}
          onSubmit={async (value) => {
            setBusy(true);
            setError(null);
            try {
              await nestClient.send({
                type: 'edit',
                nestId: nest.id,
                name: value.name,
                pet: value.pet,
                petName: value.petName,
              });
              close();
              feedback.mutateSuccess();
              overlay.toast(t('nest.sheets.editSavedToast'));
            } catch (err) {
              setError(err instanceof Error ? err.message : t('nest.sheets.saveFailed'));
            } finally {
              setBusy(false);
            }
          }}
        />
      </ScrollView>
    </View>
  );
}

/** 6. 互动偏好弹层 */
export function openNestPreferencesSheet(allowReminders: boolean, offline: boolean): void {
  overlay.openSheet((close) => <PreferencesSheetBody initial={allowReminders} offline={offline} close={close} />);
}

function PreferencesSheetBody({ initial, offline, close }: { initial: boolean; offline: boolean; close: () => void }) {
  const { t } = useT('dazi');
  const [enabled, setEnabled] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (next: boolean) => {
    if (busy || offline) return;
    const prev = enabled;
    setEnabled(next);
    setBusy(true);
    setError(null);
    try {
      await nestClient.send({ type: 'preferences', allowReminders: next });
      overlay.toast(next ? t('nest.sheets.remindersOnToast') : t('nest.sheets.remindersOffToast'));
    } catch (err) {
      setEnabled(prev);
      setError(err instanceof Error ? err.message : t('nest.privacy.updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.prefsTitle')} onClose={close} />
      <View style={styles.prefRow}>
        <View style={styles.prefText}>
          <AppText variant="body" style={styles.labelStrong}>
            {t('nest.privacy.allowRemindersLabel')}
          </AppText>
          <AppText variant="caption" tone="muted">
            {nestCopy.reminderPrefHint}
          </AppText>
        </View>
        <CandySwitch
          value={enabled}
          disabled={busy || offline}
          accessibilityLabel={t('nest.privacy.allowRemindersLabel')}
          onValueChange={(next) => void toggle(next)}
        />
      </View>
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/** 7. 小窝成员弹层（仅创建者可见邀请与移除） */
export function openNestMembersSheet({
  nest,
  offline,
  onFilterMember,
}: {
  nest: Nest;
  offline: boolean;
  onFilterMember: (memberId: string) => void;
}): void {
  overlay.openSheet((close) => (
    <MembersSheetBody nest={nest} offline={offline} onFilterMember={onFilterMember} close={close} />
  ));
}

function MembersSheetBody({
  nest,
  offline,
  onFilterMember,
  close,
}: {
  nest: Nest;
  offline: boolean;
  onFilterMember: (memberId: string) => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { height } = useWindowDimensions();
  const [busyId, setBusyId] = useState<string | null>(null);
  const meMember = nest.members.find((m) => m.id === nest.me);
  const isOwner = Boolean(meMember?.owner);

  const handleRemove = async (memberId: string, label: string) => {
    if (busyId || offline) return;
    const confirmed = await overlay.confirm({
      title: t('nest.sheets.removeTitle', { label }),
      message: t('nest.sheets.removeMessage'),
      confirmLabel: t('nest.sheets.removeConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusyId(memberId);
    try {
      await nestClient.send({ type: 'removeMember', nestId: nest.id, memberId });
      close();
      overlay.toast(t('nest.sheets.removedToast', { label }));
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : t('nest.sheets.operationFailed'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.membersTitle', { count: nest.members.length })} onClose={close} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: sheetMaxHeight(height) }}
        contentContainerStyle={styles.scrollBody}
      >
        {nest.members.map((member) => {
          const isMe = member.id === nest.me;
          const label = isMe ? t('common.me') : memberAliasOf(nest, member.id);
          const badge = member.owner
            ? isMe
              ? t('common.creatorMe')
              : t('common.creator')
            : isMe
              ? t('common.me')
              : t('common.member');
          return (
            <View
              key={member.id}
              style={[styles.tintedRowCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('nest.sheets.viewMemberA11y', { label })}
                onPress={() => {
                  if (nest.members.length >= 3) onFilterMember(member.id);
                  close();
                }}
                style={styles.memberPress}
              >
                <MemberAvatar memberId={member.id} alias={label} size={34} />
                <View style={styles.rowCardText}>
                  <AppText variant="callout" numberOfLines={1} style={styles.labelStrong}>
                    {label}
                  </AppText>
                  <AppText variant="caption" tone="secondary" numberOfLines={1}>
                    {badge}
                  </AppText>
                </View>
              </Pressable>
              {isOwner && !isMe ? (
                <CandyButton
                  label={t('nest.sheets.removeButton')}
                  size="sm"
                  variant="danger"
                  loading={busyId === member.id}
                  disabled={offline || busyId !== null}
                  onPress={() => void handleRemove(member.id, label)}
                />
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      {isOwner ? (
        <SketchButton
          label={t('nest.sheets.inviteTitle')}
          disabled={offline}
          onPress={() => {
            close();
            openNestInviteSheet(nest, offline);
          }}
        />
      ) : null}
    </View>
  );
}

/** 8. 共同回忆与宠物成长规则弹层 */
export function openNestMemories(nest: Nest): void {
  router.push({ pathname: '/dazi/memories', params: { id: nest.id } });
}
/** 9. 互动与自定义留言弹层 */
export function openNestInteractSheet({
  nest,
  row,
  participant,
  offline,
  onBurst,
}: {
  nest: Nest;
  row: NestRow;
  participant: Participant;
  offline: boolean;
  onBurst?: (reaction: Reaction) => void;
}): void {
  overlay.openSheet((close) => (
    <InteractSheetBody
      nest={nest}
      row={row}
      participant={participant}
      offline={offline}
      onBurst={onBurst}
      close={close}
    />
  ));
}

function InteractSheetBody({
  nest,
  row,
  participant,
  offline,
  onBurst,
  close,
}: {
  nest: Nest;
  row: NestRow;
  participant: Participant;
  offline: boolean;
  onBurst?: (reaction: Reaction) => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const sketch = useSketchPalette();
  const { height } = useWindowDimensions();
  const [composerFocused, setComposerFocused] = useState(false);
  const savedPhrases = useCustomPhrases();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftReaction, setDraftReaction] = useState<Reaction>('encourage');
  const [editingSavedIdx, setEditingSavedIdx] = useState<number | null>(null);

  // 同一条草稿重试复用同一 requestId，防止网络失败重试导致重复投递
  const quickRequest = useRef<Partial<Record<Reaction, string>>>({});
  const draftRequestIdRef = useRef<string>(makeDraftRequestId());

  const alias = memberAliasOf(nest, participant.memberId);
  const rowMeta = rowDisplayMeta(row, nest.me);
  const doneToday = (participant.progress?.percent ?? 0) >= 100;
  const charCount = [...draftText.trim()].length;

  const updateDraft = (nextText: string, nextReaction?: Reaction) => {
    setDraftText(nextText);
    if (nextReaction) setDraftReaction(nextReaction);
    draftRequestIdRef.current = makeDraftRequestId();
    if (error) setError(null);
  };

  const sendQuickReaction = async (reaction: Exclude<Reaction, 'encourage'>, label: string) => {
    if (busy || offline) return;
    setBusy(true);
    setError(null);
    try {
      const requestId = (quickRequest.current[reaction] ??= makeDraftRequestId());
      await nestClient.send(
        {
          type: 'react',
          nestId: nest.id,
          rowId: row.id,
          memberId: participant.memberId,
          reaction,
        },
        requestId,
      );
      if (reaction === 'highFive') feedback.highFive(requestId);
      else if (reaction === 'flower') feedback.sendFlower(requestId);
      else feedback.mutateSuccess();
      onBurst?.(reaction);
      close();
      overlay.toast(t('nest.sheets.sentReactionToast', { alias, label }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('nest.sheets.sendFailed'));
    } finally {
      setBusy(false);
    }
  };

  const sendCustomMessage = async () => {
    if (busy || offline) return;
    const trimmed = draftText.trim();
    const len = [...trimmed].length;
    if (len < 1) {
      setError(t('nest.sheets.emptyMessageError'));
      return;
    }
    if (len > MAX_CUSTOM_MESSAGE_LEN) {
      setError(t('nest.sheets.maxMessageError', { max: MAX_CUSTOM_MESSAGE_LEN }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await nestClient.send(
        {
          type: 'react',
          nestId: nest.id,
          rowId: row.id,
          memberId: participant.memberId,
          reaction: draftReaction,
          text: trimmed,
        },
        draftRequestIdRef.current,
      );
      if (draftReaction === 'highFive') feedback.highFive(draftRequestIdRef.current);
      else if (draftReaction === 'flower') feedback.sendFlower(draftRequestIdRef.current);
      else feedback.mutateSuccess();
      onBurst?.(draftReaction);
      close();
      overlay.toast(t('nest.sheets.sentMessageToast', { alias }));
    } catch (err) {
      // 发送失败保留草稿和 requestId，点击发送可直接安全重试
      setError(err instanceof Error ? err.message : t('nest.sheets.sendFailedDraftKept'));
    } finally {
      setBusy(false);
    }
  };

  const handleSavePhrase = () => {
    if (editingSavedIdx !== null) {
      const res = updateCustomPhrase(editingSavedIdx, draftText);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setEditingSavedIdx(null);
      overlay.toast(t('nest.sheets.phraseUpdatedToast'));
      return;
    }
    const res = addCustomPhrase(draftText);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    overlay.toast(t('nest.sheets.phraseSavedToast'));
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.interactTitle', { alias })} onClose={close} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: sheetMaxHeight(height) }}
        contentContainerStyle={styles.scrollBody}
      >
        <View style={[styles.tintedRowCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
          <MemberAvatar memberId={participant.memberId} alias={alias} size={36} />
          <AppText variant="callout" style={styles.flexText} numberOfLines={2}>
            {formatParticipantPreview(participant, rowMeta.title, row)}
          </AppText>
        </View>

        <View style={styles.reactGrid}>
          {QUICK_REACTIONS.map((item) => {
            const isRemind = item.reaction === 'remind' || item.reaction === 'petRemind';
            const disabled = busy || offline || (isRemind && doneToday);
            const label =
              item.reaction === 'petRemind'
                ? t('nest.reactions.petRemind.speciesLabel', { species: petSpeciesMeta[nest.pet].species })
                : item.label;
            return (
              <Pressable
                key={item.reaction}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => void sendQuickReaction(item.reaction, item.sentText)}
                style={[
                  styles.reactTile,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.cardEdge,
                    opacity: disabled ? 0.45 : 1,
                  },
                ]}
              >
                <ReactionGlyph reaction={item.reaction} size={28} />
                <AppText variant="caption" numberOfLines={1}>
                  {label}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {error ? (
          <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
            <AppText variant="caption" tone="danger">
              {error}
            </AppText>
          </View>
        ) : null}

        {!composing ? (
          <CandyButton
            label={t('nest.sheets.writeOne')}
            variant="secondary"
            size="md"
            disabled={busy || offline}
            onPress={() => {
              setComposing(true);
              setDraftReaction('encourage');
            }}
          />
        ) : (
          <SketchBox radius={16} seed={126} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.composerBox}>
            <View style={styles.composerTop}>
              <AppText variant="caption" tone="secondary">
                {t('nest.sheets.sendTo', { alias })}
              </AppText>
              <AppText variant="caption" tone={charCount > MAX_CUSTOM_MESSAGE_LEN ? 'danger' : 'muted'}>
                {charCount} / {MAX_CUSTOM_MESSAGE_LEN}
              </AppText>
            </View>
            <SketchInputBox focused={composerFocused} seed={127} style={styles.composerInputWrap}>
              <TextInput
                value={draftText}
                onChangeText={(text) => updateDraft(text)}
                editable={!busy}
                maxLength={MAX_CUSTOM_MESSAGE_LEN}
                multiline
                placeholder={t('nest.sheets.composerPlaceholder')}
                placeholderTextColor={colors.textMuted}
                selectionColor={colors.accent}
                accessibilityLabel={t('nest.sheets.composerA11y', { alias })}
                onFocus={() => setComposerFocused(true)}
                onBlur={() => setComposerFocused(false)}
                style={[type.callout, styles.composerInput, { color: colors.text }]}
              />
            </SketchInputBox>
            <View style={styles.composerActions}>
              <CandyButton
                label={editingSavedIdx !== null ? t('nest.sheets.saveEdit') : t('nest.sheets.savePhrase')}
                variant="text"
                size="sm"
                disabled={busy || charCount < 1}
                onPress={handleSavePhrase}
              />
              <View style={styles.composerRightBtns}>
                <CandyButton
                  label={t('common.cancel')}
                  variant="text"
                  size="sm"
                  disabled={busy}
                  onPress={() => {
                    setComposing(false);
                    setEditingSavedIdx(null);
                    setDraftText('');
                    setError(null);
                  }}
                />
                <CandyButton
                  label={t('nest.sheets.send')}
                  size="sm"
                  loading={busy}
                  disabled={busy || offline || charCount < 1}
                  onPress={() => void sendCustomMessage()}
                />
              </View>
            </View>
          </SketchBox>
        )}

        {savedPhrases.length > 0 ? (
          <View style={styles.stack}>
            <AppText variant="caption" tone="muted">
              {t('nest.sheets.savedPhrasesHeader')}
            </AppText>
            <View style={styles.cardList}>
              {savedPhrases.map((text, idx) => (
                <View
                  key={`${idx}:${text}`}
                  style={[styles.phraseRow, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('nest.sheets.usePhraseA11y', { text })}
                    style={styles.flexText}
                    onPress={() => {
                      setComposing(true);
                      setEditingSavedIdx(null);
                      updateDraft(text, 'encourage');
                    }}
                  >
                    <AppText variant="callout">{text}</AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('nest.sheets.editPhraseA11y', { text })}
                    hitSlop={8}
                    onPress={() => {
                      setComposing(true);
                      setEditingSavedIdx(idx);
                      updateDraft(text, 'encourage');
                    }}
                  >
                    <Icon name="edit" size={16} color={colors.textMuted} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('nest.sheets.deletePhraseA11y', { text })}
                    hitSlop={8}
                    onPress={() => {
                      deleteCustomPhrase(idx);
                      if (editingSavedIdx === idx) setEditingSavedIdx(null);
                    }}
                  >
                    <Icon name="close" size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.stack}>
          <AppText variant="caption" tone="muted">
            {t('nest.sheets.presetPhrasesHeader')}
          </AppText>
          <View style={styles.cardList}>
            {encouragements.map((phraseText) => (
              <Pressable
                key={phraseText}
                accessibilityRole="button"
                accessibilityLabel={t('nest.sheets.editAndSendA11y', { text: phraseText })}
                disabled={busy || offline}
                onPress={() => {
                  setComposing(true);
                  setEditingSavedIdx(null);
                  updateDraft(phraseText, 'encourage');
                }}
                style={[
                  styles.tintedRowCard,
                  {
                    backgroundColor: colors.sunken,
                    borderColor: colors.hairline,
                    opacity: busy || offline ? 0.5 : 1,
                  },
                ]}
              >
                <ReactionGlyph reaction="encourage" size={22} />
                <AppText variant="callout" style={styles.flexText}>
                  {phraseText}
                </AppText>
                <Icon name="edit" size={15} color={colors.textMuted} />
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

/** 10. 小窝更多菜单（···） */
export function openNestManageSheet({
  nest,
  state,
  onFilterMember,
  onOpenCreate,
  onOpenJoin,
}: {
  nest: Nest;
  state: NestState;
  onFilterMember: (memberId: string) => void;
  onOpenCreate?: () => void;
  onOpenJoin?: () => void;
}): void {
  const isOwner = Boolean(nest.members.find((m) => m.id === nest.me)?.owner);
  overlay.openSheet((close) => (
    <ManageNestSheetBody
      nest={nest}
      state={state}
      isOwner={isOwner}
      onFilterMember={onFilterMember}
      onOpenCreate={onOpenCreate}
      onOpenJoin={onOpenJoin}
      close={close}
    />
  ));
}

function ManageNestSheetBody({
  nest,
  state,
  isOwner,
  onFilterMember,
  onOpenCreate,
  onOpenJoin,
  close,
}: {
  nest: Nest;
  state: NestState;
  isOwner: boolean;
  onFilterMember: (memberId: string) => void;
  onOpenCreate?: () => void;
  onOpenJoin?: () => void;
  close: () => void;
}) {
  const { height } = useWindowDimensions();
  const { t } = useT('dazi');
  const [busy, setBusy] = useState(false);

  const handleLeaveOrDisband = async () => {
    if (busy || state.offline) return;
    const confirmed = await overlay.confirm({
      title: isOwner
        ? t('nest.sheets.disbandTitle', { name: nest.name })
        : t('nest.sheets.leaveTitle', { name: nest.name }),
      message: isOwner ? t('nest.sheets.disbandMessage') : t('nest.sheets.leaveMessage'),
      confirmLabel: isOwner ? t('nest.sheets.confirmDisband') : t('nest.sheets.confirmLeave'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await nestClient.send({ type: isOwner ? 'disband' : 'leave', nestId: nest.id });
      close();
      feedback.softState();
      overlay.toast(isOwner ? t('nest.sheets.disbandedToast') : t('nest.sheets.leftToast'));
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : t('nest.sheets.operationFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={nest.name} onClose={close} />
      <CountUpText
        value={companionDaysOf(nest.createdAt, clock.now())}
        format={(n) =>
          t('nest.sheets.manageSummary', {
            members: nest.members.length,
            days: n,
            count: nest.members.length,
          })
        }
        playKey={`nest-days-sheet:${nest.id}`}
        delayMs={200}
        variant="callout"
        tone="secondary"
      />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: sheetMaxHeight(height) }}
        contentContainerStyle={styles.scrollBody}
      >
        <View style={styles.cardList}>
          {isOwner ? (
            <ListRow
              icon="share"
              label={t('nest.sheets.inviteTitle')}
              onPress={() => {
                close();
                openNestInviteSheet(nest, state.offline);
              }}
            />
          ) : null}
          <ListRow
            icon="tab-me"
            label={t('nest.sheets.membersRow')}
            value={nest.members
              .slice(0, 2)
              .map((m) => memberAliasOf(nest, m.id))
              .join(t('common.listSeparator'))}
            showDivider={isOwner}
            onPress={() => {
              close();
              openNestMembersSheet({ nest, offline: state.offline, onFilterMember });
            }}
          />
          {isOwner ? (
            <ListRow
              icon="edit"
              label={t('nest.sheets.settingsRow')}
              value={t('nest.sheets.settingsRowValue')}
              showDivider
              onPress={() => {
                close();
                openNestEditSheet(nest, state.offline);
              }}
            />
          ) : null}
          <ListRow
            icon="bell"
            label={t('nest.sheets.prefsRow')}
            value={state.allowReminders ? t('nest.sheets.prefsAllowed') : t('nest.sheets.prefsMuted')}
            showDivider
            onPress={() => {
              close();
              openNestPreferencesSheet(state.allowReminders, state.offline);
            }}
          />
          <ListRow
            icon="star"
            label={t('nest.sheets.memoriesRow')}
            value={t('common.dayOrdinal', { count: companionDaysOf(nest.createdAt, clock.now()) })}
            showDivider
            onPress={() => {
              close();
              openNestMemories(nest);
            }}
          />
          {state.nests.length === 1 && onOpenCreate && onOpenJoin ? (
            <ListRow
              icon="plus"
              label={t('nest.sheets.createOrJoinRow')}
              onPress={() => {
                close();
                openNestSwitcherSheet({
                  nests: state.nests,
                  activeNestId: nest.id,
                  onOpenCreate,
                  onOpenJoin,
                  onSelect: () => {},
                });
              }}
            />
          ) : null}
        </View>
        <CandyButton
          label={isOwner ? t('nest.sheets.disbandButton') : t('nest.sheets.leaveButton')}
          variant="danger"
          style={{ borderWidth: 0, backgroundColor: 'transparent', alignSelf: 'flex-start' }}
          loading={busy}
          disabled={busy || state.offline}
          onPress={() => void handleLeaveOrDisband()}
        />
      </ScrollView>
    </View>
  );
}

/** 11. 输入邀请码弹层 */
export function openNestJoinSheet({
  state,
  initialToken,
  onJoined,
}: {
  state: NestState;
  initialToken?: string;
  onJoined: (nestId: string) => void;
}): void {
  overlay.openSheet((close) => (
    <JoinSheetBody state={state} initialToken={initialToken} onJoined={onJoined} close={close} />
  ));
}

function JoinSheetBody({
  state,
  initialToken,
  onJoined,
  close,
}: {
  state: NestState;
  initialToken?: string;
  onJoined: (nestId: string) => void;
  close: () => void;
}) {
  const { height } = useWindowDimensions();
  const { t } = useT('dazi');
  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={t('nest.sheets.joinNest')} onClose={close} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: sheetMaxHeight(height) }}
        contentContainerStyle={styles.scrollBody}
      >
        <NestJoinForm
          initialToken={initialToken}
          offline={state.offline}
          connected={state.connected}
          onJoined={(nestId) => {
            close();
            onJoined(nestId);
          }}
          onCancel={close}
        />
      </ScrollView>
    </View>
  );
}

export function nestAvatarChip(nest: Nest) {
  return <PetAvatarBadge pet={nest.pet} size={22} />;
}

const styles = StyleSheet.create({
  sheetRoot: { gap: space.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headSpacer: { width: 40 },
  headTitle: { flex: 1 },
  scrollBody: { gap: space.md, paddingBottom: space.xs },
  stack: { gap: space.sm },
  cardList: { gap: space.xs },
  labelStrong: { fontWeight: '600' },
  flexText: { flex: 1 },
  rowCard: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.md - 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  tintedRowCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: inset.card,
    paddingVertical: space.sm + 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  phraseRow: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: inset.card,
    paddingVertical: space.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  rowCardText: { flex: 1, gap: 2 },
  memberPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  memoryHero: { alignItems: 'center', gap: space.xs },
  highlightCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: inset.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  reactGrid: { flexDirection: 'row', gap: space.sm },
  reactTile: {
    flex: 1,
    minHeight: 70,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
    paddingHorizontal: 4,
  },
  composerBox: {
    padding: inset.card,
    gap: space.sm,
  },
  composerInputWrap: {
    minHeight: 68,
    alignItems: 'flex-start',
    paddingVertical: 10,
  },
  composerInput: {
    flex: 1,
    padding: 0,
    margin: 0,
    minHeight: 46,
    textAlignVertical: 'top',
  },
  composerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  composerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  composerRightBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  prefText: { flex: 1, gap: 4 },
  errorBanner: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
