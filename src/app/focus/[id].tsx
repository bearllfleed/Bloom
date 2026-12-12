import { focusLink } from '@/features/detail/focusLink';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { formatFocus, type FocusSession } from '@/domain/focus';
import { formatMonthDay } from '@/domain/date';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { clock } from '@/platform/clock';
import { focusService, useFocusSession } from '@/services/focusService';
import { getProject } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { Stepper } from '@/ui/components/Stepper';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import Svg, { Circle } from 'react-native-svg';
const RADIUS = 96;
const TRACK = 2 * Math.PI * RADIUS;
export default function FocusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const project = useLiveQuery(() => getProject(id), [id], ['projects']);
  const session = useFocusSession((state) => state.session);
  const error = useFocusSession((state) => state.error);
  const { colors } = useTheme();
  const [now, setNow] = useState(clock.now);
  const [minutes, setMinutes] = useState(25);
  const [mode, setMode] = useState<FocusSession['mode']>('timer');
  const history = useLiveQuery(() => focusService.list(id), [id, session?.id], ['checkins', 'projects']);
  useEffect(() => {
    if (session?.status !== 'running') return;
    const timer = setInterval(() => setNow(clock.now()), 1000);
    setNow(clock.now());
    return () => clearInterval(timer);
  }, [session]);
  const matching = session?.projectId === id ? session : null;
  const elapsed = matching ? focusService.elapsed(matching, now) : 0;
  const remaining = matching?.mode === 'timer' ? Math.max(0, matching.target - elapsed) : elapsed;
  const fraction = matching?.target ? Math.min(1, remaining / matching.target) : 1;
  return (
    <DotPaper>
      <TopBar title={project?.name ?? '专注'} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}>
        {error ? <AppText tone="danger">{error}</AppText> : null}
        {!project ? (
          <AppText>项目已不存在</AppText>
        ) : session && !matching ? (
          <StickerCard>
            <AppText>已有一场未结束的专注</AppText>
            <CandyButton label="回到正在进行的专注" onPress={() => router.replace(focusLink(session.projectId))} />
          </StickerCard>
        ) : null}
        {matching ? (
          <>
            <View style={{ alignItems: 'center', justifyContent: 'center', height: 236 }}>
              <Svg width={224} height={224} style={{ position: 'absolute' }}>
                <Circle cx={112} cy={112} r={RADIUS} stroke={colors.weak} strokeWidth={11} fill="none" />
                <Circle
                  cx={112}
                  cy={112}
                  r={RADIUS}
                  stroke={colors.accent}
                  strokeWidth={11}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={[TRACK, TRACK]}
                  strokeDashoffset={TRACK * (1 - fraction)}
                  rotation={-90}
                  originX={112}
                  originY={112}
                />
              </Svg>
              <AppText variant="numberXL">{formatFocus(matching.status === 'review' ? elapsed : remaining)}</AppText>
              <AppText variant="caption" tone="secondary">
                {matching.status === 'review'
                  ? '待保存'
                  : matching.status === 'paused'
                    ? '已暂停'
                    : matching.mode === 'timer'
                      ? '倒计时'
                      : '正计时'}
              </AppText>
            </View>
            {matching.status === 'review' ? (
              <>
                <StickerCard>
                  {focusService.contributions(matching).map((row) => (
                    <AppText key={row.date}>
                      {formatMonthDay(row.date)} · {formatFocus(row.seconds)}
                      {row.eligible ? '' : ' · 非计划日，仅保留日志'}
                    </AppText>
                  ))}
                </StickerCard>
                <CandyButton
                  label="保存专注"
                  disabled={!elapsed}
                  onPress={() => {
                    if (focusService.save()) overlay.toast('专注已保存');
                  }}
                />
                <CandyButton
                  label="放弃这场"
                  variant="danger"
                  onPress={() =>
                    void overlay
                      .confirm({
                        title: '放弃这场专注？',
                        confirmLabel: '放弃',
                        cancelLabel: '取消',
                        destructive: true,
                      })
                      .then((ok) => {
                        if (ok) focusService.discard();
                      })
                  }
                />
              </>
            ) : (
              <>
                <CandyButton
                  label={matching.status === 'paused' ? '继续' : '暂停'}
                  onPress={() => (matching.status === 'paused' ? focusService.resume() : focusService.pause())}
                />
                <CandyButton
                  label="结束并查看记录"
                  variant="secondary"
                  onPress={() => {
                    setNow(clock.now());
                    focusService.review();
                  }}
                />
                {matching.mode === 'timer' ? (
                  <CandyButton
                    label="加 5 分钟"
                    disabled={matching.target > 10500}
                    variant="text"
                    onPress={() => focusService.addMinutes()}
                  />
                ) : null}
              </>
            )}
          </>
        ) : project && !session ? (
          <StickerCard>
            <View style={{ gap: 12 }}>
              <AppText variant="title3">开始一场专注</AppText>
              <SegmentedControl
                value={mode}
                options={[
                  { value: 'timer', label: '倒计时' },
                  { value: 'stopwatch', label: '正计时' },
                ]}
                onChange={setMode}
              />
              {mode === 'timer' ? (
                <>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {[25, 45, 60].map((value) => (
                      <CandyButton
                        key={value}
                        label={value + ' 分钟'}
                        size="sm"
                        variant={minutes === value ? 'primary' : 'secondary'}
                        onPress={() => setMinutes(value)}
                      />
                    ))}
                  </View>
                  <Stepper
                    value={minutes}
                    min={1}
                    max={180}
                    onChange={setMinutes}
                    unit="分钟"
                    accessibilityLabel="自定义时长"
                  />
                </>
              ) : null}
              <CandyButton
                label="开始"
                onPress={() => {
                  if (!focusService.start(id, mode, minutes)) overlay.toast('该项目今天不能启动专注');
                }}
              />
            </View>
          </StickerCard>
        ) : null}
        <AppText variant="title3">专注日志</AppText>
        {history.length === 0 ? (
          <AppText tone="secondary">还没有专注记录</AppText>
        ) : (
          history.map((entry) => (
            <StickerCard key={entry.id}>
              <AppText>
                {new Date(entry.intervals[0].start).toLocaleString()} ·{' '}
                {formatFocus(focusService.elapsed(entry, entry.endedAt ?? now))}
              </AppText>
              <CandyButton
                label="删除整场"
                variant="text"
                size="sm"
                onPress={() =>
                  void overlay
                    .confirm({
                      title: '删除整场专注？',
                      message: '各日期关联的专注记录也会移除。',
                      confirmLabel: '删除',
                      cancelLabel: '取消',
                      destructive: true,
                    })
                    .then((ok) => {
                      if (ok) focusService.remove(entry);
                    })
                }
              />
            </StickerCard>
          ))
        )}
      </ScrollView>
    </DotPaper>
  );
}
