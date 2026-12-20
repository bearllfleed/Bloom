#!/usr/bin/env tsx
/**
 * 从 assets/brand 中的品牌源文件生成 App 桌面图标 PNG（iOS icon + Android adaptive foreground/monochrome）。
 * - icon.png：1024×1024 不透明 RGB（满足 App Store 规范，源图 assets/brand/icon-b2-source.jpg）
 * - android-icon-foreground.png：1024×1024 透明 RGBA（主体收敛在 76% 安全区并柔和羽化，适配圆形/圆角矩形裁切）
 * - android-icon-monochrome.png：1024×1024 透明 RGBA（单色猫芽剪影，源自 android-monochrome.svg）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const brandDir = path.join(root, 'assets/brand');
const imagesDir = path.join(root, 'assets/images');

const MOSS_BG = '#567054';

async function renderMainIcon(): Promise<void> {
  const source = path.join(brandDir, 'icon-b2-source.jpg');
  await sharp(source)
    .resize(1024, 1024, { fit: 'cover', position: 'centre' })
    .flatten({ background: MOSS_BG })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(imagesDir, 'icon.png'));
}

async function renderAndroidForeground(): Promise<void> {
  const source = path.join(brandDir, 'icon-b2-source.jpg');
  const inner = 780;
  const pad = Math.round((1024 - inner) / 2);
  // 柔和径向羽化遮罩，让外圈苔绿自然过渡到 adaptiveIcon.backgroundColor，避免圆形裁切露出硬方边
  const maskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}" viewBox="0 0 ${inner} ${inner}">
      <defs>
        <radialGradient id="g" cx="50%" cy="50%" r="50%">
          <stop offset="76%" stop-color="#ffffff" stop-opacity="1"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${inner}" height="${inner}" fill="url(#g)"/>
    </svg>`,
  );
  const clipped = await sharp(source)
    .resize(inner, inner, { fit: 'cover', position: 'centre' })
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .png()
    .toBuffer();

  await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: clipped, left: pad, top: pad }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(imagesDir, 'android-icon-foreground.png'));
}

async function renderMonochrome(): Promise<void> {
  const source = fs.readFileSync(path.join(brandDir, 'android-monochrome.svg'));
  await sharp(source, { density: 144 })
    .resize(1024, 1024)
    .png({ compressionLevel: 9 })
    .toFile(path.join(imagesDir, 'android-icon-monochrome.png'));
}

async function main(): Promise<void> {
  fs.mkdirSync(imagesDir, { recursive: true });
  await Promise.all([renderMainIcon(), renderAndroidForeground(), renderMonochrome()]);
  console.log('已从 assets/brand 生成新版 B2 icon.png 与 Android 自适应图标 PNG');
}

void main();
