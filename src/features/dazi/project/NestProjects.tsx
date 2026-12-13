/**
 * 搭子项目关联、分享与管理弹层（add / join / manage / share）。
 * 由 openNestProjects 统一调度，通过全局 overlay 底部面板呈现；新建项目跳转时保留并恢复上下文。
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import type { Nest, NestBinding, NestChoice, NestState, ProjectKind, Visibility } from '@/domain/dazi/nest';
import { isDaziEnabled } from '@/features/dazi/gate';
import { waterBinding } from '@/services/healthWaterService';
import { nestClient } from '@/services/dazi/nestClient';
import { getProject } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { RoundIconButton } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { useNestState } from '@/features/dazi/nest/useNestClient';
import { NestPetAvatar } from './NestPetAvatar';
import {
  VISIBILITY_OPTIONS,
  activeBindingInNest,
  findNestById,
  hasCrossNestConflict,
  kindLabel,
  rowPublicMeta,
  validateShareProjectLimits,
  visibilityLabel,
} from './nestProjectHelpers';

export type NestProjectMode = 'add' | 'join' | 'manage' | 'share';

export interface OpenNestProjectsOptions {
  nestId?: string;
  rowId?: string;
  projectId?: string;
  mode: NestProjectMode;
  /** 新建小窝带入项目时传入，发布成功后直接打开该小窝邀请面板 */
  onInvite?: (nest: Nest, offline: boolean) => void;
}

type PendingContext =
  | {
      mode: 'add';
      nestId: string;
      selectedIds: string[];
      visibility: Visibility;
      onInvite?: (nest: Nest, offline: boolean) => void;
    }
  | {
      mode: 'join';
      nestId: string;
      rowId: string;
      visibility: Visibility;
      requiredKind: ProjectKind;
    };

const pendingContextRef: { current: PendingContext | null } = { current: null };
const sheetKeyCounter = { current: 0 };

function nextSheetKey(mode: NestProjectMode): string {
  sheetKeyCounter.current += 1;
  return `${mode}:${sheetKeyCounter.current}`;
}

export function clearPendingNestProjects(): void {
  pendingContextRef.current = null;
}

export function resumePendingNestProjects(createdProjectId?: string): boolean {
  const ctx = pendingContextRef.current;
  if (!ctx) return false;
  pendingContextRef.current = null;
  if (!isDaziEnabled() || !nestClient.getState().connected) return false;

  if (ctx.mode === 'add') {
    const nextSelected =
      createdProjectId && !ctx.selectedIds.includes(createdProjectId)
        ? [...ctx.selectedIds, createdProjectId]
        : ctx.selectedIds;
    const sheetKey = nextSheetKey('add');
    overlay.openSheet((close) => (
      <NestProjectsSheet
        key={sheetKey}
        options={{ mode: 'add', nestId: ctx.nestId, projectId: createdProjectId, onInvite: ctx.onInvite }}
        initialSelectedIds={nextSelected}
        initialVisibility={ctx.visibility}
        close={close}
      />
    ));
    return true;
  }

  const compatible =
    createdProjectId !== undefined &&
    (nestClient.projects() as NestChoice[]).some(
      (choice) => choice.id === createdProjectId && choice.kind === ctx.requiredKind && !choice.unavailable,
    );
  const sheetKey = nextSheetKey('join');
  overlay.openSheet((close) => (
    <NestProjectsSheet
      key={sheetKey}
      options={{ mode: 'join', nestId: ctx.nestId, rowId: ctx.rowId }}
      initialChosenId={compatible ? createdProjectId : undefined}
      initialVisibility={ctx.visibility}
      close={close}
    />
  ));
  return true;
}

function openInfoSheet(title: string, message: string) {
  overlay.openSheet((close) => (
    <View style={styles.sheetRoot}>
      <SheetHead title={title} onClose={close} />
      <AppText variant="body" tone="secondary">
        {message}
      </AppText>
      <CandyButton label="知道了" onPress={close} />
    </View>
  ));
}

function openConnectPrompt(projectId?: string) {
  overlay.openSheet((close) => (
    <View style={styles.sheetRoot}>
      <SheetHead title="先连接搭子测试身份" onClose={close} />
      <AppText variant="body" tone="secondary">
        个人项目和打卡记录始终保存在本机。连接后，你可以自由选择要分享给小窝的项目汇总。
      </AppText>
      <CandyButton
        label="去连接搭子"
        onPress={() => {
          close();
          router.push(projectId ? { pathname: '/dazi', params: { projectId } } : '/dazi');
        }}
      />
      <CandyButton label="暂不连接" variant="text" onPress={close} />
    </View>
  ));
}

