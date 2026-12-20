/**
 * 处理「搭子互动小窝」分层水粉素材：
 * - 空窗景背景（4:3，适配常规与半屏展开）
 * - 新版黑白边牧 2:1 窗景与圆形头像
 * - 猫/狗 6 姿态透明底精灵（自适应天空蓝抠图 + 边缘去蓝溢 + 同物种统一比例与底线对齐）
 * - 互动玩具（红毛线球 / 复古暖黄网球）
 * - 输出一张合成校验图，便于人工视觉复查抠图边缘与构图比例
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets', 'window-journal');
const ARTIFACT_DIR =
  process.env.PET_ART_DIR ??
  '/Users/bearllflee/Library/Application Support/orca/agy-sessions/48c48209db75db4df0adeefcc3bcf054/brain/12065c5a-187d-448e-ad0f-2d3ec8d30809';

const POSES = ['idle', 'happy', 'paw', 'picked', 'play', 'sleep'] as const;

function findLatestArtifact(prefix: string): string {
  const entries = fs
    .readdirSync(ARTIFACT_DIR)
    .filter((name) => name.startsWith(prefix) && /\.(png|jpe?g|webp)$/i.test(name))
    .sort();
  if (entries.length === 0) {
    throw new Error(`Missing artifact matching prefix "${prefix}" in ${ARTIFACT_DIR}`);
  }
  return path.join(ARTIFACT_DIR, entries[entries.length - 1]!);
}

interface CutoutResult {
  rgba: Buffer;
  width: number;
  height: number;
  bbox: { left: number; top: number; right: number; bottom: number };
}

/**
 * 从纯色天空蓝背景（~#74BCE8）抠出透明底水粉主体，并做抗锯齿去蓝溢。
 * 猫/边牧的暖白毛发始终满足 R >= B 或极低蓝偏，不会与天空蓝（B - R >> 25）混淆。
 */
