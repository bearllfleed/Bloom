import { useCallback, useLayoutEffect, useRef } from 'react';

import { perfTrace, type PerfSpan, type PerfStage } from '@/platform/perfTrace';

export function useCommitPerfTrace(stage: PerfStage, commitKey: unknown) {
  const pending = useRef<PerfSpan | null>(null);

  useLayoutEffect(() => {
    if (!pending.current) return;
    perfTrace.end(pending.current);
    pending.current = null;
  }, [commitKey]);

  return useCallback(() => {
    const span = perfTrace.begin(stage);
    pending.current = span;
    return () => {
      if (pending.current === span) pending.current = null;
    };
  }, [stage]);
}
