/**
 * 72 枚徽章的可辨识图案（设计规范 7.3）。
 * 每枚由"共同底形 + 专属部件"组成：共同底形保证系列统一，专属部件和签名让每一枚都能单独辨认。
 * 所有坐标都在 200×200 画板内，图案区域约 50–146；禁止文本、emoji 和位图。
 */
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import type { BadgeTierColors } from './tokens';
import { BADGE_PALETTE as C } from './tokens';

export interface BadgeMotifProps {
  /** 图案主色，跟随等级 */
  color: string;
  /** 图案深色，用于细部和阴影 */
  deep: string;
  /** 墨线色；未获得时与 primary 相同，形成剪影 */
  ink: string;
  /** 内芯浅色，用于花瓣和纸张 */
  soft: string;
}

export interface BadgeMotifLayerProps {
  motif: string;
  colors: BadgeTierColors;
  /** 未获得：图案与底座同色，形成可辨认的剪影 */
  silhouette?: boolean;
  /** 仅隐藏徽章未获得时传入徽章 key：礼盒问号按 key 换外形，让同系列的剪影能互相区分 */
  variantKey?: string;
}

/** 图案会按底座内芯缩放到 0.68–0.92 倍，墨线相应加粗，落到屏幕上与精细稿的粗细一致 */
const W = 4.4;

function inkStroke(ink: string, width = W) {
  return { stroke: ink, strokeWidth: width, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
}

function Petals({
  color,
  ink,
  cx = 100,
  cy = 100,
  r = 15,
  count = 5,
}: Pick<BadgeMotifProps, 'color' | 'ink'> & { cx?: number; cy?: number; r?: number; count?: number }) {
  return (
    <G {...inkStroke(ink, 2)}>
      {Array.from({ length: count }, (_, i) => {
        const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
        return <Circle key={i} cx={cx + Math.cos(angle) * r} cy={cy + Math.sin(angle) * r} r={r * 0.62} fill={color} />;
      })}
      <Circle cx={cx} cy={cy} r={r * 0.4} fill={C.lemon} />
    </G>
  );
}

function Stem({ ink, color, d }: Pick<BadgeMotifProps, 'ink' | 'color'> & { d: string }) {
  return (
    <G fill="none" strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} stroke={ink} strokeWidth={2.4} />
      <Path d={d} stroke={color} strokeWidth={1.2} />
    </G>
  );
}

/** 爱心路径：中心 (cx,cy)，s=1 时半宽约 10.5、高约 22 */
function heartPath(cx: number, cy: number, s: number) {
  const x = (v: number) => (cx + v * s).toFixed(1);
  const y = (v: number) => (cy + v * s).toFixed(1);
  return `M${x(0)} ${y(10)}C${x(-14)} ${y(0)} ${x(-14)} ${y(-12)} ${x(-6)} ${y(-12)}C${x(-2)} ${y(-12)} ${x(0)} ${y(-9)} ${x(0)} ${y(-8)}C${x(0)} ${y(-9)} ${x(2)} ${y(-12)} ${x(6)} ${y(-12)}C${x(14)} ${y(-12)} ${x(14)} ${y(0)} ${x(0)} ${y(10)}Z`;
}

/** 四角星闪光：小目标图标里的点缀 */
function Sparkle({ x, y, r, fill, ink }: { x: number; y: number; r: number; fill: string; ink: string }) {
  const a = r * 0.2;
  const d = `M${x} ${y - r}Q${x + a} ${y - a} ${x + r} ${y}Q${x + a} ${y + a} ${x} ${y + r}Q${x - a} ${y + a} ${x - r} ${y}Q${x - a} ${y - a} ${x} ${y - r}Z`;
  return <Path d={d} fill={fill} stroke={ink} strokeWidth={2} strokeLinejoin="round" />;
}