export function openNestProjects(options: OpenNestProjectsOptions): void {
  if (!isDaziEnabled()) return;
  const state: NestState = nestClient.getState();

  if (options.mode === 'share') {
    if (!options.projectId) return;
    const project = getProject(options.projectId);
    if (!project) {
      overlay.toast('找不到这个项目');
      return;
    }
    const existingBindings = state.bindings.filter((b: NestBinding) => b.projectId === options.projectId && !b.stopped);
    if (waterBinding()?.projectId === options.projectId && existingBindings.length === 0) {
      openInfoSheet('暂不支持分享', '已关联健康数据的项目不能参与搭子，健康明细只保存在本机。');
      return;
    }
    if (project.status !== 'active' && existingBindings.length === 0) {
      openInfoSheet(
        '暂不支持分享',
        project.status === 'paused' ? '已暂停的项目恢复后才可分享给搭子。' : '已毕业的项目不再同步到搭子小窝。',
      );
      return;
    }
    if (!state.connected) {
      if (!state.configured) {
        openInfoSheet('个人记录保存在本机', '当前未配置搭子测试服务，该项目已保存在你的本机记录中。');
        return;
      }
      router.push({ pathname: '/dazi', params: { projectId: options.projectId } });
      return;
    }
  } else if (!state.connected) {
    if (!state.configured) {
      openInfoSheet('个人记录保存在本机', '当前未配置搭子测试服务，无法同步到小窝。');
      return;
    }
    openConnectPrompt(options.projectId);
    return;
  }

  const sheetKey = nextSheetKey(options.mode);
  overlay.openSheet((close) => <NestProjectsSheet key={sheetKey} options={options} close={close} />);
}

