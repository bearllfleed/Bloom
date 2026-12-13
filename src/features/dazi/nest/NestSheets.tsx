/**
 * 搭子小窝全套底部弹层：
 * - 我的搭子菜单（+）、搭子消息（铃铛）、小窝管理、成员与移除、共同回忆与脚印、
 *   互动与鼓励卡、提醒偏好、编辑小窝、邀请朋友、输入邀请码、连接测试身份、本机草拟。
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import {
  encouragements,
  type Nest,
  type NestMessage,
  type NestRow,
  type NestState,
  type Participant,
} from '@/domain/dazi/nest';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { clock } from '@/platform/clock';
import { haptics } from '@/platform/haptics';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { ListRow } from '@/ui/components/ListRow';
import { RoundIconButton } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import {
  QUICK_REACTIONS,
  companionDaysOf,
  formatMessageBody,
  formatParticipantPreview,
  memberAliasOf,
  nestCopy,
  petSpeciesMeta,
  rowDisplayMeta,
  stageSummaryOf,
} from './copy';
import { getLocalNestDraft, markMessagesSeen, setLocalNestDraft } from './localDraft';
import { NestInviteView, NestJoinForm, NestProfileForm } from './NestForms';
import { NestIdentityCard } from './NestIdentityCard';
import { MemberAvatar, NestPetIllustration, PetAvatarBadge, ReactionGlyph } from './PetScene';

function SheetHeader({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
  return (
    <View style={styles.sheetHead}>
      {onBack ? <RoundIconButton icon="back" label="返回" onPress={onBack} /> : <View style={styles.headSpacer} />}
      <AppText variant="title3" numberOfLines={1} style={styles.headTitle} accessibilityRole="header">
        {title}
      </AppText>
      <RoundIconButton icon="close" label="关闭" onPress={onClose} />
    </View>
  );
}

function sheetMaxHeight(windowHeight: number): number {
  return Math.max(220, Math.min(460, windowHeight * 0.58));
}

/** 1. 连接测试身份弹层 */
export function openNestConnectSheet(onConnected?: () => void): void {
  overlay.openSheet((close) => (
    <View style={styles.sheetRoot}>
      <SheetHeader title="连接搭子身份" onClose={close} />
      <NestIdentityCard
        busy={nestClient.getState().busy}
        error={nestClient.getState().error}
        compact
        onConnected={() => {
          close();
          overlay.toast('已连接搭子测试身份');
          onConnected?.();
        }}
      />
    </View>
  ));
}

/** 2. 本机草拟小窝名称与宠物（未配置/未连接也可体验） */
export function openNestLocalDraftSheet(): void {
  const current = getLocalNestDraft();
  overlay.openSheet((close) => <LocalDraftSheetBody initial={current} close={close} />);
}

function LocalDraftSheetBody({ initial, close }: { initial: ReturnType<typeof getLocalNestDraft>; close: () => void }) {
  const { height } = useWindowDimensions();
  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="本机草拟小窝" onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        <NestProfileForm
          initialName={initial.name}
          initialPet={initial.pet}
          initialPetName={initial.petName}
          initialAlias={initial.alias}
          submitLabel="保存本机草稿"
          helperText="仅保存在当前本机体验状态，不会联网上传。连接测试身份后可用于正式创建。"
          onSubmit={(value) => {
            setLocalNestDraft(value);
            close();
            overlay.toast(`已草拟小窝「${value.name}」`);
          }}
        />
      </ScrollView>
    </View>
  );
}