/** 同色相的深色：三个通道分别压暗，比墨线叠透明度干净，缩小后暗部依然看得出 */
function deepen(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const ch = (from: number, k: number) =>
    Math.round(parseInt(hex.slice(from, from + 2), 16) * k)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(1, 0.86)}${ch(3, 0.76)}${ch(5, 0.7)}`;
}

/** 暗部块：用底色的深色版填充；先画它，再画墨线，超出轮廓的部分会被墨线盖住。剪影时 deep 等于 ink，退回平涂 */
function Shade({ d, fill, ink, deep }: { d: string; fill: string; ink: string; deep: string }) {
  return <Path d={d} fill={deep === ink ? fill : deepen(fill)} stroke="none" />;
}

/** 高光：明显的白色小椭圆 */
function Gloss({ cx, cy, rx, ry, angle = -35 }: { cx: number; cy: number; rx: number; ry: number; angle?: number }) {
  return (
    <Ellipse
      cx={cx}
      cy={cy}
      rx={rx}
      ry={ry}
      fill={C.white}
      stroke="none"
      opacity={0.95}
      transform={`rotate(${angle} ${cx} ${cy})`}
    />
  );
}

/** 球形：底色、右下深色月牙、墨线、左上白色高光 */
function Ball({
  cx,
  cy,
  r,
  fill,
  ink,
  deep,
  width = 2.4,
  gloss = true,
}: {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  ink: string;
  deep?: string;
  width?: number;
  gloss?: boolean;
}) {
  const k = r * 0.707;
  const crescent = `M${cx + k} ${cy - k}A${r} ${r} 0 0 1 ${cx - k} ${cy + k}A${r * 1.25} ${r * 1.25} 0 0 0 ${cx + k} ${cy - k}Z`;
  const flat = deep !== undefined && deep === ink;
  return (
    <G>
      <Circle cx={cx} cy={cy} r={r} fill={fill} stroke="none" />
      <Path d={crescent} fill={flat ? fill : deepen(fill)} stroke="none" />
      <Circle cx={cx} cy={cy} r={r} fill="none" stroke={ink} strokeWidth={width} />
      {gloss && !flat ? (
        <Gloss cx={cx - r * 0.34} cy={cy - r * 0.4} rx={Math.max(r * 0.3, 1.6)} ry={Math.max(r * 0.18, 1)} />
      ) : null}
    </G>
  );
}

/** 五瓣小花：每瓣都是带暗部的球，花心可放大做脸 */
function Blossom({
  cx,
  cy,
  r,
  fill,
  center,
  ink,
  deep,
  centerScale = 0.42,
  centerGloss = true,
}: {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  center: string;
  ink: string;
  deep: string;
  centerScale?: number;
  centerGloss?: boolean;
}) {
  return (
    <G>
      {Array.from({ length: 5 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
        return (
          <Ball
            key={i}
            cx={cx + Math.cos(a) * r}
            cy={cy + Math.sin(a) * r}
            r={r * 0.66}
            fill={fill}
            ink={ink}
            deep={deep}
            width={2.2}
            gloss={i === 4}
          />
        );
      })}
      <Ball cx={cx} cy={cy} r={r * centerScale} fill={center} ink={ink} deep={deep} width={2.2} gloss={centerGloss} />
    </G>
  );
}

/** 填色块：先画底色，再画深色暗部，最后画墨线轮廓；暗部超出轮廓的部分会被墨线盖住。不要给白色底色加暗部 */
function Solid({
  d,
  shade,
  fill,
  ink,
  deep,
  width,
}: {
  d: string;
  shade?: string;
  fill: string;
  ink: string;
  deep: string;
  width?: number;
}) {
  return (
    <G>
      <Path d={d} fill={fill} stroke="none" />
      {shade ? <Shade d={shade} fill={fill} ink={ink} deep={deep} /> : null}
      <Path d={d} fill="none" strokeWidth={width} />
    </G>
  );
}

/** 爱心：底色、右侧深色月牙、墨线轮廓、左上高光；s 是 heartPath 的缩放 */
function Heart({
  cx,
  cy,
  s,
  fill,
  ink,
  deep,
  width = 3,
  gloss = true,
}: {
  cx: number;
  cy: number;
  s: number;
  fill: string;
  ink: string;
  deep: string;
  width?: number;
  gloss?: boolean;
}) {
  const x = (v: number) => (cx + v * s).toFixed(1);
  const y = (v: number) => (cy + v * s).toFixed(1);
  const shade = `M${x(0)} ${y(10)}C${x(14)} ${y(0)} ${x(14)} ${y(-12)} ${x(6)} ${y(-12)}C${x(2)} ${y(-12)} ${x(0)} ${y(-9)} ${x(0)} ${y(-8)}C${x(7)} ${y(-6)} ${x(8)} ${y(2)} ${x(0)} ${y(10)}Z`;
  return (
    <G>
      <Solid d={heartPath(cx, cy, s)} shade={shade} fill={fill} ink={ink} deep={deep} width={width} />
      {gloss ? (
        <Gloss cx={cx - 6 * s} cy={cy - 6 * s} rx={Math.max(2.6 * s, 1.4)} ry={Math.max(1.4 * s, 0.9)} angle={-35} />
      ) : null}
    </G>
  );
}

/** 每枚徽章的专属图形；key 与领域层稳定 key 一致 */
export const BADGE_MOTIF_COMPONENTS: Record<string, (props: BadgeMotifProps) => ReactNode> = {
  first_project: ({ deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M54 140C60 118 82 106 100 106C118 106 140 118 146 140Z" fill={C.milktea} stroke="none" />
      <Shade d="M114 109C130 114 140 126 146 140H126C126 128 122 116 114 109Z" fill={C.milktea} ink={ink} deep={deep} />
      <Path d="M54 140C60 118 82 106 100 106C118 106 140 118 146 140Z" fill="none" />
      <Path d="M76 128H84M106 132H114M90 120H96" fill="none" strokeWidth={2.4} opacity={0.4} />
      <Path d="M100 70C114 80 118 96 109 106C104 111 96 111 91 106C82 96 86 80 100 70Z" fill={C.lemon} stroke="none" />
      <Shade
        d="M104 76C114 85 117 97 109 106C105 109.5 102 110 99 110C109 101 110 88 104 76Z"
        fill={C.lemon}
        ink={ink}
        deep={deep}
      />
      <Path d="M100 70C114 80 118 96 109 106C104 111 96 111 91 106C82 96 86 80 100 70Z" fill="none" />
      <Path d="M100 82C98 90 98 97 100 103" fill="none" strokeWidth={2.4} opacity={0.45} />
      <Gloss cx={93} cy={91} rx={3.2} ry={6.5} angle={-12} />
      <Path d="M100 50V54M100 59V62" fill="none" strokeWidth={2.6} opacity={0.5} />
      <Ball cx={72} cy={134} r={4.6} fill={C.berry} ink={ink} deep={deep} width={2.2} />
      <Ball cx={134} cy={134} r={4} fill={C.lemon} ink={ink} deep={deep} width={2.2} />
      <Sparkle x={130} y={66} r={7} fill={C.lemon} ink={ink} />
      <Sparkle x={68} y={86} r={5.5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_checkin: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Ellipse cx={100} cy={138} rx={24} ry={6.5} fill={C.milktea} stroke="none" />
      <Shade d="M76 138A24 6.5 0 0 0 124 138A24 3 0 0 1 76 138Z" fill={C.milktea} ink={ink} deep={deep} />
      <Ellipse cx={100} cy={138} rx={24} ry={6.5} fill="none" />
      <Path d="M100 136C102 124 102 110 100 98" fill="none" strokeWidth={6.5} />
      <Path d="M100 136C102 124 102 110 100 98" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid
        d="M100 102C82 96 82 76 91 66C101 70 107 84 103 100Z"
        shade="M91 66C101 70 107 84 103 100L100 102C97 90 94 78 91 66Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
      />
      <Solid
        d="M100 102C118 98 124 80 116 70C106 72 98 84 97 100Z"
        shade="M100 102C118 98 124 80 116 70C113 82 107 94 100 102Z"
        fill={color}
        ink={ink}
        deep={deep}
      />
      <Gloss cx={93} cy={80} rx={2.2} ry={6} angle={12} />
      <Ball cx={100} cy={94} r={7} fill={C.lemon} ink={ink} deep={deep} width={3} />
      <Sparkle x={132} y={64} r={7} fill={C.lemon} ink={ink} />
      <Sparkle x={66} y={104} r={5.5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_note: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <G transform="rotate(-8 85 92)">
        <Rect x={56} y={62} width={58} height={60} rx={5} fill={soft} stroke="none" />
        <Shade d="M56 106H114V117A5 5 0 0 1 109 122H61A5 5 0 0 1 56 117Z" fill={soft} ink={ink} deep={deep} />
        <Rect x={56} y={62} width={58} height={60} rx={5} fill="none" />
        <Path d="M65 78H103M65 90H105M65 102H93" fill="none" strokeWidth={2.6} opacity={0.55} />
        <Gloss cx={65} cy={69} rx={4.5} ry={2} angle={-20} />
      </G>
      <G transform="rotate(-22 124 108)">
        <Solid
          d="M118 74V70A3 3 0 0 1 121 67H127A3 3 0 0 1 130 70V74Z"
          fill={C.berry}
          ink={ink}
          deep={deep}
          width={3}
        />
        <Solid d="M118 74H130V120H118Z" shade="M125 74H130V120H125Z" fill={color} ink={ink} deep={deep} width={3.4} />
        <Gloss cx={121.5} cy={92} rx={1.6} ry={9} angle={0} />
        <Solid
          d="M118 120H130L124 138Z"
          shade="M124 120H130L124 138Z"
          fill={C.milktea}
          ink={ink}
          deep={deep}
          width={3}
        />
        <Path d="M121.8 131.5L124 138L126.2 131.5Z" fill={ink} stroke="none" />
      </G>
      <Sparkle x={140} y={66} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={134} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_reminder: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M84 128L77 142M116 128L123 142" fill="none" />
      <Ball cx={100} cy={106} r={26} fill={soft} ink={ink} deep={deep} width={4.4} gloss={false} />
      <Circle cx={100} cy={106} r={19} fill={C.white} strokeWidth={2.4} />
      <Path d="M100 94V106L109 114" fill="none" strokeWidth={3.6} />
      <Circle cx={100} cy={106} r={2.6} fill={ink} stroke="none" />
      <Gloss cx={84} cy={91} rx={4.5} ry={2} angle={-45} />
      <Solid
        d="M100 74C90 62 76 64 77 74C78 84 92 82 100 74Z"
        shade="M100 74C93 82 82 84 78 78C86 80 94 78 100 74Z"
        fill={C.berry}
        ink={ink}
        deep={deep}
        width={3.4}
      />
      <Solid
        d="M100 74C110 62 124 64 123 74C122 84 108 82 100 74Z"
        shade="M100 74C107 82 118 84 122 78C114 80 106 78 100 74Z"
        fill={C.berry}
        ink={ink}
        deep={deep}
        width={3.4}
      />
      <Ball cx={100} cy={74} r={5.5} fill={C.lemon} ink={ink} deep={deep} width={2.6} />
      <Sparkle x={140} y={126} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={122} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_mood: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={57} y={80} width={86} height={52} rx={7} fill={soft} stroke="none" />
      <Shade d="M57 116H143V125A7 7 0 0 1 136 132H64A7 7 0 0 1 57 125Z" fill={soft} ink={ink} deep={deep} />
      <Rect x={57} y={80} width={86} height={52} rx={7} fill="none" />
      <Path d="M57 85L100 112L143 85" fill="none" />
      <Path
        d="M100 68C88 54 67 63 75 78C81 88 94 96 100 102C106 96 119 88 125 78C133 63 112 54 100 68Z"
        fill={color}
        stroke="none"
      />
      <Shade
        d="M100 102C106 96 119 88 125 78C127 74.3 127.2 70.9 126.2 68.1C115 76 108 92 100 102Z"
        fill={color}
        ink={ink}
        deep={deep}
      />
      <Path d="M100 68C88 54 67 63 75 78C81 88 94 96 100 102C106 96 119 88 125 78C133 63 112 54 100 68Z" fill="none" />
      <Gloss cx={84} cy={68} rx={5.5} ry={3.2} angle={-40} />
      <Circle cx={77} cy={76} r={1.8} fill={C.white} stroke="none" />
      <Ball cx={124} cy={128} r={6.5} fill={C.berry} ink={ink} deep={deep} width={2.2} />
      <Sparkle x={140} y={62} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={60} y={70} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_photo: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={56} y={68} width={72} height={62} rx={5} fill={C.white} transform="rotate(-6 92 99)" />
      <G transform="rotate(5 107 108)">
        <Rect x={70} y={80} width={74} height={56} rx={5} fill={soft} stroke="none" />
        <Shade d="M70 124H144V131A5 5 0 0 1 139 136H75A5 5 0 0 1 70 131Z" fill={soft} ink={ink} deep={deep} />
        <Rect x={70} y={80} width={74} height={56} rx={5} fill="none" />
        <Rect x={78} y={87} width={58} height={36} rx={3} fill={C.soda} stroke="none" />
        <Shade d="M136 96V120A3 3 0 0 1 133 123H108Z" fill={C.soda} ink={ink} deep={deep} />
        <Ball cx={92} cy={99} r={6} fill={C.lemon} ink={ink} deep={deep} width={2.4} />
        <Solid
          d="M78 123L101 103L113 113L124 106L136 123Z"
          shade="M101 103L113 113L116 123H98ZM124 106L136 123H121Z"
          fill={color}
          ink={ink}
          deep={deep}
          width={3}
        />
        <Rect x={78} y={87} width={58} height={36} rx={3} fill="none" strokeWidth={3} />
        <Gloss cx={127} cy={93} rx={4} ry={1.8} angle={-25} />
      </G>
      <Sparkle x={132} y={66} r={7} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={132} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_backup: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M88 132V150M112 132V150M80 143L88 151L96 143M104 143L112 151L120 143" fill="none" />
      <Rect x={62} y={86} width={76} height={44} rx={5} fill={soft} stroke="none" />
      <Shade d="M62 116H138V125A5 5 0 0 1 133 130H67A5 5 0 0 1 62 125Z" fill={soft} ink={ink} deep={deep} />
      <Rect x={62} y={86} width={76} height={44} rx={5} fill="none" />
      <Rect x={62} y={74} width={76} height={18} rx={4} fill={color} stroke="none" />
      <Shade d="M112 74H134A4 4 0 0 1 138 78V88A4 4 0 0 1 134 92H112Z" fill={color} ink={ink} deep={deep} />
      <Rect x={62} y={74} width={76} height={18} rx={4} fill="none" />
      <Path d="M100 74V86" fill="none" />
      <Path d={heartPath(100, 108, 1.05)} fill={C.berry} strokeWidth={3} />
      <Gloss cx={74} cy={80} rx={6} ry={2.2} angle={0} />
      <Gloss cx={93} cy={102} rx={2.6} ry={1.4} angle={-40} />
      <Sparkle x={140} y={64} r={6.5} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={66} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  first_widget: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={62} y={88} width={76} height={52} rx={4} fill={soft} stroke="none" />
      <Shade d="M62 126H138V136A4 4 0 0 1 134 140H66A4 4 0 0 1 62 136Z" fill={soft} ink={ink} deep={deep} />
      <Rect x={62} y={88} width={76} height={52} rx={4} fill="none" />
      <Rect x={74} y={74} width={52} height={42} rx={3} fill={C.soda} stroke="none" />
      <Shade d="M126 92V113A3 3 0 0 1 123 116H102Z" fill={C.soda} ink={ink} deep={deep} />
      <Rect x={74} y={74} width={52} height={42} rx={3} fill="none" />
      <Solid
        d="M98 116C98 98 106 82 118 74C120 94 114 108 100 116Z"
        shade="M118 74C120 94 114 108 100 116C108 104 112 88 118 74Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Solid
        d="M98 116C96 100 88 90 78 86C80 100 86 110 97 116Z"
        shade="M78 86C80 100 86 110 97 116C92 104 86 94 78 86Z"
        fill={color}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Gloss cx={82} cy={80} rx={4.5} ry={1.8} angle={-20} />
      <Path d="M88 130H112" fill="none" strokeWidth={3.4} opacity={0.5} />
      <Ball cx={100} cy={146} r={5} fill={C.lemon} ink={ink} deep={deep} width={2.4} />
      <Sparkle x={134} y={62} r={6.5} fill={C.lemon} ink={ink} />
      <Sparkle x={60} y={70} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  streak_3: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M58 142C80 132 120 132 142 142" fill="none" />
      {[
        { x: 70, y: 104, fill: color },
        { x: 100, y: 84, fill: C.berry },
        { x: 130, y: 104, fill: C.lemon },
      ].map(({ x, y, fill }) => (
        <G key={x}>
          <Path d={`M${x} ${y + 13}V136`} fill="none" strokeWidth={6} />
          <Path d={`M${x} ${y + 13}V136`} fill="none" stroke={C.mint} strokeWidth={2.4} />
          <Path d={`M${x} 128c-1-7-6-9-12-8 1 6 6 9 12 8z`} fill={C.mint} strokeWidth={2.4} />
          <Ball cx={x} cy={y} r={14} fill={fill} ink={ink} deep={deep} />
          <Circle cx={x} cy={y} r={5} fill={C.white} strokeWidth={2.4} />
        </G>
      ))}
      <Sparkle x={142} y={72} r={6.5} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={84} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  streak_5: ({ deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 140C100 128 100 116 100 108" fill="none" strokeWidth={6.5} />
      <Path d="M100 140C100 128 100 116 100 108" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid
        d="M99 130C88 132 78 126 76 116C86 114 96 120 99 130Z"
        shade="M99 130C88 132 78 126 76 116C84 122 92 125 99 130Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Solid
        d="M101 130C112 132 122 126 124 116C114 114 104 120 101 130Z"
        shade="M101 130C112 132 122 126 124 116C116 122 108 125 101 130Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Blossom cx={100} cy={94} r={16} fill={C.berry} center={C.lemon} ink={ink} deep={deep} centerScale={0.5} />
      <Sparkle x={142} y={70} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={124} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  streak_7: ({ deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 142C100 130 100 120 100 110" fill="none" strokeWidth={6.5} />
      <Path d="M100 142C100 130 100 120 100 110" fill="none" stroke={C.success} strokeWidth={2.4} />
      <Solid
        d="M99 138C88 140 78 134 76 124C86 122 96 128 99 138Z"
        shade="M99 138C88 140 78 134 76 124C84 130 92 133 99 138Z"
        fill={C.success}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Solid
        d="M101 138C112 140 122 134 124 124C114 122 104 128 101 138Z"
        shade="M101 138C112 140 122 134 124 124C116 130 108 133 101 138Z"
        fill={C.success}
        ink={ink}
        deep={deep}
        width={3}
      />
      {Array.from({ length: 7 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 7 - Math.PI / 2;
        return (
          <Ball
            key={i}
            cx={100 + Math.cos(a) * 17}
            cy={94 + Math.sin(a) * 17}
            r={9.5}
            fill={C.soda}
            ink={ink}
            deep={deep}
            width={2.2}
            gloss={i === 6}
          />
        );
      })}
      <Ball cx={100} cy={94} r={10.5} fill={C.berry} ink={ink} deep={deep} width={2.4} />
      <Sparkle x={142} y={70} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={126} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  streak_10: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M76 124C70 106 74 92 84 82C90 76 100 76 106 82C116 92 120 106 114 124Z" fill={C.lemon} />
      <Rect x={76} y={62} width={48} height={16} fill={C.paper} />
      <Rect x={76} y={62} width={48} height={16} fill="none" />
      <Circle cx={86} cy={70} r={3} fill={C.berry} />
      <Rect x={82} y={84} width={7} height={34} rx={3.5} fill={color} />
      <Path d="M104 84H120V90H104Z" fill={color} />
      <Path d="M96 84H120V118H114V90H96Z" fill={color} />
      <Path d="M82 132C88 126 112 126 118 132" fill="none" />
    </G>
  ),
  streak_14: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Circle cx={100} cy={100} r={34} fill="none" strokeWidth={12} />
      <Circle cx={100} cy={100} r={34} fill="none" stroke={C.mint} strokeWidth={6} />
      <Path d="M135.5 100A35.5 35.5 0 0 1 93.8 135" fill="none" stroke={deepen(C.mint)} strokeWidth={3} />
      <Circle cx={100} cy={100} r={25} fill="none" strokeWidth={9} />
      <Circle cx={100} cy={100} r={25} fill="none" stroke={color} strokeWidth={4.5} />
      <Path d="M126.5 100A26.5 26.5 0 0 1 95.4 126.1" fill="none" stroke={deepen(color)} strokeWidth={2.2} />
      <Ball cx={100} cy={100} r={9} fill={C.lemon} ink={ink} deep={deep} width={2.6} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 8;
        return (
          <Blossom
            key={i}
            cx={100 + Math.cos(a) * 43}
            cy={100 + Math.sin(a) * 43}
            r={4.8}
            fill={i % 2 ? C.soda : C.berry}
            center={C.lemon}
            ink={ink}
            deep={deep}
            centerGloss={false}
          />
        );
      })}
    </G>
  ),
  streak_21: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 140C98 124 98 108 100 92" fill="none" strokeWidth={6.5} />
      <Path d="M100 140C98 124 98 108 100 92" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid
        d="M100 104C88 104 76 98 70 88C82 82 94 88 100 98Z"
        shade="M100 104C88 104 76 98 70 88C84 92 94 98 100 104Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Solid
        d="M100 100C112 98 124 90 128 80C116 76 104 82 100 94Z"
        shade="M100 100C112 98 124 90 128 80C118 88 108 94 100 100Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Ball cx={80} cy={76} r={9} fill={C.berry} ink={ink} deep={deep} width={2.6} />
      <Ball cx={120} cy={76} r={9} fill={C.soda} ink={ink} deep={deep} width={2.6} />
      <Ball cx={100} cy={68} r={11} fill={color} ink={ink} deep={deep} width={2.8} />
      <Ball cx={72} cy={110} r={5} fill={C.soda} ink={ink} deep={deep} width={2.2} />
      <Ball cx={128} cy={108} r={5} fill={C.berry} ink={ink} deep={deep} width={2.2} />
      <Sparkle x={142} y={70} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={72} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  streak_30: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      {[9, 4.5].map((w, k) =>
        Array.from({ length: 8 }, (_, i) => {
          const a = (Math.PI * 2 * i) / 8;
          return (
            <Path
              key={`${k}-${i}`}
              d={`M${100 + Math.cos(a) * 32} ${88 + Math.sin(a) * 32}L${100 + Math.cos(a) * 44} ${88 + Math.sin(a) * 44}`}
              fill="none"
              stroke={k === 0 ? ink : color}
              strokeWidth={w}
            />
          );
        }),
      )}
      <Ball cx={100} cy={88} r={25} fill={C.lemon} ink={ink} deep={deep} width={4.4} />
      <Circle cx={91} cy={86} r={2.6} fill={ink} stroke="none" />
      <Circle cx={109} cy={86} r={2.6} fill={ink} stroke="none" />
      <Path d="M92 95Q100 102 108 95" fill="none" strokeWidth={2.6} />
      <Circle cx={84} cy={95} r={3.6} fill={C.berry} stroke="none" opacity={0.5} />
      <Circle cx={116} cy={95} r={3.6} fill={C.berry} stroke="none" opacity={0.5} />
      <Solid
        d="M58 142C66 118 134 118 142 142Z"
        shade="M142 142C138 133 122 123 100 124C120 128 128 134 128 142Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
      />
      <Ball cx={84} cy={133} r={5} fill={C.berry} ink={ink} deep={deep} width={2.4} />
      <Ball cx={116} cy={135} r={5} fill={C.berrySoft} ink={ink} deep={deep} width={2.4} />
    </G>
  ),
  streak_60: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 128L72 96M100 128V80M100 128L128 96" fill="none" strokeWidth={6.5} />
      <Path d="M100 128L72 96M100 128V80M100 128L128 96" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid d="M76 114H124L106 150H94Z" shade="M114 114H124L106 150H100Z" fill={soft} ink={ink} deep={deep} />
      <Gloss cx={83} cy={122} rx={1.8} ry={5} angle={14} />
      <Blossom cx={72} cy={88} r={9.5} fill={color} center={C.berry} ink={ink} deep={deep} />
      <Blossom cx={100} cy={68} r={10.5} fill={C.berry} center={C.lemon} ink={ink} deep={deep} />
      <Blossom cx={128} cy={88} r={9.5} fill={C.soda} center={C.lemon} ink={ink} deep={deep} />
      <Solid d="M100 124L86 116V132Z" shade="M100 124L86 128V132Z" fill={C.berry} ink={ink} deep={deep} width={2.6} />
      <Solid d="M100 124L114 116V132Z" shade="M100 124L114 128V132Z" fill={C.berry} ink={ink} deep={deep} width={2.6} />
      <Ball cx={100} cy={124} r={4} fill={C.lemon} ink={ink} deep={deep} width={2.4} />
      <Sparkle x={138} y={128} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={62} y={130} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  streak_90: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Ball cx={100} cy={100} r={36} fill={soft} ink={ink} deep={deep} gloss={false} />
      <Solid
        d="M100 100C100 74 124 68 134 82C138 98 122 100 100 100Z"
        shade="M134 82C138 98 122 100 100 100C118 94 130 90 134 82Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3.4}
      />
      <Solid
        d="M100 100C100 126 76 132 66 118C62 102 78 100 100 100Z"
        shade="M100 100C100 126 76 132 66 118C80 118 94 110 100 100Z"
        fill={C.lemon}
        ink={ink}
        deep={deep}
        width={3.4}
      />
      <Solid
        d="M100 100C126 100 132 124 118 134C102 138 100 122 100 100Z"
        shade="M100 100C126 100 132 124 118 134C112 118 106 108 100 100Z"
        fill={color}
        ink={ink}
        deep={deep}
        width={3.4}
      />
      <Solid
        d="M100 100C74 100 68 76 82 66C98 62 100 78 100 100Z"
        shade="M100 100C74 100 68 76 82 66C86 82 94 92 100 100Z"
        fill={C.berry}
        ink={ink}
        deep={deep}
        width={3.4}
      />
      <Gloss cx={82} cy={75} rx={5} ry={2.3} angle={-40} />
      <Gloss cx={118} cy={80} rx={5} ry={2.2} angle={-25} />
      <Ball cx={100} cy={100} r={8} fill={C.lemon} ink={ink} deep={deep} width={2.6} />
      <Sparkle x={142} y={70} r={5.5} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={130} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  week_2: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <G transform="rotate(-5 98 98)">
        <Solid
          d="M73 64H123A5 5 0 0 1 128 69V127A5 5 0 0 1 123 132H73A5 5 0 0 1 68 127V69A5 5 0 0 1 73 64Z"
          shade="M68 114H128V127A5 5 0 0 1 123 132H73A5 5 0 0 1 68 127Z"
          fill={soft}
          ink={ink}
          deep={deep}
        />
        <Gloss cx={77} cy={72} rx={4.5} ry={2} angle={-20} />
      </G>
      <G transform="rotate(6 119 92)">
        <Solid
          d="M100 62H138A4 4 0 0 1 142 66V118A4 4 0 0 1 138 122H100A4 4 0 0 1 96 118V66A4 4 0 0 1 100 62Z"
          fill={C.white}
          ink={ink}
          deep={deep}
        />
        <Path d="M104 80H134M104 92H130M104 104H126" fill="none" strokeWidth={2.6} opacity={0.55} />
      </G>
      <Ball cx={82} cy={104} r={8} fill={color} ink={ink} deep={deep} width={3} />
      <Sparkle x={140} y={140} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={62} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  week_4: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M63 65H137A5 5 0 0 1 142 70V130A5 5 0 0 1 137 135H63A5 5 0 0 1 58 130V70A5 5 0 0 1 63 65Z"
        shade="M58 122H142V130A5 5 0 0 1 137 135H63A5 5 0 0 1 58 130Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Path d="M58 83H142M58 104H142M92 65V135M120 65V135" stroke={ink} strokeWidth={2.2} fill="none" opacity={0.65} />
      {[75, 95, 117].map((y) => (
        <G key={y}>
          <Path d={`M72 ${y}L77 ${y + 6}L87 ${y - 5}`} fill="none" strokeWidth={7} />
          <Path d={`M72 ${y}L77 ${y + 6}L87 ${y - 5}`} fill="none" stroke={color} strokeWidth={3} />
        </G>
      ))}
      <Ball cx={106} cy={94} r={4.5} fill={C.berry} ink={ink} deep={deep} width={2.2} />
      <Gloss cx={68} cy={70} rx={4} ry={1.8} angle={-20} />
      <Sparkle x={140} y={58} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={144} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  week_8: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M62 72H138A5 5 0 0 1 143 77V127A5 5 0 0 1 138 132H62A5 5 0 0 1 57 127V77A5 5 0 0 1 62 72Z"
        shade="M57 118H143V127A5 5 0 0 1 138 132H62A5 5 0 0 1 57 127Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Path d="M57 90H143" fill="none" />
      <Path d="M100 130C100 122 100 114 100 106" fill="none" strokeWidth={6.5} />
      <Path d="M100 130C100 122 100 114 100 106" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid
        d="M100 122C92 116 86 118 84 124C92 126 97 126 100 122Z"
        shade="M84 124C92 126 97 126 100 122C94 122 88 122 84 124Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Blossom cx={100} cy={102} r={10} fill={color} center={C.lemon} ink={ink} deep={deep} />
      <Ball cx={74} cy={81} r={3.4} fill={C.lemon} ink={ink} deep={deep} width={2} gloss={false} />
      <Ball cx={86} cy={81} r={3.4} fill={C.berry} ink={ink} deep={deep} width={2} gloss={false} />
      <Sparkle x={134} y={62} r={6.5} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={62} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  week_12: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M62 72H138A5 5 0 0 1 143 77V127A5 5 0 0 1 138 132H62A5 5 0 0 1 57 127V77A5 5 0 0 1 62 72Z"
        shade="M57 118H143V127A5 5 0 0 1 138 132H62A5 5 0 0 1 57 127Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Path d="M57 90H143" fill="none" />
      <Path d="M68 130C78 100 122 100 132 130" fill="none" strokeWidth={12} />
      <Path d="M82 130C88 112 112 112 118 130" fill="none" strokeWidth={12} />
      <Path d="M68 130C78 100 122 100 132 130" fill="none" stroke={C.berry} strokeWidth={6} />
      <Path d="M82 130C88 112 112 112 118 130" fill="none" stroke={C.soda} strokeWidth={6} />
      <Ball cx={70} cy={128} r={6} fill={soft} ink={ink} deep={deep} width={2.6} />
      <Ball cx={130} cy={128} r={6} fill={soft} ink={ink} deep={deep} width={2.6} />
      <Ball cx={100} cy={118} r={5.5} fill={color} ink={ink} deep={deep} width={2.4} />
      <Sparkle x={138} y={62} r={6.5} fill={C.lemon} ink={ink} />
      <Sparkle x={60} y={62} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  month_1: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M69 62H131A5 5 0 0 1 136 67V137A5 5 0 0 1 131 142H69A5 5 0 0 1 64 137V67A5 5 0 0 1 69 62Z"
        fill={C.white}
        ink={ink}
        deep={deep}
      />
      <Solid
        d="M106.8 79.2A20 20 0 1 0 119.7 101.5A16 16 0 0 1 106.8 79.2Z"
        shade="M119.7 101.5A20 20 0 0 1 94 117.5A22 22 0 0 0 119.7 101.5Z"
        fill={C.lemon}
        ink={ink}
        deep={deep}
      />
      <Gloss cx={88} cy={90} rx={2.4} ry={5} angle={30} />
      <Path d="M76 124H124M76 132H116" fill="none" strokeWidth={2.6} opacity={0.55} />
      <Ball cx={126} cy={72} r={5.5} fill={color} ink={ink} deep={deep} width={2.4} />
      <Sparkle x={122} y={92} r={5} fill={C.lemon} ink={ink} />
      <Sparkle x={142} y={148} r={6} fill={C.berry} ink={ink} />
    </G>
  ),
  month_3: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M67 64H133A5 5 0 0 1 138 69V133A5 5 0 0 1 133 138H67A5 5 0 0 1 62 133V69A5 5 0 0 1 67 64Z"
        shade="M62 124H138V133A5 5 0 0 1 133 138H67A5 5 0 0 1 62 133Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Path d="M62 84H138" fill="none" />
      {[80, 100, 120].map((x, i) => (
        <Solid
          key={x}
          d={`M${x} 102L${x + 4} 111L${x + 13} 111L${x + 6} 117L${x + 9} 126L${x} 121L${x - 9} 126L${x - 6} 117L${x - 13} 111L${x - 4} 111Z`}
          shade={`M${x} 102L${x + 4} 111L${x + 13} 111L${x + 6} 117L${x + 9} 126L${x} 121Z`}
          fill={i === 1 ? C.lemon : color}
          ink={ink}
          deep={deep}
          width={3}
        />
      ))}
      <Gloss cx={72} cy={73} rx={4.5} ry={2} angle={-20} />
      <Sparkle x={142} y={58} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={144} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  total_10: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 130L84 106M100 130V100M100 130L116 106" fill="none" strokeWidth={6.5} />
      <Path d="M100 130L84 106M100 130V100M100 130L116 106" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid d="M100 128L88 121V135Z" shade="M100 128L88 132V135Z" fill={C.berry} ink={ink} deep={deep} width={2.8} />
      <Solid d="M100 128L112 121V135Z" shade="M100 128L112 132V135Z" fill={C.berry} ink={ink} deep={deep} width={2.8} />
      <Ball cx={100} cy={128} r={4} fill={C.lemon} ink={ink} deep={deep} width={2.4} />
      {[86, 100, 114].map((x, i) => (
        <G key={x}>
          <Ball cx={x} cy={104 - i * 4} r={10} fill={i === 1 ? C.berry : color} ink={ink} deep={deep} width={2.8} />
          <Circle cx={x} cy={104 - i * 4} r={3.4} fill={C.lemon} strokeWidth={2} />
        </G>
      ))}
    </G>
  ),
  total_30: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 136C98 146 96 152 92 160M100 136C104 146 108 152 112 158" fill="none" />
      <Path d="M92 160L86 152M112 158L118 150" fill="none" />
      <Solid
        d="M74 136C82 108 118 108 126 136Z"
        shade="M126 136C122 120 112 111 104 110C112 118 114 128 114 136Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Ball cx={88} cy={100} r={10} fill={color} ink={ink} deep={deep} width={2.8} />
      <Ball cx={104} cy={94} r={11} fill={C.berry} ink={ink} deep={deep} width={2.8} />
      <Ball cx={118} cy={104} r={9} fill={C.lemon} ink={ink} deep={deep} width={2.8} />
      <Sparkle x={140} y={80} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={62} y={96} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  total_100: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M80 144L74 154M120 144L126 154" fill="none" />
      <Ball cx={82} cy={88} r={10} fill={color} ink={ink} deep={deep} width={2.8} />
      <Ball cx={100} cy={82} r={11} fill={C.berry} ink={ink} deep={deep} width={2.8} />
      <Ball cx={118} cy={88} r={10} fill={C.lemon} ink={ink} deep={deep} width={2.8} />
      <Solid
        d="M62 100H138C138 132 122 144 100 144C78 144 62 132 62 100Z"
        shade="M138 100C138 132 122 144 100 144C118 136 126 120 126 100Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Path d="M92 130H108" fill="none" strokeWidth={3} opacity={0.5} />
      <Gloss cx={74} cy={110} rx={2.4} ry={6} angle={-18} />
      <Sparkle x={142} y={74} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={76} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  total_200: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path
        d="M54 138C66 128 74 130 84 138C94 146 106 146 116 138C126 130 134 128 146 138"
        fill="none"
        strokeWidth={8}
      />
      <Path
        d="M54 138C66 128 74 130 84 138C94 146 106 146 116 138C126 130 134 128 146 138"
        fill="none"
        stroke={C.soda}
        strokeWidth={3.4}
      />
      {[64, 84, 104, 124].map((x, i) => (
        <G key={x}>
          <Path d={`M${x} 134L${x} 118`} fill="none" strokeWidth={6.5} />
          <Path d={`M${x} 134L${x} 118`} fill="none" stroke={C.mint} strokeWidth={2.4} />
          <Ball cx={x} cy={110} r={8} fill={i % 2 ? C.berry : color} ink={ink} deep={deep} width={2.6} />
        </G>
      ))}
      <Ball cx={144} cy={98} r={12} fill={C.lemon} ink={ink} deep={deep} width={3} />
      <Path d="M138 96Q144 102 150 96" fill="none" strokeWidth={2.2} />
      <Sparkle x={138} y={66} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={62} y={80} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  total_300: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path
        d="M100 52V44M72 78H64M136 78H144M80 58L74 52M120 58L126 52M80 98L74 104M120 98L126 104"
        fill="none"
        strokeWidth={8}
      />
      <Path
        d="M100 52V44M72 78H64M136 78H144M80 58L74 52M120 58L126 52M80 98L74 104M120 98L126 104"
        fill="none"
        stroke={C.lemon}
        strokeWidth={3}
      />
      <Ball cx={100} cy={78} r={18} fill={C.lemon} ink={ink} deep={deep} width={3.6} />
      <Solid
        d="M58 148C68 124 84 116 100 116C116 116 132 124 142 148Z"
        shade="M142 148C136 130 124 120 108 117C124 124 128 138 128 148Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
      />
      {[76, 92, 108, 124].map((x, i) => (
        <Ball key={x} cx={x} cy={134} r={5.5} fill={i % 2 ? color : C.berry} ink={ink} deep={deep} width={2.4} />
      ))}
      <Sparkle x={142} y={58} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={62} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  total_520: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M100 142C80 128 58 116 58 96C58 80 76 76 86 88L100 104L114 88C124 76 142 80 142 96C142 116 120 128 100 142Z"
        shade="M142 96C142 116 120 128 100 142C112 126 126 112 128 96C130 90 138 88 142 96Z"
        fill={color}
        ink={ink}
        deep={deep}
      />
      <Path
        d="M100 126C86 118 72 108 72 96C72 86 84 84 90 92L100 104L110 92C116 84 128 86 128 96C128 108 114 118 100 126Z"
        fill={C.berrySoft}
        strokeWidth={3}
      />
      <Gloss cx={72} cy={86} rx={5.5} ry={2.6} angle={-40} />
      <Ball cx={100} cy={112} r={5} fill={C.lemon} ink={ink} deep={deep} width={2.4} />
      <Sparkle x={142} y={64} r={6.5} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={66} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  days_3: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M71 62H129A9 9 0 0 1 138 71V137A9 9 0 0 1 129 146H71A9 9 0 0 1 62 137V71A9 9 0 0 1 71 62Z"
        shade="M62 128H138V137A9 9 0 0 1 129 146H71A9 9 0 0 1 62 137Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      {[84, 104, 124].map((y) => (
        <G key={y}>
          <Ball cx={82} cy={y} r={8.5} fill={color} ink={ink} deep={deep} width={2.8} gloss={false} />
          <Path d={`M78 ${y}L81 ${y + 3}L87 ${y - 4}`} fill="none" stroke={C.white} strokeWidth={2.8} />
          <Path d={`M98 ${y}H124`} fill="none" strokeWidth={3.4} opacity={0.55} />
        </G>
      ))}
      <Gloss cx={72} cy={71} rx={4.5} ry={2} angle={-20} />
      <Sparkle x={142} y={66} r={5.5} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={140} r={4.5} fill={C.berry} ink={ink} />
    </G>
  ),
  days_7: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Ellipse cx={100} cy={138} rx={44} ry={8} fill={C.mint} stroke="none" />
      <Shade d="M56 138A44 8 0 0 0 144 138A44 3.5 0 0 1 56 138Z" fill={C.mint} ink={ink} deep={deep} />
      <Ellipse cx={100} cy={138} rx={44} ry={8} fill="none" />
      <Path d="M100 132C100 122 100 112 100 106" fill="none" strokeWidth={6.5} />
      <Path d="M100 132C100 122 100 112 100 106" fill="none" stroke={C.mint} strokeWidth={2.4} />
      {[color, C.berry, C.lemon, C.mint, C.soda, C.grape, C.milktea].map((fill, i) => {
        const a = Math.PI + (Math.PI * (i + 0.5)) / 7;
        return (
          <Ball
            key={i}
            cx={100 + Math.cos(a) * 42}
            cy={130 + Math.sin(a) * 42}
            r={9.5}
            fill={fill}
            ink={ink}
            deep={deep}
            width={2.8}
          />
        );
      })}
      <Ball cx={100} cy={100} r={7.5} fill={C.lemon} ink={ink} deep={deep} width={2.6} />
      <Sparkle x={142} y={74} r={5.5} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={76} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  days_15: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 64A39 39 0 0 0 100 142" fill="none" strokeWidth={3} strokeDasharray="5 5" opacity={0.4} />
      <Solid
        d="M100 64A39 39 0 0 1 100 142Z"
        shade="M100 64A39 39 0 0 1 100 142A30 39 0 0 0 100 64Z"
        fill={C.lemon}
        ink={ink}
        deep={deep}
      />
      <Ball cx={113} cy={89} r={4.6} fill={C.lemon} ink={ink} deep={deep} width={2.2} gloss={false} />
      <Ball cx={118} cy={113} r={3.6} fill={C.lemon} ink={ink} deep={deep} width={2} gloss={false} />
      <Gloss cx={112} cy={77} rx={2.6} ry={6} angle={28} />
      <Sparkle x={142} y={74} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={70} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  days_30: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <G transform="rotate(-4 93 103)">
        <Solid
          d="M67 64H119A5 5 0 0 1 124 69V137A5 5 0 0 1 119 142H67A5 5 0 0 1 62 137V69A5 5 0 0 1 67 64Z"
          shade="M62 126H124V137A5 5 0 0 1 119 142H67A5 5 0 0 1 62 137Z"
          fill={soft}
          ink={ink}
          deep={deep}
        />
        <Gloss cx={71} cy={72} rx={4.5} ry={2} angle={-20} />
      </G>
      <G transform="rotate(4 105 111)">
        <Solid
          d="M79 72H131A5 5 0 0 1 136 77V145A5 5 0 0 1 131 150H79A5 5 0 0 1 74 145V77A5 5 0 0 1 79 72Z"
          fill={C.white}
          ink={ink}
          deep={deep}
        />
        <Path d="M86 90H124M86 102H120M86 114H126M86 126H112" fill="none" strokeWidth={2.8} opacity={0.55} />
      </G>
      <Ball cx={128} cy={136} r={9.5} fill={color} ink={ink} deep={deep} width={3} />
      <Sparkle x={140} y={62} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={150} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  days_50: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M78 64H122V140L100 127L78 140Z"
        shade="M108 64H122V140L100 127L108 122Z"
        fill={C.lemon}
        ink={ink}
        deep={deep}
      />
      <Solid d="M78 64H122V80H78Z" shade="M108 64H122V80H108Z" fill={C.berry} ink={ink} deep={deep} />
      <Circle cx={100} cy={98} r={10} fill={C.white} strokeWidth={3.2} />
      <Path d="M100 90V106M92 98H108" fill="none" stroke={color} strokeWidth={3.4} />
      <Path d="M76 64L100 84L124 64" fill="none" />
      <Gloss cx={86} cy={114} rx={2.2} ry={6} angle={0} />
      <Sparkle x={140} y={78} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={60} y={116} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  days_100: ({ color, deep, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M76 64H124V140L100 126L76 140Z"
        shade="M110 64H124V140L100 126L110 123Z"
        fill={soft}
        ink={ink}
        deep={deep}
      />
      <Path d="M100 124C100 112 100 102 100 92" fill="none" strokeWidth={6.5} />
      <Path d="M100 124C100 112 100 102 100 92" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Solid
        d="M100 122C112 124 120 118 122 110C112 108 103 112 100 122Z"
        shade="M122 110C120 118 112 124 100 122C110 120 118 116 122 110Z"
        fill={C.mint}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Ball cx={91} cy={98} r={7.5} fill={color} ink={ink} deep={deep} width={2.6} />
      <Ball cx={109} cy={98} r={7.5} fill={C.lemon} ink={ink} deep={deep} width={2.6} />
      <Ball cx={100} cy={88} r={9.5} fill={C.berry} ink={ink} deep={deep} width={2.8} />
      <Ball cx={100} cy={86} r={3.2} fill={C.lemon} ink={ink} deep={deep} width={2} gloss={false} />
      <Gloss cx={84} cy={72} rx={4} ry={1.8} angle={-20} />
      <Sparkle x={138} y={104} r={5.5} fill={C.lemon} ink={ink} />
      <Sparkle x={62} y={92} r={4.5} fill={C.berry} ink={ink} />
    </G>
  ),
  perfect_1: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      {Array.from({ length: 5 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
        return (
          <Ball
            key={i}
            cx={100 + Math.cos(a) * 26}
            cy={98 + Math.sin(a) * 26}
            r={17}
            fill={color}
            ink={ink}
            deep={deep}
            width={3.2}
            gloss={i === 4}
          />
        );
      })}
      <Ball cx={100} cy={98} r={19} fill={C.lemon} ink={ink} deep={deep} width={3.4} gloss={false} />
      <Gloss cx={91} cy={86} rx={5} ry={2.4} angle={-35} />
      <Circle cx={93} cy={96} r={2.6} fill={ink} stroke="none" />
      <Circle cx={107} cy={96} r={2.6} fill={ink} stroke="none" />
      <Path d="M93 104Q100 110 107 104" fill="none" strokeWidth={2.6} />
      <Circle cx={86} cy={104} r={3.4} fill={C.berry} stroke="none" opacity={0.5} />
      <Circle cx={114} cy={104} r={3.4} fill={C.berry} stroke="none" opacity={0.5} />
      <Sparkle x={144} y={64} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={140} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  perfect_7: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      {[
        [64, 86],
        [88, 86],
        [112, 86],
        [136, 86],
        [76, 118],
        [100, 118],
        [124, 118],
      ].map(([x, y], i) => (
        <Heart
          key={`${x}-${y}`}
          cx={x}
          cy={y}
          s={1.15}
          fill={[color, C.berry, C.lemon, C.mint, C.soda, C.grape, color][i]}
          ink={ink}
          deep={deep}
        />
      ))}
      <Sparkle x={144} y={130} r={5.5} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={60} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  perfect_30: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M82 108L74 142L88 136L96 124Z"
        shade="M96 124L88 136L80 139L88 118Z"
        fill={C.berry}
        ink={ink}
        deep={deep}
      />
      <Solid
        d="M118 108L126 142L112 136L104 124Z"
        shade="M104 124L112 136L120 139L112 118Z"
        fill={color}
        ink={ink}
        deep={deep}
      />
      <Ball cx={100} cy={92} r={30} fill={C.lemon} ink={ink} deep={deep} width={4.4} />
      <Solid
        d={
          Array.from({ length: 10 }, (_, i) => {
            const a = (Math.PI * i) / 5 - Math.PI / 2;
            const r = i % 2 ? 9 : 20;
            return `${i ? 'L' : 'M'}${(100 + Math.cos(a) * r).toFixed(1)} ${(92 + Math.sin(a) * r).toFixed(1)}`;
          }).join('') + 'Z'
        }
        fill={color}
        ink={ink}
        deep={deep}
        width={3}
      />
      <Sparkle x={142} y={62} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={58} y={70} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  perfect_streak_3: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Heart cx={76} cy={120} s={1.6} fill={C.berry} ink={ink} deep={deep} width={3.6} />
      <Heart cx={124} cy={120} s={1.6} fill={C.lemon} ink={ink} deep={deep} width={3.6} />
      <Heart cx={100} cy={84} s={1.9} fill={color} ink={ink} deep={deep} width={3.8} />
      <Sparkle x={144} y={70} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={76} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  perfect_streak_7: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      {(
        [
          ['M62 126C76 98 90 88 100 88C110 88 124 98 138 126', C.berry],
          ['M66 136C80 108 94 98 100 98C106 98 120 108 134 136', C.soda],
          ['M70 146C84 118 96 108 100 108C104 108 116 118 130 146', color],
        ] as const
      ).map(([d, stroke]) => (
        <G key={d}>
          <Path d={d} fill="none" strokeWidth={11} />
          <Path d={d} fill="none" stroke={stroke} strokeWidth={6} />
        </G>
      ))}
      <Ball cx={100} cy={76} r={7.5} fill={C.lemon} ink={ink} deep={deep} width={2.8} />
      <Sparkle x={144} y={86} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={92} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  perfect_month: ({ color, deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Solid
        d="M74 66H126A8 8 0 0 1 134 74V132A8 8 0 0 1 126 140H74A8 8 0 0 1 66 132V74A8 8 0 0 1 74 66Z"
        fill={C.white}
        ink={ink}
        deep={deep}
      />
      <Solid
        d="M74 66H126A8 8 0 0 1 134 74V84H66V74A8 8 0 0 1 74 66Z"
        shade="M110 66H126A8 8 0 0 1 134 74V84H110Z"
        fill={C.berry}
        ink={ink}
        deep={deep}
      />
      <Path d="M84 60V72M116 60V72" fill="none" strokeWidth={5.5} />
      {[100, 116, 132].map((y) =>
        [82, 100, 118].map((x, i) => (
          <Heart
            key={`${x}-${y}`}
            cx={x}
            cy={y}
            s={0.5}
            fill={i === 1 ? color : C.berry}
            ink={ink}
            deep={deep}
            width={2}
            gloss={false}
          />
        )),
      )}
      <Gloss cx={76} cy={74} rx={4} ry={1.8} angle={-15} />
      <Sparkle x={144} y={62} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={144} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  early_1: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      {Array.from({ length: 5 }, (_, i) => {
        const a = Math.PI + 0.35 + (i * (Math.PI - 0.7)) / 4;
        return (
          <Path
            key={i}
            d={`M${100 + Math.cos(a) * 42} ${120 + Math.sin(a) * 42}L${100 + Math.cos(a) * 54} ${120 + Math.sin(a) * 54}`}
            fill="none"
            stroke={color}
            strokeWidth={6}
          />
        );
      })}
      <Path d="M64 120A36 36 0 0 1 136 120Z" fill={C.lemon} />
      <Path d="M50 120H150" fill="none" />
      <Path d="M70 134H130M84 146H116" fill="none" stroke={color} strokeWidth={5} />
    </G>
  ),
  early_20: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M54 134A46 46 0 0 1 146 134Z" fill={color} />
      <Path d="M50 134H150" fill="none" />
      <Circle cx={100} cy={104} r={22} fill={C.lemon} />
      <Path d="M94 82C92 74 96 72 98 78M102 80C102 72 108 72 107 79" fill="none" strokeWidth={3} />
      <Circle cx={92} cy={100} r={2.6} fill={ink} stroke="none" />
      <Circle cx={108} cy={100} r={2.6} fill={ink} stroke="none" />
      <Path d="M96 106L104 106L100 113Z" fill={C.berry} strokeWidth={2.4} />
      <Circle cx={86} cy={108} r={3.4} fill={C.berrySoft} stroke="none" />
      <Circle cx={114} cy={108} r={3.4} fill={C.berrySoft} stroke="none" />
      <Path d="M94 126V134M106 126V134" fill="none" strokeWidth={3} />
    </G>
  ),
  night_1: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M112 62A38 38 0 1 0 128 126A30 30 0 1 1 112 62Z" fill={C.lemon} />
      <Path d="M74 96Q78 101 82 96" fill="none" strokeWidth={2.6} />
      <Path d="M74 110Q78 114 82 110" fill="none" strokeWidth={2.4} />
      <Circle cx={70} cy={104} r={3.4} fill={C.berrySoft} stroke="none" />
      <Circle cx={124} cy={78} r={5} fill={color} strokeWidth={2.4} />
      <Circle cx={136} cy={102} r={3.5} fill={C.berry} strokeWidth={2.4} />
      <Circle cx={120} cy={126} r={3.5} fill={C.white} strokeWidth={2.4} />
    </G>
  ),
  ontime_10: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Circle cx={100} cy={96} r={26} fill={soft} />
      <Circle cx={100} cy={96} r={21} fill={C.white} />
      <Path d="M100 82V96L110 104" fill="none" />
      <Path d="M82 70L74 62M118 70L126 62M82 124L76 132M118 124L124 132" fill="none" />
      <Path
        d="M100 124C92 118 84 116 84 108C84 100 94 98 100 106C106 98 116 100 116 108C116 116 108 118 100 124Z"
        fill={color}
      />
    </G>
  ),
  monday_4: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      {[
        { x: 56, h: 20, fill: color },
        { x: 78, h: 34, fill: C.lemon },
        { x: 100, h: 48, fill: C.mint },
        { x: 122, h: 62, fill: C.berry },
      ].map(({ x, h, fill }) => (
        <G key={x}>
          <Rect x={x} y={142 - h} width={22} height={h} rx={4} fill={fill} />
          <Circle cx={x + 11} cy={142 - h + 10} r={3.4} fill={C.white} strokeWidth={2.2} />
        </G>
      ))}
      <Path d="M133 80V56" fill="none" />
      <Path d="M133 56L148 63L133 70Z" fill={C.lemon} />
    </G>
  ),
  weekend_4: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M70 98H126V122C126 136 116 144 98 144C80 144 70 136 70 122Z" fill={soft} />
      <Path d="M126 106H134C144 106 144 126 130 128" fill="none" />
      <Path d="M62 150H134" fill="none" />
      <Path
        d="M84 88C80 80 88 76 84 66M100 88C96 80 104 76 100 66M116 88C112 80 120 76 116 66"
        fill="none"
        stroke={color}
        strokeWidth={4}
      />
      <Path d={heartPath(98, 120, 1.1)} fill={C.berry} strokeWidth={2.6} />
    </G>
  ),
  projects_3: ({ color, ink }) => (
    <G>
      <Stem ink={ink} color={C.mint} d="M100 140C100 126 100 116 100 102" />
      <Circle cx={84} cy={104} r={11} fill={color} stroke={ink} strokeWidth={2} />
      <Circle cx={100} cy={94} r={12} fill={C.berry} stroke={ink} strokeWidth={2} />
      <Circle cx={116} cy={104} r={11} fill={C.lemon} stroke={ink} strokeWidth={2} />
      <Circle cx={100} cy={104} r={6} fill={C.white} stroke={ink} strokeWidth={2} />
    </G>
  ),
  day_3: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M72 138C78 116 90 106 100 106C110 106 122 116 128 138Z" fill={color} />
      <Path d="M82 138C86 122 94 114 100 114C106 114 114 122 118 138Z" fill={C.berrySoft} />
      <Circle cx={100} cy={96} r={10} fill={C.lemon} />
      <Path d="M92 138H108" fill="none" />
      <Path d="M72 138L64 146M128 138L136 146" fill="none" />
    </G>
  ),
  day_5: ({ color, ink }) => (
    <G>
      {[
        [-72, C.berry],
        [-36, C.lemon],
        [0, C.mint],
        [36, C.soda],
        [72, color],
      ].map(([deg, fill]) => {
        const a = ((deg as number) * Math.PI) / 180;
        return (
          <Circle
            key={deg as number}
            cx={100 + Math.cos(a) * 22}
            cy={98 + Math.sin(a) * 22}
            r={12}
            fill={fill as string}
            stroke={ink}
            strokeWidth={2}
          />
        );
      })}
      <Circle cx={100} cy={98} r={10} fill={C.lemon} stroke={ink} strokeWidth={2} />
    </G>
  ),
  categories_3: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path
        d="M100 78C86 62 64 70 68 90C72 110 88 122 100 132C112 122 128 110 132 90C136 70 114 62 100 78Z"
        fill={soft}
      />
      <Circle cx={84} cy={90} r={8} fill={color} />
      <Circle cx={102} cy={84} r={8} fill={C.lemon} />
      <Circle cx={118} cy={96} r={8} fill={C.soda} />
      <Path d="M74 118C92 110 108 110 126 118" fill="none" />
    </G>
  ),
  multi_full_7: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M78 92C78 74 122 74 122 92C122 108 108 118 100 130C92 118 78 108 78 92Z" fill={C.lemon} />
      <Path d="M80 96H120M82 108H118M88 120H112" fill="none" stroke={ink} strokeWidth={1.5} />
      <Ellipse cx={80} cy={90} rx={12} ry={7} fill={C.soda} transform="rotate(-25 80 90)" />
      <Ellipse cx={120} cy={90} rx={12} ry={7} fill={C.soda} transform="rotate(25 120 90)" />
      <Path d="M86 84C84 80 84 76 86 72M96 80C94 76 94 72 96 68" fill="none" stroke={color} strokeWidth={3} />
    </G>
  ),
  grad_1: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={60} y={78} width={80} height={44} rx={8} fill={soft} />
      <Circle cx={60} cy={100} r={12} fill={C.white} />
      <Circle cx={140} cy={100} r={12} fill={C.white} />
      <Path d="M72 94H86M72 106H84" fill="none" strokeWidth={2.4} />
      <Rect x={94} y={76} width={12} height={48} fill={C.berry} />
      <Path d="M100 112L90 140L100 132L110 140Z" fill={C.berry} />
      <Circle cx={100} cy={100} r={7} fill={C.lemon} />
      <Circle cx={124} cy={92} r={4} fill={color} strokeWidth={2.4} />
    </G>
  ),
  grad_30_80: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M80 94V110C90 118 110 118 120 110V94L100 102Z" fill={soft} />
      <Path d="M100 70L138 86L100 102L62 86Z" fill={color} />
      <Path d="M138 86V108" fill="none" />
      <Circle cx={138} cy={112} r={4} fill={C.berry} strokeWidth={2.4} />
      <Rect x={62} y={124} width={76} height={12} rx={6} fill={C.white} />
      <Rect x={62} y={124} width={58} height={12} rx={6} fill={C.mint} />
    </G>
  ),
  grad_perfect: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 70L126 80L100 90L74 80Z" fill={color} />
      <Path d="M82 86V104C82 111 91 116 100 116C109 116 118 111 118 104V86" fill={C.lemon} />
      <Path d="M126 80V104M126 104L120 114M126 104L132 114" fill="none" stroke={C.berry} strokeWidth={2.5} />
      <Circle cx={100} cy={88} r={4} fill={C.lemon} />
      <Path d="M76 126C84 134 116 134 124 126" fill="none" stroke={C.success} strokeWidth={3} />
    </G>
  ),
  grad_90: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 62L126 72L100 82L74 72Z" fill={color} />
      <Path d="M82 78V96C82 103 90 108 100 108C110 108 118 103 118 96V78" fill={soft} />
      <Path d="M126 72V96" fill="none" stroke={C.berry} strokeWidth={2.5} />
      <Path d="M120 98C126 114 138 120 146 118" fill="none" stroke={C.berry} strokeWidth={4} />
      <Path d="M119 102C124 116 134 124 144 124" fill="none" stroke={C.lemon} strokeWidth={4} />
      <Path d="M118 106C122 120 130 128 140 130" fill="none" stroke={C.soda} strokeWidth={4} />
      <Path d="M86 128C92 136 108 136 114 128" fill="none" />
    </G>
  ),
  grad_again: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M132 100A32 32 0 1 1 112 70" fill="none" stroke={color} strokeWidth={8} />
      <Path d="M124 75L116 62L108 78Z" fill={color} />
      <Path d="M100 128V106" fill="none" />
      <Path d="M100 110C88 108 86 96 92 90C100 92 102 102 100 110Z" fill={C.mint} />
      <Path d="M100 110C112 108 114 96 108 90C100 92 98 102 100 110Z" fill={C.berry} />
      <Circle cx={100} cy={100} r={5} fill={C.lemon} strokeWidth={2.4} />
    </G>
  ),
  mood_7: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      {[C.berry, C.lemon, C.mint, C.soda, C.grape, color, C.milktea].map((fill, i) => (
        <Rect
          key={i}
          x={68 + (i % 4) * 18}
          y={80 + Math.floor(i / 4) * 18}
          width={14}
          height={14}
          rx={3}
          fill={fill}
          transform={`rotate(${(i % 3) - 1} ${75 + (i % 4) * 18} ${87 + Math.floor(i / 4) * 18})`}
        />
      ))}
      <Path d="M88 120C92 114 108 114 112 120" fill="none" />
    </G>
  ),
  mood_30: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={64} y={82} width={72} height={54} rx={4} fill={soft} transform="rotate(-4 100 109)" />
      <Rect x={70} y={74} width={72} height={54} rx={4} fill={C.white} transform="rotate(3 106 101)" />
      <Path d="M82 90H126M82 102H120M82 114H124" stroke={ink} strokeWidth={1.5} />
      <Path d="M126 74L138 82L126 90" fill={color} />
    </G>
  ),
  mood_streak_7: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      {[68, 84, 100, 116, 132].map((x, i) => (
        <Path
          key={x}
          d={`M${x} ${86 + (i % 2) * 10}H${x + 10}C${x + 14} ${86 + (i % 2) * 10} ${x + 14} ${102 + (i % 2) * 10} ${x + 10} ${102 + (i % 2) * 10}H${x + 4}L${x} ${108 + (i % 2) * 10}Z`}
          fill={i % 2 ? C.soda : color}
        />
      ))}
      <Circle cx={102} cy={118} r={4} fill={C.berry} />
    </G>
  ),
  mood_long: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={64} y={74} width={72} height={76} rx={3} fill={soft} />
      <Path d="M64 74L100 92L136 74" fill="none" />
      <Path d="M78 104H122M78 114H118M78 124H112" stroke={ink} strokeWidth={1.6} />
      <Path d="M136 74L148 86L136 98" fill={color} />
    </G>
  ),
  mood_photos_20: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={62} y={66} width={76} height={64} rx={4} fill={soft} />
      <Rect x={72} y={74} width={25} height={20} rx={2} fill={C.soda} />
      <Rect x={102} y={74} width={25} height={20} rx={2} fill={C.lemon} />
      <Rect x={72} y={100} width={25} height={20} rx={2} fill={C.mint} />
      <Path d="M102 100H127V120H102Z" fill={color} />
      <Path d="M100 132V144M100 132L94 138M100 132L106 138" fill="none" />
    </G>
  ),
  mood_palette: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path
        d="M100 66C76 66 60 84 60 104C60 124 78 138 98 136C108 135 108 126 102 120C96 114 102 106 110 108C122 111 132 102 128 88C124 74 112 66 100 66Z"
        fill={soft}
      />
      <Circle cx={80} cy={90} r={7} fill={C.berry} />
      <Circle cx={96} cy={80} r={7} fill={C.lemon} />
      <Circle cx={114} cy={86} r={7} fill={C.mint} />
      <Circle cx={122} cy={104} r={7} fill={C.soda} />
      <Circle cx={86} cy={116} r={7} fill={color} />
    </G>
  ),
  comeback: ({ deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Ellipse cx={100} cy={143} rx={30} ry={7} fill={C.milktea} stroke="none" />
      <Shade d="M70 143A30 7 0 0 0 130 143A30 3.5 0 0 1 70 143Z" fill={C.milktea} ink={ink} deep={deep} />
      <Ellipse cx={100} cy={143} rx={30} ry={7} fill="none" />
      <Path d="M86 104C88 120 94 132 100 143" fill="none" strokeWidth={6.5} />
      <Path d="M114 108C112 122 106 132 100 143" fill="none" strokeWidth={6.5} />
      <Path d="M86 104C88 120 94 132 100 143" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Path d="M114 108C112 122 106 132 100 143" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Path d="M91 130C80 130 72 124 70 116C80 115 89 120 91 130Z" fill={C.mint} stroke="none" />
      <Shade d="M91 130C80 130 72 124 70 116C78 119 86 123 91 130Z" fill={C.mint} ink={ink} deep={deep} />
      <Path d="M91 130C80 130 72 124 70 116C80 115 89 120 91 130Z" fill="none" strokeWidth={3} />
      <Path d="M109 130C120 130 128 124 130 116C120 115 111 120 109 130Z" fill={C.mint} stroke="none" />
      <Shade d="M109 130C120 130 128 124 130 116C122 119 114 123 109 130Z" fill={C.mint} ink={ink} deep={deep} />
      <Path d="M109 130C120 130 128 124 130 116C120 115 111 120 109 130Z" fill="none" strokeWidth={3} />
      <Blossom cx={81} cy={88} r={13} fill={C.berry} center={C.lemon} ink={ink} deep={deep} />
      <Blossom cx={119} cy={92} r={13} fill={C.soda} center={C.lemon} ink={ink} deep={deep} />
      <Path d={heartPath(100, 66, 0.55)} fill={C.berry} strokeWidth={2.4} />
      <Gloss cx={96} cy={62} rx={2.2} ry={1.3} />
      <Sparkle x={142} y={64} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={112} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  any_30: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <G transform="translate(0 -8)">
        <Path d="M124 150V128" fill="none" stroke={C.mint} strokeWidth={3} />
        <Circle cx={124} cy={113} r={5} fill={C.berry} strokeWidth={2.4} />
        <Circle cx={118} cy={119} r={5} fill={color} strokeWidth={2.4} />
        <Circle cx={130} cy={119} r={5} fill={color} strokeWidth={2.4} />
        <Circle cx={124} cy={125} r={5} fill={C.berry} strokeWidth={2.4} />
        <Circle cx={124} cy={119} r={4} fill={C.lemon} strokeWidth={2.4} />
        <Path d="M100 98V142C100 150 90 150 90 142" fill="none" />
        <Path
          d="M58 98C58 78 78 64 100 64C122 64 142 78 142 98C135 90 126 90 121 98C116 90 108 90 100 98C92 90 84 90 79 98C74 90 65 90 58 98Z"
          fill={C.soda}
        />
        <Path d="M100 64V98M100 64C90 72 84 82 79 98M100 64C110 72 116 82 121 98" fill="none" strokeWidth={2.4} />
        <Path d="M100 64V58" fill="none" />
        <Path d="M50 110L47 120M150 110L147 120M62 124L60 132" fill="none" strokeWidth={2.4} opacity={0.5} />
      </G>
    </G>
  ),
  pause_resume: ({ deep, ink }) => (
    <G {...inkStroke(ink)}>
      <Ellipse cx={100} cy={144} rx={28} ry={7} fill={C.milktea} stroke="none" />
      <Shade d="M72 144A28 7 0 0 0 128 144A28 3.5 0 0 1 72 144Z" fill={C.milktea} ink={ink} deep={deep} />
      <Ellipse cx={100} cy={144} rx={28} ry={7} fill="none" />
      <Path d="M100 143C97 128 103 116 100 98" fill="none" strokeWidth={6.5} />
      <Path d="M100 143C97 128 103 116 100 98" fill="none" stroke={C.mint} strokeWidth={2.4} />
      <Path d="M99 130C84 134 66 124 62 104C80 102 97 112 99 130Z" fill={C.mint} stroke="none" />
      <Shade d="M99 130C84 134 66 124 62 104C76 112 90 120 99 130Z" fill={C.mint} ink={ink} deep={deep} />
      <Path d="M99 130C84 134 66 124 62 104C80 102 97 112 99 130Z" fill="none" />
      <Path d="M101 130C116 134 134 124 138 104C120 102 103 112 101 130Z" fill={C.mint} stroke="none" />
      <Shade d="M101 130C116 134 134 124 138 104C124 112 110 120 101 130Z" fill={C.mint} ink={ink} deep={deep} />
      <Path d="M101 130C116 134 134 124 138 104C120 102 103 112 101 130Z" fill="none" />
      <Blossom
        cx={100}
        cy={80}
        r={14}
        fill={C.berry}
        center={C.lemon}
        ink={ink}
        deep={deep}
        centerScale={0.62}
        centerGloss={false}
      />
      <Path
        d="M94.5 79Q96.7 82.2 98.9 79M101.1 79Q103.3 82.2 105.5 79M97.5 84.5Q100 87 102.5 84.5"
        fill="none"
        strokeWidth={1.8}
      />
      <Circle cx={92.5} cy={84} r={2} fill={C.berry} stroke="none" opacity={0.6} />
      <Circle cx={107.5} cy={84} r={2} fill={C.berry} stroke="none" opacity={0.6} />
      <Path d="M66 72L73 77M134 72L127 77M100 48V53" fill="none" strokeWidth={2.6} opacity={0.6} />
      <Sparkle x={144} y={68} r={6} fill={C.lemon} ink={ink} />
      <Sparkle x={56} y={128} r={5} fill={C.berry} ink={ink} />
    </G>
  ),
  makeup: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d={heartPath(100, 100, 3.6)} fill={color} />
      <Rect x={87} y={92} width={32} height={28} rx={4} fill={C.lemon} transform="rotate(-10 103 106)" />
      <Path d="M92 102H114M91 111H113" fill="none" strokeWidth={2} strokeDasharray="3 4" />
      <Path d="M70 76C76 68 86 66 92 70" fill="none" stroke={C.white} strokeWidth={3.4} opacity={0.85} />
    </G>
  ),
  new_year: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Circle cx={100} cy={102} r={14} fill={color} />
      <Path
        d="M100 102L82 74M100 102L118 74M100 102L70 92M100 102L130 92"
        fill="none"
        stroke={C.lemon}
        strokeWidth={3}
      />
      <Circle cx={82} cy={74} r={4} fill={C.berry} />
      <Circle cx={118} cy={74} r={4} fill={C.soda} />
      <Circle cx={70} cy={92} r={4} fill={C.mint} />
      <Circle cx={130} cy={92} r={4} fill={C.berry} />
      <Stem ink={ink} color={C.mint} d="M100 116C100 126 100 134 100 142" />
      <Circle cx={92} cy={124} r={5} fill={C.lemon} />
      <Circle cx={108} cy={128} r={5} fill={color} />
    </G>
  ),
  date_520: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path
        d="M76 142C64 132 56 120 56 108C56 96 70 92 78 102L86 112L94 102C102 92 116 96 116 108C116 120 108 132 96 142Z"
        fill={color}
      />
      <Path
        d="M120 102C120 94 128 90 134 96C140 102 138 114 130 124"
        fill="none"
        stroke={C.berrySoft}
        strokeWidth={6}
      />
      <Circle cx={128} cy={130} r={8} fill={C.lemon} />
      <Path d="M124 130L128 134L134 124" fill="none" stroke={ink} strokeWidth={2} />
    </G>
  ),
  undo_5: ({ color, ink }) => (
    <G {...inkStroke(ink)}>
      <Path d="M100 138C100 124 100 116 100 106" fill="none" />
      <Path d="M100 106C86 102 78 92 80 82C92 80 100 88 100 102Z" fill={C.mint} />
      <Path d="M100 106C114 104 122 94 120 84C108 82 100 90 100 102Z" fill={color} />
      <Circle cx={100} cy={96} r={7} fill={C.lemon} />
      <Path d="M100 88C98 82 104 78 108 82" fill="none" />
      <Path d="M80 136C88 130 112 130 120 136" fill="none" />
    </G>
  ),
  tap_10: ({ color, ink }) => (
    <G>
      {[70, 88, 106, 124].map((x, i) => (
        <G key={x}>
          <Circle cx={x} cy={110 - i * 4} r={9} fill={i % 2 ? C.berry : color} stroke={ink} strokeWidth={2} />
          <Circle cx={x} cy={110 - i * 4} r={3} fill={C.lemon} stroke={ink} strokeWidth={1.5} />
        </G>
      ))}
      <Path d="M62 128C84 138 116 138 138 128" fill="none" stroke={ink} strokeWidth={2} />
    </G>
  ),
  triple_unlock: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Path d="M68 88H132V136C132 142 127 146 121 146H79C73 146 68 142 68 136Z" fill={soft} />
      <Path d="M68 88C68 78 84 74 100 74C116 74 132 78 132 88" fill={color} />
      <Path d="M68 108H132M86 88V146M114 88V146" fill="none" />
      <Circle cx={100} cy={64} r={5} fill={C.lemon} />
      <Path d="M76 68L72 60M124 68L128 60" fill="none" stroke={C.berry} strokeWidth={3} />
    </G>
  ),
  mystery_gift: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={62} y={96} width={76} height={48} rx={5} fill={soft} />
      <Rect x={58} y={82} width={84} height={20} rx={4} fill={color} />
      <Path d="M100 82V144M86 144V82M114 144V82" fill="none" />
      <Path
        d="M100 82C82 82 70 72 74 62C80 54 96 62 100 82ZM100 82C118 82 130 72 126 62C120 54 104 62 100 82Z"
        fill={color}
      />
      <Circle cx={100} cy={118} r={11} fill={C.lemon} />
      <Path d="M96 114C98 109 104 111 103 116C102 119 100 119 100 123" fill="none" />
      <Circle cx={100} cy={127} r={1.6} fill={ink} />
    </G>
  ),
};

/** 礼盒正面的问号：以 (cx, cy) 为中心 */
function giftMark(cx: number, cy: number, ink: string) {
  return (
    <G transform={`translate(${cx - 100} ${cy - 118})`}>
      <Circle cx={100} cy={118} r={11} fill={C.lemon} />
      <Path d="M96 114C98 109 104 111 103 116C102 119 100 119 100 123" fill="none" />
      <Circle cx={100} cy={127} r={1.6} fill={ink} />
    </G>
  );
}

/** 未获得的隐藏徽章：外形各不相同，但都只暗示“礼盒”，不泄露真实图案 */
const MYSTERY_VARIANTS: Record<string, (props: BadgeMotifProps) => ReactElement> = {
  // A68 新年第一朵花：上方有放射的小火花
  new_year: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <G transform="translate(0 6)">
        <Rect x={62} y={96} width={76} height={48} rx={5} fill={soft} />
        <Rect x={58} y={82} width={84} height={20} rx={4} fill={color} />
        <Path d="M100 82V144M86 144V82M114 144V82" fill="none" />
        <Path
          d="M100 82C82 82 70 72 74 62C80 54 96 62 100 82ZM100 82C118 82 130 72 126 62C120 54 104 62 100 82Z"
          fill={color}
        />
        {giftMark(100, 118, ink)}
      </G>
    </G>
  ),
  // A69 520：盒盖上是一颗心
  date_520: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={62} y={96} width={76} height={48} rx={5} fill={soft} />
      <Rect x={58} y={82} width={84} height={20} rx={4} fill={color} />
      <Path d="M100 82V144M86 144V82M114 144V82" fill="none" />
      <Path
        d="M100 83C88 76 82 70 82 62C82 54 88 50 93 50C97 50 100 53 100 57C100 53 103 50 107 50C112 50 118 54 118 62C118 70 112 76 100 83Z"
        fill={color}
      />
      {giftMark(100, 118, ink)}
    </G>
  ),
  // A70 犹豫的小花：盒盖歪着、半开
  undo_5: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={62} y={96} width={76} height={48} rx={5} fill={soft} />
      <Path d="M100 96V144M86 144V96M114 144V96" fill="none" />
      {giftMark(100, 122, ink)}
      <G transform="rotate(-12 60 92)">
        <Rect x={58} y={82} width={84} height={20} rx={4} fill={color} />
        <Path
          d="M100 82C82 82 70 72 74 62C80 54 96 62 100 82ZM100 82C118 82 130 72 126 62C120 54 104 62 100 82Z"
          fill={color}
        />
      </G>
    </G>
  ),
  // A71 停不下来：盒盖上一排连击的圆球
  tap_10: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Circle cx={76} cy={72} r={9} fill={color} />
      <Circle cx={100} cy={68} r={9} fill={color} />
      <Circle cx={124} cy={72} r={9} fill={color} />
      <Rect x={62} y={96} width={76} height={48} rx={5} fill={soft} />
      <Rect x={58} y={82} width={84} height={20} rx={4} fill={color} />
      <Path d="M100 82V144M86 144V102M114 144V102" fill="none" />
      {giftMark(100, 120, ink)}
    </G>
  ),
  // A72 双倍快乐：三层叠起来的盒子
  triple_unlock: ({ color, ink, soft }) => (
    <G {...inkStroke(ink)}>
      <Rect x={62} y={112} width={76} height={34} rx={5} fill={soft} />
      <Rect x={70} y={92} width={60} height={22} rx={4} fill={color} />
      <Rect x={80} y={74} width={40} height={20} rx={4} fill={soft} />
      <Path d="M100 74V146" fill="none" />
      {giftMark(100, 130, ink)}
    </G>
  ),
};

/** 图案里的自定义部件都是不带 hooks 的纯函数；剪影时要展开它们，才能改到里面写死的颜色 */
const MOTIF_PARTS = new Set<unknown>([Petals, Stem, Sparkle, Shade, Gloss, Ball, Blossom, Solid, Heart]);

/** 未获得的灰：白色高光和白纸用浅灰，其余一律用图案灰，保留一点层次 */
function silhouetteColor(value: string): string {
  if (value === 'none') return value;
  const light = [C.white, C.paper, C.lockedBase].map((v) => v.toLowerCase());
  return light.includes(value.toLowerCase()) ? C.lockedBase : C.lockedMotif;
}

/** 遍历图案元素树，把每个 fill 和 stroke 换成灰色；透明度、坐标等其余属性保持原样 */
function toSilhouette(node: ReactNode): ReactNode {
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<Record<string, unknown>>;
  if (typeof element.type === 'function' && MOTIF_PARTS.has(element.type)) {
    return toSilhouette((element.type as (props: unknown) => ReactNode)(element.props));
  }
  const { fill, stroke, children } = element.props;
  const next: Record<string, unknown> = {};
  if (typeof fill === 'string') next.fill = silhouetteColor(fill);
  if (typeof stroke === 'string') next.stroke = silhouetteColor(stroke);
  if (children !== undefined && children !== null) next.children = Children.map(children as ReactNode, toSilhouette);
  return cloneElement(element, next);
}

export function BadgeMotif({ motif, colors, silhouette = false, variantKey }: BadgeMotifLayerProps) {
  const variant = silhouette && motif === 'mystery_gift' && variantKey ? MYSTERY_VARIANTS[variantKey] : undefined;
  const Component = variant ?? BADGE_MOTIF_COMPONENTS[motif];
  if (!Component) throw new Error(`未知徽章图案：${motif}`);
  if (silhouette) {
    // 图案灰与底座填充灰错开，墨线、深色、主色统一用图案灰，内芯用浅灰
    const grey = { color: C.lockedMotif, deep: C.lockedMotif, ink: C.lockedMotif, soft: C.lockedBase };
    return <>{toSilhouette(Component(grey))}</>;
  }
  const palette = { color: colors.primary, deep: colors.deep, ink: colors.ink, soft: colors.soft };
  return <Component {...palette} />;
}
