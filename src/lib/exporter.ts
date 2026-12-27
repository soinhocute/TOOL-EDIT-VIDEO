import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { AudioEQ, TimelineProject } from '../types/timeline';
import { getProjectDuration } from '../store/useEditorStore';
import { renderFrameToCanvas, getActiveVideoClip, type DrawableMedia } from './renderer';

export interface ExportOptions {
  resolution: '720p' | '1080p';
  fps: 24 | 30 | 60;
  quality: 'compact' | 'balanced' | 'high';
  onProgress?: (pct: number, status: string) => void;
  signal?: AbortSignal;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  engine: 'webcodecs-mp4' | 'mediarecorder';
}

export function getExportDimensions(
  project: TimelineProject,
  resolution: '720p' | '1080p'
): { width: number; height: number } {
  const baseW = project.canvas.width;
  const baseH = project.canvas.height;
  const shortSide = resolution === '1080p' ? 1080 : 720;
  const scale = shortSide / Math.min(baseW, baseH);
  // H.264 requires even width/height
  const width = Math.max(2, Math.round((baseW * scale) / 2) * 2);
  const height = Math.max(2, Math.round((baseH * scale) / 2) * 2);
  return { width, height };
}

export async function supportsWebCodecsMP4(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return false;
  }
  try {
    const res = await VideoEncoder.isConfigSupported({
      codec: 'avc1.4d002a',
      width: 1280,
      height: 720,
      bitrate: 3_000_000,
      framerate: 30,
    });
    return Boolean(res.supported);
  } catch {
    return false;
  }
}

async function preloadMedia(project: TimelineProject): Promise<Map<string, DrawableMedia>> {
  const map = new Map<string, DrawableMedia>();
  const usedIds = new Set<string>();
  for (const t of project.tracks) {
    if (t.type !== 'video' && t.type !== 'overlay') continue;
    for (const c of t.clips) {
      if (c.kind === 'video' || c.kind === 'overlay') {
        usedIds.add(c.assetId);
      }
    }
  }
  if (usedIds.size === 0) return map;

  await Promise.all(
    project.assets
      .filter((asset) => usedIds.has(asset.id) && Boolean(asset.url))
      .map(async (asset) => {
        if (asset.type === 'image') {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = asset.url!;
          });
          if (img.naturalWidth > 0) map.set(asset.id, img);
        } else if (asset.type === 'video') {
          const video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.preload = 'auto';
          video.crossOrigin = 'anonymous';
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 6000);
            video.onloadeddata = () => {
              clearTimeout(timer);
              resolve();
            };
            video.onerror = () => {
              clearTimeout(timer);
              resolve();
            };
            video.src = asset.url!;
          });
          if (video.readyState >= 1) map.set(asset.id, video);
        }
      })
  );
  return map;
}

function releasePreloadedMedia(mediaMap: Map<string, DrawableMedia>): void {
  for (const el of mediaMap.values()) {
    if (el instanceof HTMLVideoElement) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
  }
  mediaMap.clear();
}

function waitForEncoderDrain(encoder: VideoEncoder, maxQueue = 6): Promise<void> {
  if (encoder.encodeQueueSize <= maxQueue || encoder.state !== 'configured') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      encoder.removeEventListener('dequeue', onDequeue);
      clearTimeout(timer);
      resolve();
    };
    const onDequeue = () => {
      if (encoder.encodeQueueSize <= maxQueue) finish();
    };
    const timer = setTimeout(finish, 40);
    encoder.addEventListener('dequeue', onDequeue);
  });
}

function seekVideo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  const clamped = Math.max(0, Math.min(video.duration || targetTime, targetTime));
  if (Math.abs(video.currentTime - clamped) < 0.015) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }, 500);
    const onSeeked = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = clamped;
    } catch {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }
  });
}

function connectAudioEqChain(
  offline: OfflineAudioContext,
  source: AudioNode,
  eq: AudioEQ | undefined,
  destination: AudioNode
): void {
  if (!eq) {
    source.connect(destination);
    return;
  }
  let node: AudioNode = source;
  // Clarity: gentle highpass noise-cut (85Hz) + vocal presence boost (2.5kHz)
  if (eq.clarity) {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 85;
    node.connect(hp);
    node = hp;

    const voice = offline.createBiquadFilter();
    voice.type = 'peaking';
    voice.frequency.value = 2500;
    voice.Q.value = 1.1;
    voice.gain.value = 4.5;
    node.connect(voice);
    node = voice;
  }
  if (Math.abs(eq.bass) > 0.2) {
    const bass = offline.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 180;
    bass.gain.value = eq.bass;
    node.connect(bass);
    node = bass;
  }
  if (Math.abs(eq.treble) > 0.2) {
    const treble = offline.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 3200;
    treble.gain.value = eq.treble;
    node.connect(treble);
    node = treble;
  }
  if (Math.abs(eq.pan) > 0.02 && typeof offline.createStereoPanner === 'function') {
    const pan = offline.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, eq.pan));
    node.connect(pan);
    node = pan;
  }
  node.connect(destination);
}

