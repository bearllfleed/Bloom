import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { appVariant } from '@/platform/appVariant';
import { perfTrace } from '@/platform/perfTrace';

let sampling = false;

function finishSample(maxGap: number) {
  sampling = false;
  if (maxGap > 0 && Number.isFinite(maxGap)) {
    perfTrace.measure('interaction.press.maxUiGap', { atMs: 0 }, { atMs: maxGap });
  }
}

export function samplePress() {
  if (appVariant === 'production' || sampling) return;
  sampling = true;
  const span = perfTrace.begin('interaction.press.nextJsFrame');
  requestAnimationFrame(() => perfTrace.end(span));
  scheduleOnUI(() => {
    'worklet';
    let previous = 0;
    let first = 0;
    let maxGap = 0;
    const measure = (timestamp: number) => {
      if (!first) first = timestamp;
      if (previous) maxGap = Math.max(maxGap, timestamp - previous);
      previous = timestamp;
      if (timestamp - first < 550) requestAnimationFrame(measure);
      else scheduleOnRN(finishSample, maxGap);
    };
    requestAnimationFrame(measure);
  });
}
