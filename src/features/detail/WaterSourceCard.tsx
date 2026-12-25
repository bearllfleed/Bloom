import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatMonthDay } from '@/domain/date';
import { formatValue } from '@/domain/quantity';
import type { ProjectEntity } from '@/domain/types';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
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
  const { t } = useT('project');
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
      <SheetTitle title={t('water.connectTitle')} subtitle={t('water.connectSubtitle')} />
      {!preview ? (
        <>
          <SegmentedControl
            value={String(days)}
            options={[
              { value: '1', label: t('water.rangeToday') },
              { value: '7', label: t('water.range7') },
              { value: '30', label: t('water.range30') },
            ]}
            onChange={(value) => {
              setDays(Number(value));
              setFailed(false);
            }}
          />
          <AppText variant="caption" tone="secondary">
            {t('water.connectHint')}
          </AppText>
          {failed ? (
            <AppText variant="caption" tone="secondary">
              {t('water.noReadable')}
            </AppText>
          ) : null}
          <CandyButton
            label={t('water.previewBtn')}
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
            {t('water.previewHint')}
          </AppText>
          {[...totals]
            .sort(([left], [right]) => right.localeCompare(left))
            .map(([date, ml]) => (
              <AppText key={date} variant="callout">
                {formatMonthDay(date)} · {formatValue(Math.round(ml * 10 ** measure.precision), measure)} {project.unit}
              </AppText>
            ))}
          <CandyButton
            label={t('water.confirmConnect')}
            onPress={() => {
              if (healthWaterService.connect(preview)) close();
              else overlay.toast(t('water.connectFailed'));
            }}
          />
        </>
      )}
      <CandyButton variant="text" label={t('actions.cancel', { ns: 'common' })} onPress={close} />
    </KeyboardScrollView>
  );
}

function RemoveWaterSheet({ dates, close }: { dates: readonly string[]; close: () => void }) {
  const { t } = useT('project');
  return (
    <KeyboardScrollView contentContainerStyle={styles.stack}>
      <SheetTitle title={t('water.removeTitle')} subtitle={t('water.removeSubtitle')} />
      <AppText variant="caption" tone="secondary">
        {dates.length ? dates.join(t('rule.listSeparator')) : t('water.noImportedDates')}
      </AppText>
      <CandyButton
        variant="danger"
        label={t('water.confirmRemove')}
        onPress={() => {
          if (healthWaterService.stop(true)) close();
          else overlay.toast(t('water.removeFailed'));
        }}
      />
      <CandyButton variant="text" label={t('actions.cancel', { ns: 'common' })} onPress={close} />
    </KeyboardScrollView>
  );
}

export function WaterSourceCard({ project, editing = false }: { project: ProjectEntity; editing?: boolean }) {
  const { t, locale } = useT('project');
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
    overlay.openSheet((close) => <RemoveWaterSheet dates={dates} close={close} />);
  };

  const dateLocale = locale === 'zh-Hans' ? 'zh-CN' : locale === 'zh-Hant' ? 'zh-TW' : 'en-US';

  return (
    <StickerCard>
      <View style={styles.stack}>
        <AppText variant="title3">{t('water.cardTitle')}</AppText>
        {binding ? (
          <>
            <AppText variant="caption" tone="secondary">
              {binding.enabled && available ? t('water.statusActive') : t('water.statusReadonly')}
              {'\n'}
              {t('water.lastUpdated', { time: new Date(binding.refreshedAt).toLocaleString(dateLocale) })}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {t('water.calendarHint')}
            </AppText>
            {binding.enabled && available ? (
              <>
                <CandyButton
                  label={t('water.refreshBtn')}
                  size="sm"
                  variant="secondary"
                  loading={refreshing}
                  onPress={async () => {
                    setRefreshing(true);
                    const result = await healthWaterService.refresh();
                    setRefreshing(false);
                    overlay.toast(
                      result === 'updated'
                        ? t('water.refreshUpdated')
                        : result === 'unchanged'
                          ? t('water.refreshUnchanged')
                          : t('water.refreshFailed'),
                    );
                  }}
                />
                <CandyButton
                  label={t('water.stopBtn')}
                  size="sm"
                  variant="text"
                  onPress={() => {
                    overlay.toast(healthWaterService.stop(false) ? t('water.stopOk') : t('water.stopFailed'));
                  }}
                />
              </>
            ) : available ? (
              <CandyButton
                label={t('water.resumeBtn')}
                size="sm"
                variant="secondary"
                loading={refreshing}
                onPress={async () => {
                  setRefreshing(true);
                  const resumed = await healthWaterService.resume();
                  setRefreshing(false);
                  overlay.toast(resumed ? t('water.resumeOk') : t('water.resumeUnchanged'));
                }}
              />
            ) : null}
            <CandyButton label={t('water.removeBtn')} variant="danger" size="sm" onPress={remove} />
          </>
        ) : (
          <CandyButton
            label={t('water.connectBtn')}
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
