/**
 * SVG 管线的公共部分：读取资产、解析为语法树、允许的颜色表与各类资产的规格。
 * 被 svg-lint.ts 与 svg-build.ts 共用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseSync, type INode } from 'svgson';

import { accent, ink, night, paper, sage, semantic } from '../src/ui/tokens/palette';
import { projectColors } from '../src/ui/tokens/projectColors';

export const ROOT = path.resolve(__dirname, '..');
export const SVG_ROOT = path.join(ROOT, 'assets/svg');

/** 每类资产的画板尺寸与体积上限（技术方案第 13 节） */
export const ASSET_SPECS = {
  ui: { viewBox: '0 0 24 24', maxBytes: 2048 },
  project: { viewBox: '0 0 64 64', maxBytes: 6144 },
} as const;
export type AssetKind = keyof typeof ASSET_SPECS;

export const FORBIDDEN_TAGS = new Set([
  'text',
  'tspan',
  'image',
  'foreignObject',
  'filter',
  'style',
  'script',
  'mask',
  'animate',
  'animateTransform',
  'animateMotion',
  'set',
]);

export const COLOR_ATTRS = ['fill', 'stroke', 'stop-color'] as const;

/** 既有项目 SVG 使用的色板（保留兼容已有 43 个贴纸图标） */
const LEGACY_SVG_COLORS = [
  '#3F2A33',
  '#7A6470',
  '#B3A2AA',
  '#E9DFE3',
  '#F5EEF1',
  '#FFF8F3',
  '#FBF3EE',
  '#FFC7DB',
  '#FFA3C3',
  '#FF7BA9',
  '#F0588F',
  '#C93D72',
  '#FFD66B',
  '#7EDCC2',
  '#8FD0FF',
  '#C6A2FF',
  '#2FB38E',
  '#F5A623',
  '#F2555A',
  '#FF8FB8',
  '#E8669A',
  '#FFE6F0',
  '#FF8A8A',
  '#E86464',
  '#FFE5E3',
  '#FFB088',
  '#EE8A5E',
  '#FFEDE2',
  '#EBB53B',
  '#FFF6D9',
  '#A8DB7E',
  '#7FBF52',
  '#EEF8E2',
  '#4DBF9F',
  '#E1F7F0',
  '#5DAFEA',
  '#E3F3FF',
  '#A3ADFF',
  '#7A86EE',
  '#E9EBFF',
  '#A27BEA',
  '#F2EAFF',
  '#E2B8F0',
  '#C690DA',
  '#F8EDFC',
  '#D8B79A',
  '#B99273',
  '#F6EDE4',
  '#C9C3D6',
  '#A49DB4',
  '#F1EFF5',
];

/** 允许出现在 SVG 里的颜色：当前色板 + 项目色 + 既有兼容色板 + 白色 */
export const ALLOWED_COLORS: ReadonlySet<string> = new Set(
  [
    ...Object.values(ink),
    ...Object.values(paper),
    ...Object.values(sage),
    ...Object.values(accent),
    ...Object.values(semantic).flatMap((s) => [s.graphic, s.text]),
    ...Object.values(night),
    ...Object.values(projectColors).flatMap((c) => [c.base, c.deep, c.tint]),
    ...LEGACY_SVG_COLORS,
    '#FFFFFF',
  ].map((c) => c.toUpperCase()),
);

export interface SvgAsset {
  kind: AssetKind;
  /** 相对资产目录的 id，如 health/water-cup 或 tab-today */
  id: string;
  file: string;
  source: string;
  tree: INode;
}

function listSvg(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSvg(full);
    return entry.name.endsWith('.svg') ? [full] : [];
  });
}

export function loadAssets(kind: AssetKind): SvgAsset[] {
  const dir = path.join(SVG_ROOT, kind);
  return listSvg(dir)
    .sort()
    .map((file) => {
      const source = fs.readFileSync(file, 'utf8');
      const id = path
        .relative(dir, file)
        .replace(/\\/g, '/')
        .replace(/\.svg$/, '');
      return { kind, id, file, source, tree: parseSync(source) };
    });
}

export function walk(node: INode, visit: (n: INode) => void): void {
  visit(node);
  node.children.forEach((child) => walk(child, visit));
}

export interface SvgPart {
  name: string;
  originX: number;
  originY: number;
}

export const PART_NAME = /^[a-z][a-z0-9-]*$/;

/** 读取 <g data-part="leaf" data-origin="32 40">；不是部件时返回 null，格式问题由 svg-lint 报告 */
export function readPart(node: INode): SvgPart | null {
  const name = node.attributes['data-part'];
  if (name === undefined) return null;
  const [originX, originY] = (node.attributes['data-origin'] ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return { name, originX, originY };
}

export interface ProjectManifest {
  categories: { id: string; name: string; color: string }[];
  icons: Record<string, { name: string; keywords: string[] }>;
}

export function loadProjectManifest(): ProjectManifest {
  return JSON.parse(fs.readFileSync(path.join(SVG_ROOT, 'project/manifest.json'), 'utf8'));
}

/** 颜色转灰度（暂停/禁用态的图标用） */
export function toGray(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  // 灰度向暖色略偏，避免冷灰与奶油底格格不入
  const l = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  const lifted = Math.round(l * 0.85 + 255 * 0.15);
  const hexPart = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${hexPart(lifted + 4)}${hexPart(lifted)}${hexPart(lifted + 2)}`.toUpperCase();
}
