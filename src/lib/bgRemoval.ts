import type { ChromaKeyConfig } from '../types/timeline';
import { clamp } from './id';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 255, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

// Reusable scratch canvas so chroma-key preview stays fast & low-memory on mobile
let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

/**
 * Draws a video/image through a real-time Chroma Key alpha mask (0 MB external library).
 * Returns a drawable canvas element or null if source isn't ready.
 */
export function getChromaKeyedCanvas(
  media: HTMLVideoElement | HTMLImageElement,
  config: ChromaKeyConfig,
  maxDim = 640
): HTMLCanvasElement | null {
  const mw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const mh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (mw <= 0 || mh <= 0) return null;

  const scale = Math.min(1, maxDim / Math.max(mw, mh));
  const cw = Math.max(2, Math.round(mw * scale));
  const ch = Math.max(2, Math.round(mh * scale));

  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!scratchCtx) return null;
  if (scratchCanvas.width !== cw || scratchCanvas.height !== ch) {
    scratchCanvas.width = cw;
    scratchCanvas.height = ch;
  }

  scratchCtx.clearRect(0, 0, cw, ch);
  try {
    scratchCtx.drawImage(media, 0, 0, cw, ch);
  } catch {
    return null;
  }

  const imageData = scratchCtx.getImageData(0, 0, cw, ch);
  const data = imageData.data;
  const [kr, kg, kb] = hexToRgb(config.color || '#00ff00');
  const sim = clamp(config.similarity, 0.05, 0.7) * 441.67; // max Euclidean RGB distance
  const smooth = clamp(config.smoothness, 0.01, 0.35) * 441.67;

  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - kr;
    const dg = data[i + 1] - kg;
    const db = data[i + 2] - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (dist < sim) {
      data[i + 3] = 0;
    } else if (dist < sim + smooth) {
      const alphaFactor = (dist - sim) / smooth;
      data[i + 3] = Math.round(data[i + 3] * alphaFactor);
    }
  }

  scratchCtx.putImageData(imageData, 0, 0);
  return scratchCanvas;
}

/**
 * Smart 1-click Image Background Remover (edge-connected flood-fill from image borders).
 * Ideal for product photos, logos, solid/studio/white backgrounds — returns a crisp transparent PNG Blob!
 */
export async function removeImageBackgroundSmart(
  blob: Blob,
  tolerance = 36
): Promise<{ pngBlob: Blob; thumbnail: string; width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc ảnh để tách nền.'));
      el.src = url;
    });

    const maxSide = 1080;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(2, Math.round(img.naturalWidth * scale));
    const h = Math.max(2, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Sample average background color from the 4 corners
    const samplePts = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4,
    ];
    let br = 0;
    let bg = 0;
    let bb = 0;
    for (const idx of samplePts) {
      br += data[idx];
      bg += data[idx + 1];
      bb += data[idx + 2];
    }
    br /= 4;
    bg /= 4;
    bb /= 4;

    const tolSq = tolerance * tolerance * 3;
    const visited = new Uint8Array(w * h);
    const stack: number[] = [];

    const pushIfBg = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      const i = p * 4;
      const dr = data[i] - br;
      const dg = data[i + 1] - bg;
      const db = data[i + 2] - bb;
      if (dr * dr + dg * dg + db * db <= tolSq) {
        visited[p] = 1;
        stack.push(p);
      }
    };

    // Seed flood-fill from every border pixel
    for (let x = 0; x < w; x++) {
      pushIfBg(x, 0);
      pushIfBg(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      pushIfBg(0, y);
      pushIfBg(w - 1, y);
    }

    while (stack.length > 0) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      data[p * 4 + 3] = 0;
      if (x > 0) pushIfBg(x - 1, y);
      if (x < w - 1) pushIfBg(x + 1, y);
      if (y > 0) pushIfBg(x, y - 1);
      if (y < h - 1) pushIfBg(x, y + 1);
    }

    // Soft feather 1px edge next to removed background
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (visited[p]) continue;
        const touchingBg =
          visited[p - 1] || visited[p + 1] || visited[p - w] || visited[p + w];
        if (touchingBg) {
          const i = p * 4;
          const dr = data[i] - br;
          const dg = data[i + 1] - bg;
          const db = data[i + 2] - bb;
          const dist = Math.sqrt(dr * dr + dg * dg + db * db);
          if (dist < tolerance * 2.4) {
            data[i + 3] = Math.round(data[i + 3] * clamp((dist / (tolerance * 2.4)) * 0.9, 0.2, 1));
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    const pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được PNG trong suốt.'))), 'image/png')
    );

    const thumbW = 140;
    const thumbScale = Math.min(1, thumbW / w);
    const tCanvas = document.createElement('canvas');
    tCanvas.width = Math.max(1, Math.round(w * thumbScale));
    tCanvas.height = Math.max(1, Math.round(h * thumbScale));
    const tCtx = tCanvas.getContext('2d')!;
    tCtx.drawImage(canvas, 0, 0, tCanvas.width, tCanvas.height);
    const thumbnail = tCanvas.toDataURL('image/png');

    return { pngBlob, thumbnail, width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}
