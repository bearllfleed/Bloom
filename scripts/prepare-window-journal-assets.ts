/**
 * 切分「日芽 · 窗边日记」概念插画与合成五种专属短音。
 * - 将 docs/window-journal/{scenes,album,objects}.webp 切分到 assets/window-journal/
 * - 合成 assets/audio/{bloom,full-window,lamp-out,send-flower,open-print}.wav（保留 primary.wav 给系统提醒）
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'docs', 'window-journal');
const OUT_IMG_DIR = path.join(ROOT, 'assets', 'window-journal');
const OUT_AUDIO_DIR = path.join(ROOT, 'assets', 'audio');

async function sliceImages() {
  fs.mkdirSync(OUT_IMG_DIR, { recursive: true });

  // 1. 三幅窗景：竖向 3 等分
  const scenesPath = path.join(SRC_DIR, 'scenes.webp');
  const scenesMeta = await sharp(scenesPath).metadata();
  const sw = scenesMeta.width!;
  const sh = scenesMeta.height!;
  const panelH = Math.floor(sh / 3);
  const sceneNames = ['scene-today.webp', 'scene-nest.webp', 'scene-focus.webp'];
  for (let i = 0; i < 3; i++) {
    const top = Math.min(sh - panelH, Math.round((sh * i) / 3));
    const height = i === 2 ? sh - top : panelH;
    // 去掉 2px 切边防止相邻画幅渗色
    const trimTop = i === 0 ? 0 : 2;
    const trimBot = i === 2 ? 0 : 2;
    await sharp(scenesPath)
      .extract({ left: 0, top: top + trimTop, width: sw, height: Math.max(1, height - trimTop - trimBot) })
      .resize({ width: 1024, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toFile(path.join(OUT_IMG_DIR, sceneNames[i]!));
  }

  // 2. 四幅纪念画：2x2 等分
  const albumPath = path.join(SRC_DIR, 'album.webp');
  const albumMeta = await sharp(albumPath).metadata();
  const aw = albumMeta.width!;
  const ah = albumMeta.height!;
  const halfW = Math.floor(aw / 2);
  const halfH = Math.floor(ah / 2);
  const prints: { name: string; col: number; row: number }[] = [
    { name: 'print-first-checkin.webp', col: 0, row: 0 },
    { name: 'print-first-mood.webp', col: 1, row: 0 },
    { name: 'print-full-moon.webp', col: 0, row: 1 },
    { name: 'print-first-project.webp', col: 1, row: 1 },
  ];
  for (const p of prints) {
    const insetX = 3;
    const insetY = 3;
    const left = p.col === 0 ? 0 : halfW + insetX;
    const top = p.row === 0 ? 0 : halfH + insetY;
    const width = p.col === 0 ? halfW - insetX : aw - left;
    const height = p.row === 0 ? halfH - insetY : ah - top;
    await sharp(albumPath)
      .extract({ left, top, width, height })
      .resize({ width: 720, height: 720, fit: 'cover' })
      .webp({ quality: 88 })
      .toFile(path.join(OUT_IMG_DIR, p.name));
  }

  // 3. 九个项目物件：3x3 等分，并做柔和去白底（保留内部高光，仅清除外围纯白背景）
  const objPath = path.join(SRC_DIR, 'objects.webp');
  const objMeta = await sharp(objPath).metadata();
  const ow = objMeta.width!;
  const oh = objMeta.height!;
  const cellW = Math.floor(ow / 3);
  const cellH = Math.floor(oh / 3);
  const objNames = [
    'obj-water.webp',
    'obj-book.webp',
    'obj-sneaker.webp',
    'obj-mat.webp',
    'obj-moon.webp',
    'obj-poppy.webp',
    'obj-notebook.webp',
    'obj-cherries.webp',
    'obj-coffee.webp',
  ];

  for (let idx = 0; idx < objNames.length; idx++) {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const pad = 6;
    const left = col * cellW + pad;
    const top = row * cellH + pad;
    const width = cellW - pad * 2;
    const height = cellH - pad * 2;

    const { data, info } = await sharp(objPath)
      .extract({ left, top, width, height })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    // 从四条边 flood-fill 识别外围纸白背景，避免把水杯玻璃、鞋带或书页的高光抠穿
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const isPaperWhite = (pixelIdx: number) => {
      const o = pixelIdx * 4;
      const r = data[o]!;
      const g = data[o + 1]!;
      const b = data[o + 2]!;
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      return minC >= 232 && maxC - minC <= 18;
    };

    const enqueue = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p] || !isPaperWhite(p)) return;
      visited[p] = 1;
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

    // 外围纸白设为透明，紧邻边界 1px 做平滑抗锯齿羽化
    for (let p = 0; p < w * h; p++) {
      if (visited[p]) {
        data[p * 4 + 3] = 0;
      } else {
        const x = p % w;
        const y = (p - x) / w;
        let bgNeighbors = 0;
        if (x > 0 && visited[p - 1]) bgNeighbors++;
        if (x + 1 < w && visited[p + 1]) bgNeighbors++;
        if (y > 0 && visited[p - w]) bgNeighbors++;
        if (y + 1 < h && visited[p + w]) bgNeighbors++;
        if (bgNeighbors > 0) {
          const o = p * 4;
          const lum = (data[o]! + data[o + 1]! + data[o + 2]!) / 3;
          if (lum > 220) {
            const factor = Math.max(0, Math.min(1, (248 - lum) / 32));
            data[o + 3] = Math.round(255 * factor);
          }
        }
      }
    }

    await sharp(data, { raw: { width: w, height: h, channels: 4 } })
      .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 92, alphaQuality: 100 })
      .toFile(path.join(OUT_IMG_DIR, objNames[idx]!));
  }

  console.log('Sliced window-journal images:', fs.readdirSync(OUT_IMG_DIR).join(', '));
}

/** 写入 16-bit PCM mono WAV */
function writeWav(filePath: string, samples: Float32Array, sampleRate = 44100) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

