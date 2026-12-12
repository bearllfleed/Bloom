import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { addDays, addMonths, endOfMonth, formatMonthDay, startOfMonth, startOfWeek } from '@/domain/date';
import { formatValue } from '@/domain/quantity';
import type { Measurement, ProjectEntity } from '@/domain/types';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { clock } from '@/platform/clock';
import { getQuantityTrend } from '@/services/queries';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StickerCard } from '@/ui/components/StickerCard';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { openDayRecords } from './DayRecordsSheet';
export function QuantityTrend({ project, measure }: { project: ProjectEntity; measure: Measurement }) {
  const weekStart = usePrefs((state) => state.weekStart);
  const today = clock.today();
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [offset, setOffset] = useState(0);
  const from =
    mode === 'week' ? addDays(startOfWeek(today, weekStart), offset * 7) : startOfMonth(addMonths(today, offset));
  const to = mode === 'week' ? addDays(from, 6) : endOfMonth(from);
  const points = useLiveQuery(
    () => getQuantityTrend(project, from, to),
    [project, from, to],
    ['checkins', 'projects', 'clock'],
  );
  const { colors } = useTheme();
  const highest = Math.max(1, ...points.map((point) => Math.max(point.total, point.goal ?? 0)));
  const total = points.reduce((sum, point) => sum + point.total, 0);
  const completed = points.filter((point) => point.planned && point.goal !== null && point.total >= point.goal).length;
  return (
    <StickerCard>
      <View style={{ gap: 10 }}>
        <AppText variant="title3">记录趋势</AppText>
        <SegmentedControl
          value={mode}
          options={[
            { value: 'week', label: '周' },
            { value: 'month', label: '月' },
          ]}
          onChange={(next) => {
            setMode(next);
            setOffset(0);
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <CandyButton label="上一期" size="sm" variant="text" onPress={() => setOffset(offset - 1)} />
          <AppText variant="caption">
            {formatMonthDay(from)}–{formatMonthDay(to)}
          </AppText>
          <CandyButton
            label="下一期"
            size="sm"
            variant="text"
            disabled={offset === 0}
            onPress={() => setOffset(offset + 1)}
          />
        </View>
        <AppText variant="callout">
          累计 {formatValue(total, measure)} {project.unit}
          {points.some((point) => point.goal !== null) ? ' · 达标 ' + completed + ' 天' : ''}
        </AppText>
        {points.some((point) => point.planned) ? (
          <View style={{ flexDirection: 'row', height: 80, gap: 2, alignItems: 'stretch' }}>
            {points.map((point) => (
              <Pressable
                key={point.date}
                disabled={!point.planned}
                accessibilityRole="button"
                accessibilityLabel={
                  formatMonthDay(point.date) + ' ' + formatValue(point.total, measure) + ' ' + project.unit
                }
                onPress={() => openDayRecords(project.id, point.date)}
                style={{ flex: 1, justifyContent: 'flex-end' }}
              >
                {point.planned ? (
                  <>
                    <View
                      style={{
                        height: Math.max(2, (point.total / highest) * 76),
                        backgroundColor: colors.accent,
                        borderRadius: 3,
                      }}
                    />
                    {point.goal ? (
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: (point.goal / highest) * 76,
                          height: 1,
                          backgroundColor: colors.textSecondary,
                        }}
                      />
                    ) : null}
                  </>
                ) : null}
              </Pressable>
            ))}
          </View>
        ) : (
          <AppText tone="secondary">这段时间没有计划日</AppText>
        )}
      </View>
    </StickerCard>
  );
}