async function cutoutFromSkyBlue(
  srcPath: string,
  rect: { left: number; top: number; width: number; height: number },
): Promise<CutoutResult> {
  const { data, info } = await sharp(srcPath).extract(rect).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;

  // 1. 采样外围 4px 边框中位色作为背景基准色
  const rSamples: number[] = [];
  const gSamples: number[] = [];
  const bSamples: number[] = [];
  const samplePx = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    rSamples.push(data[o]!);
    gSamples.push(data[o + 1]!);
    bSamples.push(data[o + 2]!);
  };
  for (let x = 0; x < w; x += 2) {
    samplePx(x, 1);
    samplePx(x, h - 2);
  }
  for (let y = 0; y < h; y += 2) {
    samplePx(1, y);
    samplePx(w - 2, y);
  }
  rSamples.sort((a, b) => a - b);
  gSamples.sort((a, b) => a - b);
  bSamples.sort((a, b) => a - b);
  const bgR = rSamples[Math.floor(rSamples.length / 2)] ?? 116;
  const bgG = gSamples[Math.floor(gSamples.length / 2)] ?? 188;
  const bgB = bSamples[Math.floor(bSamples.length / 2)] ?? 232;

  const colorDist = (r: number, g: number, b: number) => {
    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  // 2. 四边 flood-fill 清除外围蓝底
  const isBg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isOuterSky = (p: number) => {
    const o = p * 4;
    const r = data[o]!;
    const g = data[o + 1]!;
    const b = data[o + 2]!;
    const d = colorDist(r, g, b);
    const blueLead = b - r;
    return (blueLead >= 24 && d <= 72) || (blueLead >= 42 && d <= 105);
  };

  const enqueue = (x: number, y: number) => {
    const p = y * w + x;
    if (isBg[p] || !isOuterSky(p)) return;
    isBg[p] = 1;
    queue[tail++] = p;
  };

  for (let x = 0; x < w; x++) {
    enqueue(x, 0);
    enqueue(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueue(0, y);
    enqueue(w - 1, y);
  }
  while (head < tail) {
    const p = queue[head++]!;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < w) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < h) enqueue(x, y + 1);
  }

  // 3. 检测封闭在轮廓内部的天空蓝镂空（例如尾巴与腿之间）
  for (let p = 0; p < w * h; p++) {
    if (isBg[p]) continue;
    const o = p * 4;
    const r = data[o]!;
    const g = data[o + 1]!;
    const b = data[o + 2]!;
    if (b - r >= 52 && b - g >= 12 && colorDist(r, g, b) <= 44) {
      isBg[p] = 1;
    }
  }

  // 4. 清除背景像素 + 2px 边界抗锯齿羽化与去蓝溢（color decontamination）
  const distToBg = new Uint8Array(w * h);
  distToBg.fill(255);
  for (let p = 0; p < w * h; p++) {
    if (isBg[p]) {
      distToBg[p] = 0;
      data[p * 4 + 3] = 0;
    }
  }

  // 计算距背景 1px 与 2px 的边缘像素
  for (let ring = 1; ring <= 2; ring++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (distToBg[p] !== 255) continue;
        const near =
          (x > 0 && distToBg[p - 1] === ring - 1) ||
          (x + 1 < w && distToBg[p + 1] === ring - 1) ||
          (y > 0 && distToBg[p - w] === ring - 1) ||
          (y + 1 < h && distToBg[p + w] === ring - 1);
        if (near) distToBg[p] = ring;
      }
    }
  }

  for (let p = 0; p < w * h; p++) {
    const ring = distToBg[p]!;
    if (ring === 0 || ring > 2) continue;
    const o = p * 4;
    const r = data[o]!;
    const g = data[o + 1]!;
    const b = data[o + 2]!;
    const blueLead = b - r;
    const d = colorDist(r, g, b);

    if (ring === 1 && blueLead > 6) {
      // 按与背景色距离柔和衰减 alpha，并对残留蓝底做反混合
      const alpha = Math.max(0, Math.min(1, (d - 42) / 96));
      if (alpha < 0.08) {
        data[o + 3] = 0;
      } else {
        const inv = 1 - alpha;
        const nr = Math.max(0, Math.min(255, Math.round((r - inv * bgR) / alpha)));
        const ng = Math.max(0, Math.min(255, Math.round((g - inv * bgG) / alpha)));
        const nb = Math.max(0, Math.min(255, Math.round((b - inv * bgB) / alpha)));
        data[o] = nr;
        data[o + 1] = ng;
        data[o + 2] = Math.min(nb, Math.round((nr + ng) * 0.5 + 8));
        data[o + 3] = Math.round(alpha * 255);
      }
    } else if (ring === 2 && blueLead > 16 && d < 110) {
      // 极轻微去蓝溢，保持原笔触饱满
      data[o + 2] = Math.min(b, Math.round((r + g) * 0.5 + 14));
    }
  }

  // 5. 清除外围极小孤立噪点（保留最大连通域及面积 >= 80px 的有效局部）
  const compVisited = new Uint8Array(w * h);
  const compQueue = new Int32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    if (compVisited[p] || data[p * 4 + 3]! < 24) continue;
    let cHead = 0;
    let cTail = 0;
    compVisited[p] = 1;
    compQueue[cTail++] = p;
    while (cHead < cTail) {
      const cur = compQueue[cHead++]!;
      const x = cur % w;
      const y = (cur - x) / w;
      const tryPush = (np: number) => {
        if (!compVisited[np] && data[np * 4 + 3]! >= 24) {
          compVisited[np] = 1;
          compQueue[cTail++] = np;
        }
      };
      if (x > 0) tryPush(cur - 1);
      if (x + 1 < w) tryPush(cur + 1);
      if (y > 0) tryPush(cur - w);
      if (y + 1 < h) tryPush(cur + w);
    }
    if (cTail < 80) {
      for (let i = 0; i < cTail; i++) {
        data[compQueue[i]! * 4 + 3] = 0;
      }
    }
  }

  // 6. 统计有效前景包围盒
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! >= 24) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (minX > maxX || minY > maxY) {
    throw new Error('Cutout produced empty sprite!');
  }

  return {
    rgba: data,
    width: w,
    height: h,
    bbox: { left: minX, top: minY, right: maxX, bottom: maxY },
  };
}

/**
 * 全画幅天空蓝抠图 + 连通域自动拆分（不依赖死板等分切线，绝不裁断尾巴或胡须）：
 * 按期望数量找出主连通域，并将紧邻主体的细小孤立像素（如猫胡须断点）就近归并。
 */