/** 3. 「+」菜单弹层：创建 / 加入 / 邀请当前小窝 / 身份与隐私 */
export function openNestMenuSheet({
  state,
  currentNest,
  onOpenCreate,
  onOpenJoin,
  onOpenPrivacy,
}: {
  state: NestState;
  currentNest?: Nest;
  onOpenCreate: () => void;
  onOpenJoin: () => void;
  onOpenPrivacy: () => void;
}): void {
  const canInviteCurrent = Boolean(state.connected && currentNest && currentNest.members.length > 0);
  overlay.openSheet((close) => (
    <View style={styles.sheetRoot}>
      <SheetHeader title="我的搭子" onClose={close} />
      {!state.configured ? (
        <View style={styles.stack}>
          <AppText variant="callout" tone="secondary">
            {nestCopy.unconfiguredBody}
          </AppText>
          <View style={styles.cardList}>
            <ListRow
              icon="edit"
              label="草拟小窝名称与宠物"
              value="本机体验"
              onPress={() => {
                close();
                openNestLocalDraftSheet();
              }}
            />
            <ListRow
              icon="lock"
              label="账号与隐私说明"
              showDivider
              onPress={() => {
                close();
                onOpenPrivacy();
              }}
            />
          </View>
        </View>
      ) : !state.connected ? (
        <View style={styles.stack}>
          <AppText variant="callout" tone="secondary">
            尚未连接搭子测试身份。连接后即可创建小窝、输入邀请码加入朋友的小窝。
          </AppText>
          <View style={styles.cardList}>
            <ListRow
              icon="share"
              label="连接搭子测试身份"
              onPress={() => {
                close();
                openNestConnectSheet();
              }}
            />
            <ListRow
              icon="edit"
              label="先在本机草拟小窝"
              showDivider
              onPress={() => {
                close();
                openNestLocalDraftSheet();
              }}
            />
            <ListRow
              icon="lock"
              label="账号与隐私"
              showDivider
              onPress={() => {
                close();
                onOpenPrivacy();
              }}
            />
          </View>
        </View>
      ) : (
        <View style={styles.cardList}>
          <ListRow
            icon="plus"
            label="创建搭子"
            value="取个小窝名字"
            onPress={() => {
              close();
              onOpenCreate();
            }}
          />
          <ListRow
            icon="import"
            label="输入邀请码"
            value="加入朋友小窝"
            showDivider
            onPress={() => {
              close();
              onOpenJoin();
            }}
          />
          {canInviteCurrent && currentNest ? (
            <ListRow
              icon="share"
              label="邀请朋友加入当前小窝"
              value={currentNest.name}
              showDivider
              onPress={() => {
                close();
                openNestInviteSheet(currentNest, state.offline);
              }}
            />
          ) : null}
          <ListRow
            icon="settings"
            label="互动偏好与账号"
            showDivider
            onPress={() => {
              close();
              onOpenPrivacy();
            }}
          />
        </View>
      )}
    </View>
  ));
}

/** 4. 搭子消息收件箱弹层 */
export function openNestInboxSheet({
  state,
  onSelectNest,
}: {
  state: NestState;
  onSelectNest: (nestId: string) => void;
}): void {
  const allMessages: { nest: Nest; message: NestMessage }[] = [];
  for (const nest of state.nests) {
    for (const message of nest.messages) {
      allMessages.push({ nest, message });
    }
  }
  allMessages.sort((a, b) => b.message.date.localeCompare(a.message.date));
  if (allMessages.length > 0) {
    markMessagesSeen(allMessages.map((item) => item.message.id));
  }

  overlay.openSheet((close) => (
    <InboxSheetBody state={state} items={allMessages} onSelectNest={onSelectNest} close={close} />
  ));
}

