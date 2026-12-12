import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatMonthDay } from '@/domain/date';
import { formatValue } from '@/domain/quantity';
import type { ProjectEntity } from '@/domain/types';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { canReadWater } from '@/platform/healthWater';
import { clock } from '@/platform/clock';
import { healthWaterService, waterBinding, waterMeasure } from '@/services/healthWaterService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { StickerCard } from '@/ui/components/StickerCard';
import { space } from '@/ui/tokens';

type Preview = NonNullable<Awaited<ReturnType<typeof healthWaterService.preview>>>;

function ConnectWater({ project, close }: { project: ProjectEntity; close: () => void }) {
  const [days, setDays] = useState(1);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState(false);
  const measure = waterMeasure(project, clock.today());
  if (!measure) return null;
  const totals = new Map<string, number>();
  for (const sample of preview?.samples ?? []) totals.set(sample.date, (totals.get(sample.date) ?? 0) + sample.ml);

  return (
    <KeyboardScrollView contentContainerStyle={styles.stack}>
      <SheetTitle title="接入 Apple 健康" subtitle="仅读取饮水。本地保存，不写回健康，也不进入备份、CSV 或分享。" />
      {!preview ? (
        <>
          <SegmentedControl
            value={String(days)}
            options={[
              { value: '1', label: '今天' },
              { value: '7', label: '近 7 天' },
              { value: '30', label: '近 30 天' },
            ]}
            onChange={(value) => {
              setDays(Number(value));
              setFailed(false);
            }}
          />
          <AppText variant="caption" tone="secondary">
            不会读取项目开始前的日期。和手动记录重叠时默认使用手动值，不相加。
          </AppText>
          {failed ? (
            <AppText variant="caption" tone="secondary">
              没有可读饮水记录。请检查所选日期或健康权限，也可以继续手动记录。
            </AppText>
          ) : null}
          <CandyButton
            label="请求读取并预览"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              const result = await healthWaterService.preview(project, days);
              setBusy(false);
              if (result?.samples.length) setPreview(result);
              else setFailed(true);
            }}
          />
        </>
      ) : (
        <>
          <AppText variant="caption" tone="secondary">
            拟导入的饮水量 · 有手动记录的日期仍保留手动来源
          </AppText>
          {[...totals]
            .sort(([left], [right]) => right.localeCompare(left))
            .map(([date, ml]) => (
              <AppText key={date} variant="callout">
                {formatMonthDay(date)} · {formatValue(Math.round(ml * 10 ** measure.precision), measure)} {project.unit}
              </AppText>
            ))}
          <CandyButton
            label="确认启用"
            onPress={() => {
              if (healthWaterService.connect(preview)) close();
              else overlay.toast('未能启用健康来源，记录未改变');
            }}
          />
        </>
      )}
      <CandyButton variant="text" label="取消" onPress={close} />
    </KeyboardScrollView>
  );
}

export function WaterSourceCard({ project, editing = false }: { project: ProjectEntity; editing?: boolean }) {
  const binding = useLiveQuery(waterBinding, [], ['projects', 'checkins']);
  const available = canReadWater();
  const [refreshing, setRefreshing] = useState(false);
  if (
    binding?.projectId !== project.id &&
    (!editing ||
      !available ||
      binding ||
      !waterMeasure(project, clock.today()) ||
      project.status !== 'active' ||
      project.startDate > clock.today())
  )
    return null;

  const remove = () => {
    const dates = healthWaterService.days(project).map(({ date }) => date);
    overlay.openSheet((close) => (
      <KeyboardScrollView contentContainerStyle={styles.stack}>
        <SheetTitle title="移除 Bloom 中的饮水快照" subtitle="只影响 Bloom。手动记录和 Apple 健康中的记录不变。" />
        <AppText variant="caption" tone="secondary">
          {dates.length ? dates.join('、') : '没有已导入的归属日'}
        </AppText>
        <CandyButton
          variant="danger"
          label="确认移除"
          onPress={() => {
            if (healthWaterService.stop(true)) close();
            else overlay.toast('未能移除，原记录保持不变');
          }}
        />
        <CandyButton variant="text" label="取消" onPress={close} />
      </KeyboardScrollView>
    ));
  };

  return (
    <StickerCard>
      <View style={styles.stack}>
        <AppText variant="title3">饮水来源</AppText>
        {binding ? (
          <>
            <AppText variant="caption" tone="secondary">
              {binding.enabled && available ? 'Apple 健康 · 前台刷新' : 'Apple 健康 · 只读历史快照'}
              {'\n'}
              上次确认有变更：{new Date(binding.refreshedAt).toLocaleString('zh-CN')}
            </AppText>
            <AppText variant="caption" tone="secondary">
              可从项目日历进入当天记录，查看或更改计入进度的来源。
            </AppText>
            {binding.enabled && available ? (
              <>
                <CandyButton
                  label="刷新健康饮水"
                  size="sm"
                  variant="secondary"
                  loading={refreshing}
                  onPress={async () => {
                    setRefreshing(true);
                    const result = await healthWaterService.refresh();
                    setRefreshing(false);
                    overlay.toast(
                      result === 'updated'
                        ? '已更新饮水快照'
                        : result === 'unchanged'
                          ? '没有可读变更，保留已有记录'
                          : '读取失败，保留已有记录',
                    );
                  }}
                />
                <CandyButton
                  label="停止同步，保留历史"
                  size="sm"
                  variant="text"
                  onPress={() => {
                    overlay.toast(healthWaterService.stop(false) ? '已停止同步，历史保留' : '未能停止同步');
                  }}
                />
              </>
            ) : available ? (
              <CandyButton
                label="继续同步"
                size="sm"
                variant="secondary"
                loading={refreshing}
                onPress={async () => {
                  setRefreshing(true);
                  const resumed = await healthWaterService.resume();
                  setRefreshing(false);
                  overlay.toast(resumed ? '已继续同步' : '没有可读变更，仍保留历史快照');
                }}
              />
            ) : null}
            <CandyButton label="移除饮水快照" variant="danger" size="sm" onPress={remove} />
          </>
        ) : (
          <CandyButton
            label="连接 Apple 健康"
            variant="secondary"
            size="md"
            onPress={() => overlay.openSheet((close) => <ConnectWater project={project} close={close} />)}
          />
        )}
      </View>
    </StickerCard>
  );
}

const styles = StyleSheet.create({ stack: { gap: space.sm } });
