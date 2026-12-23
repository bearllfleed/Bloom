import { requireOptionalNativeModule } from 'expo';

export type WidgetTap = { id: string; projectId: string; date: string; value: number; at: number };
export interface WidgetBridge {
  dataset(): string;
  pending(): string;
  // Compare the queue while holding the native lock. A racing tap triggers a retry.
  publish(json: string, acknowledged: string[]): boolean;
}

export const widgetBridge = requireOptionalNativeModule<WidgetBridge>('BloomWidgets');
