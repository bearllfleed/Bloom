import { useFocusEffect, useRouter } from 'expo-router';
import { useRef, useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NestChoice, Snapshot } from '@/domain/dazi/nest';
import type { RecoveryGrantSummary } from '@/domain/dazi/recoveryContract';
import { accountClient, useAccountState } from '@/services/dazi/accountClient';
import { incompatible, type RecoveryJournal } from '@/services/dazi/manualRecovery';
import type { MatchHint } from '@/services/dazi/matchService';
import { nestClient } from '@/services/dazi/nestClient';
import { manualRecovery, recoveryScope, watchRecovery } from '@/services/dazi/recoveryRuntime';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

function progressText(p?: Snapshot, detail = false) {
  if (!p) return '还没有记录';
  if (detail && p.detail) return `${p.detail.value} / ${p.detail.target} ${p.detail.unit}`;
  return `${p.percent}%`;
}
function scopeText(g: RecoveryGrantSummary) {
  return g.visibility === 'private'
    ? '只显示比例，不公开名称'
    : g.visibility === 'percent'
      ? '项目名称和比例'
      : '项目名称、进度和目标';
}
type Panel = { key: string; j: RecoveryJournal; projects: NestChoice[] };
export function RecoveryScreen() {
  const router = useRouter(),
    { colors } = useTheme(),
    insets = useSafeAreaInsets();
  const state = useAccountState(),
    v = state.overview;
  const [panel, setPanel] = useState<Panel>();
  const [expanded, setExpanded] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [hints, setHints] = useState<Record<string, MatchHint>>({});
  const [canRegister, setCanRegister] = useState(false);
  const [matching, setMatching] = useState('');
  const cycle = useRef(0);
  const scan = useCallback(() => {
    const ticket = ++cycle.current;
    setHints({});
    setCanRegister(false);
    setMatching('');
    try {
      const key = recoveryScope();
      if (manualRecovery.read().queue.length) return;
      setMatching('正在本机查找原项目…');
      void manualRecovery
        .scan(key)
        .then(({ enabled, hints: found }) => {
          if (ticket !== cycle.current || recoveryScope() !== key) return;
          if (!enabled) {
            setMatching('可以手动选择本机项目。');
            return;
          }
          setCanRegister(true);
          setHints(found);
          const count = Object.values(found).filter((x) => x.local).length;
          setMatching(
            count
              ? '已识别 ' + count + ' 项分享。只会同步你确认的项目。'
              : '未找到可直接接续的项目。可以导入原备份或手动选择。',
          );
        })
        .catch(() => {
          if (ticket === cycle.current) setMatching('暂时无法核对原项目，请刷新重试。');
        });
    } catch {
      setMatching('');
    }
  }, []);
  const reload = useCallback(() => {
    try {
      setPanel({ key: recoveryScope(), j: manualRecovery.read(), projects: nestClient.projects() });
    } catch {
      setPanel(undefined);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!v) {
        setPanel(undefined);
        return;
      }
      reload();
      scan();
      const stop = watchRecovery(() => {
        reload();
        scan();
      });
      return () => {
        cycle.current++;
        stop();
      };
    }, [reload, scan, v]),
  );
  const run = async (fn: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '请稍后再试');
    } finally {
      reload();
      setBusy(false);
    }
  };
  const owner = v?.deviceRole === 'sync_owner';
  const count = Object.keys(panel?.j.draft ?? {}).length;
  const pending = Boolean(panel?.j.queue.length);
  const disabled = busy || pending;
  const revokeDisabled =
    busy || !!panel?.j.queue.some((x) => x.request.command.type !== 'sync' && x.request.command.type !== 'unshare');
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingBottom: insets.bottom }}>
      <TopBar title="恢复中心" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: inset.page, gap: space.md, paddingBottom: space.giant }}>
        <StickerCard>
          <View style={{ gap: space.sm }}>
            <AppText variant="title3">{owner ? '这台手机负责同步' : '选择想继续分享的项目'}</AppText>
            <AppText variant="callout" tone="secondary">
              {owner
                ? '只更新你确认过的项目。其他项目可随时继续。'
                : '确认后，原手机停止同步，未选项目会显示「暂未更新」。两台手机的个人记录都会保留。'}
            </AppText>
            <AppText variant="caption" tone="muted">
              当前同步设备 · {v?.syncOwnerDevice?.label ?? '暂未指定'}
              {v?.serverDate ? '  ·  小窝日期 ' + v.serverDate : ''}
            </AppText>
            <CandyButton
              label="刷新小窝"
              size="sm"
              variant="secondary"
              disabled={busy}
              onPress={() => void run(() => accountClient.refreshOverview())}
            />
          </View>
        </StickerCard>
        {!v || !panel ? (
          <AppText>请先登录，等待个人数据恢复完成。</AppText>
        ) : (
          <>
            {pending ? (
              <StickerCard>
                <View style={{ gap: space.sm }}>
                  <AppText>
                    {panel.j.queue[0]?.request.command.type === 'unshare'
                      ? '本机已停发，联网后会确认移除。'
                      : '正在确认上次操作结果。联网后可继续核对。'}
                  </AppText>
                  <CandyButton
                    label="核对并继续"
                    disabled={busy}
                    onPress={() => void run(() => manualRecovery.retry(panel.key))}
                  />
                </View>
              </StickerCard>
            ) : null}
            {matching && !pending ? (
              <AppText variant="callout" tone="secondary" accessibilityLiveRegion="polite">
                {matching}
              </AppText>
            ) : null}
            {panel.j.notice ? <AppText tone="danger">{panel.j.notice}</AppText> : null}
            {v.grants.map((g, index) => {
              const pick = panel.j.draft[g.grantId],
                binding = panel.j.bindings[g.grantId];
              const p = panel.projects.find((x) => x.id === pick?.local);
              const bound = panel.projects.find((x) => x.id === binding?.local);
              const hint = hints[g.grantId];
              const candidate = panel.projects.find((x) => x.id === hint?.local);
              const sameName = g.visibility !== 'private' && panel.projects.filter((x) => x.name === g.name).length > 1;
              const detail = g.visibility === 'detail' && !pick?.privateOnly;
              const label = g.visibility === 'private' ? '私密项目 ' + (index + 1) : g.name;
              const shareLabel = g.nestName + '，' + label;
              const selectLabel = p
                ? '取消选择'
                : expanded === g.grantId
                  ? '收起项目'
                  : candidate && !bound
                    ? '选择其他项目'
                    : '选择本机项目';
              const peers = v.nests.find((n) => n.id === g.nestId);
              return (
                <StickerCard key={g.grantId}>
                  <View style={{ gap: space.sm }}>
                    <AppText variant="caption" tone="link">
                      {g.nestName} · {g.memberCount} 人 ·{' '}
                      {g.syncState === 'paused'
                        ? '暂未更新'
                        : owner && bound
                          ? (g.lastProgress ? '已关联 ' : '等待新记录 · ') + bound.name
                          : '原分享'}
                    </AppText>
                    <AppText variant="title3">{label}</AppText>
                    <AppText variant="caption" tone="secondary">
                      分享给{' '}
                      {peers?.members
                        .filter((m) => m.id !== peers.me)
                        .map((m) => m.alias)
                        .join('、') || '仅自己'}{' '}
                      · {pick?.privateOnly ? '只显示比例，不公开名称' : scopeText(g)}
                    </AppText>
                    <AppText variant="callout">
                      小窝上次记录　{progressText(g.lastProgress, g.visibility === 'detail')} {g.lastProgress?.date}
                    </AppText>
                    {!pending && !p && !bound && candidate && !incompatible(g, candidate) ? (
                      <View style={{ gap: space.xs }}>
                        <AppText variant="callout" tone="link">
                          找到原项目 · {candidate.name}
                        </AppText>
                        <AppText variant="caption" tone="secondary">
                          本机 {progressText(candidate.progress, detail)} · {candidate.startDate} 开始
                        </AppText>
                        {g.visibility !== 'private' && candidate.name !== g.name ? (
                          <AppText variant="caption">
                            名称已变化。继续公开会显示「{candidate.name}」，选择后可改为只显示比例。
                          </AppText>
                        ) : null}
                        {g.lastProgress &&
                        candidate.progress &&
                        g.lastProgress.date === candidate.progress.date &&
                        (g.lastProgress.percent !== candidate.progress.percent ||
                          (detail && g.lastProgress.detail?.value !== candidate.progress.detail?.value)) ? (
                          <AppText variant="caption">同一天的两份进度不同，确认前不会覆盖。</AppText>
                        ) : null}
                        <CandyButton
                          label="选用原项目"
                          accessibilityLabel={'选用原项目，' + shareLabel}
                          size="md"
                          disabled={disabled}
                          onPress={() =>
                            void run(() => {
                              manualRecovery.choose(panel.key, g, candidate.id);
                              setExpanded('');
                            })
                          }
                        />
                      </View>
                    ) : null}
                    {!p && !bound && hint?.reason ? (
                      <AppText variant="caption" tone="secondary">
                        {hint.reason}
                      </AppText>
                    ) : null}
                    {!p && !bound && !candidate && sameName ? (
                      <AppText variant="caption">有多个同名项目，请按开始日期和目标核对。</AppText>
                    ) : null}
                    {canRegister &&
                    !pending &&
                    owner &&
                    bound &&
                    !p &&
                    binding?.version === g.grantVersion &&
                    g.syncState === 'active' &&
                    (!hint?.registered || hint.rotate) &&
                    !incompatible(g, bound) ? (
                      <CandyButton
                        size="sm"
                        variant="secondary"
                        disabled={disabled}
                        label={hint?.rotate ? '更新换机匹配' : '登记换机匹配'}
                        onPress={() =>
                          void run(async () => {
                            if (
                              !(await overlay.confirm({
                                title: '方便下次换机找回？',
                                message:
                                  '仅为「' +
                                  g.nestName +
                                  '」中的「' +
                                  bound.name +
                                  '」登记账号专属匹配标记。不会上传本机项目编号或个人记录。',
                                confirmLabel: '确认登记',
                                cancelLabel: '暂不登记',
                              }))
                            )
                              return;
                            await manualRecovery.register(panel.key, g);
                            scan();
                            overlay.toast('已登记换机匹配');
                          })
                        }
                      />
                    ) : null}
                    {p ? (
                      <View style={{ gap: space.sm }}>
                        <AppText variant="callout" tone="link">
                          本机 · {p.name}　{progressText(p.progress, detail)}
                        </AppText>
                        <AppText variant="caption">
                          {pick?.privateOnly || g.visibility === 'private'
                            ? '朋友只会看到比例。'
                            : '朋友看到的名称将是「' + p.name + '」。'}
                          {pick?.after
                            ? '本周期不发送，从下一周期的新记录开始。'
                            : !p.progress?.percent || pick?.wait
                              ? '等待下一次进度变化，暂不发送。'
                              : '确认后将用本机进度替换原进度，不会相加。'}
                        </AppText>
                        {g.visibility !== 'private' ? (
                          <CandyButton
                            variant="secondary"
                            size="sm"
                            disabled={disabled}
                            label={pick?.privateOnly ? '恢复原分享范围' : '改为只显示比例'}
                            onPress={() =>
                              void run(() =>
                                manualRecovery.choose(panel.key, g, p.id, pick?.wait, !pick?.privateOnly, pick?.after),
                              )
                            }
                          />
                        ) : null}
                        {p.periodEnd ? (
                          <CandyButton
                            variant="secondary"
                            size="sm"
                            disabled={disabled}
                            label={pick?.after ? '改为从当前周期开始' : '从下一周期开始 · 跳过至 ' + p.periodEnd}
                            onPress={() =>
                              void run(() =>
                                manualRecovery.choose(
                                  panel.key,
                                  g,
                                  p.id,
                                  false,
                                  pick?.privateOnly,
                                  pick?.after ? undefined : p.periodEnd,
                                ),
                              )
                            }
                          />
                        ) : null}
                        {p.progress?.percent && !pick?.after ? (
                          <CandyButton
                            size="sm"
                            variant="secondary"
                            disabled={disabled}
                            label={pick?.wait ? '改为发送当前进度' : '等下次变化再发'}
                            onPress={() =>
                              void run(() => manualRecovery.choose(panel.key, g, p.id, !pick?.wait, pick?.privateOnly))
                            }
                          />
                        ) : null}
                      </View>
                    ) : null}
                    <CandyButton
                      size="md"
                      variant={p || (candidate && !bound && !incompatible(g, candidate)) ? 'secondary' : 'primary'}
                      disabled={disabled}
                      label={selectLabel}
                      accessibilityLabel={selectLabel + '，' + shareLabel}
                      onPress={() => {
                        if (p) void run(() => manualRecovery.choose(panel.key, g));
                        else setExpanded(expanded === g.grantId ? '' : g.grantId);
                      }}
                    />
                    {expanded === g.grantId ? (
                      <>
                        {panel.projects.map((x, i) => {
                          const reason = incompatible(g, x);
                          return (
                            <View key={x.id}>
                              <CandyButton
                                size="md"
                                disabled={!!reason || disabled}
                                variant="secondary"
                                label={`${i + 1}. ${x.name} · ${reason || progressText(x.progress, true)}`}
                                onPress={() =>
                                  void run(() => {
                                    manualRecovery.choose(panel.key, g, x.id);
                                    setExpanded('');
                                  })
                                }
                              />
                              <AppText variant="caption" tone="secondary">
                                {x.name} · {x.startDate} 开始
                              </AppText>
                            </View>
                          );
                        })}
                        <CandyButton
                          label="新建空项目"
                          accessibilityLabel={'新建空项目，' + shareLabel}
                          variant="text"
                          disabled={disabled}
                          onPress={() => router.push('/project/new')}
                        />
                      </>
                    ) : null}
                    <CandyButton
                      size="sm"
                      variant="text"
                      label="停止这项分享"
                      accessibilityLabel={'停止这项分享，' + shareLabel}
                      disabled={
                        revokeDisabled ||
                        panel.j.queue.some(
                          (x) => x.request.command.type === 'unshare' && x.request.command.grantId === g.grantId,
                        )
                      }
                      onPress={() =>
                        void run(async () => {
                          if (
                            await overlay.confirm({
                              title: '停止分享？',
                              message: '从「' + g.nestName + '」移除这一项。相关互动会一并移除，个人记录仍会保留。',
                              confirmLabel: '停止分享',
                              cancelLabel: '取消',
                            })
                          )
                            await manualRecovery.unshare(panel.key, g);
                        })
                      }
                    />
                  </View>
                </StickerCard>
              );
            })}
            {v.grants.some((g) => g.syncState === 'active') ? (
              <CandyButton
                label="暂停全部分享"
                variant="text"
                disabled={disabled}
                onPress={() =>
                  void run(() =>
                    manualRecovery.confirm(
                      panel.key,
                      async () =>
                        overlay.confirm({
                          title: '暂停全部分享？',
                          message: '这台手机将接管同步，所有小窝暂时不再显示你的项目名称和进度。稍后可重新选择。',
                          confirmLabel: '全部暂停',
                          cancelLabel: '取消',
                        }),
                      true,
                    ),
                  )
                }
              />
            ) : null}
            {count ? (
              <CandyButton
                label="清空选择"
                disabled={disabled}
                variant="text"
                onPress={() => void run(() => manualRecovery.clear(panel.key))}
              />
            ) : null}
            <CandyButton
              label={owner ? '确认继续分享 · ' + count + ' 项' : '改用这台手机同步 · ' + count + ' 项'}
              disabled={disabled || !count}
              loading={busy}
              onPress={() =>
                void run(async () => {
                  let approved = false;
                  await manualRecovery.confirm(panel.key, async (total, paused, old, enabled) => {
                    approved = await overlay.confirm({
                      title: owner ? '确认更新分享？' : '改用这台手机同步？',
                      message:
                        (owner ? '' : (old ?? '原设备') + '将停止同步，' + paused + ' 项暂停。') +
                        '将按预览继续分享 ' +
                        total +
                        ' 项。不会合并历史记录。' +
                        (enabled ? '符合条件的项目将登记换机匹配标记，方便下次找回。' : ''),
                      confirmLabel: '确认同步',
                      cancelLabel: '暂时只查看',
                    });
                    return approved;
                  });
                  if (approved) overlay.toast('已更新项目分享');
                })
              }
            />
          </>
        )}
        {error ? (
          <AppText accessibilityRole="alert" tone="danger">
            {error}
          </AppText>
        ) : null}
        <CandyButton label="稍后继续" variant="text" onPress={() => router.back()} />
      </ScrollView>
    </View>
  );
}
