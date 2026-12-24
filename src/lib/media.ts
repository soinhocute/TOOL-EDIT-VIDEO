import type { AssetType, MediaAsset, TimeRange } from '../types/timeline';
import { clamp, roundTime, uid } from './id';

export function detectAssetType(file: File): AssetType | null {
  const mime = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv)$/.test(name)) return 'video';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) return 'image';
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac)$/.test(name)) return 'audio';
  return null;
}

async function createVideoProbe(url: string): Promise<{
  duration: number;
  width: number;
  height: number;
  thumbnail?: string;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Không thể đọc thông tin video (quá thời gian).'));
    }, 10000);

    video.onerror = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('Định dạng video không được trình duyệt hỗ trợ.'));
    };

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
      const width = video.videoWidth || 1080;
      const height = video.videoHeight || 1920;
      const seekTarget = Math.min(0.4, duration * 0.1);

      let thumbFinished = false;
      const finishWithoutThumb = () => {
        if (thumbFinished) return;
        thumbFinished = true;
        clearTimeout(timer);
        clearTimeout(seekTimer);
        cleanup();
        resolve({ duration: roundTime(duration), width, height });
      };

      const seekTimer = setTimeout(finishWithoutThumb, 2500);

      video.onseeked = () => {
        if (thumbFinished) return;
        try {
          const maxW = 160;
          const scale = Math.min(1, maxW / width);
          const cw = Math.max(1, Math.round(width * scale));
          const ch = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            const thumbnail = canvas.toDataURL('image/jpeg', 0.65);
            thumbFinished = true;
            clearTimeout(timer);
            clearTimeout(seekTimer);
            cleanup();
            resolve({ duration: roundTime(duration), width, height, thumbnail });
            return;
          }
        } catch {
          // ignore
        }
        finishWithoutThumb();
      };

      try {
        video.currentTime = seekTarget;
      } catch {
        finishWithoutThumb();
      }
    };

    video.src = url;
  });
}

async function createImageProbe(url: string): Promise<{
  width: number;
  height: number;
  thumbnail?: string;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 1080;
      const height = img.naturalHeight || 1080;
      let thumbnail: string | undefined;
      try {
        const maxW = 160;
        const scale = Math.min(1, maxW / width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          thumbnail = canvas.toDataURL('image/jpeg', 0.68);
        }
      } catch {
        // ignore
      }
      resolve({ width, height, thumbnail });
    };
    img.onerror = () => reject(new Error('Không thể đọc file ảnh.'));
    img.src = url;
  });
}

async function createAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const timer = setTimeout(() => resolve(10), 6000);
    audio.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve(Number.isFinite(audio.duration) && audio.duration > 0 ? roundTime(audio.duration) : 10);
    };
    audio.onerror = () => {
      clearTimeout(timer);
      resolve(10);
    };
    audio.src = url;
  });
}

export interface AudioAnalysisResult {
  waveform: number[];
  activeRanges: TimeRange[];
  beats: number[];
  duration: number;
}

/**
 * Lightweight Web Audio API analyzer (0 MB external dependency).
 * Extracts waveform bars, non-silent speech ranges, and beat/onset timestamps.
 */
