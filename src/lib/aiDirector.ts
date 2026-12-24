import {
  ASPECT_RATIOS,
  DEFAULT_TEXT_STYLE,
  FILTER_PRESETS,
  type AIConfig,
  type AspectRatioId,
  type AudioClip,
  type FilterPresetId,
  type TextClip,
  type TimelineProject,
  type VideoClip,
} from '../types/timeline';
import { clamp, roundTime, uid } from './id';

interface AIOutputPlan {
  aspectRatio?: AspectRatioId;
  summary?: string[];
  videoClips?: Array<{
    assetId: string;
    sourceStart: number;
    sourceEnd: number;
    speed?: number;
    volume?: number;
    muted?: boolean;
    filter?: FilterPresetId;
    fadeIn?: number;
    fadeOut?: number;
    kenBurns?: 'none' | 'zoom-in' | 'zoom-out';
  }>;
  textClips?: Array<{
    text: string;
    start: number;
    end: number;
    y?: number;
    color?: string;
    fontSize?: number;
  }>;
  audioClip?: {
    assetId: string;
    volume?: number;
    fadeIn?: number;
    fadeOut?: number;
  } | null;
}

function buildSystemPrompt(): string {
  return `Bạn là AI Director cho trình chỉnh sửa video siêu nhẹ ClipMini Studio.
Hãy nhận danh sách media (assets), timeline hiện tại và yêu cầu của người dùng, sau đó trả về DUY NHẤT một JSON hợp lệ (không markdown, không giải thích ngoài JSON) theo cấu trúc:
{
  "aspectRatio": "9:16" | "16:9" | "1:1" | "4:5",
  "summary": ["mô tả ngắn tiếng Việt các chỉnh sửa đã thực hiện"],
  "videoClips": [
    {
      "assetId": "id có thật trong danh sách assets",
      "sourceStart": 0,
      "sourceEnd": 4.5,
      "speed": 1,
      "volume": 1,
      "muted": false,
      "filter": "none" | "vivid" | "warm" | "cool" | "bw" | "vintage" | "cinematic",
      "fadeIn": 0.2,
      "fadeOut": 0.2,
      "kenBurns": "none" | "zoom-in" | "zoom-out"
    }
  ],
  "textClips": [
    { "text": "Tiêu đề/phụ đề ngắn gọn tiếng Việt", "start": 0, "end": 3, "y": 0.22, "color": "#FFD400", "fontSize": 62 }
  ],
  "audioClip": { "assetId": "id audio có thật", "volume": 0.35, "fadeIn": 0.3, "fadeOut": 0.8 }
}
Quy tắc bắt buộc:
- Chỉ dùng assetId tồn tại trong danh sách assets.
- sourceStart >= 0, sourceEnd <= duration của asset, sourceEnd > sourceStart.
- Nếu không có asset audio thì đặt "audioClip": null.
- Nếu video có giọng nói (activeRanges), giảm âm lượng nhạc nền xuống 0.18 - 0.3.
- Nếu ghép ảnh/clip theo nhịp (beats), cắt cảnh sát các mốc beats.`;
}

function extractJsonObject(raw: string): AIOutputPlan {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error('AI không trả về JSON hợp lệ.');
  }
  return JSON.parse(cleaned.slice(start, end + 1)) as AIOutputPlan;
}

/**
 * Validate and clamp AI-generated edit plan into a safe TimelineProject.
 */
