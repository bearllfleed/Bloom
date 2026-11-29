/**
 * 12 个徽章底座的几何与分层（设计规范 7.3）。
 * 轮廓取自 assets/svg/badge/base 的精细稿：外轮廓墨线 5、内芯深色线 3、左上白色高光椭圆、虚线缝线。
 * 颜色只写语义名，由 BadgeBase 按等级配色（或未获得的墨色剪影）解析。
 * 本文件是纯数据，不依赖 React 或主题，测试和组件共用。
 */
import type { BadgeBase } from '@/domain/achievement/catalog';

export type BaseTone =
  'primary' | 'deep' | 'soft' | 'ink' | 'white' | 'lemon' | 'berry' | 'berrySoft' | 'leaf' | 'leafLight' | 'none';

/** 底座上的一层装饰：叶片、冠钮、撕边页眉、蝴蝶结等 */
export interface BaseLayer {
  d: string;
  fill: BaseTone;
  stroke?: BaseTone;
  width?: number;
  dash?: string;
  opacity?: number;
  transform?: string;
}

export interface BadgeBaseShape {
  /** 外轮廓，必须以 Z 结尾 */
  path: string;
  /** 主色内芯 */
  face: string;
  /** 内圈缝线（虚线）；不得为空，测试按外轮廓、内芯、内圈三层计数 */
  inner: string;
  /** 是否带缎带层（含底座自带的飘带、蝴蝶结、撕边） */
  ribbon: boolean;
  /** 底座自带缎带元素时为 true，不再叠加通用缎带 */
  nativeRibbon?: boolean;
  pathFill?: BaseTone;
  pathStroke?: BaseTone;
  faceFill?: BaseTone;
  faceStroke?: BaseTone;
  faceWidth?: number;
  /** 缝线画在内芯之下（内芯不透明且需要露出缝线时用） */
  innerUnder?: boolean;
  /** 画在外轮廓之后的部件 */
  back?: BaseLayer[];
  /** 画在内芯之上的部件 */
  front?: BaseLayer[];
  /** 左上高光椭圆 */
  shine?: { cx: number; cy: number; rotate: number };
  /** 整个底座的倾斜角（绕 100,100） */
  tilt?: number;
  /** 图案与数字的落位：中心点、缩放、倾斜（图案原画板为 200×200，中心 100,100） */
  slot: { cx: number; cy: number; scale: number; tilt?: number };
}

const f = (n: number) => `${Math.round(n * 10) / 10}`;

function circle(cx: number, cy: number, r: number) {
  return `M${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)}Z`;
}

/** 只处理本文件用到的绝对命令 M L H V Q C A Z；把路径绕中心等比缩小，得到内圈缝线 */
function insetPath(d: string, cx: number, cy: number, k: number) {
  const sx = (x: number) => f(cx + (x - cx) * k);
  const sy = (y: number) => f(cy + (y - cy) * k);
  return d.replace(/([MLHVQCAZ])([^MLHVQCAZ]*)/g, (_match, cmd: string, args: string) => {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (cmd === 'Z') return 'Z';
    if (cmd === 'H') return `H${sx(n[0])}`;
    if (cmd === 'V') return `V${sy(n[0])}`;
    if (cmd === 'A') {
      const arcs: string[] = [];
      for (let i = 0; i + 6 < n.length; i += 7) {
        arcs.push(
          `${f(n[i] * k)} ${f(n[i + 1] * k)} ${n[i + 2]} ${n[i + 3]} ${n[i + 4]} ${sx(n[i + 5])} ${sy(n[i + 6])}`,
        );
      }
      return `A${arcs.join(' ')}`;
    }
    const pairs: string[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) pairs.push(`${sx(n[i])} ${sy(n[i + 1])}`);
    return `${cmd}${pairs.join(' ')}`;
  });
}

const layer = (
  d: string,
  fill: BaseTone,
  stroke: BaseTone = 'ink',
  width = 5,
  extra: Partial<BaseLayer> = {},
): BaseLayer => ({ d, fill, stroke, width, ...extra });

/** 无描边的小圆点：铆钉、刻度、花蕊高光 */
const dot = (cx: number, cy: number, r: number, fill: BaseTone): BaseLayer => ({
  d: circle(cx, cy, r),
  fill,
  stroke: 'none',
});

/** 五瓣小花：花瓣绕中心均布，带墨线 */
function blossom(
  cx: number,
  cy: number,
  reach: number,
  petal: number,
  petalTone: BaseTone,
  centerR: number,
): BaseLayer[] {
  const petals = Array.from({ length: 5 }, (_, i) => {
    const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
    return layer(circle(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach, petal), petalTone, 'ink', 2.5);
  });
  return [...petals, layer(circle(cx, cy, centerR), 'lemon', 'ink', 2.5)];
}

