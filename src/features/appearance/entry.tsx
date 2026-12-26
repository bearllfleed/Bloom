import { lazy, Suspense } from 'react';
import { overlay } from '@/stores/overlayQueue';
const Sheet = lazy(() => import('./AppearanceSheet').then((m) => ({ default: m.AppearanceSheet })));
export function openAppearance() {
  overlay.openSheet((close) => (
    <Suspense fallback={null}>
      <Sheet close={close} />
    </Suspense>
  ));
}
