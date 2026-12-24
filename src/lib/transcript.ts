import {
  DEFAULT_TEXT_STYLE,
  SUBTITLE_STYLES,
  type AIConfig,
  type AudioClip,
  type MediaAsset,
  type TextClip,
  type TimelineProject,
  type TranscriptSegment,
  type VideoClip,
} from '../types/timeline';
import { clamp, roundTime, uid } from './id';

function encodeWavMono16(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = clamp(samples[i], -1, 1);
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Extract compact mono 16kHz WAV from a video/audio blob in the browser.
 * ~1.9 MB per minute instead of uploading a huge 50 MB video file.
 */
export async function extractCompactWav16k(blob: Blob, maxSeconds = 240): Promise<Blob> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Trình duyệt không hỗ trợ Web Audio API để tách âm thanh.');
  }
  const ctx = new AudioCtx();
  try {
    const ab = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(ab);
    const duration = Math.min(decoded.duration, maxSeconds);
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0, 0, duration);
    const rendered = await offline.startRendering();
    return encodeWavMono16(rendered.getChannelData(0), targetRate);
  } finally {
    ctx.close().catch(() => undefined);
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu âm thanh.'));
    reader.readAsDataURL(blob);
  });
}

function parseJsonArrayFromText(raw: string): Array<{ start: number; end: number; text: string }> {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const s = cleaned.indexOf('[');
  const e = cleaned.lastIndexOf(']');
  if (s === -1 || e === -1) {
    const os = cleaned.indexOf('{');
    const oe = cleaned.lastIndexOf('}');
    if (os !== -1 && oe !== -1) {
      const obj = JSON.parse(cleaned.slice(os, oe + 1)) as { segments?: Array<{ start: number; end: number; text: string }> };
      if (Array.isArray(obj.segments)) return obj.segments;
    }
    throw new Error('Không đọc được danh sách transcript JSON từ AI.');
  }
  return JSON.parse(cleaned.slice(s, e + 1)) as Array<{ start: number; end: number; text: string }>;
}

/**
 * Transcribe a video/audio asset to timestamped Vietnamese segments using Gemini Audio or Whisper (Groq / OpenAI).
 */