function SheetHead({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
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

function VisibilityPicker({ value, onChange }: { value: Visibility; onChange: (next: Visibility) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <AppText variant="callout" style={styles.sectionTitle}>
        搭子可以看见
      </AppText>
      <View style={styles.visibilityList}>
        {VISIBILITY_OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${option.label}，${option.hint}`}
              onPress={() => onChange(option.value)}
              style={[
                styles.visibilityRow,
                {
                  backgroundColor: selected ? colors.accentSofter : colors.sunken,
                  borderColor: selected ? colors.accent : colors.hairline,
                },
              ]}
            >
              <View style={styles.visibilityText}>
                <AppText variant="callout" tone={selected ? 'link' : 'primary'}>
                  {option.label}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {option.hint}
                </AppText>
              </View>
              <View style={[styles.radioOuter, { borderColor: selected ? colors.accent : colors.textMuted }]}>
                {selected ? <View style={[styles.radioInner, { backgroundColor: colors.accent }]} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function SharePreviewBox({ choices, visibility }: { choices: readonly NestChoice[]; visibility: Visibility }) {
  const { colors } = useTheme();

  return (
    <View style={[styles.previewBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
      <AppText variant="caption" tone="muted">
        公开内容预览{choices.length > 1 ? `（共 ${choices.length} 项）` : ''}
      </AppText>
      {choices.length === 0 ? (
        <AppText variant="callout" tone="secondary">
          选择上方项目后，这里会逐项列出实际分享的内容
        </AppText>
      ) : (
        <ScrollView nestedScrollEnabled style={styles.previewScroll} contentContainerStyle={styles.previewList}>
          {choices.map((choice, index) => {
            const displayName = visibility === 'private' ? '私人项目' : choice.name;
            const progressText =
              visibility === 'detail' && choice.progress?.detail
                ? `${choice.progress.detail.value} / ${choice.progress.detail.target} ${choice.progress.detail.unit}（${choice.progress.percent}%）`
                : `${Math.max(0, Math.min(100, Math.round(choice.progress?.percent ?? 0)))}%`;
            return (
              <View
                key={choice.id}
                style={[
                  styles.previewItem,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
                ]}
              >
                <View style={styles.previewItemLeft}>
                  <AppText variant="callout" numberOfLines={1} style={styles.previewItemName}>
                    {displayName}
                  </AppText>
                  {visibility !== 'private' ? (
                    <AppText variant="caption" tone="muted" numberOfLines={1}>
                      {kindLabel(choice.kind)}
                    </AppText>
                  ) : null}
                </View>
                <AppText variant="callout" tone="link" numberOfLines={1}>
                  {progressText}
                </AppText>
              </View>
            );
          })}
        </ScrollView>
      )}
      <AppText variant="caption" tone="muted">
        {visibility === 'private'
          ? '当前及后续加入的小窝成员都可见。仅分享今日完成比例，隐藏名称与类型，他人无法通过此项加入；历史记录、备注、心情和健康关联绝不上传。'
          : '当前及后续加入的小窝成员都可见。仅分享当前归属日汇总（含今天已完成进度），历史记录、备注、心情和健康关联绝不上传。'}
      </AppText>
    </View>
  );
}

type SheetStep =
  'add' | 'joinPick' | 'joinConfirm' | 'manage' | 'manageConfirmRemove' | 'shareChoose' | 'shareConfirm' | 'proPrompt';

interface NestProjectsSheetProps {
  options: OpenNestProjectsOptions;
  initialSelectedIds?: string[];
  initialChosenId?: string;
  initialVisibility?: Visibility;
  close: () => void;
}

function NestProjectsSheet({
  options,
  initialSelectedIds,
  initialChosenId,
  initialVisibility = 'percent',
  close,
}: NestProjectsSheetProps) {
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const state: NestState = useNestState();
  const choices = useMemo<NestChoice[]>(() => {
    void state.connected;
    void state.nests;
    void state.bindings;
    return nestClient.projects();
  }, [state.bindings, state.connected, state.nests]);

  const initialStep: SheetStep = (() => {
    if (options.mode === 'add') return 'add';
    if (options.mode === 'join') return initialChosenId ? 'joinConfirm' : 'joinPick';
    if (options.mode === 'manage') return 'manage';
    return 'shareChoose';
  })();

  const [step, setStep] = useState<SheetStep>(initialStep);
  const [returnStep, setReturnStep] = useState<SheetStep>(initialStep);
  const [activeNestId, setActiveNestId] = useState<string | undefined>(options.nestId);
  const [activeRowId, setActiveRowId] = useState<string | undefined>(options.rowId);
  const [visibility, setVisibility] = useState<Visibility>(() => {
    if (options.mode === 'manage' && options.nestId && options.rowId) {
      const binding = state.bindings.find(
        (b) => b.nestId === options.nestId && b.rowId === options.rowId && !b.stopped,
      );
      if (binding) return binding.visibility;
      const targetNest = findNestById(state.nests, options.nestId);
      const targetRow = targetNest?.rows.find((r) => r.id === options.rowId);
      const mePart = targetNest ? targetRow?.participants.find((p) => p.memberId === targetNest.me) : undefined;
      if (mePart) return mePart.visibility;
    }
    return initialVisibility;
  });
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (initialSelectedIds) return initialSelectedIds;
    if (options.mode === 'add' && options.projectId && options.nestId) {
      const choice = choices.find((c) => c.id === options.projectId);
      const alreadyLinked = activeBindingInNest(state, options.projectId, options.nestId);
      if (choice && !choice.unavailable && !alreadyLinked) return [choice.id];
    }
    return [];
  });
  const [chosenId, setChosenId] = useState<string | undefined>(initialChosenId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choiceMap = useMemo(() => new Map<string, NestChoice>(choices.map((c) => [c.id, c])), [choices]);
  const nest = findNestById(state.nests, activeNestId);
  const row = nest?.rows.find((r) => r.id === activeRowId);

  const maxScrollHeight = Math.max(220, Math.min(440, windowHeight * 0.56));

  const goProPrompt = (fromStep: SheetStep) => {
    setError(null);
    setReturnStep(fromStep);
    setStep('proPrompt');
  };

  const renderOfflineNotice = () =>
    state.offline ? (
      <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.warning }]}>
        <AppText variant="caption" tone="warning" style={styles.bannerText}>
          当前处于离线状态，连网后才能同步分享变更；本机个人记录不受影响。
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="刷新连接"
          hitSlop={8}
          onPress={() => void nestClient.refresh().catch(() => {})}
        >
          <AppText variant="caption" tone="link">
            刷新
          </AppText>
        </Pressable>
      </View>
    ) : null;

  const renderError = () =>
    error ? (
      <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
        <AppText variant="caption" tone="danger" style={styles.bannerText}>
          {error}
        </AppText>
      </View>
    ) : null;

  if (step === 'proPrompt') {
    return (
      <View style={styles.sheetRoot}>
        <SheetHead title="一份记录，分享给多组搭子" onBack={() => setStep(returnStep)} onClose={close} />
        <AppText variant="body" tone="secondary">
          同一个个人项目跨组分享给多个搭子小窝属于 Pro
          权益。开启后，一次打卡即可同步更新多个小窝，每组的可见范围仍可单独设置。
        </AppText>
        <View style={[styles.previewBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
          <AppText variant="caption" tone="muted">
            当前开发验证环境无真实支付或扣费。如需体验跨组复用同一项目，请使用带 Pro
            标记的测试身份连接，或返回改选其他尚未分享的项目。
          </AppText>
        </View>
        <CandyButton label="返回修改" onPress={() => setStep(returnStep)} />
        <CandyButton label="取消" variant="text" onPress={close} />
      </View>
    );
  }

  if (step === 'add') {
    if (!nest) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title="添加项目" onClose={close} />
          <AppText variant="body" tone="secondary">
            找不到对应的小窝，请刷新后再试。
          </AppText>
          <CandyButton label="关闭" onPress={close} />
        </View>
      );
    }

    const candidates = choices.filter((c) => !activeBindingInNest(state, c.id, nest.id));
    const available = candidates.filter((c) => !c.unavailable);
    const unavailable = candidates.filter((c) => Boolean(c.unavailable));
    const selectedChoices = selectedIds.map((id) => choiceMap.get(id)).filter((c): c is NestChoice => Boolean(c));

    const toggleId = (id: string) => {
      setError(null);
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    };

    const launchCreate = () => {
      pendingContextRef.current = {
        mode: 'add',
        nestId: nest.id,
        selectedIds,
        visibility,
        onInvite: options.onInvite,
      };
      close();
      router.push({ pathname: '/project/new', params: { daziReturn: '1' } });
    };

    const submitAdd = async () => {
      if (selectedChoices.length === 0 || busy) return;
      for (const item of selectedChoices) {
        const limitErr = validateShareProjectLimits(item.name, item.progress?.detail?.unit);
        if (limitErr) {
          setError(`「${item.name}」${limitErr}`);
          return;
        }
      }
      if (!state.pro && selectedChoices.some((item) => hasCrossNestConflict(state, item.id, nest.id))) {
        goProPrompt('add');
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await nestClient.publish(
          nest.id,
          selectedChoices.map((item) => ({ projectId: item.id, visibility })),
        );
        close();
        if (options.onInvite) {
          const latestState = nestClient.getState();
          const latestNest = findNestById(latestState.nests, nest.id) ?? nest;
          options.onInvite(latestNest, latestState.offline);
        } else {
          overlay.toast(`已添加 ${selectedChoices.length} 个项目`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '添加失败，请稍后重试');
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead title={`添加到「${nest.name}」`} onClose={close} />
        <ScrollView style={{ maxHeight: maxScrollHeight }} contentContainerStyle={styles.scrollContent}>
          {renderOfflineNotice()}
          <AppText variant="caption" tone="secondary">
            勾选要分享到这个小窝的项目，成员会按自愿原则决定是否一起坚持。
          </AppText>

          {available.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.sunken }]}>
              <AppText variant="callout" tone="secondary">
                {choices.length === 0 ? '还没有可分享的个人项目' : '你的可用项目都已在这个小窝里啦'}
              </AppText>
            </View>
          ) : (
            <View style={styles.list}>
              {available.map((choice) => {
                const checked = selectedIds.includes(choice.id);
                const crossNest = hasCrossNestConflict(state, choice.id, nest.id);
                return (
                  <Pressable
                    key={choice.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={choice.name}
                    onPress={() => toggleId(choice.id)}
                    style={[
                      styles.choiceRow,
                      {
                        backgroundColor: checked ? colors.accentSofter : colors.card,
                        borderColor: checked ? colors.accent : colors.cardEdge,
                      },
                    ]}
                  >
                    <View style={styles.choiceText}>
                      <AppText variant="callout" numberOfLines={1}>
                        {choice.name}
                      </AppText>
                      <AppText
                        variant="caption"
                        tone={crossNest && !state.pro ? 'warning' : 'secondary'}
                        numberOfLines={1}
                      >
                        {crossNest
                          ? state.pro
                            ? '已分享给其他小窝 · 可跨组复用'
                            : '已分享给其他小窝 · 需 Pro'
                          : `${kindLabel(choice.kind)} · 今日 ${choice.progress?.percent ?? 0}%`}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          backgroundColor: checked ? colors.accent : 'transparent',
                          borderColor: checked ? colors.accent : colors.textMuted,
                        },
                      ]}
                    >
                      {checked ? <Icon name="check" size={14} color={colors.onPrimary} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          {unavailable.length > 0 ? (
            <View style={styles.list}>
              <AppText variant="caption" tone="muted">
                暂不可分享（仅保留在本机）
              </AppText>
              {unavailable.map((choice) => (
                <View
                  key={choice.id}
                  accessibilityState={{ disabled: true }}
                  style={[
                    styles.choiceRow,
                    styles.disabledRow,
                    { backgroundColor: colors.sunken, borderColor: colors.hairline },
                  ]}
                >
                  <View style={styles.choiceText}>
                    <AppText variant="callout" tone="muted" numberOfLines={1}>
                      {choice.name}
                    </AppText>
                    <AppText variant="caption" tone="muted" numberOfLines={2}>
                      {choice.unavailable}
                    </AppText>
                  </View>
                  <Icon name="lock" size={16} color={colors.textMuted} />
                </View>
              ))}
            </View>
          ) : null}

          <CandyButton label="＋ 新建项目" variant="secondary" size="md" onPress={launchCreate} />
          <VisibilityPicker value={visibility} onChange={setVisibility} />
          <SharePreviewBox choices={selectedChoices} visibility={visibility} />
          {renderError()}
        </ScrollView>
        <CandyButton
          label={
            selectedChoices.length > 0
              ? options.onInvite
                ? '添加并邀请朋友'
                : `添加 ${selectedChoices.length} 个项目`
              : '请选择项目'
          }
          disabled={selectedChoices.length === 0 || state.offline || busy}
          loading={busy}
          onPress={() => void submitAdd()}
        />
      </View>
    );
  }

  if (step === 'joinPick' || step === 'joinConfirm') {
    if (!nest || !row) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title="加入项目" onClose={close} />
          <AppText variant="body" tone="secondary">
            找不到这个搭子项目，可能已被移除。
          </AppText>
          <CandyButton label="关闭" onPress={close} />
        </View>
      );
    }

    const meta = rowPublicMeta(row, nest.me);
    if (meta.joined) {
      return (
        <ManageRowView
          nest={nest}
          rowId={row.id}
          choiceMap={choiceMap}
          state={state}
          initialVisibility={visibility}
          close={close}
        />
      );
    }

    if (!meta.canJoin || !meta.kind) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title="私人项目" onClose={close} />
          <AppText variant="body" tone="secondary">
            对方选择了「仅完成比例」，项目名称与类型均已隐藏，因此不开放从这里加入。你可以新建或分享自己的项目到小窝。
          </AppText>
          <CandyButton label="知道了" onPress={close} />
        </View>
      );
    }

    const rowKind = meta.kind;
    const compatibleChoices = choices.filter(
      (c) => c.kind === rowKind && !c.unavailable && !activeBindingInNest(state, c.id, nest.id),
    );
    const blockedSameKind = choices.filter(
      (c) => c.kind === rowKind && Boolean(c.unavailable) && !activeBindingInNest(state, c.id, nest.id),
    );

    if (step === 'joinPick') {
      const launchJoinCreate = () => {
        pendingContextRef.current = {
          mode: 'join',
          nestId: nest.id,
          rowId: row.id,
          visibility,
          requiredKind: rowKind,
        };
        close();
        router.push({
          pathname: '/project/new',
          params: { daziReturn: '1', daziKind: rowKind, daziName: meta.title },
        });
      };

      return (
        <View style={styles.sheetRoot}>
          <SheetHead title={`一起坚持 · ${meta.title}`} onClose={close} />
          <ScrollView style={{ maxHeight: maxScrollHeight }} contentContainerStyle={styles.scrollContent}>
            {renderOfflineNotice()}
            <AppText variant="caption" tone="secondary">
              选择一个相同记录方式（{kindLabel(rowKind)}）的个人项目参加，你的目标完全独立，过往打卡记录不会上传。
            </AppText>

            {compatibleChoices.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.sunken }]}>
                <AppText variant="callout" tone="secondary">
                  还没有可用的「{kindLabel(rowKind)}」项目，新建一个就能马上加入。
                </AppText>
              </View>
            ) : (
              <View style={styles.list}>
                {compatibleChoices.map((choice) => {
                  const crossNest = hasCrossNestConflict(state, choice.id, nest.id);
                  return (
                    <Pressable
                      key={choice.id}
                      accessibilityRole="button"
                      accessibilityLabel={`选择 ${choice.name}`}
                      onPress={() => {
                        setError(null);
                        setChosenId(choice.id);
                        setStep('joinConfirm');
                      }}
                      style={[styles.choiceRow, { backgroundColor: colors.card, borderColor: colors.cardEdge }]}
                    >
                      <View style={styles.choiceText}>
                        <AppText variant="callout" numberOfLines={1}>
                          {choice.name}
                        </AppText>
                        <AppText
                          variant="caption"
                          tone={crossNest && !state.pro ? 'warning' : 'secondary'}
                          numberOfLines={1}
                        >
                          {crossNest
                            ? state.pro
                              ? '已分享给其他小窝 · 可跨组复用'
                              : '已分享给其他小窝 · 需 Pro'
                            : `今日 ${choice.progress?.percent ?? 0}%`}
                        </AppText>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textMuted} />
                    </Pressable>
                  );
                })}
              </View>
            )}

            {blockedSameKind.length > 0 ? (
              <View style={styles.list}>
                <AppText variant="caption" tone="muted">
                  不可参加的项目
                </AppText>
                {blockedSameKind.map((choice) => (
                  <View
                    key={choice.id}
                    style={[
                      styles.choiceRow,
                      styles.disabledRow,
                      { backgroundColor: colors.sunken, borderColor: colors.hairline },
                    ]}
                  >
                    <View style={styles.choiceText}>
                      <AppText variant="callout" tone="muted" numberOfLines={1}>
                        {choice.name}
                      </AppText>
                      <AppText variant="caption" tone="muted" numberOfLines={2}>
                        {choice.unavailable}
                      </AppText>
                    </View>
                    <Icon name="lock" size={16} color={colors.textMuted} />
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
          <CandyButton label={`＋ 新建「${meta.title}」项目`} variant="secondary" onPress={launchJoinCreate} />
        </View>
      );
    }

    const chosen = chosenId ? choiceMap.get(chosenId) : undefined;
    if (!chosen || chosen.unavailable || chosen.kind !== rowKind) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title="确认参加" onBack={() => setStep('joinPick')} onClose={close} />
          <AppText variant="body" tone="secondary">
            所选项目不可用，请重新选择。
          </AppText>
          <CandyButton label="返回选择" onPress={() => setStep('joinPick')} />
        </View>
      );
    }

    const submitJoin = async () => {
      if (busy) return;
      const limitErr = validateShareProjectLimits(chosen.name, chosen.progress?.detail?.unit);
      if (limitErr) {
        setError(limitErr);
        return;
      }
      if (!state.pro && hasCrossNestConflict(state, chosen.id, nest.id)) {
        goProPrompt('joinConfirm');
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await nestClient.publish(nest.id, [{ projectId: chosen.id, rowId: row.id, visibility }]);
        close();
        overlay.toast('加入成功，按自己的目标坚持吧');
      } catch (err) {
        setError(err instanceof Error ? err.message : '加入失败，请稍后重试');
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead title="确认参加" onBack={() => setStep('joinPick')} onClose={close} />
        <ScrollView style={{ maxHeight: maxScrollHeight }} contentContainerStyle={styles.scrollContent}>
          {renderOfflineNotice()}
          <View style={[styles.choiceRow, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
            <View style={styles.choiceText}>
              <AppText variant="title3" numberOfLines={1}>
                {chosen.name}
              </AppText>
              <AppText variant="caption" tone="secondary">
                加入「{meta.title}」 · 目标各自独立
              </AppText>
            </View>
          </View>
          <VisibilityPicker value={visibility} onChange={setVisibility} />
          <SharePreviewBox choices={[chosen]} visibility={visibility} />
          {renderError()}
        </ScrollView>
        <CandyButton
          label="确认参加"
          disabled={state.offline || busy}
          loading={busy}
          onPress={() => void submitJoin()}
        />
      </View>
    );
  }

  if (step === 'manage' || step === 'manageConfirmRemove') {
    if (!nest || !activeRowId) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title="管理分享" onClose={close} />
          <AppText variant="body" tone="secondary">
            找不到该分享记录，可能已从当前小窝移除。
          </AppText>
          <CandyButton label="关闭" onPress={close} />
        </View>
      );
    }

    return (
      <ManageRowView
        key={`${nest.id}:${activeRowId}`}
        nest={nest}
        rowId={activeRowId}
        choiceMap={choiceMap}
        state={state}
        initialVisibility={visibility}
        onBack={options.mode === 'share' ? () => setStep('shareChoose') : undefined}
        close={close}
      />
    );
  }

  // mode === 'share': shareChoose / shareConfirm
  const shareProjectId = options.projectId;
  const shareChoice = shareProjectId ? choiceMap.get(shareProjectId) : undefined;
  const localProject = shareProjectId ? getProject(shareProjectId) : null;
  const shareName = shareChoice?.name ?? localProject?.name ?? '当前项目';

  if (step === 'shareConfirm') {
    if (!nest || !shareProjectId || !shareChoice) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title="确认分享" onBack={() => setStep('shareChoose')} onClose={close} />
          <AppText variant="body" tone="secondary">
            找不到目标小窝或项目。
          </AppText>
          <CandyButton label="返回" onPress={() => setStep('shareChoose')} />
        </View>
      );
    }

    const submitShare = async () => {
      if (busy) return;
      const limitErr = validateShareProjectLimits(shareChoice.name, shareChoice.progress?.detail?.unit);
      if (limitErr) {
        setError(limitErr);
        return;
      }
      if (!state.pro && hasCrossNestConflict(state, shareProjectId, nest.id)) {
        goProPrompt('shareConfirm');
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await nestClient.publish(nest.id, [{ projectId: shareProjectId, visibility }]);
        close();
        overlay.toast(`已分享到「${nest.name}」`);
      } catch (err) {
        setError(err instanceof Error ? err.message : '分享失败，请稍后重试');
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead title={`分享到「${nest.name}」`} onBack={() => setStep('shareChoose')} onClose={close} />
        <ScrollView style={{ maxHeight: maxScrollHeight }} contentContainerStyle={styles.scrollContent}>
          {renderOfflineNotice()}
          <VisibilityPicker value={visibility} onChange={setVisibility} />
          <SharePreviewBox choices={[shareChoice]} visibility={visibility} />
          {renderError()}
        </ScrollView>
        <CandyButton
          label="确认分享"
          disabled={state.offline || busy}
          loading={busy}
          onPress={() => void submitShare()}
        />
      </View>
    );
  }

  return (
    <View style={styles.sheetRoot}>
      <SheetHead title={`和搭子一起 · ${shareName}`} onClose={close} />
      <ScrollView style={{ maxHeight: maxScrollHeight }} contentContainerStyle={styles.scrollContent}>
        {renderOfflineNotice()}
        {state.nests.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.sunken }]}>
            <AppText variant="callout" tone="secondary">
              还没有搭子小窝。先建一个小窝并邀请朋友，就能把「{shareName}」带过去一起坚持。
            </AppText>
          </View>
        ) : (
          <View style={styles.list}>
            {state.nests.map((item) => {
              const existing = shareProjectId ? activeBindingInNest(state, shareProjectId, item.id) : undefined;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.name}
                  onPress={() => {
                    setError(null);
                    setActiveNestId(item.id);
                    if (existing) {
                      setActiveRowId(existing.rowId);
                      setVisibility(existing.visibility);
                      setStep('manage');
                    } else {
                      setVisibility('percent');
                      setStep('shareConfirm');
                    }
                  }}
                  style={[styles.choiceRow, { backgroundColor: colors.card, borderColor: colors.cardEdge }]}
                >
                  <NestPetAvatar pet={item.pet} size={34} />
                  <View style={styles.choiceText}>
                    <AppText variant="callout" numberOfLines={1}>
                      {item.name}
                    </AppText>
                    <AppText variant="caption" tone={existing ? 'link' : 'secondary'} numberOfLines={1}>
                      {existing
                        ? `已关联 · ${visibilityLabel(existing.visibility)} · 管理分享`
                        : `${item.rows.length} 个项目 · 点击分享到这里`}
                    </AppText>
                  </View>
                  <Icon name="chevron-right" size={18} color={colors.textMuted} />
                </Pressable>
              );
            })}
          </View>
        )}
        <AppText variant="caption" tone="muted">
          朋友加入后可以自愿参加。你可以随时停止分享，个人项目和记录始终保留在本机。
        </AppText>
      </ScrollView>
      <CandyButton
        label="邀请新朋友"
        variant={state.nests.length === 0 ? 'primary' : 'secondary'}
        onPress={() => {
          close();
          router.push({ pathname: '/dazi/create', params: { projectId: shareProjectId } });
        }}
      />
    </View>
  );
}

function ManageRowView({
  nest,
  rowId,
  choiceMap,
  state,
  initialVisibility,
  onBack,
  close,
}: {
  nest: Nest;
  rowId: string;
  choiceMap: Map<string, NestChoice>;
  state: NestState;
  initialVisibility: Visibility;
  onBack?: () => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const binding = state.bindings.find((b) => b.nestId === nest.id && b.rowId === rowId && !b.stopped);
  const choice = binding ? choiceMap.get(binding.projectId) : undefined;
  const localProject = binding ? getProject(binding.projectId) : null;
  const row = nest.rows.find((r) => r.id === rowId);
  const myParticipant = row?.participants.find((p) => p.memberId === nest.me);
  const projectName =
    choice?.name ??
    localProject?.name ??
    (myParticipant && myParticipant.visibility !== 'private' ? myParticipant.name : '当前项目');

  const [visibility, setVisibility] = useState<Visibility>(
    binding?.visibility ?? myParticipant?.visibility ?? initialVisibility,
  );
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!binding && !myParticipant) {
    return (
      <View style={styles.sheetRoot}>
        <SheetHead title="管理分享" onBack={onBack} onClose={close} />
        <AppText variant="body" tone="secondary">
          这项分享已从当前小窝移除。
        </AppText>
        <CandyButton label="关闭" onPress={close} />
      </View>
    );
  }

  if (confirmRemove) {
    const submitRemove = async () => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        await nestClient.unshare(nest.id, rowId);
        close();
        overlay.toast('已移除，个人项目保留');
      } catch (err) {
        setError(err instanceof Error ? err.message : '移除失败，请稍后重试');
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead title="停止分享这项记录？" onBack={() => setConfirmRemove(false)} onClose={close} />
        <AppText variant="body" tone="secondary">
          你在「{nest.name}」的这项进度将移除。你的个人项目、历史记录、其他小窝以及其他成员的记录都会保留。
        </AppText>
        {error ? (
          <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
            <AppText variant="caption" tone="danger" style={styles.bannerText}>
              {error}
            </AppText>
          </View>
        ) : null}
        <CandyButton
          label="确认移除"
          variant="danger"
          loading={busy}
          disabled={busy}
          onPress={() => void submitRemove()}
        />
        <CandyButton label="取消" variant="text" onPress={() => setConfirmRemove(false)} />
      </View>
    );
  }

  const submitUpdate = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await nestClient.setVisibility(nest.id, rowId, visibility);
      close();
      overlay.toast('已更新此组的分享范围');
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const previewChoice: NestChoice = choice ?? {
    id: binding?.projectId ?? rowId,
    name: projectName,
    kind: myParticipant && myParticipant.visibility !== 'private' ? myParticipant.kind : 'count',
    progress: myParticipant?.progress,
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHead title="管理分享" onBack={onBack} onClose={close} />
      <ScrollView
        style={{ maxHeight: Math.max(220, Math.min(440, windowHeight * 0.56)) }}
        contentContainerStyle={styles.scrollContent}
      >
        <AppText variant="callout" tone="secondary">
          「{projectName}」分享至「{nest.name}」{binding?.pending ? ' · 待联网同步' : ''}
        </AppText>
        {state.offline ? (
          <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.warning }]}>
            <AppText variant="caption" tone="warning" style={styles.bannerText}>
              当前离线：暂不可修改可见范围，但你可以随时停止分享（撤回优先，联网后自动确认）。
            </AppText>
          </View>
        ) : null}
        <VisibilityPicker value={visibility} onChange={setVisibility} />
        <SharePreviewBox choices={[previewChoice]} visibility={visibility} />
        {error ? (
          <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
            <AppText variant="caption" tone="danger" style={styles.bannerText}>
              {error}
            </AppText>
          </View>
        ) : null}
      </ScrollView>
      <CandyButton
        label="保存可见范围"
        disabled={state.offline || busy}
        loading={busy}
        onPress={() => void submitUpdate()}
      />
      <CandyButton
        label="从当前小窝移除我的项目"
        variant="danger"
        disabled={busy}
        onPress={() => {
          setError(null);
          setConfirmRemove(true);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sheetRoot: { gap: space.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headSpacer: { width: 40 },
  headTitle: { flex: 1, textAlign: 'center' },
  scrollContent: { gap: space.md, paddingBottom: space.xs },
  section: { gap: space.sm },
  sectionTitle: { fontWeight: '600' },
  list: { gap: space.sm },
  choiceRow: {
    minHeight: 54,
    borderRadius: radius.card,
    borderWidth: 1,
    paddingHorizontal: inset.card,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  disabledRow: { opacity: 0.72 },
  choiceText: { flex: 1, gap: 2 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visibilityList: { gap: space.sm },
  visibilityRow: {
    minHeight: 50,
    borderRadius: radius.small,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  visibilityText: { flex: 1, gap: 2 },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 10, height: 10, borderRadius: 5 },
  previewBox: {
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    gap: space.xs,
  },
  previewScroll: { maxHeight: 140 },
  previewList: { gap: space.xs },
  previewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingVertical: space.xs,
  },
  previewItemLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  previewItemName: { flexShrink: 1 },
  emptyCard: {
    borderRadius: radius.small,
    padding: space.md,
    alignItems: 'center',
  },
  banner: {
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  bannerText: { flex: 1 },
});
