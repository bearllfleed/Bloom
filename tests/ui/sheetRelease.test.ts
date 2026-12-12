import { sheetReleaseDuration, shouldDismissSheet } from '@/ui/motion/sheetRelease';

test('高面板轻拉回弹，拉过约四分之一或快速下甩才关闭', () => {
  expect(shouldDismissSheet(800, 130, 100)).toBe(false);
  expect(shouldDismissSheet(800, 220, 100)).toBe(true);
  expect(shouldDismissSheet(800, 70, 1100)).toBe(true);
  expect(shouldDismissSheet(800, 260, -500)).toBe(false);
});

test('短面板保留原来的关闭距离，松手后仍有可感知的滑出过程', () => {
  expect(shouldDismissSheet(300, 100, 0)).toBe(false);
  expect(shouldDismissSheet(300, 110, 0)).toBe(true);
  expect(sheetReleaseDuration(190)).toBe(224);
});

test('半程慢松手会完整滑出，快速下甩则适度加快', () => {
  expect(sheetReleaseDuration(400, 0)).toBe(440);
  expect(sheetReleaseDuration(400, 500)).toBe(340);
  expect(sheetReleaseDuration(400, 1200)).toBe(245);
});

test('松手后的滑出时间随剩余路程增长，长距离也有上限', () => {
  expect(sheetReleaseDuration(580)).toBe(440);
  expect(sheetReleaseDuration(580)).toBeGreaterThan(sheetReleaseDuration(300));
  expect(sheetReleaseDuration(1100)).toBe(440);
});
