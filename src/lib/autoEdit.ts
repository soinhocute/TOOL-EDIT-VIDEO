import {
  ASPECT_RATIOS,
  DEFAULT_TEXT_STYLE,
  SUBTITLE_STYLES,
  type AspectRatioId,
  type AudioClip,
  type FilterPresetId,
  type TextClip,
  type TimelineProject,
  type VideoClip,
} from '../types/timeline';
import { clamp, parseTimeToken, roundTime, uid } from './id';

export type AutoEditPreset =
  | 'smart-prompt'
  | 'remove-silence'
  | 'beat-montage'
  | 'short-tiktok'
  | 'iterative-tweak';

export interface AutoEditResult {
  project: TimelineProject;
  summary: string[];
}

function detectAspectRatio(prompt: string): AspectRatioId | null {
  const p = prompt.toLowerCase();
  if (/(9\s*:\s*16|dọc|tiktok|reels|shorts|story)/.test(p)) return '9:16';
  if (/(16\s*:\s*9|ngang|youtube|landscape)/.test(p)) return '16:9';
  if (/(1\s*:\s*1|vuông|square)/.test(p)) return '1:1';
  if (/(4\s*:\s*5|instagram\s*feed|portrait)/.test(p)) return '4:5';
  return null;
}

function detectFilter(prompt: string): FilterPresetId | null {
  const p = prompt.toLowerCase();
  if (/(đen\s*trắng|black\s*and\s*white|b&w|monochrome)/.test(p)) return 'bw';
  if (/(vintage|cổ\s*điển|retro|film)/.test(p)) return 'vintage';
  if (/(điện\s*ảnh|cinematic|phim)/.test(p)) return 'cinematic';
  if (/(rực\s*rỡ|vivid|tươi|nổi\s*bật)/.test(p)) return 'vivid';
  if (/(ấm\s*áp|warm|vàng\s*ấm)/.test(p)) return 'warm';
  if (/(mát\s*lạnh|lạnh|cool|xanh\s*lạnh)/.test(p)) return 'cool';
  if (/(màu\s*gốc|bỏ\s*filter|không\s*màu|reset\s*filter)/.test(p)) return 'none';
  return null;
}

function detectTargetDuration(prompt: string): number | null {
  const p = prompt.toLowerCase();
  const mMin = p.match(/(\d+(?:\.\d+)?)\s*(?:phút|min)/);
  if (mMin) return clamp(parseFloat(mMin[1]) * 60, 5, 300);
  const mSec = p.match(/(?:còn|dài|khoảng|tối đa|target)?\s*(\d{1,3})\s*(?:s|giây|sec)\b/);
  if (mSec) return clamp(parseFloat(mSec[1]), 4, 300);
  return null;
}