const WREATH_LEAVES = [
  'M122.9 44Q119.1 26.7 101.3 26.3Q105.1 43.7 122.9 44Z',
  'M152.3 40Q139.4 27.7 124.4 37.2Q137.2 49.6 152.3 40Z',
  'M153 75.5Q162.5 60.5 150.1 47.6Q140.6 62.7 153 75.5Z',
  'M176.5 93.4Q176.2 75.6 158.8 71.7Q159.2 89.5 176.5 93.4Z',
  'M152 118.9Q169.3 115.1 169.7 97.3Q152.3 101.1 152 118.9Z',
  'M156 148.3Q168.3 135.4 158.8 120.4Q146.4 133.2 156 148.3Z',
  'M120.5 149Q135.5 158.5 148.4 146.1Q133.3 136.6 120.5 149Z',
  'M102.6 172.5Q120.4 172.2 124.3 154.8Q106.5 155.2 102.6 172.5Z',
  'M77.1 148Q80.9 165.3 98.7 165.7Q94.9 148.3 77.1 148Z',
  'M47.7 152Q60.6 164.3 75.6 154.8Q62.8 142.4 47.7 152Z',
  'M47 116.5Q37.5 131.5 49.9 144.4Q59.4 129.3 47 116.5Z',
  'M23.5 98.6Q23.8 116.4 41.2 120.3Q40.8 102.5 23.5 98.6Z',
  'M48 73.1Q30.7 76.9 30.3 94.7Q47.7 90.9 48 73.1Z',
  'M44 43.7Q31.7 56.6 41.2 71.6Q53.6 58.8 44 43.7Z',
  'M79.5 43Q64.5 33.5 51.6 45.9Q66.7 55.4 79.5 43Z',
  'M97.4 19.5Q79.6 19.8 75.7 37.2Q93.5 36.8 97.4 19.5Z',
];

const WREATH_BOW_STEMS = 'M96 160L86 180M104 160L114 180';

const CLOCK_TICKS: BaseLayer[] = Array.from({ length: 12 }, (_, i) => {
  const a = (Math.PI * 2 * i) / 12 - Math.PI / 2;
  return dot(100 + Math.cos(a) * 54, 100 + Math.sin(a) * 54, i % 3 === 0 ? 3.6 : 2.2, 'deep');
});

const HEX_STUDS: BaseLayer[] = [
  [100, 24.2],
  [163.9, 61.1],
  [163.9, 134.9],
  [100, 171.8],
  [36.1, 134.9],
  [36.1, 61.1],
].map(([x, y]) => dot(x, y, 4, 'white'));

const CALENDAR_FACE = 'M54 76H146Q156 76 156 86V140Q156 150 146 150H54Q44 150 44 140V86Q44 76 54 76Z';
const CLOUD_PATH =
  'M46 150A22 22 0 0 1 38 108A30 30 0 0 1 78 66A32 32 0 0 1 132 62A28 28 0 0 1 164 104A24 24 0 0 1 156 150Z';
const CLOUD_FACE =
  'M57.9 140.8A17.2 17.2 0 0 1 51.6 108A23.4 23.4 0 0 1 82.8 75.2A25 25 0 0 1 125 72.1A21.8 21.8 0 0 1 149.9 104.9A18.7 18.7 0 0 1 143.7 140.8Z';
const HEART_FACE =
  'M100 154.2C54.4 123.8 37.7 99.5 37.7 78.2C37.7 57 54.4 43.3 72.6 43.3C84.8 43.3 94.7 50.1 100 60C105.3 50.1 115.2 43.3 127.4 43.3C145.6 43.3 162.3 57 162.3 78.2C162.3 99.5 145.6 123.8 100 154.2Z';
const HEX_FACE =
  'M89.6 38.4Q100 32.4 110.4 38.4L146.4 59.2Q156.8 65.2 156.8 77.2L156.8 118.8Q156.8 130.8 146.4 136.8L110.4 157.6Q100 163.6 89.6 157.6L53.6 136.8Q43.2 130.8 43.2 118.8L43.2 77.2Q43.2 65.2 53.6 59.2Z';
const MEMO_PAPER = 'M50 40H150Q160 40 160 50V134L130 164H50Q40 164 40 154V50Q40 40 50 40Z';
const SHIELD_FACE =
  'M61.6 40L138.4 40Q151.2 40 151.2 52.8L151.2 89.6C151.2 121.6 128.8 144 100 160C71.2 144 48.8 121.6 48.8 89.6L48.8 52.8Q48.8 40 61.6 40Z';
