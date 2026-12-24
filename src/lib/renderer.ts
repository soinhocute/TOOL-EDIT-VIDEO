import {
  FILTER_PRESETS,
  type OverlayClip,
  type TextClip,
  type TimelineProject,
  type VideoClip,
} from '../types/timeline';
import { clamp } from './id';

export type DrawableMedia = HTMLVideoElement | HTMLImageElement;

export function getActiveVideoClip(project: TimelineProject, time: number): VideoClip | null {
  const track = project.tracks.find((t) => t.type === 'video');
  if (!track || track.hidden) return null;
  for (const clip of track.clips) {
    if (clip.kind === 'video' && time >= clip.start && time < clip.end) {
      return clip;
    }
  }
  return null;
}

export function getActiveOverlayClips(project: TimelineProject, time: number): OverlayClip[] {
  const track = project.tracks.find((t) => t.type === 'overlay');
  if (!track || track.hidden) return [];
  return track.clips.filter(
    (c): c is OverlayClip => c.kind === 'overlay' && time >= c.start && time < c.end
  );
}

export function getActiveTextClips(project: TimelineProject, time: number): TextClip[] {
  const track = project.tracks.find((t) => t.type === 'text');
  if (!track || track.hidden) return [];
  return track.clips.filter(
    (c): c is TextClip => c.kind === 'text' && time >= c.start && time < c.end
  );
}