function extractQuotedText(prompt: string): string | null {
  const m =
    prompt.match(/tiêu\s*đề\s*[:\-]?\s*["'“”]([^"'“”]+)["'“”]/i) ||
    prompt.match(/title\s*[:\-]?\s*["'“”]([^"'“”]+)["'“”]/i) ||
    prompt.match(/["“]([^"”]{2,80})["”]/);
  return m ? m[1].trim() : null;
}

function detectSubtitleStyle(prompt: string) {
  const p = prompt.toLowerCase();
  if (/(chữ\s*vàng|vàng\s*viền\s*đen|tiktok)/.test(p)) return SUBTITLE_STYLES.tiktokYellow.style;
  if (/(neon|tím)/.test(p)) return SUBTITLE_STYLES.neonCyber.style;
  if (/(tối\s*giản|minimal|nền\s*trắng)/.test(p)) return SUBTITLE_STYLES.minimal.style;
  return SUBTITLE_STYLES.cleanWhite.style;
}

function cloneProject(project: TimelineProject): TimelineProject {
  return JSON.parse(JSON.stringify(project)) as TimelineProject;
}

/**
 * Built-in local auto-edit engine (0 MB, works offline without any API key).
 */
export function runLocalAutoEdit(
  inputProject: TimelineProject,
  prompt: string,
  preset: AutoEditPreset = 'smart-prompt'
): AutoEditResult {
  const p = cloneProject(inputProject);
  const lower = prompt.toLowerCase();
  const summary: string[] = [];

  const visualAssets = p.assets.filter((a) => a.type === 'video' || a.type === 'image');
  const audioAssets = p.assets.filter((a) => a.type === 'audio');

  // Ensure tracks exist
  let textTrack = p.tracks.find((t) => t.type === 'text');
  let videoTrack = p.tracks.find((t) => t.type === 'video');
  let audioTrack = p.tracks.find((t) => t.type === 'audio');
  if (!textTrack) {
    textTrack = { id: 't_text', type: 'text', label: 'Chữ / Phụ đề', clips: [] };
    p.tracks.unshift(textTrack);
  }
  if (!videoTrack) {
    videoTrack = { id: 't_video', type: 'video', label: 'Video / Ảnh', clips: [] };
    p.tracks.push(videoTrack);
  }
  if (!audioTrack) {
    audioTrack = { id: 't_audio', type: 'audio', label: 'Nhạc nền', clips: [] };
    p.tracks.push(audioTrack);
  }

  // Iterative tweak mode (modifies existing timeline without rebuilding from scratch)
  const looksIterative =
    preset === 'iterative-tweak' ||
    (videoTrack.clips.length > 0 &&
      /(giảm\s*nhạc|tăng\s*nhạc|nhạc\s*nền|cắt\s*bỏ\s*đoạn|xóa\s*đoạn|đổi\s*màu|filter|đổi\s*sang|cỡ\s*chữ|chữ\s*to|chữ\s*nhỏ|tăng\s*tốc|chậm\s*lại)/.test(
        lower
      ) &&
      !/(dựng\s*lại|tạo\s*mới|từ\s*đầu)/.test(lower));

  if (looksIterative && videoTrack.clips.length > 0) {
    const ratio = detectAspectRatio(prompt);
    if (ratio) {
      p.canvas.aspectRatio = ratio;
      p.canvas.width = ASPECT_RATIOS[ratio].width;
      p.canvas.height = ASPECT_RATIOS[ratio].height;
      summary.push(`Đổi tỷ lệ khung hình sang ${ratio}`);
    }

    const filter = detectFilter(prompt);
    if (filter) {
      videoTrack.clips = videoTrack.clips.map((c) =>
        c.kind === 'video' ? { ...c, filter } : c
      );
      summary.push(`Áp dụng bộ lọc màu "${filter}" cho toàn bộ video`);
    }

    // Music volume adjustment
    const volMatch = lower.match(/(?:nhạc|âm\s*thanh|audio).*?(\d{1,3})\s*%/);
    if (volMatch) {
      const vol = clamp(parseInt(volMatch[1], 10) / 100, 0, 2);
      audioTrack.clips = audioTrack.clips.map((c) =>
        c.kind === 'audio' ? { ...c, volume: roundTime(vol) } : c
      );
      summary.push(`Đặt âm lượng nhạc nền = ${Math.round(vol * 100)}%`);
    } else if (/giảm\s*nhạc/.test(lower)) {
      audioTrack.clips = audioTrack.clips.map((c) =>
        c.kind === 'audio' ? { ...c, volume: roundTime(clamp(c.volume * 0.55, 0.1, 2)) } : c
      );
      summary.push('Giảm âm lượng nhạc nền');
    } else if (/tăng\s*nhạc/.test(lower)) {
      audioTrack.clips = audioTrack.clips.map((c) =>
        c.kind === 'audio' ? { ...c, volume: roundTime(clamp(c.volume * 1.4, 0.1, 2)) } : c
      );
      summary.push('Tăng âm lượng nhạc nền');
    }

    // Cut range e.g. "cắt bỏ đoạn 0:05-0:10" or "xóa từ 5s đến 8s"
    const cutMatch = lower.match(
      /(?:cắt\s*bỏ|xóa|bỏ).*?(\d+:\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:s|giây)?)\s*(?:-|đến|tới)\s*(\d+:\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:s|giây)?)/
    );
    if (cutMatch) {
      const cutStart = parseTimeToken(cutMatch[1]);
      const cutEnd = parseTimeToken(cutMatch[2]);
      if (cutStart !== null && cutEnd !== null && cutEnd > cutStart) {
        const nextClips: VideoClip[] = [];
        const cutLen = cutEnd - cutStart;
        for (const raw of videoTrack.clips) {
          if (raw.kind !== 'video') continue;
          if (raw.end <= cutStart) {
            nextClips.push(raw);
          } else if (raw.start >= cutEnd) {
            nextClips.push({
              ...raw,
              start: roundTime(raw.start - cutLen),
              end: roundTime(raw.end - cutLen),
            });
          } else {
            // Overlapping
            if (raw.start < cutStart) {
              const keepDur = cutStart - raw.start;
              nextClips.push({
                ...raw,
                end: roundTime(cutStart),
                sourceEnd: roundTime(raw.sourceStart + keepDur * raw.speed),
              });
            }
            if (raw.end > cutEnd) {
              const offsetIn = (cutEnd - raw.start) * raw.speed;
              nextClips.push({
                ...raw,
                id: uid('vc'),
                start: roundTime(cutStart),
                end: roundTime(raw.end - cutLen),
                sourceStart: roundTime(raw.sourceStart + offsetIn),
              });
            }
          }
        }
        videoTrack.clips = nextClips;
        summary.push(`Đã cắt bỏ đoạn ${cutStart.toFixed(1)}s → ${cutEnd.toFixed(1)}s và nối khít`);
      }
    }

    // Speed adjustment
    if (/(nhanh\s*hơn|tăng\s*tốc)/.test(lower)) {
      let cursor = 0;
      videoTrack.clips = videoTrack.clips.map((c) => {
        if (c.kind !== 'video') return c;
        const speed = clamp(roundTime(c.speed * 1.2), 0.5, 3);
        const dur = Math.max(0.3, (c.sourceEnd - c.sourceStart) / speed);
        const updated: VideoClip = {
          ...c,
          speed,
          start: roundTime(cursor),
          end: roundTime(cursor + dur),
        };
        cursor += dur;
        return updated;
      });
      summary.push('Tăng tốc độ phát thêm ~20%');
    } else if (/(chậm\s*lại|giảm\s*tốc)/.test(lower)) {
      let cursor = 0;
      videoTrack.clips = videoTrack.clips.map((c) => {
        if (c.kind !== 'video') return c;
        const speed = clamp(roundTime(c.speed * 0.8), 0.5, 3);
        const dur = Math.max(0.3, (c.sourceEnd - c.sourceStart) / speed);
        const updated: VideoClip = {
          ...c,
          speed,
          start: roundTime(cursor),
          end: roundTime(cursor + dur),
        };
        cursor += dur;
        return updated;
      });
      summary.push('Giảm tốc độ phát khoảng 20%');
    }

    // Text size / style tweaks
    if (/(chữ\s*to|tăng\s*cỡ\s*chữ|to\s*hơn)/.test(lower)) {
      textTrack.clips = textTrack.clips.map((c) =>
        c.kind === 'text'
          ? { ...c, style: { ...c.style, fontSize: clamp(c.style.fontSize + 12, 24, 130) } }
          : c
      );
      summary.push('Tăng kích cỡ chữ / phụ đề');
    } else if (/(chữ\s*nhỏ|giảm\s*cỡ\s*chữ|nhỏ\s*hơn)/.test(lower)) {
      textTrack.clips = textTrack.clips.map((c) =>
        c.kind === 'text'
          ? { ...c, style: { ...c.style, fontSize: clamp(c.style.fontSize - 10, 24, 130) } }
          : c
      );
      summary.push('Giảm kích cỡ chữ / phụ đề');
    }

    if (/(chữ\s*vàng|vàng\s*viền\s*đen)/.test(lower)) {
      textTrack.clips = textTrack.clips.map((c) =>
        c.kind === 'text'
          ? { ...c, style: { ...c.style, ...SUBTITLE_STYLES.tiktokYellow.style } }
          : c
      );
      summary.push('Đổi kiểu phụ đề sang Vàng viền đen TikTok');
    }

    const quoted = extractQuotedText(prompt);
    if (quoted) {
      const tx: TextClip = {
        id: uid('tx'),
        kind: 'text',
        text: quoted,
        start: 0,
        end: Math.min(3.2, Math.max(1.5, videoTrack.clips.reduce((m, c) => Math.max(m, c.end), 3))),
        style: {
          ...DEFAULT_TEXT_STYLE,
          ...detectSubtitleStyle(prompt),
          fontSize: 68,
          y: 0.22,
        },
      };
      textTrack.clips = [...textTrack.clips, tx];
      summary.push(`Thêm tiêu đề "${quoted}"`);
    }

    if (summary.length === 0) {
      summary.push('Không phát hiện thay đổi cụ thể trong yêu cầu. Bạn có thể ghi rõ hơn (vd: "giảm nhạc 20%", "đổi sang 9:16", "cắt bỏ đoạn 0:05-0:10").');
    }
    return { project: p, summary };
  }

  // Full Auto-Edit build mode
  if (visualAssets.length === 0) {
    return {
      project: p,
      summary: ['Hãy tải lên ít nhất 1 video hoặc ảnh (hoặc bấm "Tạo gói Demo") trước khi tự động dựng.'],
    };
  }

  const ratio = detectAspectRatio(prompt) ?? (preset === 'short-tiktok' ? '9:16' : p.canvas.aspectRatio);
  p.canvas.aspectRatio = ratio;
  p.canvas.width = ASPECT_RATIOS[ratio].width;
  p.canvas.height = ASPECT_RATIOS[ratio].height;
  summary.push(`Khung hình ${ratio} (${p.canvas.width}×${p.canvas.height})`);

  const filter =
    detectFilter(prompt) ?? (preset === 'short-tiktok' ? 'vivid' : 'none');
  const wantsSilenceCut =
    preset === 'remove-silence' || /(im\s*lặng|khoảng\s*lặng|silence|gọn|nói\s*chuyện)/.test(lower);
  const wantsBeatSync =
    preset === 'beat-montage' ||
    /(nhạc|beat|nhịp|montage|nhanh|chuyển\s*cảnh|reel|slide)/.test(lower) ||
    visualAssets.every((a) => a.type === 'image');
  const targetDur =
    detectTargetDuration(prompt) ?? (preset === 'short-tiktok' ? 30 : null);
  const speedBoost = /(nhanh|năng\s*động|sôi\s*động|fast)/.test(lower) ? 1.15 : 1.0;

  const musicAsset = audioAssets[0] || null;
  const newVideoClips: VideoClip[] = [];
  let cursor = 0;

  if (wantsSilenceCut && visualAssets.some((a) => a.type === 'video' && a.activeRanges?.length)) {
    let trimmedSilenceCount = 0;
    for (const asset of visualAssets) {
      if (asset.type === 'video' && asset.activeRanges && asset.activeRanges.length > 0) {
        for (const seg of asset.activeRanges) {
          const srcLen = Math.max(0.3, seg.end - seg.start);
          const tlLen = srcLen / speedBoost;
          newVideoClips.push({
            id: uid('vc'),
            kind: 'video',
            assetId: asset.id,
            start: roundTime(cursor),
            end: roundTime(cursor + tlLen),
            sourceStart: roundTime(seg.start),
            sourceEnd: roundTime(seg.end),
            speed: speedBoost,
            volume: 1,
            muted: false,
            fit: 'cover',
            scale: 1,
            offsetX: 0,
            offsetY: 0,
            filter,
            brightness: 1,
            contrast: 1,
            fadeIn: cursor === 0 ? 0.2 : 0,
            fadeOut: 0,
            kenBurns: 'none',
          });
          cursor += tlLen;
          if (targetDur && cursor >= targetDur) break;
        }
        trimmedSilenceCount++;
      } else {
        const dur = asset.type === 'image' ? 3 : asset.duration / speedBoost;
        newVideoClips.push({
          id: uid('vc'),
          kind: 'video',
          assetId: asset.id,
          start: roundTime(cursor),
          end: roundTime(cursor + dur),
          sourceStart: 0,
          sourceEnd: roundTime(asset.type === 'image' ? dur : asset.duration),
          speed: asset.type === 'image' ? 1 : speedBoost,
          volume: 1,
          muted: false,
          fit: 'cover',
          scale: 1,
          offsetX: 0,
          offsetY: 0,
          filter,
          brightness: 1,
          contrast: 1,
          fadeIn: 0.15,
          fadeOut: 0.15,
          kenBurns: asset.type === 'image' ? 'zoom-in' : 'none',
        });
        cursor += dur;
      }
      if (targetDur && cursor >= targetDur) break;
    }
    summary.push(
      `Tự cắt khoảng lặng từ ${trimmedSilenceCount} video bằng phân tích âm thanh Web Audio (${newVideoClips.length} đoạn)`
    );
  } else if (wantsBeatSync && musicAsset && (musicAsset.beats?.length || 0) >= 3) {
    // Build beat-synced montage cuts aligned to real audio peaks
    const rawBeats = musicAsset.beats!.filter((b) => b >= 0.4);
    const maxLen = targetDur ? Math.min(targetDur, musicAsset.duration) : musicAsset.duration;
    // Choose comfortable cut spacing (every ~2-4 beats so clips are ~1.8s-3.5s)
    const cutPoints: number[] = [0];
    let last = 0;
    for (const b of rawBeats) {
      if (b > maxLen - 0.8) break;
      if (b - last >= 1.8) {
        cutPoints.push(roundTime(b));
        last = b;
      }
    }
    cutPoints.push(roundTime(maxLen));

    let assetIdx = 0;
    for (let i = 0; i < cutPoints.length - 1; i++) {
      const start = cutPoints[i];
      const end = cutPoints[i + 1];
      const segDur = roundTime(end - start);
      if (segDur < 0.4) continue;
      const asset = visualAssets[assetIdx % visualAssets.length];
      assetIdx++;

      const srcStart =
        asset.type === 'video' && asset.duration > segDur + 0.5
          ? roundTime((assetIdx * 1.1) % Math.max(0.2, asset.duration - segDur))
          : 0;

      newVideoClips.push({
        id: uid('vc'),
        kind: 'video',
        assetId: asset.id,
        start,
        end,
        sourceStart: srcStart,
        sourceEnd: roundTime(asset.type === 'image' ? segDur : Math.min(asset.duration, srcStart + segDur)),
        speed: 1,
        volume: asset.type === 'video' ? 0.25 : 0,
        muted: asset.type === 'image',
        fit: 'cover',
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        filter,
        brightness: 1,
        contrast: 1,
        fadeIn: i === 0 ? 0.2 : 0,
        fadeOut: i === cutPoints.length - 2 ? 0.35 : 0,
        kenBurns: i % 2 === 0 ? 'zoom-in' : 'zoom-out',
      });
    }
    cursor = cutPoints[cutPoints.length - 1];
    summary.push(`Đồng bộ ${newVideoClips.length} cảnh cắt theo nhịp beat của "${musicAsset.name}"`);
  } else {
    // Clean sequential smart trim
    const perClipTarget = targetDur ? targetDur / visualAssets.length : null;
    for (let i = 0; i < visualAssets.length; i++) {
      const asset = visualAssets[i];
      const rawDur = asset.type === 'image' ? 3.2 : asset.duration;
      const srcDur = perClipTarget ? Math.min(rawDur, perClipTarget * speedBoost) : rawDur;
      const tlDur = Math.max(0.8, asset.type === 'image' ? srcDur : srcDur / speedBoost);
      newVideoClips.push({
        id: uid('vc'),
        kind: 'video',
        assetId: asset.id,
        start: roundTime(cursor),
        end: roundTime(cursor + tlDur),
        sourceStart: 0,
        sourceEnd: roundTime(srcDur),
        speed: asset.type === 'image' ? 1 : speedBoost,
        volume: asset.type === 'video' ? 1 : 0,
        muted: asset.type === 'image',
        fit: 'cover',
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        filter,
        brightness: 1,
        contrast: 1,
        fadeIn: i === 0 ? 0.25 : 0.1,
        fadeOut: i === visualAssets.length - 1 ? 0.35 : 0,
        kenBurns: asset.type === 'image' ? (i % 2 === 0 ? 'zoom-in' : 'zoom-out') : 'none',
      });
      cursor += tlDur;
      if (targetDur && cursor >= targetDur) break;
    }
    summary.push(`Sắp xếp ${newVideoClips.length} clip nối tiếp${targetDur ? ` (~${Math.round(cursor)}s)` : ''}`);
  }

  videoTrack.clips = newVideoClips;

  // Audio track auto-fit & ducking
  const totalDur = roundTime(Math.max(0.5, cursor));
  if (musicAsset) {
    const hasSpeechVideo = visualAssets.some((a) => a.type === 'video' && (a.activeRanges?.length || 0) > 0);
    const vol = hasSpeechVideo && !wantsBeatSync ? 0.22 : 0.78;
    const audioClip: AudioClip = {
      id: uid('ac'),
      kind: 'audio',
      assetId: musicAsset.id,
      start: 0,
      end: roundTime(Math.min(totalDur, musicAsset.duration)),
      sourceStart: 0,
      sourceEnd: roundTime(Math.min(totalDur, musicAsset.duration)),
      volume: vol,
      muted: false,
      fadeIn: 0.35,
      fadeOut: 0.8,
    };
    audioTrack.clips = [audioClip];
    summary.push(`Ghép nhạc nền "${musicAsset.name}" (âm lượng ${Math.round(vol * 100)}%, fade in/out)`);
  }

  // Title hook & optional subtitles (non-overlapping sequentially on the Text track)
  const newTextClips: TextClip[] = [];
  const subStyle = detectSubtitleStyle(prompt);
  const titleText = extractQuotedText(prompt);
  let titleEnd = 0;
  if (titleText || preset === 'short-tiktok' || /(tiêu\s*đề|intro|hook)/.test(lower)) {
    const displayTitle = titleText || p.name || 'Điểm nhấn video';
    const firstClipEnd = newVideoClips[0]?.end ?? 2.6;
    titleEnd = roundTime(Math.min(Math.max(1.8, firstClipEnd), 2.8, totalDur));
    newTextClips.push({
      id: uid('tx'),
      kind: 'text',
      text: displayTitle,
      start: 0,
      end: titleEnd,
      style: {
        ...DEFAULT_TEXT_STYLE,
        ...subStyle,
        fontSize: 68,
        y: 0.24,
        animation: 'pop',
      },
    });
    summary.push(`Tạo tiêu đề mở đầu: "${displayTitle}"`);
  }

  if (/(phụ\s*đề|sub|caption)/.test(lower) && textTrack.clips.length === 0) {
    // Seed non-overlapping caption cues aligned with video clips right after the title hook
    const eligibleClips = newVideoClips.filter((vc) => vc.end > titleEnd + 0.35).slice(0, 6);
    eligibleClips.forEach((vc, idx) => {
      const start = roundTime(Math.max(vc.start, titleEnd));
      const end = roundTime(Math.min(vc.end, start + 3.2));
      if (end - start < 0.4) return;
      newTextClips.push({
        id: uid('tx'),
        kind: 'text',
        text: idx === 0 ? 'Bắt đầu với điểm nhấn chính!' : `Đoạn ${idx + 1}: Chỉnh sửa phụ đề tại đây`,
        start,
        end,
        style: {
          ...DEFAULT_TEXT_STYLE,
          ...subStyle,
          fontSize: 54,
          y: 0.78,
          animation: 'fade',
        },
      });
    });
    if (eligibleClips.length > 0) {
      summary.push(`Tạo ${eligibleClips.length} khung phụ đề mẫu theo từng cảnh (không chồng lấn)`);
    }
  }

  if (newTextClips.length > 0) {
    textTrack.clips = newTextClips;
  }
  if (filter !== 'none') {
    summary.push(`Áp dụng tone màu: ${filter}`);
  }

  return { project: p, summary };
}
