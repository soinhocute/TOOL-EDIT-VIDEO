import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Scissors, Plus } from 'lucide-react';
import { useEditorStore, getProjectDuration } from '../store/useEditorStore';
import {
  getActiveOverlayClips,
  getActiveTextClips,
  getActiveVideoClip,
  renderFrameToCanvas,
  type DrawableMedia,
  type TextBounds,
} from '../lib/renderer';
import { clamp, formatTime, roundTime } from '../lib/id';

export const PreviewPlayer: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const playhead = useEditorStore((s) => s.playhead);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const addTextClip = useEditorStore((s) => s.addTextClip);
  const updateClip = useEditorStore((s) => s.updateClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);
  const selectClip = useEditorStore((s) => s.selectClip);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mediaElsRef = useRef<Map<string, DrawableMedia>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const lastRafRef = useRef<number>(0);
  const draggingTextIdRef = useRef<string | null>(null);
  const [mediaTick, setMediaTick] = useState(0);

  const bumpMediaTick = useCallback(() => {
    setMediaTick((n) => n + 1);
  }, []);

  const totalDuration = getProjectDuration(project);

  // Sync media DOM elements when project assets change
  useEffect(() => {
    const mediaMap = mediaElsRef.current;
    const audioMap = audioElsRef.current;
    const currentIds = new Set(project.assets.map((a) => a.id));

    for (const [id, el] of mediaMap) {
      if (!currentIds.has(id)) {
        if (el instanceof HTMLVideoElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        mediaMap.delete(id);
      }
    }
    for (const [id, el] of audioMap) {
      if (!currentIds.has(id)) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        audioMap.delete(id);
      }
    }

    for (const asset of project.assets) {
      if (!asset.url) continue;
      if (asset.type === 'image') {
        const existing = mediaMap.get(asset.id);
        if (!existing || !(existing instanceof HTMLImageElement) || existing.src !== asset.url) {
          const img = new Image();
          img.onload = bumpMediaTick;
          img.src = asset.url;
          mediaMap.set(asset.id, img);
        }
      } else if (asset.type === 'video') {
        const existing = mediaMap.get(asset.id);
        if (!existing || !(existing instanceof HTMLVideoElement) || existing.src !== asset.url) {
          const video = document.createElement('video');
          video.preload = 'auto';
          video.playsInline = true;
          video.crossOrigin = 'anonymous';
          video.onloadeddata = bumpMediaTick;
          video.onseeked = bumpMediaTick;
          video.src = asset.url;
          mediaMap.set(asset.id, video);
        }
      } else if (asset.type === 'audio') {
        const existing = audioMap.get(asset.id);
        if (!existing || existing.src !== asset.url) {
          const audio = new Audio(asset.url);
          audio.preload = 'auto';
          audioMap.set(asset.id, audio);
        }
      }
    }
  }, [project.assets, bumpMediaTick]);

  // Helper to sync video & audio playback positions
  const syncMediaToTime = (t: number, playing: boolean) => {
    const mediaMap = mediaElsRef.current;
    const audioMap = audioElsRef.current;
    const videoTrack = project.tracks.find((tr) => tr.type === 'video');
    const audioTrack = project.tracks.find((tr) => tr.type === 'audio');

    const activeV = getActiveVideoClip(project, t);
    for (const [id, el] of mediaMap) {
      if (!(el instanceof HTMLVideoElement)) continue;
      if (activeV && activeV.assetId === id) {
        const srcT = clamp(
          activeV.sourceStart + (t - activeV.start) * activeV.speed,
          0,
          el.duration || activeV.sourceEnd
        );
        const drift = Math.abs(el.currentTime - srcT);
        if (drift > (playing ? 0.22 : 0.04)) {
          try {
            el.currentTime = srcT;
          } catch {
            // ignore
          }
        }
        el.playbackRate = activeV.speed;
        const muted = Boolean(videoTrack?.muted || activeV.muted);
        el.muted = muted;
        el.volume = clamp(muted ? 0 : activeV.volume, 0, 1);
        if (playing) {
          if (el.paused) el.play().catch(() => undefined);
        } else {
          if (!el.paused) el.pause();
        }
      } else if (!el.paused) {
        el.pause();
      }
    }

    const activeAudios =
      audioTrack && !audioTrack.muted
        ? audioTrack.clips.filter((c) => c.kind === 'audio' && t >= c.start && t < c.end)
        : [];
    const activeAudioIds = new Set(
      activeAudios.map((c) => (c.kind === 'audio' ? c.assetId : ''))
    );

    for (const [id, el] of audioMap) {
      if (activeAudioIds.has(id)) {
        const clip = activeAudios.find((c) => c.kind === 'audio' && c.assetId === id);
        if (!clip || clip.kind !== 'audio') continue;
        const srcT = clamp(
          clip.sourceStart + (t - clip.start),
          0,
          el.duration || clip.sourceEnd
        );
        if (Math.abs(el.currentTime - srcT) > (playing ? 0.24 : 0.05)) {
          try {
            el.currentTime = srcT;
          } catch {
            // ignore
          }
        }
        // Compute simple fade envelope
        const dur = Math.max(0.01, clip.end - clip.start);
        const lt = t - clip.start;
        let env = 1;
        if (clip.fadeIn > 0 && lt < clip.fadeIn) env = Math.min(env, lt / clip.fadeIn);
        if (clip.fadeOut > 0 && dur - lt < clip.fadeOut) env = Math.min(env, (dur - lt) / clip.fadeOut);
        el.muted = clip.muted;
        el.volume = clamp(clip.muted ? 0 : clip.volume * env, 0, 1);
        if (playing) {
          if (el.paused) el.play().catch(() => undefined);
        } else if (!el.paused) {
          el.pause();
        }
      } else if (!el.paused) {
        el.pause();
      }
    }
  };

  // Pause all media on unmount
  useEffect(() => {
    const mediaMap = mediaElsRef.current;
    const audioMap = audioElsRef.current;
    return () => {
      for (const el of mediaMap.values()) {
        if (el instanceof HTMLVideoElement) el.pause();
      }
      for (const el of audioMap.values()) {
        el.pause();
      }
    };
  }, []);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) {
      syncMediaToTime(playhead, false);
      return;
    }

    lastRafRef.current = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastRafRef.current) / 1000);
      lastRafRef.current = now;
      const curState = useEditorStore.getState();
      const dur = getProjectDuration(curState.project);
      if (dur <= 0) {
        curState.setIsPlaying(false);
        return;
      }
      const nextT = curState.playhead + dt;
      if (nextT >= dur) {
        curState.setPlayhead(dur);
        curState.setIsPlaying(false);
        return;
      }
      curState.setPlayhead(nextT);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  // Draw frame whenever project, playhead, or playback changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Preview resolution cap for silky 60fps on mobile
    const shortSide = 540;
    const scale = shortSide / Math.min(project.canvas.width, project.canvas.height);
    const w = Math.max(2, Math.round(project.canvas.width * scale));
    const h = Math.max(2, Math.round(project.canvas.height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    syncMediaToTime(playhead, isPlaying);
    const bounds: TextBounds[] | undefined = !isPlaying && selectedClipId ? [] : undefined;
    renderFrameToCanvas(ctx, project, playhead, mediaElsRef.current, w, h, bounds);

    // Draw exact selection outline around active selected text clip
    if (bounds && selectedClipId) {
      const selBox = bounds.find((b) => b.id === selectedClipId);
      if (selBox) {
        ctx.save();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.9)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(selBox.x, selBox.y, selBox.width, selBox.height);
        ctx.restore();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, playhead, isPlaying, selectedClipId, mediaTick]);

  // Direct drag text OR image overlay on Canvas
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    const activeTexts = getActiveTextClips(project, playhead);
    const hitText = activeTexts.find(
      (tx) => Math.abs(tx.style.y - ny) < 0.11 && Math.abs(tx.style.x - nx) < 0.42
    );
    if (hitText) {
      pushHistorySnapshot();
      selectClip(hitText.id);
      draggingTextIdRef.current = hitText.id;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    const activeOverlays = getActiveOverlayClips(project, playhead);
    const hitOv = [...activeOverlays]
      .reverse()
      .find(
        (ov) =>
          Math.abs(ov.y - ny) < Math.max(0.12, ov.scale * 0.42) &&
          Math.abs(ov.x - nx) < Math.max(0.14, ov.scale * 0.55)
      );
    if (hitOv) {
      pushHistorySnapshot();
      selectClip(hitOv.id);
      draggingTextIdRef.current = hitOv.id;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dragId = draggingTextIdRef.current;
    const canvas = canvasRef.current;
    if (!dragId || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / rect.width, 0.08, 0.92);
    const ny = clamp((e.clientY - rect.top) / rect.height, 0.08, 0.92);
    updateClip(dragId, (c) => {
      if (c.kind === 'text') {
        return { ...c, style: { ...c.style, x: roundTime(nx), y: roundTime(ny) } };
      }
      if (c.kind === 'overlay') {
        return { ...c, x: roundTime(nx), y: roundTime(ny) };
      }
      return c;
    });
  };

  const handleCanvasPointerUp = () => {
    draggingTextIdRef.current = null;
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#090b10] overflow-hidden">
      {/* Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-2.5 md:p-4 relative">
        <div className="relative max-h-full max-w-full flex items-center justify-center h-full w-full">
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            style={{
              aspectRatio: `${project.canvas.width} / ${project.canvas.height}`,
            }}
            className="max-h-full max-w-full rounded-xl shadow-2xl shadow-black/70 ring-1 ring-white/10 bg-black touch-none cursor-grab active:cursor-grabbing"
          />
          {totalDuration === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="px-4 py-2 rounded-xl bg-black/65 backdrop-blur border border-white/10 text-xs text-zinc-300 text-center">
                Thêm media hoặc bấm <span className="text-violet-300 font-semibold">Tạo gói Demo</span> để bắt đầu
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport Bar */}
      <div className="h-12 shrink-0 border-t border-white/10 bg-[#0e1118] px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[11px] min-w-[100px]">
          <span className="text-white font-semibold">{formatTime(playhead)}</span>
          <span className="text-zinc-500">/</span>
          <span className="text-zinc-400">{formatTime(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setPlayhead(0)}
            title="Về đầu"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 transition cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={togglePlay}
            title="Phát / Tạm dừng (Space)"
            className="w-9 h-9 rounded-full bg-white text-black hover:bg-zinc-200 flex items-center justify-center shadow transition cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-black" /> : <Play className="w-4 h-4 fill-black ml-0.5" />}
          </button>
          <button
            onClick={() => setPlayhead(Math.min(totalDuration, playhead + 2))}
            title="Tua +2s"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 transition cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 justify-end min-w-[80px]">
          <button
            onClick={() => splitClipAtPlayhead()}
            title="Cắt đôi clip tại vạch phát (S)"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 hover:text-sky-300 transition cursor-pointer"
          >
            <Scissors className="w-4 h-4" />
          </button>
          <button
            onClick={() => addTextClip('Phụ đề mới')}
            title="Thêm chữ tại vạch phát"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 hover:text-amber-300 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