/** 确定性伪随机噪声（用于纸张轻拂与翻页音） */
function makeNoise(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function synthesizeAudio() {
  fs.mkdirSync(OUT_AUDIO_DIR, { recursive: true });
  const sr = 44100;

  // 1. 开花 (bloom.wav, 155ms): 轻水滴滑音 + 木质拨音，干净短尾
  {
    const len = Math.floor(sr * 0.155);
    const out = new Float32Array(len);
    let phaseDrop = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      // 水滴：短促向上滑频 520Hz -> 940Hz
      const dropFreq = 520 + 420 * (1 - Math.exp(-t * 38));
      phaseDrop += (2 * Math.PI * dropFreq) / sr;
      const dropEnv = Math.min(1, t / 0.004) * Math.exp(-t * 28);
      // 木质拨音：D5 (587.3Hz) + A5 泛音 (880Hz)
      const pluckEnv = Math.min(1, t / 0.003) * Math.exp(-t * 22);
      const wood =
        Math.sin(2 * Math.PI * 587.33 * t) * 0.55 + Math.sin(2 * Math.PI * 1174.66 * t) * 0.18 * Math.exp(-t * 40);
      const fadeOut = i > len - 400 ? (len - i) / 400 : 1;
      out[i] = (Math.sin(phaseDrop) * dropEnv * 0.42 + wood * pluckEnv * 0.35) * 0.65 * fadeOut;
    }
    writeWav(path.join(OUT_AUDIO_DIR, 'bloom.wav'), out, sr);
  }

  // 2. 满窗 (full-window.wav, 460ms): 开花音向上补一个柔和上扬五度/大三度音程
  {
    const len = Math.floor(sr * 0.46);
    const out = new Float32Array(len);
    const notes = [
      { start: 0, freq: 523.25, gain: 0.42, decay: 11 }, // C5
      { start: 0.095, freq: 659.25, gain: 0.44, decay: 9 }, // E5
      { start: 0.19, freq: 783.99, gain: 0.48, decay: 7.5 }, // G5
    ];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sum = 0;
      for (const n of notes) {
        if (t < n.start) continue;
        const dt = t - n.start;
        const env = Math.min(1, dt / 0.006) * Math.exp(-dt * n.decay);
        sum +=
          (Math.sin(2 * Math.PI * n.freq * dt) * 0.72 +
            Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.18 * Math.exp(-dt * 18) +
            Math.sin(2 * Math.PI * n.freq * 3 * dt) * 0.06 * Math.exp(-dt * 30)) *
          env *
          n.gain;
      }
      const fadeOut = i > len - 800 ? (len - i) / 800 : 1;
      out[i] = sum * 0.7 * fadeOut;
    }
    writeWav(path.join(OUT_AUDIO_DIR, 'full-window.wav'), out, sr);
  }

  // 3. 灯息 (lamp-out.wav, 580ms): 两个逐渐变轻的温暖琴音，尾音自然收住
  {
    const len = Math.floor(sr * 0.58);
    const out = new Float32Array(len);
    const notes = [
      { start: 0, freq: 440.0, gain: 0.48, decay: 6.2 }, // A4
      { start: 0.21, freq: 329.63, gain: 0.36, decay: 5.5 }, // E4（沉静收尾）
    ];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sum = 0;
      for (const n of notes) {
        if (t < n.start) continue;
        const dt = t - n.start;
        const env = Math.min(1, dt / 0.012) * Math.exp(-dt * n.decay);
        sum +=
          (Math.sin(2 * Math.PI * n.freq * dt) * 0.8 +
            Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.15 * Math.exp(-dt * 12)) *
          env *
          n.gain;
      }
      const fadeOut = i > len - 1200 ? (len - i) / 1200 : 1;
      out[i] = sum * 0.68 * fadeOut;
    }
    writeWav(path.join(OUT_AUDIO_DIR, 'lamp-out.wav'), out, sr);
  }

  // 4. 送花 (send-flower.wav, 130ms): 轻轻拂过纸张的沙沙声 + 极微暖尾音（最轻）
  {
    const len = Math.floor(sr * 0.13);
    const out = new Float32Array(len);
    const rand = makeNoise(42);
    let lp1 = 0;
    let lp2 = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const white = rand();
      // 简单带通滤波得到轻柔纸张沙沙感
      lp1 += 0.22 * (white - lp1);
      lp2 += 0.05 * (lp1 - lp2);
      const band = lp1 - lp2;
      const env = Math.sin((Math.PI * t) / 0.13) ** 1.6;
      const hint = Math.sin(2 * Math.PI * 698.46 * t) * Math.exp(-t * 32) * 0.12;
      out[i] = (band * env * 0.45 + hint) * 0.55;
    }
    writeWav(path.join(OUT_AUDIO_DIR, 'send-flower.wav'), out, sr);
  }

  // 5. 展画 (open-print.wav, 340ms): 短翻页声接柔和泛音
  {
    const len = Math.floor(sr * 0.34);
    const out = new Float32Array(len);
    const rand = makeNoise(108);
    let lp1 = 0;
    let lp2 = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      // 前 110ms 轻柔翻页
      const white = rand();
      lp1 += 0.18 * (white - lp1);
      lp2 += 0.04 * (lp1 - lp2);
      const page = t < 0.11 ? (lp1 - lp2) * Math.sin((Math.PI * t) / 0.11) ** 1.4 * 0.32 : 0;
      // 70ms 起柔和泛音（D5 + A5）
      let chime = 0;
      if (t >= 0.065) {
        const dt = t - 0.065;
        const env = Math.min(1, dt / 0.015) * Math.exp(-dt * 9.5);
        chime = (Math.sin(2 * Math.PI * 587.33 * dt) * 0.55 + Math.sin(2 * Math.PI * 880.0 * dt) * 0.35) * env * 0.45;
      }
      const fadeOut = i > len - 800 ? (len - i) / 800 : 1;
      out[i] = (page + chime) * 0.65 * fadeOut;
    }
    writeWav(path.join(OUT_AUDIO_DIR, 'open-print.wav'), out, sr);
  }

  console.log('Generated 5 audio cues in assets/audio/');
}

async function main() {
  await sliceImages();
  synthesizeAudio();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
