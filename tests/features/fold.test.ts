import { foldProgress, foldTarget } from '@/features/today/fold';

test('折叠按行程跟手，反向拖动从当前进度开始且不会越界', () => {
  expect(foldProgress(0, -50, 200)).toBe(0.25);
  expect(foldProgress(0.75, 50, 200)).toBe(0.5);
  expect(foldProgress(0, 300, 200)).toBe(0);
  expect(foldProgress(1, -300, 200)).toBe(1);
});

test('松手吸附同时考虑进度、速度与方向', () => {
  expect(foldTarget(0.49, 0, 200)).toBe(0);
  expect(foldTarget(0.51, 0, 200)).toBe(1);
  expect(foldTarget(0.4, -300, 200)).toBe(1);
  expect(foldTarget(0.9, 800, 200)).toBe(0);
  expect(foldTarget(0.1, -800, 200)).toBe(1);
});