function applyPlanSafely(base: TimelineProject, plan: AIOutputPlan): TimelineProject {
  const p: TimelineProject = JSON.parse(JSON.stringify(base)) as TimelineProject;
  const assetMap = new Map(p.assets.map((a) => [a.id, a]));

  if (plan.aspectRatio && ASPECT_RATIOS[plan.aspectRatio]) {
    const spec = ASPECT_RATIOS[plan.aspectRatio];
    p.canvas.aspectRatio = plan.aspectRatio;
    p.canvas.width = spec.width;
    p.canvas.height = spec.height;
  }

  let cursor = 0;
  if (Array.isArray(plan.videoClips) && plan.videoClips.length > 0) {
    const validVideoClips: VideoClip[] = [];
    for (const raw of plan.videoClips) {
      const asset = assetMap.get(raw.assetId);
      if (!asset || asset.type === 'audio') continue;
      const maxDur = asset.type === 'image' ? 15 : Math.max(0.5, asset.duration);
      const srcStart = clamp(Number(raw.sourceStart) || 0, 0, Math.max(0, maxDur - 0.25));
      const srcEnd = clamp(Number(raw.sourceEnd) || Math.min(maxDur, srcStart + 3), srcStart + 0.25, maxDur);
      const speed = clamp(Number(raw.speed) || 1, 0.25, 4);
      const dur = (srcEnd - srcStart) / speed;
      const filter: FilterPresetId =
        raw.filter && FILTER_PRESETS[raw.filter] ? raw.filter : 'none';

      validVideoClips.push({
        id: uid('vc'),
        kind: 'video',
        assetId: asset.id,
        start: roundTime(cursor),
        end: roundTime(cursor + dur),
        sourceStart: roundTime(srcStart),
        sourceEnd: roundTime(srcEnd),
        speed: roundTime(speed),
        volume: clamp(raw.volume ?? (asset.type === 'video' ? 1 : 0), 0, 2),
        muted: Boolean(raw.muted ?? asset.type === 'image'),
        fit: 'cover',
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        filter,
        brightness: 1,
        contrast: 1,
        fadeIn: clamp(Number(raw.fadeIn) || 0, 0, 2),
        fadeOut: clamp(Number(raw.fadeOut) || 0, 0, 2),
        kenBurns: raw.kenBurns ?? (asset.type === 'image' ? 'zoom-in' : 'none'),
      });
      cursor += dur;
    }
    const vTrack = p.tracks.find((t) => t.type === 'video');
    if (vTrack && validVideoClips.length > 0) vTrack.clips = validVideoClips;
  } else {
    cursor = p.tracks
      .find((t) => t.type === 'video')
      ?.clips.reduce((m, c) => Math.max(m, c.end), 0) ?? 0;
  }

  const totalDur = Math.max(0.5, roundTime(cursor));

  if (Array.isArray(plan.textClips)) {
    const validText: TextClip[] = plan.textClips
      .filter((t) => typeof t.text === 'string' && t.text.trim().length > 0)
      .map((t) => {
        const start = clamp(Number(t.start) || 0, 0, Math.max(0, totalDur - 0.3));
        const end = clamp(Number(t.end) || start + 2.5, start + 0.3, totalDur + 0.5);
        return {
          id: uid('tx'),
          kind: 'text',
          text: t.text.trim().slice(0, 120),
          start: roundTime(start),
          end: roundTime(end),
          style: {
            ...DEFAULT_TEXT_STYLE,
            color: t.color || '#FFFFFF',
            fontSize: clamp(Number(t.fontSize) || 58, 24, 120),
            y: clamp(Number(t.y) || 0.78, 0.08, 0.92),
            animation: 'pop',
          },
        };
      });
    const tTrack = p.tracks.find((t) => t.type === 'text');
    if (tTrack) tTrack.clips = validText;
  }

  const aTrack = p.tracks.find((t) => t.type === 'audio');
  if (aTrack && plan.audioClip) {
    const asset = assetMap.get(plan.audioClip.assetId);
    if (asset && asset.type === 'audio') {
      const end = roundTime(Math.min(totalDur, asset.duration));
      const clip: AudioClip = {
        id: uid('ac'),
        kind: 'audio',
        assetId: asset.id,
        start: 0,
        end,
        sourceStart: 0,
        sourceEnd: end,
        volume: clamp(Number(plan.audioClip.volume) || 0.45, 0, 2),
        muted: false,
        fadeIn: clamp(Number(plan.audioClip.fadeIn) || 0.3, 0, 3),
        fadeOut: clamp(Number(plan.audioClip.fadeOut) || 0.6, 0, 4),
      };
      aTrack.clips = [clip];
    }
  } else if (aTrack && plan.audioClip === null) {
    aTrack.clips = [];
  }

  return p;
}

export function resolveWorkerBase(config: AIConfig): string {
  const raw = (config.workerUrl || import.meta.env.VITE_WORKER_URL || '').trim();
  return raw.replace(/\/$/, '');
}

export async function runCloudAIDirector(
  project: TimelineProject,
  prompt: string,
  config: AIConfig
): Promise<{ project: TimelineProject; summary: string[] }> {
  if (config.provider !== 'worker' && !config.apiKey.trim()) {
    throw new Error('Vui lòng nhập API Key trong phần cấu hình AI (hoặc chọn Cloudflare Worker / Tự động cục bộ).');
  }

  const compactContext = {
    canvas: project.canvas,
    assets: project.assets.map((a) => ({
      id: a.id,
      type: a.type,
      name: a.name,
      duration: a.duration,
      activeRanges: a.activeRanges?.slice(0, 25),
      beats: a.beats?.slice(0, 35),
    })),
    currentVideoClips:
      project.tracks
        .find((t) => t.type === 'video')
        ?.clips.map((c) =>
          c.kind === 'video'
            ? { assetId: c.assetId, start: c.start, end: c.end, sourceStart: c.sourceStart, sourceEnd: c.sourceEnd, speed: c.speed, filter: c.filter }
            : null
        )
        .filter(Boolean) || [],
    currentTextClips:
      project.tracks
        .find((t) => t.type === 'text')
        ?.clips.map((c) => (c.kind === 'text' ? { text: c.text, start: c.start, end: c.end } : null))
        .filter(Boolean) || [],
  };

  const userMessage = `Dữ liệu dự án:\n${JSON.stringify(compactContext)}\n\nYêu cầu chỉnh sửa:\n${prompt}`;

  let rawText = '';
  if (config.provider === 'worker') {
    const base = resolveWorkerBase(config);
    const model = config.model.trim() || 'gemini-2.5-flash';
    const res = await fetch(`${base}/api/gemini/${encodeURIComponent(model)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: buildSystemPrompt() }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Lỗi Cloudflare Worker (${res.status}): ${errBody.slice(0, 200)}`);
    }
    const data = await res.json();
    rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (config.provider === 'gemini') {
    const model = config.model.trim() || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: buildSystemPrompt() }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Lỗi Gemini API (${res.status}): ${errBody.slice(0, 180)}`);
    }
    const data = await res.json();
    rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const base = (config.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/$/, '');
    const model = config.model.trim() || 'gpt-4o-mini';
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        messages: [
          { role: 'system', content: buildSystemPrompt() },
          { role: 'user', content: userMessage },
        ],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Lỗi AI API (${res.status}): ${errBody.slice(0, 180)}`);
    }
    const data = await res.json();
    rawText = data?.choices?.[0]?.message?.content || '';
  }

  const plan = extractJsonObject(rawText);
  const nextProject = applyPlanSafely(project, plan);
  return {
    project: nextProject,
    summary: Array.isArray(plan.summary) && plan.summary.length > 0
      ? plan.summary
      : ['Đã áp dụng phương án dựng video từ AI Director.'],
  };
}
