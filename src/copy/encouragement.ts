/**
 * 鼓励语与问候语（温柔克制、由 today 语言包动态驱动）。
 */
import { translate, translateArray } from '@/i18n/core';

export const encouragements: readonly string[] = new Proxy([] as string[], {
  get(_target, prop, receiver) {
    const list = translateArray('encouragements', { ns: 'today' });
    const value = Reflect.get(list, prop, receiver);
    return typeof value === 'function' ? value.bind(list) : value;
  },
});

/** 随机取一句，尽量不与 current 重复 */
export function randomEncouragement(current?: string): string {
  const list = translateArray('encouragements', { ns: 'today' });
  const pool = list.filter((e) => e !== current);
  const target = pool.length ? pool : list;
  return target[Math.floor(Math.random() * target.length)] ?? '';
}

export const duoduoBubbles: readonly string[] = new Proxy([] as string[], {
  get(_target, prop, receiver) {
    const list = translateArray('duoduoBubbles', { ns: 'today' });
    const value = Reflect.get(list, prop, receiver);
    return typeof value === 'function' ? value.bind(list) : value;
  },
});

export function getDuoduoTickled(): string {
  return translate('duoduoTickled', { ns: 'today' });
}

export const duoduoTickled = '继续加油';

export function randomBubble(current?: string): string {
  const list = translateArray('duoduoBubbles', { ns: 'today' });
  const pool = list.filter((b) => b !== current);
  const target = pool.length ? pool : list;
  return target[Math.floor(Math.random() * target.length)] ?? '';
}

/** 按时段问候；没有昵称时仅返回问候词 */
export function greeting(hour: number, nickname: string): string {
  let key = 'greeting.lateNight';
  if (hour >= 5 && hour < 11) key = 'greeting.morning';
  else if (hour >= 11 && hour < 14) key = 'greeting.noon';
  else if (hour >= 14 && hour < 18) key = 'greeting.afternoon';
  else if (hour >= 18 && hour < 23) key = 'greeting.evening';
  const word = translate(key, { ns: 'today' });
  return nickname ? translate('greeting.withName', { ns: 'today', word, name: nickname }) : word;
}
