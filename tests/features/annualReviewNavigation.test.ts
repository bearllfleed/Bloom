import { leaveAnnualReview } from '@/features/stats/annualReviewNavigation';

test('年度回顾有导航历史时返回上一页', () => {
  const router = {
    canGoBack: jest.fn(() => true),
    back: jest.fn(),
    replace: jest.fn(),
  };

  leaveAnnualReview(router);

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

test('年度回顾通过深链直接打开时回到回顾标签', () => {
  const router = {
    canGoBack: jest.fn(() => false),
    back: jest.fn(),
    replace: jest.fn(),
  };

  leaveAnnualReview(router);

  expect(router.back).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith('/stats');
});