function InboxSheetBody({
  state,
  items,
  onSelectNest,
  close,
}: {
  state: NestState;
  items: readonly { nest: Nest; message: NestMessage }[];
  onSelectNest: (nestId: string) => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="搭子消息" onClose={close} />
      {!state.configured ? (
        <View style={styles.stack}>
          <AppText variant="body" tone="secondary">
            当前为本机体验模式，未配置搭子测试服务，暂不会接收搭子消息。
          </AppText>
          <CandyButton label="知道了" onPress={close} />
        </View>
      ) : !state.connected ? (
        <View style={styles.stack}>
          <AppText variant="body" tone="secondary">
            请先连接搭子测试身份，才能查看小窝里的花朵、击掌与鼓励卡。
          </AppText>
          <CandyButton
            label="去连接测试身份"
            onPress={() => {
              close();
              openNestConnectSheet();
            }}
          />
          <CandyButton label="稍后再说" variant="text" onPress={close} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.stack}>
          <AppText variant="body" tone="secondary">
            今天暂时没有新消息。给小窝里的搭子送朵小花吧。
          </AppText>
          <CandyButton label="关闭" onPress={close} />
        </View>
      ) : (
        <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
          {items.map(({ nest, message }) => {
            const fromAlias = memberAliasOf(nest, message.from);
            const row = nest.rows.find((r) => r.id === message.rowId);
            const rowTitle = row ? rowDisplayMeta(row, nest.me).title : '';
            const subLine = rowTitle
              ? `${nest.name} · ${rowTitle} · ${message.date}`
              : `${nest.name} · ${message.date}`;
            return (
              <Pressable
                key={`${nest.id}:${message.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${fromAlias}${formatMessageBody(message, nest.petName)}`}
                onPress={() => {
                  onSelectNest(nest.id);
                  close();
                }}
                style={[styles.rowCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}
              >
                <ReactionGlyph reaction={message.reaction} size={28} />
                <View style={styles.rowCardText}>
                  <AppText variant="callout" numberOfLines={2}>
                    {fromAlias}
                    {formatMessageBody(message, nest.petName)}
                  </AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {subLine}
                  </AppText>
                </View>
                <Icon name="chevron-right" size={16} color={colors.textMuted} />
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/** 5. 邀请朋友弹层 */
export function openNestInviteSheet(nest: Nest, offline: boolean): void {
  if (nest.members.length === 0) return;
  overlay.openSheet((close) => <InviteSheetWrapper nest={nest} offline={offline} close={close} />);
}

function InviteSheetWrapper({ nest, offline, close }: { nest: Nest; offline: boolean; close: () => void }) {
  const { height } = useWindowDimensions();
  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="邀请朋友" onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        <NestInviteView nest={nest} offline={offline} onClose={close} />
      </ScrollView>
    </View>
  );
}

/** 6. 编辑小窝弹层 */
export function openNestEditSheet(nest: Nest, offline: boolean): void {
  overlay.openSheet((close) => <EditSheetBody nest={nest} offline={offline} close={close} />);
}

function EditSheetBody({ nest, offline, close }: { nest: Nest; offline: boolean; close: () => void }) {
  const { height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="编辑小窝" onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        {offline ? (
          <AppText variant="caption" tone="warning">
            当前离线，连网后才能保存修改。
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
          showAlias={false}
          submitLabel="保存修改"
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
              overlay.toast('已保存小窝设置');
            } catch (err) {
              setError(err instanceof Error ? err.message : '保存失败，请稍后重试');
            } finally {
              setBusy(false);
            }
          }}
        />
      </ScrollView>
    </View>
  );
}

/** 7. 互动偏好弹层 */
export function openNestPreferencesSheet(allowReminders: boolean, offline: boolean): void {
  overlay.openSheet((close) => <PreferencesSheetBody initial={allowReminders} offline={offline} close={close} />);
}

function PreferencesSheetBody({ initial, offline, close }: { initial: boolean; offline: boolean; close: () => void }) {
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
      overlay.toast(next ? '已开启搭子提醒' : '已关闭搭子提醒');
    } catch (err) {
      setEnabled(prev);
      setError(err instanceof Error ? err.message : '更新失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="互动偏好" onClose={close} />
      <View style={styles.prefRow}>
        <View style={styles.prefText}>
          <AppText variant="body" style={styles.labelStrong}>
            允许搭子提醒我
          </AppText>
          <AppText variant="caption" tone="muted">
            {nestCopy.reminderPrefHint}
          </AppText>
        </View>
        <CandySwitch
          value={enabled}
          disabled={busy || offline}
          accessibilityLabel="允许搭子提醒我"
          onValueChange={(next) => void toggle(next)}
        />
      </View>
      {offline ? (
        <AppText variant="caption" tone="warning">
          当前离线，连网后才能同步提醒偏好。
        </AppText>
      ) : null}
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
      <CandyButton label="完成" onPress={close} />
    </View>
  );
}

/** 8. 小窝成员管理弹层 */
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
  const { height } = useWindowDimensions();
  const [busyId, setBusyId] = useState<string | null>(null);
  const meMember = nest.members.find((m) => m.id === nest.me);
  const isOwner = Boolean(meMember?.owner);

  const handleRemove = async (memberId: string, alias: string) => {
    if (busyId || offline) return;
    const confirmed = await overlay.confirm({
      title: `移出「${alias}」？`,
      message: '移出后对方将不再收到本小窝的后续分享汇总；对方本机的个人项目与历史记录完全保留。',
      confirmLabel: '确认移出',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!confirmed) return;
    setBusyId(memberId);
    try {
      await nestClient.send({ type: 'removeMember', nestId: nest.id, memberId });
      close();
      overlay.toast(`已移出「${alias}」`);
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="小窝成员" onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        {nest.members.map((member) => {
          const isMe = member.id === nest.me;
          const badge = member.owner ? (isMe ? '房主 · 我' : '房主') : isMe ? '我' : '查看TA的项目';
          return (
            <View
              key={member.id}
              style={[styles.rowCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`筛选${member.alias}的项目`}
                onPress={() => {
                  onFilterMember(member.id);
                  close();
                }}
                style={styles.memberPress}
              >
                <MemberAvatar memberId={member.id} alias={member.alias} size={36} />
                <View style={styles.rowCardText}>
                  <AppText variant="callout" numberOfLines={1} style={styles.labelStrong}>
                    {member.alias}
                  </AppText>
                  <AppText variant="caption" tone="secondary" numberOfLines={1}>
                    {badge}
                  </AppText>
                </View>
              </Pressable>
              {isOwner && !isMe ? (
                <CandyButton
                  label="移除"
                  size="sm"
                  variant="danger"
                  loading={busyId === member.id}
                  disabled={offline || busyId !== null}
                  onPress={() => void handleRemove(member.id, member.alias)}
                />
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      <CandyButton
        label="邀请朋友"
        disabled={offline}
        onPress={() => {
          close();
          openNestInviteSheet(nest, offline);
        }}
      />
    </View>
  );
}

/** 9. 共同回忆与脚印弹层 */
export function openNestMemoriesSheet(nest: Nest): void {
  overlay.openSheet((close) => <MemoriesSheetBody nest={nest} close={close} />);
}

function MemoriesSheetBody({ nest, close }: { nest: Nest; close: () => void }) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const days = companionDaysOf(nest.createdAt, clock.now());
  const stage = stageSummaryOf(nest.footprints);
  const today = clock.today();

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="共同回忆" onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        <View style={styles.memoryHero}>
          <NestPetIllustration pet={nest.pet} size={116} showBody />
          <AppText variant="title2" align="center">
            和{nest.petName}一起的第 {days} 天
          </AppText>
          <AppText variant="callout" tone="secondary" align="center">
            阶段：{stage.name} · 共同脚印 {nest.footprints} 枚
          </AppText>
          {stage.nextStageAt !== null ? (
            <AppText variant="caption" tone="muted" align="center">
              再添 {stage.remainingToNext} 枚脚印进入下一阶段
            </AppText>
          ) : null}
        </View>

        {nest.pawDate ? (
          <View
            style={[styles.highlightCard, { backgroundColor: colors.accentSofter, borderColor: colors.accentSoft }]}
          >
            <ReactionGlyph reaction="paw" size={26} />
            <AppText variant="callout" tone="link" style={styles.flexText}>
              {nest.pawDate === today ? '今天你们在同一个项目上碰爪啦！' : `最近一次同项目碰爪：${nest.pawDate}`}
            </AppText>
          </View>
        ) : null}

        {nest.messages.length > 0 ? (
          <View style={styles.stack}>
            <AppText variant="caption" tone="muted">
              小窝里的温暖瞬间
            </AppText>
            {nest.messages.slice(0, 8).map((msg) => {
              const fromAlias = memberAliasOf(nest, msg.from);
              return (
                <View
                  key={msg.id}
                  style={[styles.rowCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}
                >
                  <ReactionGlyph reaction={msg.reaction} size={24} />
                  <AppText variant="callout" style={styles.flexText}>
                    {fromAlias}
                    {formatMessageBody(msg, nest.petName)}
                  </AppText>
                </View>
              );
            })}
          </View>
        ) : null}

        <AppText variant="caption" tone="muted">
          {nestCopy.autoCareHint}
        </AppText>
        <AppText variant="caption" tone="muted">
          第 1 天 · {nest.petName} 住进了「{nest.name}」。
        </AppText>
      </ScrollView>
      <CandyButton label="关闭" onPress={close} />
    </View>
  );
}

/** 10. 互动与鼓励卡弹层（送花 / 击掌 / 两种提醒 / 鼓励卡） */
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
  onBurst?: (reaction: 'highFive' | 'flower' | 'remind' | 'petRemind' | 'encourage') => void;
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
  onBurst?: (reaction: 'highFive' | 'flower' | 'remind' | 'petRemind' | 'encourage') => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alias = memberAliasOf(nest, participant.memberId);
  const rowMeta = rowDisplayMeta(row, nest.me);
  const doneToday = (participant.progress?.percent ?? 0) >= 100;

  const sendReaction = async (
    reaction: 'highFive' | 'flower' | 'remind' | 'petRemind' | 'encourage',
    label: string,
    phrase?: number,
  ) => {
    if (busy || offline) return;
    setBusy(true);
    setError(null);
    try {
      await nestClient.send({
        type: 'react',
        nestId: nest.id,
        rowId: row.id,
        memberId: participant.memberId,
        reaction,
        ...(phrase !== undefined ? { phrase } : {}),
      });
      haptics.selection();
      onBurst?.(reaction);
      close();
      overlay.toast(`已送给${alias} · ${label}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={`给${alias}一点鼓励`} onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        <View style={[styles.rowCard, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
          <MemberAvatar memberId={participant.memberId} alias={alias} size={40} />
          <AppText variant="callout" style={styles.flexText} numberOfLines={2}>
            {formatParticipantPreview(participant, rowMeta.title)}
          </AppText>
        </View>

        <View style={styles.reactGrid}>
          {QUICK_REACTIONS.map((item) => {
            const isRemind = item.reaction === 'remind' || item.reaction === 'petRemind';
            const disabled = busy || offline || (isRemind && doneToday);
            const label = item.reaction === 'petRemind' ? `${petSpeciesMeta[nest.pet].species}提醒` : item.label;
            return (
              <Pressable
                key={item.reaction}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => void sendReaction(item.reaction, item.sentText)}
                style={[
                  styles.reactTile,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.cardEdge,
                    opacity: disabled ? 0.45 : 1,
                  },
                ]}
              >
                <ReactionGlyph reaction={item.reaction} size={30} />
                <AppText variant="caption" numberOfLines={1}>
                  {label}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        <AppText variant="caption" tone="muted">
          {doneToday
            ? '对方今天已完成这项，送朵小花或击个掌吧。'
            : '轻轻提醒与宠物提醒受每日次数和免打扰时间约束；送花、击掌和鼓励卡随时可发。'}
        </AppText>

        {offline ? (
          <AppText variant="caption" tone="warning">
            当前离线，连网后才能发送互动。
          </AppText>
        ) : null}

        {error ? (
          <View style={[styles.errorBanner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
            <AppText variant="caption" tone="danger">
              {error}
            </AppText>
          </View>
        ) : null}

        <AppText variant="callout" style={styles.labelStrong}>
          写张鼓励卡
        </AppText>
        <View style={styles.cardList}>
          {encouragements.map((phraseText, idx) => (
            <Pressable
              key={phraseText}
              accessibilityRole="button"
              accessibilityLabel={`发送鼓励：${phraseText}`}
              disabled={busy || offline}
              onPress={() => void sendReaction('encourage', '鼓励卡', idx)}
              style={[
                styles.rowCard,
                {
                  backgroundColor: colors.sunken,
                  borderColor: colors.hairline,
                  opacity: busy || offline ? 0.5 : 1,
                },
              ]}
            >
              <ReactionGlyph reaction="encourage" size={24} />
              <AppText variant="callout" style={styles.flexText}>
                {phraseText}
              </AppText>
              <Icon name="chevron-right" size={16} color={colors.textMuted} />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

/** 11. 小窝管理总弹层（... 按钮） */
export function openNestManageSheet({
  nest,
  state,
  onFilterMember,
  onOpenPrivacy,
}: {
  nest: Nest;
  state: NestState;
  onFilterMember: (memberId: string) => void;
  onOpenPrivacy: () => void;
}): void {
  const isOwner = Boolean(nest.members.find((m) => m.id === nest.me)?.owner);
  overlay.openSheet((close) => (
    <ManageNestSheetBody
      nest={nest}
      state={state}
      isOwner={isOwner}
      onFilterMember={onFilterMember}
      onOpenPrivacy={onOpenPrivacy}
      close={close}
    />
  ));
}

function ManageNestSheetBody({
  nest,
  state,
  isOwner,
  onFilterMember,
  onOpenPrivacy,
  close,
}: {
  nest: Nest;
  state: NestState;
  isOwner: boolean;
  onFilterMember: (memberId: string) => void;
  onOpenPrivacy: () => void;
  close: () => void;
}) {
  const { height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);

  const handleLeaveOrDisband = async () => {
    if (busy || state.offline) return;
    const confirmed = await overlay.confirm({
      title: isOwner ? `解散「${nest.name}」？` : `退出「${nest.name}」？`,
      message: isOwner
        ? '解散后小窝将被删除，所有成员不再同步这个小窝。你和其他人的本机个人项目与打卡记录完全保留。'
        : '退出后你将离开这个小窝，不再分享进度。你的本机个人项目与打卡记录完全保留。',
      confirmLabel: isOwner ? '确认解散' : '确认退出',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await nestClient.send({ type: isOwner ? 'disband' : 'leave', nestId: nest.id });
      close();
      overlay.toast(isOwner ? '已解散小窝，个人记录保留' : '已退出小窝，个人记录保留');
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title={nest.name} onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        <View style={styles.cardList}>
          <ListRow
            icon="edit"
            label="编辑小窝"
            value="名字与宠物"
            onPress={() => {
              close();
              openNestEditSheet(nest, state.offline);
            }}
          />
          <ListRow
            icon="tab-me"
            label="成员与邀请"
            value={`${nest.members.length} 人`}
            showDivider
            onPress={() => {
              close();
              openNestMembersSheet({ nest, offline: state.offline, onFilterMember });
            }}
          />
          <ListRow
            icon="plus"
            label="添加项目"
            showDivider
            onPress={() => {
              close();
              openNestProjects({ mode: 'add', nestId: nest.id });
            }}
          />
          <ListRow
            icon="bell"
            label="互动偏好"
            value={state.allowReminders ? '已开启提醒' : '仅收花与击掌'}
            showDivider
            onPress={() => {
              close();
              openNestPreferencesSheet(state.allowReminders, state.offline);
            }}
          />
          <ListRow
            icon="star"
            label="共同回忆"
            value={`第 ${companionDaysOf(nest.createdAt, clock.now())} 天`}
            showDivider
            onPress={() => {
              close();
              openNestMemoriesSheet(nest);
            }}
          />
          <ListRow
            icon="lock"
            label="身份与账号管理"
            showDivider
            onPress={() => {
              close();
              onOpenPrivacy();
            }}
          />
        </View>
        <CandyButton
          label={isOwner ? '解散小窝' : '退出小窝'}
          variant="danger"
          loading={busy}
          disabled={busy || state.offline}
          onPress={() => void handleLeaveOrDisband()}
        />
      </ScrollView>
    </View>
  );
}

/** 12. 输入邀请码弹层 */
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
  return (
    <View style={styles.sheetRoot}>
      <SheetHeader title="输入邀请码" onClose={close} />
      <ScrollView style={{ maxHeight: sheetMaxHeight(height) }} contentContainerStyle={styles.scrollBody}>
        <NestJoinForm
          initialToken={initialToken}
          offline={state.offline}
          connected={state.connected}
          onJoined={(nestId) => {
            close();
            onJoined(nestId);
          }}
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
  headTitle: { flex: 1, textAlign: 'center' },
  scrollBody: { gap: space.md, paddingBottom: space.xs },
  stack: { gap: space.md },
  cardList: { gap: space.xs },
  labelStrong: { fontWeight: '600' },
  flexText: { flex: 1 },
  rowCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: inset.card,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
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
    minHeight: 74,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
    paddingHorizontal: 4,
  },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  prefText: { flex: 1, gap: 4 },
  errorBanner: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
