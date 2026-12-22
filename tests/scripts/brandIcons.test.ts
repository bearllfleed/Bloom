import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'svgson';

import { sproutPaths } from '@/ui/icons/generated/sproutPaths';

const assets = path.resolve(__dirname, '../../assets');

test('日芽字标使用猫芽 SVG 的全部原始路径', () => {
  const svg = parseSync(fs.readFileSync(path.join(assets, 'brand/android-monochrome.svg'), 'utf8'));
  const paths = svg.children[0].children.map((node) => node.attributes.d);
  expect(paths).toHaveLength(2);
  expect(sproutPaths).toEqual(paths);
});

test('Android 桌面前景和主题图标共用猫芽剪影', () => {
  const foreground = fs.readFileSync(path.join(assets, 'images/android-icon-foreground.png'));
  const monochrome = fs.readFileSync(path.join(assets, 'images/android-icon-monochrome.png'));
  expect(foreground.equals(monochrome)).toBe(true);
});