export async function analyzeAudioBlob(blob: Blob, bins = 96): Promise<AudioAnalysisResult | null> {
  // Skip decoding very large files (> 45 MB) on mobile to prevent RAM spikes
  if (blob.size > 45 * 1024 * 1024) return null;

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channel = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;

    // 1. Waveform peaks
    const blockSize = Math.max(1, Math.floor(channel.length / bins));
    const rawPeaks: number[] = [];
    let maxPeak = 0.001;
    for (let i = 0; i < bins; i++) {
      const start = i * blockSize;
      const end = Math.min(channel.length, start + blockSize);
      let peak = 0;
      const step = Math.max(1, Math.floor((end - start) / 200));
      for (let j = start; j < end; j += step) {
        const v = Math.abs(channel[j]);
        if (v > peak) peak = v;
      }
      rawPeaks.push(peak);
      if (peak > maxPeak) maxPeak = peak;
    }
    const waveform = rawPeaks.map((p) => roundTime(p / maxPeak));

    // 2. RMS energy windows (0.1s resolution) for silence & beat detection
    const winSec = 0.1;
    const winSamples = Math.max(1, Math.floor(sampleRate * winSec));
    const numWins = Math.floor(channel.length / winSamples);
    const rms: number[] = [];
    let maxRms = 0.0001;
    for (let i = 0; i < numWins; i++) {
      const start = i * winSamples;
      let sum = 0;
      const step = Math.max(1, Math.floor(winSamples / 160));
      let count = 0;
      for (let j = start; j < start + winSamples && j < channel.length; j += step) {
        const s = channel[j];
        sum += s * s;
        count++;
      }
      const v = Math.sqrt(sum / Math.max(1, count));
      rms.push(v);
      if (v > maxRms) maxRms = v;
    }

    const normRms = rms.map((r) => r / maxRms);

    // Non-silent segments (threshold 0.12, merge gaps < 0.35s, keep min 0.35s)
    const threshold = 0.12;
    const activeRanges: TimeRange[] = [];
    let inActive = false;
    let segStart = 0;
    for (let i = 0; i < normRms.length; i++) {
      const t = i * winSec;
      if (normRms[i] >= threshold && !inActive) {
        inActive = true;
        segStart = Math.max(0, t - 0.12);
      } else if (normRms[i] < threshold && inActive) {
        const segEnd = Math.min(duration, t + 0.14);
        inActive = false;
        if (activeRanges.length > 0 && segStart - activeRanges[activeRanges.length - 1].end < 0.35) {
          activeRanges[activeRanges.length - 1].end = roundTime(segEnd);
        } else if (segEnd - segStart >= 0.35) {
          activeRanges.push({ start: roundTime(segStart), end: roundTime(segEnd) });
        }
      }
    }
    if (inActive) {
      const segEnd = duration;
      if (activeRanges.length > 0 && segStart - activeRanges[activeRanges.length - 1].end < 0.35) {
        activeRanges[activeRanges.length - 1].end = roundTime(segEnd);
      } else if (segEnd - segStart >= 0.3) {
        activeRanges.push({ start: roundTime(segStart), end: roundTime(segEnd) });
      }
    }

    // 3. Beat / energy onset detection (min gap 0.42s)
    const beats: number[] = [];
    let lastBeat = -1;
    for (let i = 2; i < normRms.length - 1; i++) {
      const avgPrev =
        (normRms[i - 1] + normRms[i - 2] + (normRms[i - 3] ?? normRms[i - 2])) / 3;
      const isPeak = normRms[i] >= normRms[i - 1] && normRms[i] >= normRms[i + 1];
      const t = i * winSec;
      if (isPeak && normRms[i] > 0.42 && normRms[i] - avgPrev > 0.14 && t - lastBeat >= 0.42) {
        beats.push(roundTime(t));
        lastBeat = t;
      }
    }

    return {
      waveform,
      activeRanges,
      beats,
      duration: roundTime(duration),
    };
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => undefined);
  }
}