async function extractSpritesFromSkyBlueSheet(
  sheetPath: string,
  expectedCount: number,
  rows: number,
): Promise<CutoutResult[]> {
  const meta = await sharp(sheetPath).metadata();
  const sw = meta.width!;
  const sh = meta.height!;
  const full = await cutoutFromSkyBlue(sheetPath, { left: 0, top: 0, width: sw, height: sh });
  const { rgba, width: w, height: h } = full;

  // 1. 标记全部前景连通域
  const labels = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  interface Comp {
    id: number;
    count: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    sumX: number;
    sumY: number;
  }
  const comps: Comp[] = [];
  let nextId = 1;

  for (let p = 0; p < w * h; p++) {
    if (labels[p] !== 0 || rgba[p * 4 + 3]! < 20) continue;
    const id = nextId++;
    let head = 0;
    let tail = 0;
    labels[p] = id;
    queue[tail++] = p;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let sumX = 0;
    let sumY = 0;

    while (head < tail) {
      const cur = queue[head++]!;
      const x = cur % w;
      const y = (cur - x) / w;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      sumX += x;
      sumY += y;

      // 8 邻域连通，保证细胡须与笔触不断裂
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const np = ny * w + nx;
          if (labels[np] === 0 && rgba[np * 4 + 3]! >= 20) {
            labels[np] = id;
            queue[tail++] = np;
          }
        }
      }
    }
    comps.push({ id, count: tail, minX, minY, maxX, maxY, sumX, sumY });
  }

  // 2. 取面积最大的 expectedCount 个主体连通域
  const sortedByArea = [...comps].sort((a, b) => b.count - a.count);
  const primaries = sortedByArea.slice(0, expectedCount);
  if (primaries.length < expectedCount) {
    throw new Error(`Expected ${expectedCount} sprites in ${sheetPath}, found only ${primaries.length}`);
  }

  // 3. 按网格行列排序（先分行，再按中心 X 从左到右）
  const rowHeight = h / rows;
  primaries.sort((a, b) => {
    const aRow = Math.min(rows - 1, Math.floor(a.sumY / a.count / rowHeight));
    const bRow = Math.min(rows - 1, Math.floor(b.sumY / b.count / rowHeight));
    if (aRow !== bRow) return aRow - bRow;
    return a.sumX / a.count - b.sumX / b.count;
  });

  // 4. 将距离某主体包围盒 <= 28px 的小碎片（例如细猫须）归属到最近主体
  const ownerMap = new Map<number, number>();
  primaries.forEach((c, idx) => ownerMap.set(c.id, idx));
  for (const c of comps) {
    if (ownerMap.has(c.id) || c.count < 12) continue;
    const cx = c.sumX / c.count;
    const cy = c.sumY / c.count;
    let bestIdx = -1;
    let bestDist = 28;
    for (let i = 0; i < primaries.length; i++) {
      const p = primaries[i]!;
      const dx = cx < p.minX ? p.minX - cx : cx > p.maxX ? cx - p.maxX : 0;
      const dy = cy < p.minY ? p.minY - cy : cy > p.maxY ? cy - p.maxY : 0;
      const d = Math.hypot(dx, dy);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      ownerMap.set(c.id, bestIdx);
      const target = primaries[bestIdx]!;
      target.minX = Math.min(target.minX, c.minX);
      target.minY = Math.min(target.minY, c.minY);
      target.maxX = Math.max(target.maxX, c.maxX);
      target.maxY = Math.max(target.maxY, c.maxY);
    }
  }

  // 5. 逐个抽出独立透明画布，互不污染
  return primaries.map((p, idx) => {
    const pad = 4;
    const left = Math.max(0, p.minX - pad);
    const top = Math.max(0, p.minY - pad);
    const right = Math.min(w - 1, p.maxX + pad);
    const bottom = Math.min(h - 1, p.maxY + pad);
    const cw = right - left + 1;
    const ch = bottom - top + 1;
    const out = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const sp = (top + y) * w + (left + x);
        const owner = ownerMap.get(labels[sp]!);
        if (owner === idx) {
          const so = sp * 4;
          const to = (y * cw + x) * 4;
          out[to] = rgba[so]!;
          out[to + 1] = rgba[so + 1]!;
          out[to + 2] = rgba[so + 2]!;
          out[to + 3] = rgba[so + 3]!;
        }
      }
    }
    return {
      rgba: out,
      width: cw,
      height: ch,
      bbox: {
        left: p.minX - left,
        top: p.minY - top,
        right: p.maxX - left,
        bottom: p.maxY - top,
      },
    };
  });
}

