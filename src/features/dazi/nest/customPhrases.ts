/**
 * 本机自定义互动常用语存储（仅存本机 kv，不上传服务器）。
 */
import { useSyncExternalStore } from 'react';

import { MAX_CUSTOM_MESSAGE_LEN } from '@/domain/dazi/nest';
import { kv } from '@/platform/kv';

const STORAGE_KEY = 'dazi_custom_phrases';
const MAX_SAVED_PHRASES = 20;

let cached: string[] | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function sanitizePhrase(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if ([...trimmed].length > MAX_CUSTOM_MESSAGE_LEN) return null;
  return trimmed;
}

export function loadCustomPhrases(): readonly string[] {
  if (cached !== null) return cached;
  try {
    const raw = kv.getJSON<unknown>(STORAGE_KEY);
    if (Array.isArray(raw)) {
      cached = raw.filter((item): item is string => typeof item === 'string' && sanitizePhrase(item) !== null);
    } else {
      cached = [];
    }
  } catch {
    cached = [];
  }
  return cached;
}

function persist(next: string[]) {
  cached = next;
  try {
    kv.setJSON(STORAGE_KEY, next);
  } catch {
    // 忽略测试环境存储异常
  }
  emit();
}

export function addCustomPhrase(raw: string): { ok: true } | { ok: false; error: string } {
  const clean = sanitizePhrase(raw);
  if (!clean) return { ok: false, error: `常用语需为 1 至 ${MAX_CUSTOM_MESSAGE_LEN} 个字符` };
  const current = [...loadCustomPhrases()];
  if (current.includes(clean)) return { ok: false, error: '这条常用语已经保存过了' };
  if (current.length >= MAX_SAVED_PHRASES) {
    return { ok: false, error: `最多保存 ${MAX_SAVED_PHRASES} 条常用语` };
  }
  persist([clean, ...current]);
  return { ok: true };
}

export function updateCustomPhrase(index: number, raw: string): { ok: true } | { ok: false; error: string } {
  const clean = sanitizePhrase(raw);
  if (!clean) return { ok: false, error: `常用语需为 1 至 ${MAX_CUSTOM_MESSAGE_LEN} 个字符` };
  const current = [...loadCustomPhrases()];
  if (index < 0 || index >= current.length) return { ok: false, error: '未找到该条常用语' };
  if (current.some((item, i) => i !== index && item === clean)) {
    return { ok: false, error: '已存在相同的常用语' };
  }
  current[index] = clean;
  persist(current);
  return { ok: true };
}

export function deleteCustomPhrase(index: number): void {
  const current = [...loadCustomPhrases()];
  if (index < 0 || index >= current.length) return;
  current.splice(index, 1);
  persist(current);
}

export function resetCustomPhrasesCache(): void {
  cached = null;
  emit();
}

export function useCustomPhrases(): readonly string[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    loadCustomPhrases,
    loadCustomPhrases,
  );
}