/**
 * Offline mixes all video clip audio + background music tracks into a single stereo AudioBuffer.
 */
async function mixProjectAudio(
  project: TimelineProject,
  blobMap: Map<string, Blob>,
  totalDuration: number
): Promise<AudioBuffer | null> {
  const sampleRate = 48000;
  const videoTrack = project.tracks.find((t) => t.type === 'video');
  const audioTrack = project.tracks.find((t) => t.type === 'audio');

  const decodeCache = new Map<string, AudioBuffer>();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const tempCtx = new AudioCtx();
  const hasAnyAudioClip =
    (videoTrack && !videoTrack.muted && videoTrack.clips.some((c) => c.kind === 'video' && !c.muted && c.volume > 0)) ||
    (audioTrack && !audioTrack.muted && audioTrack.clips.some((c) => c.kind === 'audio' && !c.muted && c.volume > 0));

  if (!hasAnyAudioClip) {
    tempCtx.close().catch(() => undefined);
    return null;
  }

  const offline = new OfflineAudioContext(2, Math.max(1, Math.ceil(totalDuration * sampleRate)), sampleRate);
  let scheduledCount = 0;

  const getDecoded = async (assetId: string): Promise<AudioBuffer | null> => {
    if (decodeCache.has(assetId)) return decodeCache.get(assetId)!;
    const asset = project.assets.find((a) => a.id === assetId);
    if (!asset || asset.type === 'image') return null;
    const blob = blobMap.get(assetId);
    if (!blob) return null;
    try {
      const ab = await blob.arrayBuffer();
      const buf = await tempCtx.decodeAudioData(ab);
      decodeCache.set(assetId, buf);
      return buf;
    } catch {
      return null;
    }
  };

  if (videoTrack && !videoTrack.muted) {
    for (const c of videoTrack.clips) {
      if (c.kind !== 'video' || c.muted || c.volume <= 0) continue;
      const buf = await getDecoded(c.assetId);
      if (!buf) continue;
      const src = offline.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = c.speed;
      const gain = offline.createGain();
      gain.gain.setValueAtTime(c.volume, c.start);
      if (c.fadeIn > 0) {
        gain.gain.setValueAtTime(0, c.start);
        gain.gain.linearRampToValueAtTime(c.volume, Math.min(c.end, c.start + c.fadeIn));
      }
      if (c.fadeOut > 0) {
        const foStart = Math.max(c.start, c.end - c.fadeOut);
        gain.gain.setValueAtTime(c.volume, foStart);
        gain.gain.linearRampToValueAtTime(0, c.end);
      }
      src.connect(gain);
      connectAudioEqChain(offline, gain, c.audioEq, offline.destination);
      const srcDur = Math.min(buf.duration - c.sourceStart, c.sourceEnd - c.sourceStart);
      if (srcDur > 0.05) {
        src.start(c.start, Math.max(0, c.sourceStart), srcDur);
        scheduledCount++;
      }
    }
  }

  if (audioTrack && !audioTrack.muted) {
    for (const c of audioTrack.clips) {
      if (c.kind !== 'audio' || c.muted || c.volume <= 0) continue;
      const buf = await getDecoded(c.assetId);
      if (!buf) continue;
      const src = offline.createBufferSource();
      src.buffer = buf;
      const gain = offline.createGain();
      gain.gain.setValueAtTime(c.volume, c.start);
      if (c.fadeIn > 0) {
        gain.gain.setValueAtTime(0, c.start);
        gain.gain.linearRampToValueAtTime(c.volume, Math.min(c.end, c.start + c.fadeIn));
      }
      if (c.fadeOut > 0) {
        const foStart = Math.max(c.start, c.end - c.fadeOut);
        gain.gain.setValueAtTime(c.volume, foStart);
        gain.gain.linearRampToValueAtTime(0, c.end);
      }
      src.connect(gain);
      connectAudioEqChain(offline, gain, c.audioEq, offline.destination);
      const srcDur = Math.min(buf.duration - c.sourceStart, c.sourceEnd - c.sourceStart);
      if (srcDur > 0.05) {
        src.start(c.start, Math.max(0, c.sourceStart), srcDur);
        scheduledCount++;
      }
    }
  }

  tempCtx.close().catch(() => undefined);
  if (scheduledCount === 0) return null;
  return offline.startRendering();
}