/** 将同一物种的 6 个姿态按统一比例与一致底线落位输出到 420x420 透明 WebP */
async function processPetSheet(species: 'cat' | 'dog', sheetPath: string): Promise<string[]> {
  const extracted = await extractSpritesFromSkyBlueSheet(sheetPath, POSES.length, 2);
  const cutouts = POSES.map((pose, i) => ({ pose, result: extracted[i]! }));

  // 统一基准缩放：以所有姿态的最大宽、高为参考，保证姿态切换不忽大忽小
  const CANVAS = 420;
  const maxDim = Math.max(
    ...cutouts.map(({ result }) =>
      Math.max(result.bbox.right - result.bbox.left + 1, result.bbox.bottom - result.bbox.top + 1),
    ),
  );
  const sharedScale = (CANVAS * 0.86) / maxDim;

  const outPaths: string[] = [];
  for (const { pose, result } of cutouts) {
    const bw = result.bbox.right - result.bbox.left + 1;
    const bh = result.bbox.bottom - result.bbox.top + 1;
    const trimmed = await sharp(result.rgba, {
      raw: { width: result.width, height: result.height, channels: 4 },
    })
      .extract({ left: result.bbox.left, top: result.bbox.top, width: bw, height: bh })
      .resize({
        width: Math.max(1, Math.min(CANVAS - 16, Math.round(bw * sharedScale))),
        height: Math.max(1, Math.min(CANVAS - 16, Math.round(bh * sharedScale))),
        fit: 'inside',
      })
      .png()
      .toBuffer({ resolveWithObject: true });

    const rw = trimmed.info.width;
    const rh = trimmed.info.height;
    const placeLeft = Math.round((CANVAS - rw) / 2);
    // 非悬空姿态全部锁定同一底部坐垫基线（91%），悬空姿态垂直居中
    const placeTop = pose === 'picked' ? Math.round((CANVAS - rh) / 2) : Math.max(8, Math.round(CANVAS * 0.91 - rh));

    const outPath = path.join(OUT_DIR, `pet-${species}-${pose}.webp`);
    await sharp({
      create: { width: CANVAS, height: CANVAS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([{ input: trimmed.data, left: placeLeft, top: placeTop }])
      .webp({ quality: 92, alphaQuality: 100 })
      .toFile(outPath);
    outPaths.push(outPath);
  }
  return outPaths;
}

async function processToys(toysPath: string) {
  const extracted = await extractSpritesFromSkyBlueSheet(toysPath, 2, 1);
  const names = ['toy-yarn.webp', 'toy-ball.webp'] as const;

  for (let i = 0; i < names.length; i++) {
    const res = extracted[i]!;
    const bw = res.bbox.right - res.bbox.left + 1;
    const bh = res.bbox.bottom - res.bbox.top + 1;
    const trimmed = await sharp(res.rgba, {
      raw: { width: res.width, height: res.height, channels: 4 },
    })
      .extract({ left: res.bbox.left, top: res.bbox.top, width: bw, height: bh })
      .resize(216, 216, { fit: 'inside' })
      .png()
      .toBuffer({ resolveWithObject: true });

    const CANVAS = 256;
    await sharp({
      create: { width: CANVAS, height: CANVAS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: trimmed.data,
          left: Math.round((CANVAS - trimmed.info.width) / 2),
          top: Math.round((CANVAS - trimmed.info.height) / 2),
        },
      ])
      .webp({ quality: 92, alphaQuality: 100 })
      .toFile(path.join(OUT_DIR, names[i]!));
  }
}

async function processBackdropAndDogScene(roomPath: string, dogScenePath: string) {
  // 1. 4:3 互动舞台空窗景（顶部与 scene-nest 色温衔接，供常规与半屏展开复用）
  await sharp(roomPath)
    .resize(1024, 768, { fit: 'cover', position: 'centre' })
    .webp({ quality: 88 })
    .toFile(path.join(OUT_DIR, 'nest-room-sunny.webp'));

  // 2. 2:1 新版黑白边牧窗景（供建窝/邀请/加入/共同回忆展示）
  const dogMeta = await sharp(dogScenePath).metadata();
  const dw = dogMeta.width!;
  const dh = dogMeta.height!;
  // 16:9 -> 2:1，从上下各裁少量并略偏上保留完整耳朵与花盆
  const targetH = Math.round(dw / 2);
  const cropTop = Math.max(0, Math.round((dh - targetH) * 0.36));
  await sharp(dogScenePath)
    .extract({ left: 0, top: cropTop, width: dw, height: Math.min(dh - cropTop, targetH) })
    .resize(1024, 512, { fit: 'cover' })
    .webp({ quality: 88 })
    .toFile(path.join(OUT_DIR, 'scene-dog.webp'));

  // 3. 边牧头像（裁出边牧毛茸茸圆脸 + 一立一折耳 + 小橙花项圈，匹配 avatar-cat.webp 构图）
  const avSize = Math.round(dh * 0.56);
  const avLeft = Math.round(dw * 0.31);
  const avTop = Math.round(dh * 0.14);
  await sharp(dogScenePath)
    .extract({
      left: avLeft,
      top: avTop,
      width: Math.min(dw - avLeft, avSize),
      height: Math.min(dh - avTop, Math.round(avSize * 1.07)),
    })
    .resize(218, 234, { fit: 'cover' })
    .webp({ quality: 90 })
    .toFile(path.join(OUT_DIR, 'avatar-dog.webp'));
}

async function buildVerificationSheet() {
  const scratchDir = path.join(ARTIFACT_DIR, 'scratch');
  fs.mkdirSync(scratchDir, { recursive: true });

  // 生成一张直观的预览合成板：上方展示空房间+猫+玩具+信封、空房间+边牧+玩具+信封；下方展示 2x6 透明底姿态检查（放暖纸底上看有无蓝边）
  const roomBuf = await sharp(path.join(OUT_DIR, 'nest-room-sunny.webp')).resize(600, 450).toBuffer();
  const catIdle = await sharp(path.join(OUT_DIR, 'pet-cat-idle.webp')).resize(250, 250).toBuffer();
  const dogIdle = await sharp(path.join(OUT_DIR, 'pet-dog-idle.webp')).resize(250, 250).toBuffer();
  const yarn = await sharp(path.join(OUT_DIR, 'toy-yarn.webp')).resize(82, 82).toBuffer();
  const ball = await sharp(path.join(OUT_DIR, 'toy-ball.webp')).resize(74, 74).toBuffer();
  const letter = await sharp(path.join(OUT_DIR, 'obj-letter.webp')).resize(92, 92).toBuffer();

  const catPreview = await sharp(roomBuf)
    .composite([
      { input: letter, left: 48, top: 280 },
      { input: catIdle, left: 175, top: 155 },
      { input: yarn, left: 465, top: 285 },
    ])
    .png()
    .toBuffer();

  const dogPreview = await sharp(roomBuf)
    .composite([
      { input: letter, left: 48, top: 280 },
      { input: dogIdle, left: 175, top: 155 },
      { input: ball, left: 472, top: 290 },
    ])
    .png()
    .toBuffer();

  const tiles: sharp.OverlayOptions[] = [
    { input: catPreview, left: 20, top: 20 },
    { input: dogPreview, left: 640, top: 20 },
  ];

  for (let s = 0; s < 2; s++) {
    const sp = s === 0 ? 'cat' : 'dog';
    for (let i = 0; i < POSES.length; i++) {
      const buf = await sharp(path.join(OUT_DIR, `pet-${sp}-${POSES[i]}.webp`))
        .resize(192, 192)
        .toBuffer();
      tiles.push({ input: buf, left: 20 + i * 204, top: 495 + s * 206 });
    }
  }

  const outVerify = path.join(scratchDir, 'pet-stage-verify.png');
  await sharp({
    create: { width: 1260, height: 920, channels: 4, background: { r: 255, g: 250, b: 240, alpha: 1 } },
  })
    .composite(tiles)
    .png()
    .toFile(outVerify);

  console.log('Verification sheet written to:', outVerify);
}

async function main() {
  const roomPath = findLatestArtifact('nest_room_backdrop');
  const dogScenePath = findLatestArtifact('scene_dog_border_collie');
  const toysPath = findLatestArtifact('pet_toys_sheet');
  const catSheetPath = findLatestArtifact('pet_cat_sheet');
  const dogSheetPath = findLatestArtifact('pet_dog_sheet');

  console.log('Using sources:', { roomPath, dogScenePath, toysPath, catSheetPath, dogSheetPath });
  await processBackdropAndDogScene(roomPath, dogScenePath);
  await processToys(toysPath);
  await processPetSheet('cat', catSheetPath);
  await processPetSheet('dog', dogSheetPath);
  await buildVerificationSheet();
  console.log('Done! Generated all interactive pet stage assets in', OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
