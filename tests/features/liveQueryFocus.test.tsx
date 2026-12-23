import { act, memo } from 'react';
import { createRoot } from 'test-renderer';

import { useLiveQuery } from '@/features/common/useLiveQuery';
import { invalidateDataDomains } from '@/stores/dataVersion';
import { ActiveRegion } from '@/ui/motion/screenActive';

jest.mock('react-native', () => ({
  View: 'View',
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));
jest.mock('@/platform/clock', () => ({
  clock: { subscribe: jest.fn(() => jest.fn()) },
}));
jest.mock('@/ui/motion', () => ({ useMotionReduced: () => false }));

describe('useLiveQuery 切页零无关重渲染与按需刷新', () => {
  test('离开并切回页签时数据未变则零重渲染；后台变更后仅在回前台刷新一次', async () => {
    let renderCount = 0;
    let queryCount = 0;
    let sourceValue = 1;
    let renderedValue = 0;

    const QueryProbe = memo(function QueryProbe() {
      renderCount += 1;
      const value = useLiveQuery(
        () => {
          queryCount += 1;
          return sourceValue;
        },
        [],
        ['checkins'],
      );
      renderedValue = value;
      return value;
    });

    const root = createRoot();
    await act(async () =>
      root.render(
        <ActiveRegion active={true}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    expect(renderCount).toBe(1);
    expect(queryCount).toBe(1);

    // 切走再切回且无数据变更：零重渲染、零重算
    await act(async () =>
      root.render(
        <ActiveRegion active={false}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    await act(async () =>
      root.render(
        <ActiveRegion active={true}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    expect(renderCount).toBe(1);
    expect(queryCount).toBe(1);

    // 切到后台后无关域变更再切回：零重渲染
    await act(async () =>
      root.render(
        <ActiveRegion active={false}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    await act(async () => {
      invalidateDataDomains(['moods']);
    });
    await act(async () =>
      root.render(
        <ActiveRegion active={true}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    expect(renderCount).toBe(1);
    expect(queryCount).toBe(1);

    // 切到后台后订阅域变更：后台不重算，回前台按需刷新一次
    await act(async () =>
      root.render(
        <ActiveRegion active={false}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    sourceValue = 2;
    await act(async () => {
      invalidateDataDomains(['checkins']);
    });
    expect(renderCount).toBe(1);
    expect(queryCount).toBe(1);

    await act(async () =>
      root.render(
        <ActiveRegion active={true}>
          <QueryProbe />
        </ActiveRegion>,
      ),
    );
    expect(renderCount).toBe(2);
    expect(queryCount).toBe(2);
    expect(renderedValue).toBe(2);

    await act(async () => root.unmount());
  });
});
