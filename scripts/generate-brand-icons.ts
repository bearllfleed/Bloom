#!/usr/bin/env tsx
/** 桌面图标与应用内字标都从同一份猫芽剪影生成。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { parseSync } from 'svgson';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imagesDir = path.join(root, 'assets/images');
const source = fs.readFileSync(path.join(root, 'assets/brand/android-monochrome.svg'), 'utf8');
const moss = '#567054';

async function main() {
  fs.mkdirSync(imagesDir, { recursive: true });
  const mark = sharp(Buffer.from(source), { density: 144 });

  // Android 的两种前景都保留 SVG 自带的自适应图标安全区。
  const foreground = await mark.clone().resize(1024, 1024).png({ compressionLevel: 9 }).toBuffer();
  for (const name of ['android-icon-foreground.png', 'android-icon-monochrome.png']) {
    fs.writeFileSync(path.join(imagesDir, name), foreground);
  }

  // iOS 不会裁掉 Android 的安全区，先去掉留白再居中铺到不透明底色上。
  await mark
    .trim()
    .resize(704, 704, { fit: 'contain', background: moss })
    .extend({ top: 160, right: 160, bottom: 160, left: 160, background: moss })
    .flatten({ background: moss })
    .png({ compressionLevel: 9 })
    .toFile(path.join(imagesDir, 'icon.png'));

  // 应用内直接绘制原始路径，不带 Android 外层的位移和缩放。
  const group = parseSync(source).children[0];
  if (group.name !== 'g' || !group.children.every((child) => child.name === 'path' && child.attributes.d)) {
    throw new Error('猫芽图标应由一组 SVG 路径组成');
  }
  const paths = group.children.map((child) => child.attributes.d);
  fs.writeFileSync(
    path.join(root, 'src/ui/icons/generated/sproutPaths.ts'),
    `// 由 scripts/generate-brand-icons.ts 从 assets/brand/android-monochrome.svg 生成。\nexport const sproutPaths = ${JSON.stringify(paths, null, 2)} as const;\n`,
  );
}

void main();
