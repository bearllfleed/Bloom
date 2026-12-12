#!/usr/bin/env tsx
/**
 * 从 assets/brand 中的可编辑 SVG 生成 App 桌面图标 PNG（iOS icon + Android adaptive foreground/monochrome）。
 * - icon.png：1024×1024 不透明 RGB（满足 App Store 规范）
 * - android-icon-foreground.png / android-icon-monochrome.png：1024×1024 透明 RGBA
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const brandDir = path.join(root, 'assets/brand');
const imagesDir = path.join(root, 'assets/images');

async function renderIcon(svgName: string, outName: string, opaque: boolean): Promise<void> {
  const source = fs.readFileSync(path.join(brandDir, svgName));
  let pipeline = sharp(source, { density: 144 }).resize(1024, 1024);
  if (opaque) {
    pipeline = pipeline.flatten({ background: '#2F6F5E' }).removeAlpha();
  }
  await pipeline.png().toFile(path.join(imagesDir, outName));
}

async function main(): Promise<void> {
  fs.mkdirSync(imagesDir, { recursive: true });
  await Promise.all([
    renderIcon('icon.svg', 'icon.png', true),
    renderIcon('android-foreground.svg', 'android-icon-foreground.png', false),
    renderIcon('android-monochrome.svg', 'android-icon-monochrome.png', false),
  ]);
  console.log('已从 assets/brand 生成 icon.png 与 Android 自适应图标 PNG');
}

void main();
