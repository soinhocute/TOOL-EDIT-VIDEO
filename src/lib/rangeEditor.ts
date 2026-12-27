import type {
  AIConfig,
  OverlayClip,
  TextClip,
  TimelineProject,
  VideoClip,
} from '../types/timeline';
import { clamp, parseTimeToken, roundTime, uid } from './id';
import { syncMusicToVideoTrack } from './transcript';

export interface RangeCutInstruction {
  start: number;
  end: number;
  /** 'remove' cuts and ripple-joins left+right; 'replace' inserts an image right into [start, end] */
  mode: 'remove' | 'replace';
  replaceAssetId?: string;
}

/**
 * Parses Vietnamese / English natural prompts containing time ranges such as:
 *   "cắt đoạn từ giây 14-18 và nối lại"
 *   "xóa 0:14 đến 0:18"
 *   "bỏ đoạn 14s-18s rồi chèn ảnh vào chỗ đó"
 */
export function parseRangePromptLocal(
  prompt: string,
  defaultReplaceAssetId?: string
): { ranges: Array<{ start: number; end: number }>; mode: 'remove' | 'replace' } {
  const lower = prompt.toLowerCase();
  const wantsReplace = /(chèn\s*ảnh|thay\s*bằng\s*ảnh|thay\s*thế|đặt\s*ảnh|insert\s*image|replace)/.test(
    lower
  );

  const re =
    /(\d+:\d+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:s|giây|sec)?\s*(?:-|–|—|đến|tới|to)\s*(\d+:\d+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:s|giây|sec)?/gi;

  const ranges: Array<{ start: number; end: number }> = [];
  for (const m of lower.matchAll(re)) {
    const s = parseTimeToken(m[1]);
    const e = parseTimeToken(m[2]);
    if (s !== null && e !== null && e > s + 0.05) {
      ranges.push({ start: roundTime(s), end: roundTime(e) });
    }
  }

  return {
    ranges,
    mode: wantsReplace && defaultReplaceAssetId ? 'replace' : 'remove',
  };
}

/**
 * Uses Cloud AI (CF Worker / Gemini / OpenAI) to extract precise cut/replace ranges from any prompt.
 */
