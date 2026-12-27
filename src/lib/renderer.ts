import {
  FILTER_PRESETS,
  type OverlayClip,
  type TextClip,
  type TimelineProject,
  type VideoClip,
} from '../types/timeline';
import { clamp } from './id';
import { getChromaKeyedCanvas } from './bgRemoval';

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
  return track.clips
    .filter((c): c is OverlayClip => c.kind === 'overlay' && time >= c.start && time < c.end)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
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
  if (clip.saturation !== undefined && Math.abs(clip.saturation - 1) > 0.01) {
    parts.push(`saturate(${clip.saturation.toFixed(2)})`);
  }
  if (clip.warmth !== undefined && Math.abs(clip.warmth) > 0.02) {
    if (clip.warmth > 0) {
      parts.push(`sepia(${(clip.warmth * 0.45).toFixed(2)})`);
    } else {
      parts.push(`hue-rotate(${Math.round(clip.warmth * 28)}deg)`);
    }
  }
  if (clip.hue !== undefined && Math.abs(clip.hue) >= 1) {
    parts.push(`hue-rotate(${Math.round(clip.hue)}deg)`);
  }
  if (clip.blur !== undefined && clip.blur >= 0.2) {
    parts.push(`blur(${clip.blur.toFixed(1)}px)`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function buildOverlayFilterString(ov: OverlayClip): string {
  const base = ov.filter ? FILTER_PRESETS[ov.filter]?.css || 'none' : 'none';
  const parts: string[] = [];
  if (base !== 'none') parts.push(base);
  if (ov.brightness !== undefined && Math.abs(ov.brightness - 1) > 0.01) {
    parts.push(`brightness(${ov.brightness.toFixed(2)})`);
  }
  if (ov.contrast !== undefined && Math.abs(ov.contrast - 1) > 0.01) {
    parts.push(`contrast(${ov.contrast.toFixed(2)})`);
  }
  if (ov.saturation !== undefined && Math.abs(ov.saturation - 1) > 0.01) {
    parts.push(`saturate(${ov.saturation.toFixed(2)})`);
  }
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
    let alpha = vClip.opacity ?? 1;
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

        // Transition animation at clip start
        const trType = vClip.transition || 'none';
        const trDur = clamp(vClip.transitionDuration ?? 0.4, 0.12, Math.min(1.0, clipDur * 0.6));
        let trOffsetX = 0;
        let trOffsetY = 0;
        let trScale = 1;
        let flashAlpha = 0;
        if (trType !== 'none' && localT < trDur) {
          const tp = clamp(localT / trDur, 0, 1);
          const ease = 1 - Math.pow(1 - tp, 3);
          if (trType === 'fade') {
            alpha = Math.min(alpha, clamp(0.15 + ease * 0.85, 0, 1));
          } else if (trType === 'slide-left') {
            trOffsetX = (1 - ease) * width;
          } else if (trType === 'slide-up') {
            trOffsetY = (1 - ease) * height;
          } else if (trType === 'zoom-in') {
            trScale = 1.28 - ease * 0.28;
            alpha = Math.min(alpha, clamp(0.25 + ease * 0.75, 0, 1));
          } else if (trType === 'flash') {
            flashAlpha = (1 - tp) * 0.88;
          }
        }

        // Video VFX (CapCut-style)
        const fx = vClip.effect || 'none';
        let fxOffsetX = 0;
        let fxOffsetY = 0;
        let fxScale = 1;
        if (fx === 'shake') {
          fxOffsetX = Math.sin(time * 42) * width * 0.012;
          fxOffsetY = Math.cos(time * 37) * height * 0.008;
          fxScale = 1.04;
        } else if (fx === 'pulse') {
          fxScale = 1 + 0.045 * Math.pow(Math.sin(time * Math.PI * 2.2), 2);
        }

        const finalScale = vClip.scale * kbScale * trScale * fxScale;
        const drawW = baseW * finalScale;
        const drawH = baseH * finalScale;
        const centerX = width / 2 + vClip.offsetX * width + trOffsetX + fxOffsetX;
        const centerY = height / 2 + vClip.offsetY * height + trOffsetY + fxOffsetY;
        const rotRad = (((vClip.rotation || 0) + (vClip.rotationAngle || 0)) * Math.PI) / 180;
        const sx = vClip.flipH ? -1 : 1;
        const sy = vClip.flipV ? -1 : 1;

        const drawableSource: CanvasImageSource =
          vClip.chromaKey?.enabled
            ? getChromaKeyedCanvas(media, vClip.chromaKey, Math.max(480, Math.min(960, width))) || media
            : media;

        ctx.save();
        ctx.globalAlpha = clamp(alpha, 0, 1);
        const filterStr = buildFilterString(vClip);
        if (filterStr !== 'none') ctx.filter = filterStr;
        ctx.translate(centerX, centerY);
        if (rotRad !== 0) ctx.rotate(rotRad);
        if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
        try {
          ctx.drawImage(drawableSource, -drawW / 2, -drawH / 2, drawW, drawH);
          // Lightweight Glitch RGB horizontal shift overlay
          if (fx === 'glitch' && Math.sin(time * 19) > 0.45) {
            ctx.globalAlpha = 0.28;
            ctx.filter = 'hue-rotate(150deg) saturate(2.5)';
            ctx.drawImage(
              drawableSource,
              -drawW / 2 + width * 0.02,
              -drawH / 2 - height * 0.004,
              drawW,
              drawH
            );
            ctx.filter = 'hue-rotate(-140deg) saturate(2.5)';
            ctx.drawImage(
              drawableSource,
              -drawW / 2 - width * 0.02,
              -drawH / 2 + height * 0.004,
              drawW,
              drawH
            );
          }
        } catch {
          // Video frame not ready yet
        }
        ctx.restore();

        // Post-FX overlays
        if (fx === 'vignette') {
          const vGrad = ctx.createRadialGradient(
            width / 2,
            height / 2,
            Math.min(width, height) * 0.28,
            width / 2,
            height / 2,
            Math.max(width, height) * 0.72
          );
          vGrad.addColorStop(0, 'rgba(0,0,0,0)');
          vGrad.addColorStop(1, 'rgba(0,0,0,0.68)');
          ctx.fillStyle = vGrad;
          ctx.fillRect(0, 0, width, height);
        } else if (fx === 'cinema-bars') {
          const barH = Math.round(height * 0.11);
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, width, barH);
          ctx.fillRect(0, height - barH, width, barH);
        }

        if (flashAlpha > 0.01) {
          ctx.fillStyle = `rgba(255,255,255,${flashAlpha.toFixed(2)})`;
          ctx.fillRect(0, 0, width, height);
        }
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

    const targetW = width * clamp(ov.scale, 0.1, 1.4) * popScale;
    const targetH = targetW * (mh / mw);
    const cx = ov.x * width;
    const cy = ov.y * height;
    const radius = Math.max(0, ov.borderRadius * scaleFactor);
    const rotRad = ((ov.rotation || 0) * Math.PI) / 180;
    const ovSource: CanvasImageSource =
      ov.chromaKey?.enabled
        ? getChromaKeyedCanvas(media, ov.chromaKey, Math.max(480, Math.min(960, width))) || media
        : media;

    if (outTextBounds) {
      outTextBounds.push({
        id: ov.id,
        x: cx - targetW / 2,
        y: cy - targetH / 2,
        width: targetW,
        height: targetH,
      });
    }

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    const ovFilter = buildOverlayFilterString(ov);
    if (ovFilter !== 'none') ctx.filter = ovFilter;
    ctx.translate(cx, cy);
    if (rotRad !== 0) ctx.rotate(rotRad);
    if (ov.flipH || ov.flipV) ctx.scale(ov.flipH ? -1 : 1, ov.flipV ? -1 : 1);
    if (radius > 0) {
      ctx.beginPath();
      ctx.roundRect(-targetW / 2, -targetH / 2, targetW, targetH, radius);
      ctx.clip();
    }
    try {
      ctx.drawImage(ovSource, -targetW / 2, -targetH / 2, targetW, targetH);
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

    const displayText = style.uppercase ? tx.text.toUpperCase() : tx.text;
    const maxWidth = width * 0.86;
    const lines = wrapTextLines(ctx, displayText, fontStr, maxWidth);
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
    if (style.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = Math.max(4, Math.round(fontPx * 0.22));
      ctx.shadowOffsetY = Math.max(2, Math.round(fontPx * 0.07));
    }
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
