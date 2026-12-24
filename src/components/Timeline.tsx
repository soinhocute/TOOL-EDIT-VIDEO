import React, { useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Volume2,
  VolumeX,
  Film,
  Type,
  Music,
  Scissors,
  Trash2,
  Layers,
  Link2,
  Copy,
} from 'lucide-react';
import { useEditorStore, getProjectDuration } from '../store/useEditorStore';
import type { TimelineClip, TimelineTrack } from '../types/timeline';
import { clamp, formatTime, roundTime } from '../lib/id';

type DragMode = 'move' | 'trim-left' | 'trim-right';

interface ActiveDrag {
  clipId: string;
  mode: DragMode;
  startX: number;
  origStart: number;
  origEnd: number;
  origSourceStart: number;
  origSourceEnd: number;
  speed: number;
  maxAssetDuration: number;
  kind: TimelineClip['kind'];
}

const TimelinePlayhead: React.FC<{ zoom: number }> = ({ zoom }) => {
  const playhead = useEditorStore((s) => s.playhead);
  return (
    <div
      style={{ transform: `translate3d(${playhead * zoom}px, 0, 0)` }}
      className="absolute top-0 bottom-0 left-0 w-0.5 bg-rose-500 z-30 pointer-events-none will-change-transform shadow-[0_0_8px_rgba(244,63,94,0.8)]"
    >
      <div className="w-2.5 h-2.5 -ml-[4px] rounded-b-sm bg-rose-500" />
    </div>
  );
};

