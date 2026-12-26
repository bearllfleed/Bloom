/**
 * 搭子项目分享与管理弹层（简化版）：
 * - 取消分享范围选择，统一展示项目名称和详细进度，当前及后续成员均可见；
 * - 同页列出将展示的实际内容与一句话告知；
 * - 从个人项目点「和搭子一起」时，单窝直接进入确认，多窝再选目的地，零窝直接引导建窝并保留项目。
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import type { Nest, NestBinding, NestChoice, NestState } from '@/domain/dazi/nest';
import { openAccountAuthSheet } from '@/features/dazi/account/AccountAuthSheet';
import { isDaziEnabled } from '@/features/dazi/gate';
import { formatParticipantProgress } from '@/features/dazi/nest/copy';
import { useNestState } from '@/features/dazi/nest/useNestClient';
import { translate, useT } from '@/i18n';
import { openMembership, nestEntry } from '@/features/membership/entry';
import { nestClient } from '@/services/dazi/nestClient';
import { waterBinding } from '@/services/healthWaterService';
import { getProject } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { RoundIconButton } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { feedback } from '@/platform/feedback';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { SketchButton } from '@/ui/windowJournal/SketchPrimitives';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { NestPetAvatar } from './NestPetAvatar';
import {
  activeBindingInNest,
  findNestById,
  hasCrossNestConflict,
  kindLabel,
  validateShareProjectLimits,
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

type PendingContext = {
  mode: 'add';
  nestId: string;
  selectedIds: string[];
  onInvite?: (nest: Nest, offline: boolean) => void;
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
  const state = nestClient.getState();
  if (!isDaziEnabled() || !state.connected) return false;

  const available = nestClient
    .projects()
    .filter((c) => !c.unavailable && !activeBindingInNest(state, c.id, ctx.nestId));
  if (!createdProjectId && available.length === 0) return false;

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
      <CandyButton label={translate('common.ok', { ns: 'dazi' })} onPress={close} />
    </View>
  ));
}

function formatChoiceDetail(choice: NestChoice): string {
  return formatParticipantProgress(
    {
      visibility: 'detail',
      name: choice.name,
      kind: choice.kind,
      memberId: 'preview',
      revision: 0,
      progress: choice.progress,
    },
    choice.template ? { template: choice.template } : undefined,
  );
}

export function openNestProjects(options: OpenNestProjectsOptions): void {
  if (!isDaziEnabled()) return;
  const state: NestState = nestClient.getState();
  const ts = (key: string) => translate(`project.sheet.${key}`, { ns: 'dazi' });

  if (state.accountMode && state.connected && !state.pro) {
    openMembership(nestEntry('share', nestClient, () => openNestProjects(options)));
    return;
  }
  if (options.mode === 'share') {
    if (!options.projectId) return;
    const project = getProject(options.projectId);
    if (!project) {
      overlay.toast(ts('projectNotFound'));
      return;
    }
    const existingBindings = state.bindings.filter((b: NestBinding) => b.projectId === options.projectId && !b.stopped);
    if (waterBinding()?.projectId === options.projectId && existingBindings.length === 0) {
      openInfoSheet(ts('unsupportedTitle'), ts('healthUnsupported'));
      return;
    }
    if (project.status !== 'active' && existingBindings.length === 0) {
      openInfoSheet(
        ts('unsupportedTitle'),
        project.status === 'paused' ? ts('pausedUnsupported') : ts('graduatedUnsupported'),
      );
      return;
    }
    if (!state.connected) {
      if (!state.configured) {
        openInfoSheet(ts('serviceNotConnectedTitle'), ts('serviceNotConnectedBody'));
        return;
      }
      if (state.accountMode) {
        openAccountAuthSheet({
          title: ts('loginToShareTitle'),
          onAuthenticated: () => {
            openNestProjects(options);
          },
        });
        return;
      }
      router.push({ pathname: '/dazi', params: { projectId: options.projectId } });
      return;
    }
    // 零小窝直接去建窝，并保留该项目
    if (state.nests.length === 0) {
      router.push({ pathname: '/dazi/create', params: { projectId: options.projectId } });
      return;
    }
  } else if (!state.connected) {
    if (!state.configured) {
      openInfoSheet(ts('serviceNotConnectedTitle'), ts('serviceNotConnectedBody'));
      return;
    }
    if (state.accountMode) {
      openAccountAuthSheet({
        title: translate('account.authSheet.defaultTitle', { ns: 'dazi' }),
        onAuthenticated: () => openNestProjects(options),
      });
      return;
    }
    router.push('/dazi');
    return;
  }

  if (options.mode === 'add' && options.nestId) {
    const available = nestClient
      .projects()
      .filter((c) => !c.unavailable && !activeBindingInNest(state, c.id, options.nestId!));
    if (available.length === 0) {
      pendingContextRef.current = {
        mode: 'add',
        nestId: options.nestId,
        selectedIds: [],
        onInvite: options.onInvite,
      };
      router.push({ pathname: '/project/new', params: { daziReturn: '1' } });
      return;
    }
  }

  const sheetKey = nextSheetKey(options.mode);
  overlay.openSheet((close) => <NestProjectsSheet key={sheetKey} options={options} close={close} />);
}

function SheetHead({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
  const { t } = useT('dazi');
  return (
    <View style={styles.sheetHead}>
      {onBack ? <RoundIconButton icon="back" label={t('common.back')} onPress={onBack} /> : null}
      <AppText variant="title3" numberOfLines={1} style={styles.headTitle} accessibilityRole="header">
        {title}
      </AppText>
      <RoundIconButton icon="close" label={t('common.close')} onPress={onClose} />
    </View>
  );
}

function SharePreviewBox({ choices }: { choices: readonly NestChoice[] }) {
  const { colors } = useTheme();
  const { t } = useT('dazi');

  return (
    <View style={[styles.previewBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
      <AppText variant="caption" tone="muted">
        {t('project.sheet.previewHeader')}
      </AppText>
      {choices.length === 0 ? (
        <AppText variant="callout" tone="secondary">
          {t('project.sheet.previewEmpty')}
        </AppText>
      ) : (
        <View style={styles.previewList}>
          {choices.map((choice, index) => (
            <View
              key={choice.id}
              style={[
                styles.previewItem,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
              ]}
            >
              <AppText variant="callout" numberOfLines={1} style={styles.previewItemName}>
                {choice.name}
              </AppText>
              <AppText variant="callout" tone="link" numberOfLines={1}>
                {formatChoiceDetail(choice)}
              </AppText>
            </View>
          ))}
        </View>
      )}
      <AppText variant="caption" tone="muted">
        {t('project.sheet.previewDisclosure')}
      </AppText>
    </View>
  );
}

type SheetStep = 'add' | 'manage' | 'shareChoose' | 'shareConfirm' | 'proPrompt';

interface NestProjectsSheetProps {
  options: OpenNestProjectsOptions;
  initialSelectedIds?: string[];
  close: () => void;
}

function NestProjectsSheet({ options, initialSelectedIds, close }: NestProjectsSheetProps) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { height: windowHeight } = useWindowDimensions();
  const state: NestState = useNestState();
  const choices = useMemo<NestChoice[]>(() => {
    void state.connected;
    void state.nests;
    void state.bindings;
    return nestClient.projects();
  }, [state.bindings, state.connected, state.nests]);

  const singleNestForShare = options.mode === 'share' && state.nests.length === 1 ? state.nests[0] : undefined;
  const singleNestExisting =
    singleNestForShare && options.projectId
      ? activeBindingInNest(state, options.projectId, singleNestForShare.id)
      : undefined;

  const initialStep: SheetStep = (() => {
    if (options.mode === 'add') return 'add';
    if (options.mode === 'manage') return 'manage';
    if (options.mode === 'share' && singleNestForShare) {
      return singleNestExisting ? 'manage' : 'shareConfirm';
    }
    return 'shareChoose';
  })();

  const [step, setStep] = useState<SheetStep>(initialStep);
  const [returnStep, setReturnStep] = useState<SheetStep>(initialStep);
  const [activeNestId, setActiveNestId] = useState<string | undefined>(options.nestId ?? singleNestForShare?.id);
  const [activeRowId, setActiveRowId] = useState<string | undefined>(options.rowId ?? singleNestExisting?.rowId);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (initialSelectedIds) return initialSelectedIds;
    if (options.mode === 'add' && options.projectId && options.nestId) {
      const choice = choices.find((c) => c.id === options.projectId);
      const alreadyLinked = activeBindingInNest(state, options.projectId, options.nestId);
      if (choice && !choice.unavailable && !alreadyLinked) return [choice.id];
    }
    return [];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choiceMap = useMemo(() => new Map<string, NestChoice>(choices.map((c) => [c.id, c])), [choices]);
  const nest = findNestById(state.nests, activeNestId);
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
          {t('project.sheet.offlineNotice')}
        </AppText>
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
        <SheetHead title={t('project.sheet.proPromptTitle')} onBack={() => setStep(returnStep)} onClose={close} />
        <AppText variant="body" tone="secondary">
          {t('project.sheet.proPromptBody')}
        </AppText>
        <CandyButton label={t('project.sheet.backToEdit')} onPress={() => setStep(returnStep)} />
        <CandyButton label={t('common.cancel')} variant="text" onPress={close} />
      </View>
    );
  }

  if (step === 'add') {
    if (!nest) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title={t('project.sheet.shareProjectTitle')} onClose={close} />
          <AppText variant="body" tone="secondary">
            {t('project.sheet.nestNotFound')}
          </AppText>
          <CandyButton label={t('common.close')} onPress={close} />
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
          setError(t('project.sheet.limitErrorWithName', { name: item.name, error: limitErr }));
          return;
        }
      }
      if (!state.pro && selectedChoices.some((item) => hasCrossNestConflict(state, item.id, nest.id))) {
        goProPrompt('add');
        return;
      }
      setBusy(true);
      setError(null);
      const items = selectedChoices.map((item) => ({
        projectId: item.id,
        visibility: 'detail' as const,
        audienceScope: 'nest' as const,
      }));
      try {
        await nestClient.publish(nest.id, items);
        feedback.mutateSuccess();
        close();
        if (options.onInvite) {
          const latestState = nestClient.getState();
          const latestNest = findNestById(latestState.nests, nest.id) ?? nest;
          options.onInvite(latestNest, latestState.offline);
        } else {
          overlay.toast(t('project.sheet.sharedCountToast', { count: selectedChoices.length }));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : t('project.sheet.shareFailed'));
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead title={t('project.sheet.shareProjectTitle')} onClose={close} />
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: maxScrollHeight }}
          contentContainerStyle={styles.scrollContent}
        >
          {renderOfflineNotice()}

          {available.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.sunken }]}>
              <AppText variant="callout" tone="secondary">
                {choices.length === 0 ? t('project.sheet.noProjects') : t('project.sheet.allShared')}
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
                    {choice.iconId ? <SpotIllustration iconId={choice.iconId} name={choice.name} size={36} /> : null}
                    <View style={styles.choiceText}>
                      <AppText variant="callout" numberOfLines={1}>
                        {choice.name}
                      </AppText>
                      <AppText
                        variant="caption"
                        tone={crossNest && !state.pro ? 'warning' : 'secondary'}
                        numberOfLines={1}
                      >
                        {crossNest && !state.pro ? t('project.sheet.crossNestNeedsPro') : formatChoiceDetail(choice)}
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
                {t('project.sheet.unavailableSection')}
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

          <CandyButton
            label={t('project.sheet.newProjectButton')}
            variant="secondary"
            size="md"
            onPress={launchCreate}
          />
          {renderError()}
        </ScrollView>
        <SketchButton
          label={
            selectedChoices.length > 0
              ? options.onInvite
                ? t('project.sheet.shareAndInvite')
                : t('project.sheet.shareCountButton', { count: selectedChoices.length })
              : t('project.sheet.selectProjectPrompt')
          }
          disabled={selectedChoices.length === 0 || state.offline || busy}
          loading={busy}
          onPress={() => void submitAdd()}
        />
      </View>
    );
  }

  if (step === 'manage') {
    if (!nest || !activeRowId) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead title={t('project.sheet.manageTitle')} onClose={close} />
          <AppText variant="body" tone="secondary">
            {t('project.sheet.shareRemoved')}
          </AppText>
          <CandyButton label={t('common.close')} onPress={close} />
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
        onBack={options.mode === 'share' && state.nests.length > 1 ? () => setStep('shareChoose') : undefined}
        close={close}
      />
    );
  }

  // mode === 'share': shareChoose / shareConfirm
  const shareProjectId = options.projectId;
  const shareChoice = shareProjectId ? choiceMap.get(shareProjectId) : undefined;
  const localProject = shareProjectId ? getProject(shareProjectId) : null;
  const shareName = shareChoice?.name ?? localProject?.name ?? t('project.sheet.currentProjectFallback');

  if (step === 'shareConfirm') {
    if (!nest || !shareProjectId || !shareChoice) {
      return (
        <View style={styles.sheetRoot}>
          <SheetHead
            title={t('project.sheet.shareProjectTitle')}
            onBack={state.nests.length > 1 ? () => setStep('shareChoose') : undefined}
            onClose={close}
          />
          <AppText variant="body" tone="secondary">
            {t('project.sheet.targetNotFound')}
          </AppText>
          <CandyButton label={t('common.close')} onPress={close} />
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
      const items = [{ projectId: shareProjectId, visibility: 'detail' as const, audienceScope: 'nest' as const }];
      try {
        await nestClient.publish(nest.id, items);
        feedback.mutateSuccess();
        close();
        overlay.toast(t('project.sheet.sharedToNestToast', { name: nest.name }));
      } catch (err) {
        setError(err instanceof Error ? err.message : t('project.sheet.shareFailed'));
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead
          title={t('project.sheet.shareToNestTitle', { name: nest.name })}
          onBack={state.nests.length > 1 ? () => setStep('shareChoose') : undefined}
          onClose={close}
        />
        <ScrollView
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: maxScrollHeight }}
          contentContainerStyle={styles.scrollContent}
        >
          {renderOfflineNotice()}
          <SharePreviewBox choices={[shareChoice]} />
          {renderError()}
        </ScrollView>
        <SketchButton
          label={t('project.sheet.shareOneProject')}
          disabled={state.offline || busy}
          loading={busy}
          onPress={() => void submitShare()}
        />
      </View>
    );
  }

  return (
    <View style={styles.sheetRoot}>
      <SheetHead title={t('project.sheet.shareNamedTitle', { name: shareName })} onClose={close} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: maxScrollHeight }}
        contentContainerStyle={styles.scrollContent}
      >
        {renderOfflineNotice()}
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
                    setStep('manage');
                  } else {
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
                      ? t('project.sheet.alreadySharedManage')
                      : t('common.membersCount', { count: item.members.length })}
                  </AppText>
                </View>
                <Icon name="chevron-right" size={18} color={colors.textMuted} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <CandyButton
        label={t('project.sheet.createNewNest')}
        variant="secondary"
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
  onBack,
  close,
}: {
  nest: Nest;
  rowId: string;
  choiceMap: Map<string, NestChoice>;
  state: NestState;
  onBack?: () => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const binding = state.bindings.find((b) => b.nestId === nest.id && b.rowId === rowId && !b.stopped);
  const choice = binding ? choiceMap.get(binding.projectId) : undefined;
  const localProject = binding ? getProject(binding.projectId) : null;
  const row = nest.rows.find((r) => r.id === rowId);
  const myParticipant = row?.participants.find((p) => p.memberId === nest.me);
  const projectName =
    choice?.name ??
    localProject?.name ??
    (myParticipant && myParticipant.visibility !== 'private'
      ? myParticipant.name
      : t('project.sheet.currentProjectFallback'));

  const isLegacyRestricted = Boolean(binding && (binding.visibility !== 'detail' || binding.audienceScope !== 'nest'));

  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!binding && !myParticipant) {
    return (
      <View style={styles.sheetRoot}>
        <SheetHead title={t('project.sheet.manageTitle')} onBack={onBack} onClose={close} />
        <AppText variant="body" tone="secondary">
          {t('project.sheet.thisShareRemoved')}
        </AppText>
        <CandyButton label={t('common.close')} onPress={close} />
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
        feedback.mutateSuccess();
        close();
        overlay.toast(t('project.sheet.stoppedShareToast'));
      } catch (err) {
        setError(err instanceof Error ? err.message : t('nest.sheets.operationFailed'));
      } finally {
        setBusy(false);
      }
    };

    return (
      <View style={styles.sheetRoot}>
        <SheetHead title={t('project.sheet.stopShareTitle')} onBack={() => setConfirmRemove(false)} onClose={close} />
        <AppText variant="body" tone="secondary">
          {t('project.sheet.stopShareBody', { projectName, nestName: nest.name })}
        </AppText>
        {error ? (
          <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
            <AppText variant="caption" tone="danger" style={styles.bannerText}>
              {error}
            </AppText>
          </View>
        ) : null}
        <CandyButton
          label={t('project.sheet.confirmStopShare')}
          variant="danger"
          loading={busy}
          disabled={busy}
          onPress={() => void submitRemove()}
        />
        <CandyButton label={t('common.cancel')} variant="text" onPress={() => setConfirmRemove(false)} />
      </View>
    );
  }

  const handleUpgradeLegacy = async () => {
    if (busy || state.offline) return;
    setBusy(true);
    setError(null);
    try {
      await nestClient.setVisibility(nest.id, rowId, 'detail', 'nest');
      feedback.mutateSuccess();
      close();
      overlay.toast(t('project.sheet.upgradedToast'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('project.sheet.upgradeFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheetRoot}>
      <SheetHead title={t('project.sheet.manageTitle')} onBack={onBack} onClose={close} />
      <View style={[styles.previewBox, { backgroundColor: colors.sunken, borderColor: colors.hairline }]}>
        <AppText variant="title3" numberOfLines={1}>
          {projectName}
        </AppText>
        <AppText variant="caption" tone="secondary">
          {t('project.sheet.sharedToNestMeta', { name: nest.name })}
          {choice ? ` · ${kindLabel(choice.kind)}` : ''}
          {binding?.pending ? t('project.sheet.pendingSyncMeta') : ''}
        </AppText>
        {isLegacyRestricted ? (
          <AppText variant="caption" tone="muted">
            {t('project.sheet.legacyNotice')}
          </AppText>
        ) : null}
      </View>

      {error ? (
        <View style={[styles.banner, { backgroundColor: colors.sunken, borderColor: colors.danger }]}>
          <AppText variant="caption" tone="danger" style={styles.bannerText}>
            {error}
          </AppText>
        </View>
      ) : null}

      {isLegacyRestricted ? (
        <SketchButton
          label={t('project.sheet.republishLegacy')}
          disabled={state.offline || busy}
          loading={busy}
          onPress={() => void handleUpgradeLegacy()}
        />
      ) : null}

      <CandyButton
        label={t('project.sheet.stopShare')}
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
  headTitle: { flex: 1 },
  scrollContent: { gap: space.md, paddingBottom: space.xs },
  list: { gap: space.sm },
  choiceRow: {
    minHeight: 54,
    borderRadius: 14,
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
  previewBox: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: inset.card,
    gap: space.sm,
  },
  previewList: { gap: space.xs },
  previewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingVertical: space.xs,
  },
  previewItemName: { flex: 1 },
  emptyCard: {
    borderRadius: radius.card,
    padding: inset.card,
    alignItems: 'center',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
  },
  bannerText: { flex: 1 },
});
