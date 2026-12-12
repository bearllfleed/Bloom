/**
 * 鼓励语与问候语（温柔克制、去种花隐喻）。
 */

export const encouragements = [
  '慢慢来，比较快',
  '今天的一小步也算数',
  '一切都会慢慢变好',
  '坚持本身就很酷',
  '做完这件，就休息一下',
  '不用很完美，做了就好',
  '稳定的节奏最难得',
  '今天也要好好照顾自己',
  '进步是一点点攒出来的',
  '小事做久了就是大事',
  '比昨天再稳一点就好',
  '先完成，再完美',
  '把日子过成喜欢的样子',
  '温柔且坚定',
  '保持节奏，不必焦虑',
  '一天一点，不慌不忙',
  '今天的你做得很棒',
  '好习惯会悄悄改变你',
  '累了就歇一下，明天继续',
  '自律带来自由',
  '星光不问赶路人',
  '照亮自己的每一天',
  '和更好的自己见面',
  '每天都是新的一页',
  '生活明朗，步履不停',
  '认真过好今天',
  '保持专注，静待结果',
  '每一次记录都在积累',
  '小小的坚持，长久的改变',
  '再向前迈出一步',
  '今天也值得被记住',
  '心有方向，眼里有光',
  '走慢一点也没关系',
  '越投入越从容',
  '把喜欢的事做到底',
  '今天的积累是明天的底气',
  '好好吃饭，好好睡觉',
  '一步一个脚印',
  '日拱一卒，功不唐捐',
  '你已经在路上了',
] as const;

/** 随机取一句，尽量不与 current 重复 */
export function randomEncouragement(current?: string): string {
  const pool = encouragements.filter((e) => e !== current);
  return pool[Math.floor(Math.random() * pool.length)];
}

export const duoduoBubbles = [
  '今天也按时开始了',
  '做完一件就很棒',
  '要不要先喝口水',
  '慢慢来，按自己的节奏走',
  '累了就伸个懒腰',
  '每一步积累都在算数',
  '记得对自己好一点',
  '保持专注，稳步向前',
] as const;

export const duoduoTickled = '继续加油';

export function randomBubble(current?: string): string {
  const pool = duoduoBubbles.filter((b) => b !== current);
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 按时段问候；没有昵称时去掉"，昵称" */
export function greeting(hour: number, nickname: string): string {
  let word = '夜深了';
  if (hour >= 5 && hour < 11) word = '早上好';
  else if (hour >= 11 && hour < 14) word = '中午好';
  else if (hour >= 14 && hour < 18) word = '下午好';
  else if (hour >= 18 && hour < 23) word = '晚上好';
  return nickname ? `${word}，${nickname}` : word;
}