function buildFilterString(clip: VideoClip): string {
  const base = FILTER_PRESETS[clip.filter]?.css || 'none';
  const parts: string[] = [];
  if (base !== 'none') parts.push(base);
  if (Math.abs(clip.brightness - 1) > 0.01) parts.push(`brightness(${clip.brightness.toFixed(2)})`);
  if (Math.abs(clip.contrast - 1) > 0.01) parts.push(`contrast(${clip.contrast.toFixed(2)})`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export interface TextBounds {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Bounded LRU cache for wrapped text lines so measureText isn't called every frame
const TEXT_WRAP_CACHE_LIMIT = 80;
const textWrapCache = new Map<string, string[]>();

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number
): string[] {
  const key = `${font}|${Math.round(maxWidth)}|${text}`;
  const cached = textWrapCache.get(key);
  if (cached) return cached;

  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  if (textWrapCache.size >= TEXT_WRAP_CACHE_LIMIT) {
    const firstKey = textWrapCache.keys().next().value;
    if (firstKey !== undefined) textWrapCache.delete(firstKey);
  }
  textWrapCache.set(key, lines);
  return lines;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Shared frame renderer used identically by BOTH live Preview and MP4 Export.
 */
export function renderFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  project: TimelineProject,
  time: number,
  mediaMap: Map<string, DrawableMedia>,
  width: number,
  height: number,
  outTextBounds?: TextBounds[]
): void {
  // Background clear
  ctx.save();
  if (ctx.filter !== 'none') ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.fillStyle = project.canvas.bgColor || '#000000';
  ctx.fillRect(0, 0, width, height);

  const vClip = getActiveVideoClip(project, time);
  if (vClip) {
    const media = mediaMap.get(vClip.assetId);
    const clipDur = Math.max(0.01, vClip.end - vClip.start);
    const localT = clamp(time - vClip.start, 0, clipDur);
    const progress = localT / clipDur;

    // Fade in / out opacity (keep a slight floor at clip start when paused/scrubbed avoids black flash)
    let alpha = 1;
    if (vClip.fadeIn > 0 && localT < vClip.fadeIn) {
      alpha = Math.min(alpha, clamp(0.18 + (localT / vClip.fadeIn) * 0.82, 0, 1));
    }
    if (vClip.fadeOut > 0 && clipDur - localT < vClip.fadeOut) {
      alpha = Math.min(alpha, clamp(0.18 + ((clipDur - localT) / vClip.fadeOut) * 0.82, 0, 1));
    }

    if (media) {
      const mw =
        media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
      const mh =
        media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;

      if (mw > 0 && mh > 0) {
        const mediaAspect = mw / mh;
        const canvasAspect = width / height;
        let baseW = width;
        let baseH = height;

        if (vClip.fit === 'blur') {
          // Draw soft zoomed blurred backdrop (CapCut/TikTok style for horizontal video inside 9:16 frame)
          let bgW = width;
          let bgH = height;
          if (mediaAspect > canvasAspect) {
            bgH = height;
            bgW = height * mediaAspect;
          } else {
            bgW = width;
            bgH = width / mediaAspect;
          }
          const bgScale = 1.14;
          const bdw = bgW * bgScale;
          const bdh = bgH * bgScale;
          const bdx = (width - bdw) / 2;
          const bdy = (height - bdh) / 2;
          ctx.globalAlpha = clamp(alpha, 0, 1);
          ctx.filter = `blur(${Math.max(10, Math.round(width * 0.025))}px) brightness(0.7)`;
          try {
            ctx.drawImage(media, bdx, bdy, bdw, bdh);
          } catch {
            // ignore
          }
          ctx.filter = 'none';
        }

        if (vClip.fit === 'cover') {
          if (mediaAspect > canvasAspect) {
            baseH = height;
            baseW = height * mediaAspect;
          } else {
            baseW = width;
            baseH = width / mediaAspect;
          }
        } else {
          if (mediaAspect > canvasAspect) {
            baseW = width;
            baseH = width / mediaAspect;
          } else {
            baseH = height;
            baseW = height * mediaAspect;
          }
        }

        let kbScale = 1;
        if (vClip.kenBurns === 'zoom-in') {
          kbScale = 1 + 0.08 * progress;
        } else if (vClip.kenBurns === 'zoom-out') {
          kbScale = 1.08 - 0.08 * progress;
        }

        const finalScale = vClip.scale * kbScale;
        const drawW = baseW * finalScale;
        const drawH = baseH * finalScale;
        const drawX = (width - drawW) / 2 + vClip.offsetX * width;
        const drawY = (height - drawH) / 2 + vClip.offsetY * height;

        ctx.globalAlpha = clamp(alpha, 0, 1);
        const filterStr = buildFilterString(vClip);
        if (filterStr !== 'none') ctx.filter = filterStr;
        try {
          ctx.drawImage(media, drawX, drawY, drawW, drawH);
        } catch {
          // Video frame not ready yet
        }
        if (filterStr !== 'none') ctx.filter = 'none';
        ctx.globalAlpha = 1;
      }
    } else {
      // Missing asset placeholder
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#a1a1aa';
      ctx.font = `600 ${Math.round(width * 0.032)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Thiếu file media gốc — hãy liên kết lại', width / 2, height / 2);
    }
  }

  // Draw active image overlay / B-roll sticker layers
  const activeOverlays = getActiveOverlayClips(project, time);
  const scaleFactor = width / 1080;

  for (const ov of activeOverlays) {
    const media = mediaMap.get(ov.assetId);
    if (!media) continue;
    const mw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
    const mh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
    if (mw <= 0 || mh <= 0) continue;

    const dur = Math.max(0.01, ov.end - ov.start);
    const localT = clamp(time - ov.start, 0, dur);
    let alpha = ov.opacity;
    let popScale = 1;
    if (ov.animation === 'fade') {
      const fade = Math.min(0.22, dur * 0.25);
      if (localT < fade) alpha *= 0.2 + (localT / fade) * 0.8;
      else if (dur - localT < fade) alpha *= 0.2 + ((dur - localT) / fade) * 0.8;
    } else if (ov.animation === 'pop') {
      const pop = Math.min(0.2, dur * 0.25);
      if (localT < pop) {
        const p = localT / pop;
        popScale = 0.78 + 0.22 * Math.sin((p * Math.PI) / 2);
        alpha *= 0.3 + p * 0.7;
      }
    }

    const targetW = width * clamp(ov.scale, 0.1, 1.2) * popScale;
    const targetH = targetW * (mh / mw);
    const cx = ov.x * width;
    const cy = ov.y * height;
    const drawX = cx - targetW / 2;
    const drawY = cy - targetH / 2;
    const radius = Math.max(0, ov.borderRadius * scaleFactor);

    if (outTextBounds) {
      outTextBounds.push({
        id: ov.id,
        x: drawX,
        y: drawY,
        width: targetW,
        height: targetH,
      });
    }

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    if (radius > 0) {
      ctx.beginPath();
      ctx.roundRect(drawX, drawY, targetW, targetH, radius);
      ctx.clip();
    }
    try {
      ctx.drawImage(media, drawX, drawY, targetW, targetH);
    } catch {
      // ignore
    }
    ctx.restore();
  }

  // Draw active text & subtitle layers
  const activeTexts = getActiveTextClips(project, time);

  for (const tx of activeTexts) {
    const dur = Math.max(0.01, tx.end - tx.start);
    const localT = clamp(time - tx.start, 0, dur);
    const style = tx.style;

    let alpha = 1;
    let popScale = 1;
    if (style.animation === 'fade') {
      const fade = Math.min(0.22, dur * 0.25);
      if (localT < fade) alpha = 0.25 + (localT / fade) * 0.75;
      else if (dur - localT < fade) alpha = 0.25 + ((dur - localT) / fade) * 0.75;
    } else if (style.animation === 'pop') {
      const pop = Math.min(0.18, dur * 0.25);
      if (localT < pop) {
        const p = localT / pop;
        popScale = 0.84 + 0.16 * Math.sin((p * Math.PI) / 2);
        alpha = 0.35 + p * 0.65;
      }
    }

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    const fontPx = Math.max(12, Math.round(style.fontSize * scaleFactor));
    const fontStr = `${style.bold ? '800' : '500'} ${fontPx}px ${style.fontFamily}`;
    ctx.font = fontStr;
    ctx.textAlign = style.align;
    ctx.textBaseline = 'middle';

    const maxWidth = width * 0.86;
    const lines = wrapTextLines(ctx, tx.text, fontStr, maxWidth);
    const lineHeight = fontPx * 1.24;
    const totalH = lines.length * lineHeight;

    const cx = style.x * width;
    const cy = style.y * height;

    // Measure widest line for background pill and selection box
    let maxLineW = 0;
    for (const line of lines) {
      maxLineW = Math.max(maxLineW, ctx.measureText(line).width);
    }
    const padX = fontPx * 0.42;
    const padY = fontPx * 0.24;
    const boxW = maxLineW + padX * 2;
    const boxH = totalH + padY * 2;
    const boxX =
      style.align === 'left'
        ? -padX
        : style.align === 'right'
          ? -boxW + padX
          : -boxW / 2;
    const boxY = -boxH / 2;

    if (outTextBounds) {
      outTextBounds.push({
        id: tx.id,
        x: cx + boxX,
        y: cy + boxY,
        width: boxW,
        height: boxH,
      });
    }

    ctx.translate(cx, cy);
    if (popScale !== 1) ctx.scale(popScale, popScale);

    if (style.bgOpacity > 0.01) {
      ctx.fillStyle = hexToRgba(style.bgColor, style.bgOpacity);
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, fontPx * 0.22);
      ctx.fill();
    }

    const startY = -totalH / 2 + lineHeight / 2;
    for (let i = 0; i < lines.length; i++) {
      const ly = startY + i * lineHeight;
      if (style.strokeWidth > 0) {
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeStyle = style.strokeColor;
        ctx.lineWidth = Math.max(1, style.strokeWidth * scaleFactor);
        ctx.strokeText(lines[i], 0, ly);
      }
      ctx.fillStyle = style.color;
      ctx.fillText(lines[i], 0, ly);
    }

    ctx.restore();
  }

  ctx.restore();
}
