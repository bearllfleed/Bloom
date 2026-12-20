/**
 * FLIP（First-Last-Invert-Play）来源矩形与几何换算（y-motion flip-modal）：
 * 用于图鉴画格 → 单幅浏览、心情照片格 → 全屏看图的连续展开与收回。
 */

export interface SourceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlipDelta {
  translateX: number;
  translateY: number;
  scaleX: number;
  scaleY: number;
  /** 等比缩放系数（保持画幅比例，避免过渡期被压扁） */
  scale: number;
}

export function isValidSourceRect(rect: SourceRect | null | undefined): rect is SourceRect {
  return Boolean(
    rect &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0,
  );
}

/** 计算从目标矩形逆推回来源矩形所需的位移与缩放（Invert 阶段） */
export function computeFlipDelta(from: SourceRect, to: SourceRect): FlipDelta {
  const safeToW = Math.max(1, to.width);
  const safeToH = Math.max(1, to.height);
  const fromCx = from.x + from.width / 2;
  const fromCy = from.y + from.height / 2;
  const toCx = to.x + to.width / 2;
  const toCy = to.y + to.height / 2;
  const scaleX = Math.max(0.05, Math.min(2, from.width / safeToW));
  const scaleY = Math.max(0.05, Math.min(2, from.height / safeToH));
  const scale = Math.max(0.05, Math.min(scaleX, scaleY));
  return {
    translateX: fromCx - toCx,
    translateY: fromCy - toCy,
    scaleX,
    scaleY,
    scale,
  };
}

/** 计算 resizeMode="contain" 下图片在全屏画布内的真实显示矩形 */
export function containedImageRect(
  viewportWidth: number,
  viewportHeight: number,
  imageWidth?: number,
  imageHeight?: number,
): SourceRect {
  const safeW = Math.max(1, viewportWidth);
  const safeH = Math.max(1, viewportHeight);
  if (imageWidth && imageHeight && imageWidth > 0 && imageHeight > 0) {
    const imgRatio = imageWidth / imageHeight;
    const viewRatio = safeW / safeH;
    if (imgRatio > viewRatio) {
      const renderedH = safeW / imgRatio;
      return { x: 0, y: (safeH - renderedH) / 2, width: safeW, height: renderedH };
    }
    const renderedW = safeH * imgRatio;
    return { x: (safeW - renderedW) / 2, y: 0, width: renderedW, height: safeH };
  }
  const side = Math.min(safeW, safeH);
  return {
    x: (safeW - side) / 2,
    y: (safeH - side) / 2,
    width: side,
    height: side,
  };
}