const STAR_FACE =
  'M95.8 51.5Q100 43.5 104.2 51.5L116.7 74.8Q118.6 78.4 122.6 79.1L148.7 83.7Q157.5 85.3 151.3 91.8L132.9 110.9Q130.1 113.8 130.7 117.8L134.3 144Q135.5 152.9 127.5 149L103.6 137.4Q100 135.7 96.4 137.4L72.5 149Q64.5 152.9 65.7 144L69.3 117.8Q69.9 113.8 67.1 110.9L48.7 91.8Q42.5 85.3 51.3 83.7L77.4 79.1Q81.4 78.4 83.3 74.8Z';

export const BADGE_BASE_PATHS: Record<BadgeBase, BadgeBaseShape> = {
  sticker: {
    path: circle(100, 96, 62),
    pathStroke: 'none',
    face: circle(100, 96, 50),
    inner: circle(100, 96, 40),
    ribbon: true,
    back: [layer(circle(100, 96, 74), 'white')],
    front: [dot(80.8, 43.4, 2.2, 'white')],
    shine: { cx: 62.5, cy: 54.4, rotate: -48 },
    slot: { cx: 100, cy: 96, scale: 1 },
  },
  wreath: {
    path: circle(100, 96, 54),
    face: circle(100, 96, 44),
    inner: circle(100, 96, 36),
    ribbon: true,
    nativeRibbon: true,
    back: WREATH_LEAVES.map((d, i) => layer(d, i % 2 === 0 ? 'leaf' : 'leafLight', 'ink', 3.5)),
    front: [
      ...blossom(52.4, 53.2, 5.6, 4.5, 'white', 3.2),
      ...blossom(147.6, 53.2, 5.6, 4.5, 'white', 3.2),
      ...blossom(150.4, 135.4, 5, 4, 'berrySoft', 2.9),
      ...blossom(49.6, 135.4, 5, 4, 'berrySoft', 2.9),
      layer(WREATH_BOW_STEMS, 'none', 'ink', 10),
      layer(WREATH_BOW_STEMS, 'none', 'berry', 4.5),
      layer(
        'M100 158C88 144 72 148 75 159C78 170 92 166 100 158ZM100 158C112 144 128 148 125 159C122 170 108 166 100 158Z',
        'berry',
        'ink',
        4,
      ),
      layer(circle(100, 158, 5.5), 'berry', 'ink', 4),
    ],
    shine: { cx: 67.2, cy: 59.6, rotate: -48 },
    slot: { cx: 100, cy: 96, scale: 0.88 },
  },
  calendar: {
    path: 'M42 34H158Q166 34 166 42V158L155 166L144 158L133 166L122 158L111 166L100 158L89 166L78 158L67 166L56 158L45 166L34 158V42Q34 34 42 34Z',
    pathFill: 'white',
    face: CALENDAR_FACE,
    faceStroke: 'none',
    inner: insetPath(CALENDAR_FACE, 100, 113, 0.88),
    ribbon: true,
    nativeRibbon: true,
    front: [
      layer('M34 66V42Q34 34 42 34H158Q166 34 166 42V66Z', 'primary'),
      layer('M64 28A6 6 0 0 1 76 28V42A6 6 0 0 1 64 42Z', 'deep', 'ink', 4),
      layer('M124 28A6 6 0 0 1 136 28V42A6 6 0 0 1 124 42Z', 'deep', 'ink', 4),
    ],
    shine: { cx: 46, cy: 48, rotate: -30 },
    slot: { cx: 100, cy: 110, scale: 0.84 },
  },
  star: {
    path: 'M94.3 30.6Q100 20 105.7 30.6L123 63.1Q125.9 68.4 131.8 69.5L168.1 75.9Q179.9 78 171.6 86.7L146 113.3Q141.8 117.6 142.7 123.5L147.7 160.1Q149.4 172 138.6 166.7L105.4 150.6Q100 148 94.6 150.6L61.4 166.7Q50.6 172 52.3 160.1L57.3 123.5Q58.2 117.6 54 113.3L28.4 86.7Q20.1 78 31.9 75.9L68.2 69.5Q74.1 68.4 77 63.1Z',
    face: STAR_FACE,
    inner: insetPath(STAR_FACE, 100, 100, 0.78),
    ribbon: true,
    shine: { cx: 33.4, cy: 82.4, rotate: 18 },
    slot: { cx: 100, cy: 98, scale: 0.84 },
  },
  ribbon: {
    path: 'M56 22H144Q154 22 154 32V178L100 148L46 178V32Q46 22 56 22Z',
    face: circle(100, 88, 42),
    inner: 'M56 32H144V160L100 136L56 160Z',
    ribbon: true,
    nativeRibbon: true,
    shine: { cx: 62, cy: 40, rotate: -30 },
    slot: { cx: 100, cy: 88, scale: 0.88 },
  },
  heart: {
    path: 'M100 172C40 132 18 100 18 72C18 44 40 26 64 26C80 26 93 35 100 48C107 35 120 26 136 26C160 26 182 44 182 72C182 100 160 132 100 172Z',
    face: HEART_FACE,
    inner: insetPath(HEART_FACE, 100, 95, 0.8),
    ribbon: true,
    shine: { cx: 32, cy: 54, rotate: -45 },
    slot: { cx: 100, cy: 92, scale: 0.9 },
  },
  clock: {
    path: circle(100, 100, 74),
    face: circle(100, 100, 62),
    faceFill: 'white',
    inner: circle(100, 100, 48),
    ribbon: true,
    back: [
      layer('M94 10H106A6 6 0 0 1 112 16V20A6 6 0 0 1 106 26H94A6 6 0 0 1 88 20V16A6 6 0 0 1 94 10Z', 'deep', 'ink', 4),
    ],
    front: CLOCK_TICKS,
    shine: { cx: 51.9, cy: 51.9, rotate: -45 },
    slot: { cx: 100, cy: 100, scale: 0.88 },
  },
  hexWindow: {
    path: 'M86.1 24Q100 16 113.9 24L157.2 49Q171 57 171 73L171 123Q171 139 157.2 147L113.9 172Q100 180 86.1 172L42.8 147Q29 139 29 123L29 73Q29 57 42.8 49Z',
    face: HEX_FACE,
    inner: insetPath(HEX_FACE, 100, 98, 0.82),
    ribbon: true,
    front: HEX_STUDS,
    slot: { cx: 100, cy: 98, scale: 0.92 },
  },
  shield: {
    path: 'M52 26L148 26Q164 26 164 42L164 88C164 128 136 156 100 176C64 156 36 128 36 88L36 42Q36 26 52 26Z',
    face: SHIELD_FACE,
    inner: insetPath(SHIELD_FACE, 100, 98, 0.84),
    ribbon: true,
    nativeRibbon: true,
    front: [layer('M22 122H178L166 136L178 150H22L34 136Z', 'deep')],
    shine: { cx: 43, cy: 50, rotate: -75 },
    slot: { cx: 100, cy: 84, scale: 0.9 },
  },
  memo: {
    path: MEMO_PAPER,
    pathFill: 'soft',
    face: insetPath(MEMO_PAPER, 100, 100, 0.9),
    faceFill: 'none',
    inner: insetPath(MEMO_PAPER, 100, 100, 0.8),
    ribbon: true,
    tilt: -5,
    front: [
      layer('M160 134L130 164Q128 138 160 134Z', 'primary'),
      layer('M74 26H126Q130 26 130 30V44Q130 48 126 48H74Q70 48 70 44V30Q70 26 74 26Z', 'primary', 'ink', 4, {
        opacity: 0.92,
        transform: 'rotate(4 100 37)',
      }),
      dot(84, 36, 2.4, 'white'),
      dot(100, 37, 2.4, 'white'),
      dot(116, 38, 2.4, 'white'),
    ],
    slot: { cx: 100, cy: 102, scale: 0.88, tilt: -5 },
  },
  cloud: {
    path: CLOUD_PATH,
    face: CLOUD_FACE,
    inner: insetPath(CLOUD_FACE, 100, 106, 0.8),
    ribbon: true,
    shine: { cx: 50, cy: 96, rotate: -60 },
    slot: { cx: 100, cy: 106, scale: 0.86 },
  },
  giftBox: {
    path: circle(100, 80, 58),
    pathFill: 'soft',
    face: 'M58 118H142Q150 118 150 126V166Q150 174 142 174H58Q50 174 50 166V126Q50 118 58 118Z',
    faceFill: 'primary',
    faceStroke: 'ink',
    faceWidth: 5,
    inner: circle(100, 80, 48),
    innerUnder: true,
    ribbon: true,
    nativeRibbon: true,
    front: [
      layer('M90 120H110V172H90Z', 'deep', 'none'),
      layer('M47 106H153Q160 106 160 113V123Q160 130 153 130H47Q40 130 40 123V113Q40 106 47 106Z', 'primary'),
      layer('M90 108H110V128H90Z', 'deep', 'none'),
      layer('M90 130V172M110 130V172M90 106V130M110 106V130', 'none', 'ink', 3),
    ],
    shine: { cx: 54, cy: 116, rotate: 0 },
    slot: { cx: 100, cy: 64, scale: 0.88 },
  },
};