export async function ingestMediaFile(file: File): Promise<{ asset: MediaAsset; blob: Blob }> {
  const type = detectAssetType(file);
  if (!type) {
    throw new Error(`Không hỗ trợ loại file: ${file.name}`);
  }
  const url = URL.createObjectURL(file);
  const id = uid(type === 'video' ? 'vid' : type === 'image' ? 'img' : 'aud');

  try {
    if (type === 'video') {
      // Run metadata/thumbnail probe and Web Audio analysis concurrently (~2x faster import)
      const [meta, analysis] = await Promise.all([
        createVideoProbe(url),
        analyzeAudioBlob(file),
      ]);
      return {
        blob: file,
        asset: {
          id,
          type,
          name: file.name,
          mimeType: file.type || 'video/mp4',
          size: file.size,
          duration: meta.duration,
          width: meta.width,
          height: meta.height,
          url,
          thumbnail: meta.thumbnail,
          waveform: analysis?.waveform,
          activeRanges: analysis?.activeRanges,
          beats: analysis?.beats,
        },
      };
    }

    if (type === 'image') {
      const meta = await createImageProbe(url);
      return {
        blob: file,
        asset: {
          id,
          type,
          name: file.name,
          mimeType: file.type || 'image/jpeg',
          size: file.size,
          duration: 3.5,
          width: meta.width,
          height: meta.height,
          url,
          thumbnail: meta.thumbnail,
        },
      };
    }

    // audio: run metadata duration fallback and waveform analysis concurrently
    const [duration, analysis] = await Promise.all([
      createAudioDuration(url),
      analyzeAudioBlob(file),
    ]);
    return {
      blob: file,
      asset: {
        id,
        type,
        name: file.name,
        mimeType: file.type || 'audio/mpeg',
        size: file.size,
        duration: analysis?.duration || duration,
        url,
        waveform: analysis?.waveform,
        activeRanges: analysis?.activeRanges,
        beats: analysis?.beats,
      },
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Generates a super-lightweight built-in demo pack (3 stylized slides + synthesized beat WAV)
 * so users can immediately test Auto-Edit, Timeline Editing, Preview & Export on phone or laptop.
 */
function encodeWavMono(samples: Float32Array, sampleRate: number): Blob {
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

async function generateDemoSlide(
  title: string,
  subtitle: string,
  c1: string,
  c2: string,
  accent: string
): Promise<Blob> {
  const w = 1080;
  const h = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Decorative soft orbs
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(w * 0.22, h * 0.24, 280, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w * 0.82, h * 0.72, 340, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Frame card
  ctx.fillStyle = 'rgba(11,13,18,0.42)';
  ctx.beginPath();
  ctx.roundRect(84, 520, w - 168, 720, 48);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '700 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CLIPMINI DEMO', w / 2, 660);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 84px system-ui, sans-serif';
  ctx.fillText(title, w / 2, 850);

  ctx.fillStyle = 'rgba(241,245,249,0.88)';
  ctx.font = '500 46px system-ui, sans-serif';
  ctx.fillText(subtitle, w / 2, 955);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.88));
}

function generateDemoBeatAudio(durationSec = 12, bpm = 120): { blob: Blob; beats: number[] } {
  const sampleRate = 22050;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const data = new Float32Array(totalSamples);
  const beatInterval = 60 / bpm;
  const beats: number[] = [];

  for (let b = 0; b * beatInterval < durationSec; b++) {
    const t0 = b * beatInterval;
    beats.push(roundTime(t0));
    const startIdx = Math.floor(t0 * sampleRate);
    // Soft kick + chime
    for (let i = 0; i < Math.floor(sampleRate * 0.28) && startIdx + i < totalSamples; i++) {
      const t = i / sampleRate;
      const kickEnv = Math.exp(-t * 14);
      const kickFreq = 58 + 90 * Math.exp(-t * 28);
      const kick = Math.sin(2 * Math.PI * kickFreq * t) * kickEnv * 0.45;
      const chordFreq = [261.63, 329.63, 392.0, 523.25][b % 4];
      const pad = Math.sin(2 * Math.PI * chordFreq * t) * Math.exp(-t * 5) * 0.16;
      data[startIdx + i] += kick + pad;
    }
    // Hi-hat on off-beat
    const offIdx = Math.floor((t0 + beatInterval / 2) * sampleRate);
    for (let i = 0; i < Math.floor(sampleRate * 0.05) && offIdx + i < totalSamples; i++) {
      const t = i / sampleRate;
      const noise = (Math.random() * 2 - 1) * Math.exp(-t * 45) * 0.08;
      data[offIdx + i] += noise;
    }
  }

  return { blob: encodeWavMono(data, sampleRate), beats };
}

export async function createDemoMediaPack(): Promise<Array<{ asset: MediaAsset; blob: Blob }>> {
  const slides = [
    {
      name: 'demo-1-intro.jpg',
      title: 'CẢNH 1: MỞ ĐẦU',
      subtitle: 'Tự động cắt theo nhịp nhạc',
      c1: '#1e1b4b',
      c2: '#4c1d95',
      accent: '#a78bfa',
    },
    {
      name: 'demo-2-feature.jpg',
      title: 'CẢNH 2: NỔI BẬT',
      subtitle: 'Chỉnh sửa trực tiếp trên Timeline',
      c1: '#0c4a6e',
      c2: '#0f766e',
      accent: '#38bdf8',
    },
    {
      name: 'demo-3-outro.jpg',
      title: 'CẢNH 3: KẾT THÚC',
      subtitle: 'Xuất MP4 siêu nhẹ ngay trên máy',
      c1: '#701a75',
      c2: '#9a3412',
      accent: '#fbbf24',
    },
  ];

  // Generate all slides and synthesized beat audio concurrently for instant demo load
  const slidePromise = Promise.all(
    slides.map(async (s) => {
      const blob = await generateDemoSlide(s.title, s.subtitle, s.c1, s.c2, s.accent);
      const url = URL.createObjectURL(blob);
      const meta = await createImageProbe(url);
      return {
        blob,
        asset: {
          id: uid('img'),
          type: 'image' as const,
          name: s.name,
          mimeType: 'image/jpeg',
          size: blob.size,
          duration: 4,
          width: meta.width,
          height: meta.height,
          url,
          thumbnail: meta.thumbnail,
          isDemo: true,
        },
      };
    })
  );

  const audioPromise = (async () => {
    const beatAudio = generateDemoBeatAudio(12, 120);
    const audioUrl = URL.createObjectURL(beatAudio.blob);
    const analysis = await analyzeAudioBlob(beatAudio.blob);
    return {
      blob: beatAudio.blob,
      asset: {
        id: uid('aud'),
        type: 'audio' as const,
        name: 'demo-beat-120bpm.wav',
        mimeType: 'audio/wav',
        size: beatAudio.blob.size,
        duration: 12,
        url: audioUrl,
        waveform: analysis?.waveform,
        beats: beatAudio.beats,
        isDemo: true,
      },
    };
  })();

  const [slideItems, audioItem] = await Promise.all([slidePromise, audioPromise]);
  return [...slideItems, audioItem];
}
