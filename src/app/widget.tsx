import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { focusLink } from '@/features/detail/focusLink';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { openAmount } from '@/features/today/AmountSheet';
import { clock } from '@/platform/clock';
import { getDayView } from '@/services/queries';
import { syncWidgets } from '@/services/widgetService';
import { useTodayStore } from '@/stores/todayStore';

export default function WidgetRoute() {
  const { project, date, action } = useLocalSearchParams<{ project?: string; date?: string; action?: string }>();
  const router = useRouter();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    syncWidgets();
    const today = clock.today();
    const selected =
      typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && !isNaN(Date.parse(date))
        ? date
        : today;
    const item = getDayView(selected).items.find((i) => i.project.id === project);
    useTodayStore.getState().focusOn(item?.project.id ?? null, selected);
    if (item && action === 'focus' && selected === today && item.state.rule.measure?.mode === 'duration') {
      router.replace(focusLink(item.project.id));
      return;
    }
    router.replace('/');
    if (!item) return;
    const measure = item.state.rule.measure;
    if (action === 'input' && measure?.mode === 'amount' && !item.state.dayCompleted) {
      openAmount({ project: item.project, date: selected, measure, total: item.state.count });
    } else if (action === 'records' || action === 'focus') openDayRecords(item.project.id, selected);
  }, [action, date, project, router]);
  return null;
}
