interface AnnualReviewRouter {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: '/stats') => void;
}

export function leaveAnnualReview(router: AnnualReviewRouter): void {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  router.replace('/stats');
}