export async function parseRangePromptAI(
  project: TimelineProject,
  prompt: string,
  config: AIConfig,
  fallbackImageAssetId?: string
): Promise<{ ranges: Array<{ start: number; end: number }>; mode: 'remove' | 'replace'; replaceAssetId?: string; reason?: string }> {
  const vTrack = project.tracks.find((t) => t.type === 'video');
  const totalDur = vTrack ? vTrack.clips.reduce((m, c) => Math.max(m, c.end), 0) : 0;
  const images = project.assets.filter((a) => a.type === 'image').map((a) => ({ id: a.id, name: a.name }));

  const sys = `Bạn là AI cắt ghép video chính xác theo mốc thời gian.
Dựa vào yêu cầu người dùng và thời lượng timeline (${totalDur.toFixed(1)}s), hãy trả về DUY NHẤT JSON:
{
  "ranges": [{"start": 14, "end": 18}],
  "mode": "remove" | "replace",
  "replaceAssetId": "id ảnh nếu mode=replace, hoặc null",
  "reason": "tóm tắt ngắn tiếng Việt"
}
Quy tắc:
- Nếu người dùng nói "chèn ảnh" / "thay bằng ảnh", đặt mode = "replace".
- Nếu người dùng nói "cắt bỏ" / "xóa" / "nối lại", đặt mode = "remove".
- 0 <= start < end <= ${Math.max(1, totalDur).toFixed(1)}.`;

  const userMsg = `Ảnh có sẵn: ${JSON.stringify(images)}\nYêu cầu: ${prompt}`;

  let raw = '';
  if (config.provider === 'worker') {
    const base = (config.workerUrl || import.meta.env.VITE_WORKER_URL || '').trim().replace(/\/$/, '');
    const model = config.model.trim() || 'gemini-2.5-flash';
    const res = await fetch(`${base}/api/gemini/${encodeURIComponent(model)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: userMsg }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Lỗi Worker AI (${res.status})`);
    const data = await res.json();
    raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (config.provider === 'gemini' && config.apiKey.trim()) {
    const model = config.model.trim() || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: userMsg }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Lỗi Gemini API (${res.status})`);
    const data = await res.json();
    raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const local = parseRangePromptLocal(prompt, fallbackImageAssetId);
    return { ...local, replaceAssetId: fallbackImageAssetId };
  }

  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s === -1 || e === -1) {
    const local = parseRangePromptLocal(prompt, fallbackImageAssetId);
    return { ...local, replaceAssetId: fallbackImageAssetId };
  }
  const parsed = JSON.parse(cleaned.slice(s, e + 1)) as {
    ranges?: Array<{ start: number; end: number }>;
    mode?: 'remove' | 'replace';
    replaceAssetId?: string | null;
    reason?: string;
  };
  const validRanges = (parsed.ranges || [])
    .map((r) => ({
      start: clamp(roundTime(Number(r.start) || 0), 0, Math.max(0, totalDur - 0.1)),
      end: clamp(roundTime(Number(r.end) || 0), 0, totalDur),
    }))
    .filter((r) => r.end > r.start + 0.1);

  return {
    ranges: validRanges,
    mode: parsed.mode === 'replace' ? 'replace' : 'remove',
    replaceAssetId: parsed.replaceAssetId || fallbackImageAssetId,
    reason: parsed.reason,
  };
}

/**
 * Splits the video track precisely at [cutStart, cutEnd], removes that middle section, and either:
 *  - mode = 'remove': ripple-joins the left and right segments seamlessly (and shifts captions/overlays!)
 *  - mode = 'replace': inserts the selected image cleanly into [cutStart, cutEnd] (keeping video sync!)
 */
export function applyRangeCutOrReplace(
  inputProject: TimelineProject,
  instruction: {
    ranges: Array<{ start: number; end: number }>;
    mode: 'remove' | 'replace';
    replaceAssetId?: string;
    syncMusic?: boolean;
    shiftCaptions?: boolean;
    autoPunchZoom?: boolean;
  }
): { project: TimelineProject; summary: string[] } {
  const {
    ranges,
    mode,
    replaceAssetId,
    syncMusic = true,
    shiftCaptions = true,
    autoPunchZoom = false,
  } = instruction;

  let next: TimelineProject = JSON.parse(JSON.stringify(inputProject)) as TimelineProject;
  const vTrack = next.tracks.find((t) => t.type === 'video');
  if (!vTrack || vTrack.clips.length === 0) {
    return { project: next, summary: ['Chưa có video nào trên Timeline để cắt.'] };
  }
  if (ranges.length === 0) {
    return { project: next, summary: ['Không tìm thấy mốc thời gian cần cắt (ví dụ: 14-18s).'] };
  }

  // Merge & sort cut ranges
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of sorted) {
    if (merged.length === 0 || r.start > merged[merged.length - 1].end) {
      merged.push({ ...r });
    } else {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, r.end);
    }
  }

  const summary: string[] = [];
  const replaceAsset =
    mode === 'replace' && replaceAssetId
      ? next.assets.find((a) => a.id === replaceAssetId)
      : undefined;

  if (mode === 'replace' && !replaceAsset) {
    return {
      project: next,
      summary: ['Hãy chọn 1 hình ảnh trong danh sách để chèn vào đoạn đã cắt!'],
    };
  }

  // Apply cuts one-by-one from END to START so earlier timestamps stay valid!
  const reversed = [...merged].reverse();

  for (const cut of reversed) {
    const cutStart = roundTime(Math.max(0, cut.start));
    const cutEnd = roundTime(cut.end);
    const cutLen = roundTime(cutEnd - cutStart);
    if (cutLen < 0.1) continue;

    const outVideo: VideoClip[] = [];
    for (const raw of vTrack.clips) {
      if (raw.kind !== 'video') continue;
      if (raw.end <= cutStart) {
        outVideo.push(raw);
      } else if (raw.start >= cutEnd) {
        outVideo.push(
          mode === 'remove'
            ? {
                ...raw,
                start: roundTime(raw.start - cutLen),
                end: roundTime(raw.end - cutLen),
              }
            : raw
        );
      } else {
        // Clip intersects [cutStart, cutEnd] -> split accurately at BOTH ends!
        if (raw.start < cutStart - 0.05) {
          const leftDur = cutStart - raw.start;
          outVideo.push({
            ...raw,
            id: uid('vc'),
            end: cutStart,
            sourceEnd: roundTime(raw.sourceStart + leftDur * raw.speed),
            fadeOut: 0,
          });
        }

        // Insert replacement image right in the slot if mode === 'replace'
        if (mode === 'replace' && replaceAsset && !outVideo.some((c) => c.start === cutStart && c.end === cutEnd)) {
          outVideo.push({
            id: uid('vc'),
            kind: 'video',
            assetId: replaceAsset.id,
            start: cutStart,
            end: cutEnd,
            sourceStart: 0,
            sourceEnd: cutLen,
            speed: 1,
            volume: 0,
            muted: true,
            fit: raw.fit === 'blur' ? 'blur' : 'cover',
            scale: 1,
            offsetX: 0,
            offsetY: 0,
            filter: 'none',
            brightness: 1,
            contrast: 1,
            fadeIn: 0.15,
            fadeOut: 0.15,
            kenBurns: 'zoom-in',
            transition: 'fade',
            transitionDuration: 0.25,
          });
        }

        if (raw.end > cutEnd + 0.05) {
          const skipSrc = (cutEnd - raw.start) * raw.speed;
          const nextStart = mode === 'remove' ? cutStart : cutEnd;
          const nextEnd = mode === 'remove' ? roundTime(raw.end - cutLen) : raw.end;
          outVideo.push({
            ...raw,
            id: uid('vc'),
            start: nextStart,
            end: nextEnd,
            sourceStart: roundTime(raw.sourceStart + skipSrc),
            scale: autoPunchZoom && mode === 'remove' ? roundTime(raw.scale * 1.1) : raw.scale,
            fadeIn: 0,
          });
        }
      }
    }

    vTrack.clips = outVideo.sort((a, b) => a.start - b.start);

    // Ripple-shift text captions & overlays when removing a range
    if (mode === 'remove' && shiftCaptions) {
      for (const track of next.tracks) {
        if (track.type !== 'text' && track.type !== 'overlay') continue;
        const shifted: Array<TextClip | OverlayClip> = [];
        for (const c of track.clips) {
          if (c.kind !== 'text' && c.kind !== 'overlay') continue;
          if (c.end <= cutStart) {
            shifted.push(c);
          } else if (c.start >= cutEnd) {
            shifted.push({
              ...c,
              start: roundTime(c.start - cutLen),
              end: roundTime(c.end - cutLen),
            });
          } else if (c.start < cutStart && c.end > cutEnd) {
            shifted.push({ ...c, end: roundTime(c.end - cutLen) });
          } else if (c.start < cutStart) {
            shifted.push({ ...c, end: cutStart });
          } else if (c.end > cutEnd) {
            shifted.push({ ...c, start: cutStart, end: roundTime(c.end - cutLen) });
          }
          // Clips completely inside [cutStart, cutEnd] are cleanly removed
        }
        track.clips = shifted;
      }
    }

    if (mode === 'replace' && replaceAsset) {
      summary.push(
        `Đã cắt bỏ đoạn ${cutStart.toFixed(1)}s → ${cutEnd.toFixed(1)}s và chèn ảnh "${replaceAsset.name}" đúng vào khe đó!`
      );
    } else {
      summary.push(
        `Đã cắt bỏ đoạn ${cutStart.toFixed(1)}s → ${cutEnd.toFixed(1)}s (-${cutLen.toFixed(1)}s) và nối khít 2 đầu video!`
      );
    }
  }

  if (syncMusic) {
    const musicRes = syncMusicToVideoTrack(next);
    next = musicRes.project;
    summary.push(musicRes.message);
  }

  return { project: next, summary };
}