export const Timeline: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const zoom = useEditorStore((s) => s.zoom);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setZoom = useEditorStore((s) => s.setZoom);
  const selectClip = useEditorStore((s) => s.selectClip);
  const updateClip = useEditorStore((s) => s.updateClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const toggleTrackMute = useEditorStore((s) => s.toggleTrackMute);
  const syncMusicToVideo = useEditorStore((s) => s.syncMusicToVideo);
  const setToast = useEditorStore((s) => s.setToast);

  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const totalDur = Math.max(12, getProjectDuration(project) + 4);
  const contentWidth = Math.max(600, Math.round(totalDur * zoom));

  const timeFromClientX = (clientX: number): number => {
    const scroller = scrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return clamp(x / zoom, 0, totalDur);
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsPlaying(false);
    setScrubbing(true);
    setPlayhead(timeFromClientX(e.clientX));
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setPlayhead(timeFromClientX(e.clientX));
  };

  const handleRulerPointerUp = () => setScrubbing(false);

  const startClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: DragMode
  ) => {
    e.stopPropagation();
    setIsPlaying(false);
    selectClip(clip.id);
    pushHistorySnapshot();

    const asset =
      clip.kind === 'text' ? null : project.assets.find((a) => a.id === clip.assetId);
    const maxAssetDuration =
      clip.kind === 'text' || clip.kind === 'overlay'
        ? 300
        : asset?.type === 'image'
          ? 60
          : asset?.duration || 60;

    dragRef.current = {
      clipId: clip.id,
      mode,
      startX: e.clientX,
      origStart: clip.start,
      origEnd: clip.end,
      origSourceStart: clip.kind === 'text' || clip.kind === 'overlay' ? 0 : clip.sourceStart,
      origSourceEnd: clip.kind === 'text' || clip.kind === 'overlay' ? 0 : clip.sourceEnd,
      speed: clip.kind === 'video' ? clip.speed : 1,
      maxAssetDuration,
      kind: clip.kind,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleClipDragMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dt = dx / zoom;

    updateClip(drag.clipId, (c) => {
      if (drag.mode === 'move') {
        const len = drag.origEnd - drag.origStart;
        const nextStart = Math.max(0, roundTime(drag.origStart + dt));
        return { ...c, start: nextStart, end: roundTime(nextStart + len) };
      }

      if (drag.mode === 'trim-left') {
        const minDur = 0.25;
        let nextStart = clamp(roundTime(drag.origStart + dt), 0, drag.origEnd - minDur);
        if (c.kind === 'text' || c.kind === 'overlay') {
          return { ...c, start: nextStart };
        }
        const deltaSrc = (nextStart - drag.origStart) * drag.speed;
        const nextSrcStart = clamp(drag.origSourceStart + deltaSrc, 0, drag.origSourceEnd - minDur);
        nextStart = roundTime(drag.origStart + (nextSrcStart - drag.origSourceStart) / drag.speed);
        return {
          ...c,
          start: Math.max(0, nextStart),
          sourceStart: roundTime(nextSrcStart),
        };
      }

      // trim-right
      const minDur = 0.25;
      let nextEnd = Math.max(drag.origStart + minDur, roundTime(drag.origEnd + dt));
      if (c.kind === 'text' || c.kind === 'overlay') {
        return { ...c, end: nextEnd };
      }
      const deltaSrc = (nextEnd - drag.origEnd) * drag.speed;
      const nextSrcEnd = clamp(
        drag.origSourceEnd + deltaSrc,
        drag.origSourceStart + minDur,
        drag.maxAssetDuration
      );
      nextEnd = roundTime(drag.origEnd + (nextSrcEnd - drag.origSourceEnd) / drag.speed);
      return {
        ...c,
        end: Math.max(c.start + minDur, nextEnd),
        sourceEnd: roundTime(nextSrcEnd),
      };
    });
  };

  const handleClipDragEnd = () => {
    dragRef.current = null;
  };

  // Ruler ticks
  const tickStep = zoom >= 90 ? 1 : zoom >= 45 ? 2 : 5;
  const ticks: number[] = [];
  for (let t = 0; t <= totalDur; t += tickStep) ticks.push(t);

  const trackIcon = (type: TimelineTrack['type']) => {
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-violet-400" />;
    if (type === 'overlay') return <Layers className="w-3.5 h-3.5 text-sky-400" />;
    if (type === 'text') return <Type className="w-3.5 h-3.5 text-amber-400" />;
    return <Music className="w-3.5 h-3.5 text-emerald-400" />;
  };

  return (
    <div className="flex flex-col h-full bg-[#0d1017] border-t border-white/10 select-none overflow-hidden">
      {/* Timeline Toolbar */}
      <div className="h-9 shrink-0 px-2.5 border-b border-white/10 flex items-center justify-between gap-2 text-[11px] bg-[#111520]">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => splitClipAtPlayhead()}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-zinc-200 cursor-pointer"
          >
            <Scissors className="w-3 h-3 text-sky-400" />
            <span>Cắt</span>
          </button>
          <button
            onClick={() => selectedClipId && duplicateClip(selectedClipId)}
            disabled={!selectedClipId}
            title="Nhân bản clip đang chọn (Ctrl+D)"
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-zinc-200 disabled:opacity-30 cursor-pointer"
          >
            <Copy className="w-3 h-3 text-emerald-400" />
            <span className="hidden sm:inline">Nhân bản</span>
          </button>
          <button
            onClick={() => selectedClipId && deleteClip(selectedClipId)}
            disabled={!selectedClipId}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 hover:bg-rose-500/20 text-zinc-200 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>Xóa</span>
          </button>
          <button
            onClick={() => {
              const msg = syncMusicToVideo();
              setToast(msg, 'success');
            }}
            title="Tự cắt hoặc lặp nhạc nền vừa khít độ dài video"
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-500/25 cursor-pointer"
          >
            <Link2 className="w-3 h-3" />
            <span className="hidden sm:inline">Khớp nhạc</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-zinc-400">
          <button
            onClick={() => setZoom(zoom - 16)}
            className="p-1 rounded hover:bg-white/10 cursor-pointer"
            title="Thu nhỏ Timeline"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[10px] w-10 text-center hidden sm:inline">
            {Math.round(zoom)}px
          </span>
          <button
            onClick={() => setZoom(zoom + 16)}
            className="p-1 rounded hover:bg-white/10 cursor-pointer"
            title="Phóng to Timeline"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tracks area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left fixed Track Headers */}
        <div className="w-12 sm:w-16 md:w-32 shrink-0 border-r border-white/10 bg-[#10141e] flex flex-col pt-6">
          {project.tracks.map((track) => (
            <div
              key={track.id}
              className={`${
                track.type === 'video' ? 'h-14' : 'h-11'
              } border-b border-white/5 px-1.5 md:px-2.5 flex items-center justify-between gap-1`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {trackIcon(track.type)}
                <span className="text-[10px] text-zinc-300 truncate hidden md:inline">
                  {track.label}
                </span>
              </div>
              {track.type !== 'text' && track.type !== 'overlay' && (
                <button
                  onClick={() => toggleTrackMute(track.id)}
                  title={track.muted ? 'Bật tiếng track' : 'Tắt tiếng track'}
                  className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                    track.muted ? 'text-rose-400' : 'text-zinc-400'
                  }`}
                >
                  {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Scrollable Lanes */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-x-auto overflow-y-auto relative"
          onClick={() => selectClip(null)}
        >
          <div style={{ width: `${contentWidth}px`, minWidth: '100%' }} className="relative min-h-full">
            {/* Time Ruler */}
            <div
              className="h-6 border-b border-white/10 bg-[#121622] sticky top-0 z-20 cursor-ew-resize touch-none"
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              onPointerCancel={handleRulerPointerUp}
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: `${t * zoom}px` }}
                  className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                >
                  <span className="text-[9px] font-mono text-zinc-400 pl-1">
                    {formatTime(t).replace(/\.\d+$/, '')}
                  </span>
                  <div className="w-px h-1.5 bg-white/25" />
                </div>
              ))}
            </div>

            {/* Track Lanes */}
            {project.tracks.map((track) => {
              const laneH = track.type === 'video' ? 'h-14' : 'h-11';
              return (
                <div
                  key={track.id}
                  className={`${laneH} border-b border-white/5 relative bg-white/[0.01]`}
                >
                  {track.clips.map((clip) => {
                    const left = clip.start * zoom;
                    const width = Math.max(20, (clip.end - clip.start) * zoom);
                    const isSelected = clip.id === selectedClipId;
                    const asset =
                      clip.kind === 'text'
                        ? null
                        : project.assets.find((a) => a.id === clip.assetId);

                    const baseColors =
                      clip.kind === 'video'
                        ? 'bg-violet-600/35 border-violet-400/50 text-violet-50'
                        : clip.kind === 'overlay'
                          ? 'bg-sky-500/30 border-sky-400/55 text-sky-50'
                          : clip.kind === 'text'
                            ? 'bg-amber-500/30 border-amber-400/55 text-amber-50'
                            : 'bg-emerald-600/30 border-emerald-400/50 text-emerald-50';

                    return (
                      <div
                        key={clip.id}
                        style={{ left: `${left}px`, width: `${width}px` }}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                        onPointerMove={handleClipDragMove}
                        onPointerUp={handleClipDragEnd}
                        onPointerCancel={handleClipDragEnd}
                        className={`absolute top-1 bottom-1 rounded-lg border overflow-hidden cursor-grab active:cursor-grabbing touch-none flex items-center transition-shadow ${baseColors} ${
                          isSelected
                            ? 'ring-2 ring-white border-white z-10 shadow-lg'
                            : 'hover:brightness-110'
                        }`}
                      >
                        {/* Thumbnail backdrop for video/image/overlay */}
                        {(clip.kind === 'video' || clip.kind === 'overlay') && asset?.thumbnail && (
                          <img
                            src={asset.thumbnail}
                            alt=""
                            draggable={false}
                            className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
                          />
                        )}

                        {/* Waveform bars for audio/video */}
                        {clip.kind !== 'text' && clip.kind !== 'overlay' && asset?.waveform && asset.waveform.length > 0 && (
                          <div className="absolute inset-x-1 bottom-0.5 h-4 flex items-end gap-px pointer-events-none opacity-65">
                            {asset.waveform
                              .filter((_, i) => i % 2 === 0)
                              .map((amp, i) => (
                                <div
                                  key={i}
                                  style={{ height: `${Math.max(15, amp * 100)}%` }}
                                  className="flex-1 bg-current rounded-t-[1px]"
                                />
                              ))}
                          </div>
                        )}

                        {/* Beat markers for audio */}
                        {clip.kind === 'audio' && asset?.beats && (
                          <div className="absolute inset-0 pointer-events-none">
                            {asset.beats
                              .filter((b) => b >= clip.sourceStart && b <= clip.sourceEnd)
                              .map((b, i) => {
                                const relPx = (b - clip.sourceStart) * zoom;
                                return (
                                  <div
                                    key={i}
                                    style={{ left: `${relPx}px` }}
                                    className="absolute top-0 bottom-0 w-px bg-emerald-200/45"
                                  />
                                );
                              })}
                          </div>
                        )}

                        {/* Transition indicator badge */}
                        {clip.kind === 'video' && clip.transition && clip.transition !== 'none' && (
                          <span
                            title={`Chuyển cảnh: ${clip.transition}`}
                            className="relative z-10 ml-2 w-2 h-2 rounded-full bg-fuchsia-400 shrink-0 shadow"
                          />
                        )}

                        {/* Label */}
                        <span className="relative z-10 px-2 text-[10px] font-semibold truncate pointer-events-none drop-shadow">
                          {clip.kind === 'video' && clip.effect && clip.effect !== 'none' ? '✨ ' : ''}
                          {clip.kind === 'text' ? clip.text : asset?.name || 'Clip'}
                        </span>

                        {/* Left Trim Handle */}
                        <div
                          onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                          onPointerMove={handleClipDragMove}
                          onPointerUp={handleClipDragEnd}
                          onPointerCancel={handleClipDragEnd}
                          className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize hover:bg-white/40 z-20 flex items-center justify-center touch-none"
                        >
                          <div className="w-0.5 h-4 rounded bg-white/80" />
                        </div>

                        {/* Right Trim Handle */}
                        <div
                          onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                          onPointerMove={handleClipDragMove}
                          onPointerUp={handleClipDragEnd}
                          onPointerCancel={handleClipDragEnd}
                          className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize hover:bg-white/40 z-20 flex items-center justify-center touch-none"
                        >
                          <div className="w-0.5 h-4 rounded bg-white/80" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Playhead Indicator (isolated subscription so 60fps playback won't re-render clips) */}
            <TimelinePlayhead zoom={zoom} />
          </div>
        </div>
      </div>
    </div>
  );
};