function safeFileBase(name: string): string {
  return (
    name
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '_')
      .replace(/^_+|_+$/g, '') || 'clipmini_video'
  );
}

/**
 * Primary ultra-light MP4 exporter using hardware-accelerated WebCodecs + mp4-muxer (~25 KB).
 * Automatically falls back to MediaRecorder if WebCodecs H.264 is unavailable on the device.
 */
export async function exportProjectVideo(
  project: TimelineProject,
  blobMap: Map<string, Blob>,
  options: ExportOptions
): Promise<ExportResult> {
  const totalDuration = getProjectDuration(project);
  if (totalDuration < 0.2) {
    throw new Error('Timeline đang trống. Hãy thêm video, ảnh hoặc nhạc trước khi xuất.');
  }

  const { width, height } = getExportDimensions(project, options.resolution);
  const fps = options.fps;
  const bitrateMap = {
    compact: options.resolution === '1080p' ? 3_500_000 : 1_800_000,
    balanced: options.resolution === '1080p' ? 6_000_000 : 3_200_000,
    high: options.resolution === '1080p' ? 9_500_000 : 5_000_000,
  };
  const videoBitrate = bitrateMap[options.quality];

  const canWebCodecs = await supportsWebCodecsMP4();

  options.onProgress?.(4, 'Đang chuẩn bị media...');
  const mediaMap = await preloadMedia(project);

  try {
    if (options.signal?.aborted) throw new Error('Đã hủy xuất video.');

    options.onProgress?.(10, 'Đang trộn âm thanh...');
    const mixedAudio = await mixProjectAudio(project, blobMap, totalDuration);
    if (options.signal?.aborted) throw new Error('Đã hủy xuất video.');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false })!;

    const baseName = safeFileBase(project.name);

    if (canWebCodecs) {
      // Check AAC AudioEncoder support
      let useAudioTrack = false;
      if (mixedAudio && typeof AudioEncoder !== 'undefined') {
        try {
          const audioSup = await AudioEncoder.isConfigSupported({
            codec: 'mp4a.40.2',
            numberOfChannels: 2,
            sampleRate: mixedAudio.sampleRate,
            bitrate: 128_000,
          });
          useAudioTrack = Boolean(audioSup.supported);
        } catch {
          useAudioTrack = false;
        }
      }

      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: { codec: 'avc', width, height },
        audio: useAudioTrack
          ? { codec: 'aac', numberOfChannels: 2, sampleRate: mixedAudio!.sampleRate }
          : undefined,
        fastStart: 'in-memory',
      });

      let encoderError: Error | null = null;
      const videoEncoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });

      const codecCandidates = ['avc1.64002a', 'avc1.4d002a', 'avc1.42001f'];
      let chosenCodec = 'avc1.42001f';
      for (const c of codecCandidates) {
        const sup = await VideoEncoder.isConfigSupported({
          codec: c,
          width,
          height,
          bitrate: videoBitrate,
          framerate: fps,
        });
        if (sup.supported) {
          chosenCodec = c;
          break;
        }
      }

      videoEncoder.configure({
        codec: chosenCodec,
        width,
        height,
        bitrate: videoBitrate,
        framerate: fps,
      });

      let audioEncoder: AudioEncoder | null = null;
      try {
        // Encode audio track first with a single reusable planar buffer
        if (useAudioTrack && mixedAudio) {
          options.onProgress?.(16, 'Đang mã hoá âm thanh AAC...');
          audioEncoder = new AudioEncoder({
            output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
            error: (err) => {
              encoderError = err instanceof Error ? err : new Error(String(err));
            },
          });
          audioEncoder.configure({
            codec: 'mp4a.40.2',
            numberOfChannels: 2,
            sampleRate: mixedAudio.sampleRate,
            bitrate: 128_000,
          });

          const left = mixedAudio.getChannelData(0);
          const right = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : left;
          const chunkFrames = 1024;
          const fullPlanar = new Float32Array(chunkFrames * 2);
          for (let offset = 0; offset < mixedAudio.length; offset += chunkFrames) {
            if (options.signal?.aborted) throw new Error('Đã hủy xuất video.');
            if (encoderError) throw encoderError;
            const count = Math.min(chunkFrames, mixedAudio.length - offset);
            const planar =
              count === chunkFrames ? fullPlanar : new Float32Array(count * 2);
            planar.set(left.subarray(offset, offset + count), 0);
            planar.set(right.subarray(offset, offset + count), count);
            const audioData = new AudioData({
              format: 'f32-planar',
              sampleRate: mixedAudio.sampleRate,
              numberOfFrames: count,
              numberOfChannels: 2,
              timestamp: Math.round((offset / mixedAudio.sampleRate) * 1_000_000),
              data: planar,
            });
            audioEncoder.encode(audioData);
            audioData.close();
          }
          await audioEncoder.flush();
          audioEncoder.close();
          audioEncoder = null;
        }

        const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));
        const frameDurUs = Math.round(1_000_000 / fps);

        for (let i = 0; i < totalFrames; i++) {
          if (options.signal?.aborted) throw new Error('Đã hủy xuất video.');
          if (encoderError) throw encoderError;

          const t = i / fps;
          const vClip = getActiveVideoClip(project, t);
          if (vClip) {
            const media = mediaMap.get(vClip.assetId);
            if (media instanceof HTMLVideoElement) {
              const srcT = vClip.sourceStart + (t - vClip.start) * vClip.speed;
              await seekVideo(media, srcT);
            }
          }

          renderFrameToCanvas(ctx, project, t, mediaMap, width, height);

          const frame = new VideoFrame(canvas, {
            timestamp: i * frameDurUs,
            duration: frameDurUs,
          });
          videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
          frame.close();

          // Event-driven backpressure keeps GPU queue optimal on mobile & desktop
          await waitForEncoderDrain(videoEncoder);

          if (i % 4 === 0 || i === totalFrames - 1) {
            const pct = 20 + Math.round(((i + 1) / totalFrames) * 76);
            options.onProgress?.(pct, `Đang xuất khung hình ${i + 1}/${totalFrames}...`);
          }
        }

        options.onProgress?.(98, 'Đang đóng gói file MP4...');
        await videoEncoder.flush();
        videoEncoder.close();
        muxer.finalize();

        const blob = new Blob([target.buffer], { type: 'video/mp4' });
        options.onProgress?.(100, 'Hoàn tất!');
        return {
          blob,
          filename: `${baseName}.mp4`,
          mimeType: 'video/mp4',
          engine: 'webcodecs-mp4',
        };
      } finally {
        if (audioEncoder && audioEncoder.state !== 'closed') {
          audioEncoder.close();
        }
        if (videoEncoder.state !== 'closed') {
          videoEncoder.close();
        }
      }
    }

    // Fallback: MediaRecorder real-time capture (works on older browsers / iOS without WebCodecs)
    options.onProgress?.(15, 'Thiết bị dùng chế độ tương thích (MediaRecorder)...');
    const stream = canvas.captureStream(fps);
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let audioCtx: AudioContext | null = null;
    if (mixedAudio && AudioCtx) {
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      const src = audioCtx.createBufferSource();
      src.buffer = mixedAudio;
      src.connect(dest);
      dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
      src.start(0);
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
    const recorder = new MediaRecorder(stream, {
      mimeType: chosenMime,
      videoBitsPerSecond: videoBitrate,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const done = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start(250);
    const startedAt = performance.now();

    while (true) {
      if (options.signal?.aborted) {
        recorder.stop();
        audioCtx?.close().catch(() => undefined);
        throw new Error('Đã hủy xuất video.');
      }
      const elapsed = (performance.now() - startedAt) / 1000;
      const t = Math.min(totalDuration, elapsed);
      const vClip = getActiveVideoClip(project, t);
      if (vClip) {
        const media = mediaMap.get(vClip.assetId);
        if (media instanceof HTMLVideoElement) {
          const srcT = vClip.sourceStart + (t - vClip.start) * vClip.speed;
          if (Math.abs(media.currentTime - srcT) > 0.12) {
            media.currentTime = srcT;
          }
        }
      }
      renderFrameToCanvas(ctx, project, t, mediaMap, width, height);
      const pct = 15 + Math.round((t / totalDuration) * 82);
      options.onProgress?.(pct, `Đang ghi video ${t.toFixed(1)}s / ${totalDuration.toFixed(1)}s...`);
      if (elapsed >= totalDuration) break;
      await new Promise((r) => requestAnimationFrame(r));
    }

    recorder.stop();
    await done;
    audioCtx?.close().catch(() => undefined);
    const ext = chosenMime.includes('mp4') ? 'mp4' : 'webm';
    options.onProgress?.(100, 'Hoàn tất!');
    return {
      blob: new Blob(chunks, { type: chosenMime }),
      filename: `${baseName}.${ext}`,
      mimeType: chosenMime,
      engine: 'mediarecorder',
    };
  } finally {
    releasePreloadedMedia(mediaMap);
  }
}
