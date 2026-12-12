#!/usr/bin/env tsx
/**
 * 将 assets/badges/sheets/sheet_01.png..sheet_12.png（每张 3×2 共 6 枚圆形徽章）
 * 自动检测圆心与外接框，裁切并蒙版为 256×256 透明圆形 WebP（assets/badges/A01.webp..A72.webp），
 * 同时生成 src/ui/badges/artwork.ts 静态 require 注册表。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const sheetsArgIdx = process.argv.indexOf('--sheets-dir');
const sheetsDir =
  sheetsArgIdx >= 0 && process.argv[sheetsArgIdx + 1]
    ? path.resolve(process.argv[sheetsArgIdx + 1])
    : path.join(root, 'assets/badges/sheets');
const outDir = path.join(root, 'assets/badges');
const artworkFile = path.join(root, 'src/ui/badges/artwork.ts');

const SIZE = 256;
const WHITE_THRESHOLD = 242;
/** 略微向内收 2.5% 避开白底抗锯齿毛边 */
const INSET_RATIO = 0.972;

const CIRCLE_MASK = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${SIZE / 2 - 0.5}" fill="#FFFFFF"/></svg>`,
);

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
}

function findCircles(data: Buffer, width: number, height: number): Box[] {
  // 2x 降采样做连通域检测，速度极快且抗噪
  const sw = Math.floor(width / 2);
  const sh = Math.floor(height / 2);
  const mask = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const idx = (y * 2 * width + x * 2) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a > 20 && (r < WHITE_THRESHOLD || g < WHITE_THRESHOLD || b < WHITE_THRESHOLD)) {
        mask[y * sw + x] = 1;
      }
    }
  }

  const visited = new Uint8Array(sw * sh);
  const queue = new Int32Array(sw * sh);
  const boxes: Box[] = [];
  const minArea = sw * sh * 0.015;

  for (let i = 0; i < sw * sh; i++) {
    if (mask[i] === 0 || visited[i] === 1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    let minX = sw;
    let minY = sh;
    let maxX = 0;
    let maxY = 0;
    let area = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % sw;
      const cy = (cur - cx) / sw;
      area++;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      if (cx > 0) {
        const n = cur - 1;
        if (mask[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cx + 1 < sw) {
        const n = cur + 1;
        if (mask[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy > 0) {
        const n = cur - sw;
        if (mask[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy + 1 < sh) {
        const n = cur + sw;
        if (mask[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (area >= minArea) {
      boxes.push({
        minX: minX * 2,
        minY: minY * 2,
        maxX: maxX * 2 + 1,
        maxY: maxY * 2 + 1,
        area: area * 4,
      });
    }
  }

  return boxes;
}

function sortGrid3x2(boxes: Box[]): Box[] {
  const byY = [...boxes].sort((a, b) => (a.minY + a.maxY) / 2 - (b.minY + b.maxY) / 2);
  const topRow = byY.slice(0, 3).sort((a, b) => (a.minX + a.maxX) / 2 - (b.minX + b.maxX) / 2);
  const bottomRow = byY.slice(3, 6).sort((a, b) => (a.minX + a.maxX) / 2 - (b.minX + b.maxX) / 2);
  return [...topRow, ...bottomRow];
}

async function sliceSheet(sheetIndex: number, sheetPath: string): Promise<string[]> {
  const { data, info } = await sharp(sheetPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rawBoxes = findCircles(data, info.width, info.height);
  if (rawBoxes.length !== 6) {
    throw new Error(
      `sheet_${String(sheetIndex).padStart(2, '0')}: 期望检测到 6 个圆形徽章，实际检测到 ${rawBoxes.length} 个`,
    );
  }
  const ordered = sortGrid3x2(rawBoxes);
  const ids: string[] = [];

  for (let slot = 0; slot < 6; slot++) {
    const num = (sheetIndex - 1) * 6 + slot + 1;
    const id = `A${String(num).padStart(2, '0')}`;
    const b = ordered[slot];
    const bw = b.maxX - b.minX;
    const bh = b.maxY - b.minY;
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const diameter = Math.min(bw, bh) * INSET_RATIO;
    const cropSize = Math.max(32, Math.floor(diameter));
    const left = Math.max(0, Math.min(info.width - cropSize, Math.round(cx - cropSize / 2)));
    const top = Math.max(0, Math.min(info.height - cropSize, Math.round(cy - cropSize / 2)));

    const outPath = path.join(outDir, `${id}.webp`);
    await sharp(sheetPath)
      .extract({ left, top, width: cropSize, height: cropSize })
      .resize(SIZE, SIZE, { fit: 'cover' })
      .ensureAlpha()
      .composite([{ input: CIRCLE_MASK, blend: 'dest-in' }])
      .webp({ quality: 86, alphaQuality: 100 })
      .toFile(outPath);
    ids.push(id);
  }
  return ids;
}

function writeArtworkRegistry(): number {
  const files = fs
    .readdirSync(outDir)
    .filter((f) => /^A\d{2}\.webp$/.test(f))
    .sort();
  const entries = files.map((f) => {
    const id = f.replace(/\.webp$/, '');
    return `  ${id}: require('../../../assets/badges/${f}'),`;
  });
  const content = `/**
 * 72 枚成就徽章微缩插画静态资源表（256×256 圆形透明 WebP）。
 * 由 scripts/slice-badges.ts 根据 assets/badges/*.webp 自动生成，请勿手改。
 */
import type { ImageSourcePropType } from 'react-native';

export const BADGE_ARTWORK: Partial<Record<string, ImageSourcePropType>> = {
${entries.join('\n')}
};
`;
  fs.writeFileSync(artworkFile, content, 'utf8');
  return files.length;
}

async function main(): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  if (!fs.existsSync(sheetsDir)) {
    throw new Error(`未找到图集目录：${sheetsDir}`);
  }
  const sheetFiles = fs
    .readdirSync(sheetsDir)
    .filter((f) => /^sheet_\d{2}\.(png|jpe?g|webp)$/i.test(f))
    .sort();

  const allIds: string[] = [];
  for (const file of sheetFiles) {
    const index = Number(file.slice(6, 8));
    const ids = await sliceSheet(index, path.join(sheetsDir, file));
    allIds.push(...ids);
    console.log(`已切图 ${file} → ${ids[0]}..${ids[ids.length - 1]}`);
  }

  const total = writeArtworkRegistry();
  console.log(`已更新 src/ui/badges/artwork.ts，共注册 ${total} 枚 WebP 徽章`);
}

void main();