export async function transcribeAssetWithAI(
  asset: MediaAsset,
  blob: Blob,
  config: AIConfig
): Promise<TranscriptSegment[]> {
  const workerBase = (config.workerUrl || import.meta.env.VITE_WORKER_URL || '').trim().replace(/\/$/, '');
  const isWorker = config.provider === 'worker';
  const sttMode =
    config.sttProvider && config.sttProvider !== 'auto'
      ? config.sttProvider
      : config.provider === 'gemini' || isWorker
        ? 'gemini'
        : config.baseUrl.toLowerCase().includes('groq')
          ? 'groq'
          : 'openai';

  const apiKey = (config.sttApiKey || config.apiKey || '').trim();
  if (!isWorker && !apiKey) {
    throw new Error(
      'Vui lòng nhập API Key (Gemini hoặc Groq/OpenAI Whisper) hoặc chọn Cloudflare Worker — hoặc dán/nhập file phụ đề .SRT miễn phí.'
    );
  }

  const wavBlob = await extractCompactWav16k(blob, 240);

  // Cloudflare Worker proxy path (no user API key required in browser!)
  if (isWorker) {
    if (sttMode === 'groq' || sttMode === 'openai') {
      const form = new FormData();
      form.append('file', wavBlob, 'audio.wav');
      form.append('model', sttMode === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1');
      form.append('response_format', 'verbose_json');
      form.append('language', 'vi');
      form.append('timestamp_granularities[]', 'segment');

      const res = await fetch(`${workerBase}/api/whisper/transcriptions`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Lỗi Worker Whisper (${res.status}): ${txt.slice(0, 180)}`);
      }
      const data = (await res.json()) as {
        segments?: Array<{ start: number; end: number; text: string }>;
        text?: string;
      };
      if (Array.isArray(data.segments) && data.segments.length > 0) {
        return data.segments
          .filter((seg) => seg.text && seg.text.trim())
          .map((seg) => ({
            id: uid('seg'),
            start: roundTime(clamp(Number(seg.start) || 0, 0, Math.max(0, asset.duration - 0.1))),
            end: roundTime(clamp(Number(seg.end) || seg.start + 1.5, Number(seg.start) + 0.15, asset.duration)),
            text: seg.text.trim(),
          }));
      }
      return data.text?.trim()
        ? [{ id: uid('seg'), start: 0, end: roundTime(asset.duration), text: data.text.trim() }]
        : [];
    }

    // Worker Gemini Audio STT
    const base64 = await blobToBase64(wavBlob);
    const model = config.model.trim() || 'gemini-2.5-flash';
    const prompt = `Hãy nghe đoạn âm thanh này (tổng thời lượng ~${asset.duration.toFixed(1)} giây) và chép lại lời thoại thành từng câu ngắn có mốc thời gian chính xác bằng tiếng Việt.
Trả về DUY NHẤT JSON array dạng:
[{"start": 0.0, "end": 2.4, "text": "..."}, ...]
Không thêm markdown, không giải thích. Giữ nguyên ý chính, con số, giá tiền để dễ cắt sửa.`;
    const res = await fetch(`${workerBase}/api/gemini/${encodeURIComponent(model)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: { mime_type: 'audio/wav', data: base64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Lỗi Worker Gemini STT (${res.status}): ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const items = parseJsonArrayFromText(raw);
    return items
      .filter((it) => it && typeof it.text === 'string' && it.text.trim())
      .map((it) => {
        const start = clamp(Number(it.start) || 0, 0, Math.max(0, asset.duration - 0.1));
        const end = clamp(Number(it.end) || start + 2, start + 0.15, asset.duration);
        return {
          id: uid('seg'),
          start: roundTime(start),
          end: roundTime(end),
          text: it.text.trim(),
        };
      });
  }

  if (sttMode === 'gemini') {
    const base64 = await blobToBase64(wavBlob);
    const model = config.model.trim() || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const prompt = `Hãy nghe đoạn âm thanh này (tổng thời lượng ~${asset.duration.toFixed(1)} giây) và chép lại lời thoại thành từng câu ngắn có mốc thời gian chính xác bằng tiếng Việt.
Trả về DUY NHẤT JSON array dạng:
[{"start": 0.0, "end": 2.4, "text": "..."}, ...]
Không thêm markdown, không giải thích. Giữ nguyên ý chính, con số, giá tiền để dễ cắt sửa.`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: { mime_type: 'audio/wav', data: base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Lỗi Gemini STT (${res.status}): ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const items = parseJsonArrayFromText(raw);
    return items
      .filter((it) => it && typeof it.text === 'string' && it.text.trim())
      .map((it) => {
        const start = clamp(Number(it.start) || 0, 0, Math.max(0, asset.duration - 0.1));
        const end = clamp(Number(it.end) || start + 2, start + 0.15, asset.duration);
        return {
          id: uid('seg'),
          start: roundTime(start),
          end: roundTime(end),
          text: it.text.trim(),
        };
      });
  }

  // Whisper API (Groq / OpenAI compatible)
  const baseUrl =
    sttMode === 'groq'
      ? 'https://api.groq.com/openai/v1'
      : config.baseUrl.trim() || 'https://api.openai.com/v1';
  const model = sttMode === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1';

  const form = new FormData();
  form.append('file', wavBlob, 'audio.wav');
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  form.append('language', 'vi');
  form.append('timestamp_granularities[]', 'segment');

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Lỗi Whisper STT (${res.status}): ${txt.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    segments?: Array<{ start: number; end: number; text: string }>;
    text?: string;
  };
  if (Array.isArray(data.segments) && data.segments.length > 0) {
    return data.segments
      .filter((seg) => seg.text && seg.text.trim())
      .map((seg) => ({
        id: uid('seg'),
        start: roundTime(clamp(Number(seg.start) || 0, 0, Math.max(0, asset.duration - 0.1))),
        end: roundTime(clamp(Number(seg.end) || seg.start + 1.5, Number(seg.start) + 0.15, asset.duration)),
        text: seg.text.trim(),
      }));
  }
  if (data.text?.trim()) {
    return [
      {
        id: uid('seg'),
        start: 0,
        end: roundTime(asset.duration),
        text: data.text.trim(),
      },
    ];
  }
  return [];
}

function parseSrtTime(token: string): number | null {
  const m = token.trim().match(/(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{1,3})/);
  if (!m) return null;
  const h = m[1] ? parseInt(m[1], 10) : 0;
  const min = parseInt(m[2], 10);
  const sec = parseInt(m[3], 10);
  const ms = parseInt(m[4].padEnd(3, '0'), 10);
  return h * 3600 + min * 60 + sec + ms / 1000;
}

/**
 * Offline SRT / VTT parser (0 MB, no API key needed).
 */
export function parseSrtOrVtt(raw: string): TranscriptSegment[] {
  const cleaned = raw.replace(/\r/g, '').replace(/^WEBVTT.*$/im, '').trim();
  if (!cleaned) return [];
  const blocks = cleaned.split(/\n{2,}/);
  const segments: TranscriptSegment[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const [rawStart, rawEnd] = lines[timeIdx].split('-->');
    const start = parseSrtTime(rawStart);
    const end = parseSrtTime(rawEnd);
    const text = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (start !== null && end !== null && end > start && text) {
      segments.push({
        id: uid('seg'),
        start: roundTime(start),
        end: roundTime(end),
        text,
      });
    }
  }
  return segments;
}

/**
 * Local Vietnamese semantic keyword matcher for cutting specific topics offline.
 */
export function findMatchingSegmentIdsLocal(
  segments: TranscriptSegment[],
  query: string
): string[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];

  const matched = new Set<string>();

  // Quoted exact phrases first
  const quotes = Array.from(q.matchAll(/["'“”]([^"'“”]{2,})["'“”]/g)).map((m) =>
    m[1].trim().toLowerCase()
  );
  if (quotes.length > 0) {
    for (const seg of segments) {
      const t = seg.text.toLowerCase();
      if (quotes.some((phrase) => t.includes(phrase))) matched.add(seg.id);
    }
  }

  // Price / money intent
  if (/(giá|tiền|chi\s*phí|bao\s*nhiêu|bán\s*lẻ|price|cost|sale|ưu\s*đãi)/.test(q)) {
    const priceRe =
      /(giá|tiền|nghìn|ngàn|triệu|trăm|đồng|vnđ|vnd|usd|\$|đô|bao nhiêu|giảm giá|khuyến mãi|ưu đãi|sale|voucher|mua|chốt đơn|freeship|đắt|rẻ|\d+\s*k\b|\d+[.,]\d{3})/i;
    for (const seg of segments) {
      if (priceRe.test(seg.text)) matched.add(seg.id);
    }
  }

  // Contact / address / CTA intent
  if (/(liên\s*hệ|sđt|số\s*điện\s*thoại|địa\s*chỉ|zalo|inbox|link|bio|giỏ\s*hàng|cta)/.test(q)) {
    const contactRe =
      /(liên hệ|sđt|số điện thoại|hotline|địa chỉ|zalo|inbox|nhắn tin|link|bio|giỏ hàng|góc trái|follow|comment|bình luận|0\d{8,10})/i;
    for (const seg of segments) {
      if (contactRe.test(seg.text)) matched.add(seg.id);
    }
  }

  // Greeting / intro intent
  if (/(chào|mở\s*đầu|intro|giới\s*thiệu)/.test(q)) {
    const introRe = /(xin chào|hello|hi mọi người|chào mừng|chào các bạn|hôm nay mình)/i;
    for (const seg of segments) {
      if (introRe.test(seg.text)) matched.add(seg.id);
    }
    if (matched.size === 0 && segments.length > 0) matched.add(segments[0].id);
  }

  // Outro intent
  if (/(kết\s*thúc|tạm\s*biệt|outro|cảm\s*ơn)/.test(q)) {
    const outroRe = /(tạm biệt|bye|hẹn gặp lại|cảm ơn|kết thúc)/i;
    for (const seg of segments) {
      if (outroRe.test(seg.text)) matched.add(seg.id);
    }
    if (matched.size === 0 && segments.length > 0) {
      matched.add(segments[segments.length - 1].id);
    }
  }

  // Fallback keyword overlap
  if (matched.size === 0) {
    const stopWords = new Set([
      'xóa', 'xoá', 'cắt', 'bỏ', 'đoạn', 'phần', 'nói', 'về', 'nhân', 'vật', 'của', 'có', 'trong', 'video', 'cho', 'tôi', 'giúp', 'mình', 'các', 'cái', 'những', 'thì', 'là',
    ]);
    const tokens = q
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !stopWords.has(w));
    for (const seg of segments) {
      const t = seg.text.toLowerCase();
      if (tokens.some((tok) => t.includes(tok))) matched.add(seg.id);
    }
  }

  return Array.from(matched);
}

/**
 * Ask Cloud AI (Gemini / OpenAI-compatible) which transcript segments match the user's deletion prompt.
 */
export async function findMatchingSegmentIdsAI(
  segments: TranscriptSegment[],
  query: string,
  config: AIConfig
): Promise<string[]> {
  if (config.provider === 'local' || (config.provider !== 'worker' && !config.apiKey.trim())) {
    return findMatchingSegmentIdsLocal(segments, query);
  }
  const sys = `Bạn là trợ lý biên tập video TikTok.
Người dùng muốn tìm các đoạn thoại CẦN XÓA theo yêu cầu.
Hãy trả về DUY NHẤT JSON array chứa các "id" của câu thoại cần xóa (ví dụ: ["seg_1","seg_4"]). Nếu không có câu nào phù hợp, trả về []. Không giải thích.`;
  const compact = segments.map((s) => ({
    id: s.id,
    start: s.start,
    end: s.end,
    text: s.text,
  }));
  const userMsg = `Yêu cầu cần xóa: ${query}\n\nDanh sách câu thoại:\n${JSON.stringify(compact)}`;

  let raw = '[]';
  if (config.provider === 'worker') {
    const workerBase = (config.workerUrl || import.meta.env.VITE_WORKER_URL || '').trim().replace(/\/$/, '');
    const model = config.model.trim() || 'gemini-2.5-flash';
    const res = await fetch(`${workerBase}/api/gemini/${encodeURIComponent(model)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: userMsg }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Lỗi Worker API (${res.status})`);
    const data = await res.json();
    raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  } else if (config.provider === 'gemini') {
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
    raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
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
        temperature: 0,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: userMsg },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Lỗi AI API (${res.status})`);
    const data = await res.json();
    raw = data?.choices?.[0]?.message?.content || '[]';
  }

  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const s = cleaned.indexOf('[');
  const e = cleaned.lastIndexOf(']');
  if (s === -1 || e === -1) return [];
  const ids = JSON.parse(cleaned.slice(s, e + 1)) as unknown;
  const validSet = new Set(segments.map((seg) => seg.id));
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && validSet.has(id)) : [];
}

/**
 * Automatically fit background music track duration to match total video track duration.
 * - Trims music if longer than video.
 * - Loops/repeats music cleanly if shorter than video.
 * - Applies smooth fade-in / fade-out and ducking when speech is present.
 */
export function syncMusicToVideoTrack(project: TimelineProject): {
  project: TimelineProject;
  message: string;
} {
  const next: TimelineProject = JSON.parse(JSON.stringify(project)) as TimelineProject;
  const vTrack = next.tracks.find((t) => t.type === 'video');
  const aTrack = next.tracks.find((t) => t.type === 'audio');
  if (!vTrack || vTrack.clips.length === 0) {
    return { project: next, message: 'Chưa có video nào trên Timeline để khớp nhạc.' };
  }
  const totalVideoDur = roundTime(vTrack.clips.reduce((m, c) => Math.max(m, c.end), 0));
  if (!aTrack) {
    return { project: next, message: 'Không tìm thấy track nhạc nền.' };
  }

  // Pick existing audio asset or first audio asset in Media library
  const firstClip = aTrack.clips.find((c): c is AudioClip => c.kind === 'audio');
  const audioAsset = firstClip
    ? next.assets.find((a) => a.id === firstClip.assetId)
    : next.assets.find((a) => a.type === 'audio');

  if (!audioAsset || audioAsset.duration <= 0.2) {
    return { project: next, message: 'Chưa có file nhạc nền trong dự án để khớp.' };
  }

  const hasSpeech = next.assets.some(
    (a) => a.type === 'video' && ((a.transcript?.length || 0) > 0 || (a.activeRanges?.length || 0) > 0)
  );
  const volume = firstClip ? firstClip.volume : hasSpeech ? 0.22 : 0.72;
  const musicClips: AudioClip[] = [];
  let cursor = 0;

  while (cursor < totalVideoDur - 0.05) {
    const remaining = totalVideoDur - cursor;
    const chunkDur = roundTime(Math.min(audioAsset.duration, remaining));
    if (chunkDur < 0.15) break;
    const isFirst = cursor === 0;
    const isLast = cursor + chunkDur >= totalVideoDur - 0.1;
    musicClips.push({
      id: uid('ac'),
      kind: 'audio',
      assetId: audioAsset.id,
      start: roundTime(cursor),
      end: roundTime(cursor + chunkDur),
      sourceStart: 0,
      sourceEnd: chunkDur,
      volume,
      muted: false,
      fadeIn: isFirst ? Math.min(0.4, chunkDur * 0.25) : 0.15,
      fadeOut: isLast ? Math.min(0.8, chunkDur * 0.3) : 0.15,
    });
    cursor += chunkDur;
    if (musicClips.length > 20) break;
  }

  aTrack.clips = musicClips;
  return {
    project: next,
    message:
      musicClips.length > 1
        ? `Đã lặp & khớp nhạc nền (${musicClips.length} đoạn) vừa khít ${totalVideoDur.toFixed(1)}s video.`
        : `Đã cắt & khớp nhạc nền vừa khít ${totalVideoDur.toFixed(1)}s video (fade vào/ra).`,
  };
}

/**
 * Rebuild Timeline after removing selected transcript segments:
 * 1. Ripple-cuts removed ranges tightly (no black gaps).
 * 2. Optionally regenerates perfectly synced captions from the remaining sentences.
 * 3. Optionally syncs background music to the new video duration.
 */
export function applyTranscriptCutsAndSync(
  inputProject: TimelineProject,
  assetId: string,
  segments: TranscriptSegment[],
  options: {
    syncMusic?: boolean;
    generateCaptions?: boolean;
    captionStyleKey?: keyof typeof SUBTITLE_STYLES;
    autoPunchZoom?: boolean;
  } = {}
): { project: TimelineProject; summary: string[] } {
  const {
    syncMusic = true,
    generateCaptions = true,
    captionStyleKey = 'tiktokYellow',
    autoPunchZoom = false,
  } = options;
  let next: TimelineProject = JSON.parse(JSON.stringify(inputProject)) as TimelineProject;
  const asset = next.assets.find((a) => a.id === assetId);
  if (!asset) {
    return { project: next, summary: ['Không tìm thấy video cần cắt.'] };
  }

  // Save updated transcript flags back to asset
  asset.transcript = segments.map((s) => ({ ...s }));

  const removedRanges = segments
    .filter((s) => s.removed)
    .map((s) => ({ start: Math.max(0, s.start - 0.05), end: Math.min(asset.duration, s.end + 0.05) }))
    .sort((a, b) => a.start - b.start);

  // Merge overlapping removed ranges
  const mergedRemoved: Array<{ start: number; end: number }> = [];
  for (const r of removedRanges) {
    if (mergedRemoved.length === 0 || r.start > mergedRemoved[mergedRemoved.length - 1].end) {
      mergedRemoved.push({ ...r });
    } else {
      mergedRemoved[mergedRemoved.length - 1].end = Math.max(
        mergedRemoved[mergedRemoved.length - 1].end,
        r.end
      );
    }
  }

  // Invert removed ranges into kept ranges
  const keptRanges: Array<{ start: number; end: number }> = [];
  let pos = 0;
  for (const r of mergedRemoved) {
    if (r.start > pos + 0.15) {
      keptRanges.push({ start: roundTime(pos), end: roundTime(r.start) });
    }
    pos = Math.max(pos, r.end);
  }
  if (asset.duration > pos + 0.15) {
    keptRanges.push({ start: roundTime(pos), end: roundTime(asset.duration) });
  }

  const summary: string[] = [];
  let vTrack = next.tracks.find((t) => t.type === 'video');
  if (!vTrack) {
    vTrack = { id: 't_video', type: 'video', label: 'Video / Ảnh', clips: [] };
    next.tracks.push(vTrack);
  }

  // Preserve visual style from existing clip of this asset if any
  const templateClip = vTrack.clips.find(
    (c): c is VideoClip => c.kind === 'video' && c.assetId === assetId
  );

  // Keep clips of OTHER assets before/after cleanly
  const otherClips = vTrack.clips.filter((c) => c.kind !== 'video' || c.assetId !== assetId);
  const newClips: VideoClip[] = [];
  const segmentTimelineMap: Array<{ srcStart: number; srcEnd: number; tlStart: number; tlEnd: number; speed: number }> = [];
  let cursor = 0;
  const speed = templateClip?.speed ?? 1;

  for (let i = 0; i < keptRanges.length; i++) {
    const range = keptRanges[i];
    const srcDur = range.end - range.start;
    const tlDur = roundTime(srcDur / speed);
    const baseScale = templateClip?.scale ?? 1;
    const punchScale = autoPunchZoom && i % 2 === 1 ? roundTime(baseScale * 1.12) : baseScale;
    newClips.push({
      id: uid('vc'),
      kind: 'video',
      assetId,
      start: roundTime(cursor),
      end: roundTime(cursor + tlDur),
      sourceStart: range.start,
      sourceEnd: range.end,
      speed,
      volume: templateClip?.volume ?? 1,
      muted: templateClip?.muted ?? false,
      fit: templateClip?.fit ?? 'cover',
      scale: punchScale,
      offsetX: templateClip?.offsetX ?? 0,
      offsetY: templateClip?.offsetY ?? 0,
      filter: templateClip?.filter ?? 'none',
      brightness: templateClip?.brightness ?? 1,
      contrast: templateClip?.contrast ?? 1,
      fadeIn: cursor === 0 ? 0.15 : 0,
      fadeOut: 0,
      kenBurns: 'none',
    });
    segmentTimelineMap.push({
      srcStart: range.start,
      srcEnd: range.end,
      tlStart: cursor,
      tlEnd: cursor + tlDur,
      speed,
    });
    cursor += tlDur;
  }

  // Append other clips sequentially after
  for (const oc of otherClips) {
    if (oc.kind !== 'video') continue;
    const d = Math.max(0.2, oc.end - oc.start);
    newClips.push({
      ...oc,
      start: roundTime(cursor),
      end: roundTime(cursor + d),
    });
    cursor += d;
  }

  vTrack.clips = newClips;
  const removedCount = segments.filter((s) => s.removed).length;
  const removedSec = mergedRemoved.reduce((sum, r) => sum + (r.end - r.start), 0);
  summary.push(
    removedCount > 0
      ? `Đã xóa ${removedCount} đoạn thoại (-${removedSec.toFixed(1)}s) và nối khít video (${cursor.toFixed(1)}s).`
      : `Giữ nguyên ${keptRanges.length} đoạn video (${cursor.toFixed(1)}s).`
  );

  if (autoPunchZoom && keptRanges.length > 1) {
    summary.push('Đã áp dụng Zoom nhảy cảnh nhẹ (1.0× ↔ 1.12×) kiểu TikTok.');
  }

  // Sync captions from kept transcript segments
  if (generateCaptions) {
    let tTrack = next.tracks.find((t) => t.type === 'text');
    if (!tTrack) {
      tTrack = { id: 't_text', type: 'text', label: 'Chữ / Phụ đề', clips: [] };
      next.tracks.unshift(tTrack);
    }
    const presetStyle = SUBTITLE_STYLES[captionStyleKey]?.style || SUBTITLE_STYLES.tiktokYellow.style;
    const captions: TextClip[] = [];
    for (const seg of segments) {
      if (seg.removed) continue;
      // Find mapped timeline interval
      const mapping = segmentTimelineMap.find(
        (m) => seg.start < m.srcEnd && seg.end > m.srcStart
      );
      if (!mapping) continue;
      const clippedStart = Math.max(seg.start, mapping.srcStart);
      const clippedEnd = Math.min(seg.end, mapping.srcEnd);
      const tlStart = roundTime(mapping.tlStart + (clippedStart - mapping.srcStart) / mapping.speed);
      const tlEnd = roundTime(mapping.tlStart + (clippedEnd - mapping.srcStart) / mapping.speed);
      if (tlEnd - tlStart < 0.25) continue;
      captions.push({
        id: uid('tx'),
        kind: 'text',
        text: seg.text,
        start: tlStart,
        end: tlEnd,
        style: {
          ...DEFAULT_TEXT_STYLE,
          ...presetStyle,
          fontSize: 52,
          y: 0.78,
          animation: 'fade',
        },
      });
    }
    tTrack.clips = captions;
    summary.push(`Đã đồng bộ ${captions.length} câu phụ đề khớp chính xác lời thoại mới.`);
  }

  // Sync background music
  if (syncMusic) {
    const musicRes = syncMusicToVideoTrack(next);
    next = musicRes.project;
    summary.push(musicRes.message);
  }

  return { project: next, summary };
}

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(Math.min(999, ms)).padStart(3, '0')}`;
}

/**
 * Export current Timeline text/caption track as standard .SRT subtitle file.
 */
export function exportCaptionsToSrt(project: TimelineProject): string {
  const tTrack = project.tracks.find((t) => t.type === 'text');
  if (!tTrack || tTrack.clips.length === 0) return '';
  const sorted = [...tTrack.clips]
    .filter((c): c is TextClip => c.kind === 'text' && Boolean(c.text.trim()))
    .sort((a, b) => a.start - b.start);
  return sorted
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTimestamp(c.start)} --> ${formatSrtTimestamp(c.end)}\n${c.text.trim()}\n`
    )
    .join('\n');
}

/**
 * Generates a realistic Vietnamese TikTok product-review demo sample WITH timestamped transcript
 * so users can immediately test removing "đoạn nói về giá tiền", syncing music, and captions offline!
 */
export function createSampleTikTokTranscript(durationSec = 12): TranscriptSegment[] {
  const scale = durationSec / 12;
  return [
    {
      id: uid('seg'),
      start: 0,
      end: roundTime(3.0 * scale),
      text: 'Xin chào mọi người, hôm nay mình review món này cực hay!',
    },
    {
      id: uid('seg'),
      start: roundTime(3.0 * scale),
      end: roundTime(6.0 * scale),
      text: 'Giá chỉ có 199 nghìn thôi, đang giảm giá mạnh cho hôm nay.',
    },
    {
      id: uid('seg'),
      start: roundTime(6.0 * scale),
      end: roundTime(9.0 * scale),
      text: 'Chất lượng cực kỳ nét, thiết kế gọn nhẹ dùng mọi lúc mọi nơi.',
    },
    {
      id: uid('seg'),
      start: roundTime(9.0 * scale),
      end: roundTime(durationSec),
      text: 'Các bạn thử ngay và để lại bình luận phía dưới nhé!',
    },
  ];
}
