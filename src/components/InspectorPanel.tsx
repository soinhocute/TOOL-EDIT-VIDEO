import React, { useState } from 'react';
import {
  Scissors,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Sliders,
  Type,
  Music,
  Film,
  Layers,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Loader2,
  Eraser,
} from 'lucide-react';
import {
  ASPECT_RATIOS,
  EFFECT_PRESETS,
  FILTER_PRESETS,
  SUBTITLE_STYLES,
  TRANSITION_PRESETS,
  type AspectRatioId,
  type FilterPresetId,
  type TimelineClip,
  type TransitionType,
  type VideoEffectType,
} from '../types/timeline';
import { useEditorStore } from '../store/useEditorStore';
import { clamp, formatTime, roundTime, uid } from '../lib/id';
import { removeImageBackgroundSmart } from '../lib/bgRemoval';
import { AudioEqControls } from './AudioEqControls';
import { ChromaKeyControls } from './ChromaKeyControls';

export const InspectorPanel: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const updateClip = useEditorStore((s) => s.updateClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const moveClipOrder = useEditorStore((s) => s.moveClipOrder);
  const moveOverlayLayer = useEditorStore((s) => s.moveOverlayLayer);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const setCanvasBgColor = useEditorStore((s) => s.setCanvasBgColor);
  const applyToAllVideoClips = useEditorStore((s) => s.applyToAllVideoClips);
  const applyStyleToAllTextClips = useEditorStore((s) => s.applyStyleToAllTextClips);
  const blobMap = useEditorStore((s) => s.blobMap);
  const addAssets = useEditorStore((s) => s.addAssets);
  const setToast = useEditorStore((s) => s.setToast);
  const [removingBg, setRemovingBg] = useState(false);

  const handleSmartRemoveBg = async (targetClipId: string, assetId: string, assetName: string) => {
    const blob = blobMap.get(assetId);
    if (!blob) {
      setToast('Không tìm thấy file ảnh gốc để tách nền.', 'error');
      return;
    }
    setRemovingBg(true);
    try {
      const { pngBlob, thumbnail, width, height } = await removeImageBackgroundSmart(blob, 38);
      const newId = uid('img');
      const url = URL.createObjectURL(pngBlob);
      const newName = `${assetName.replace(/\.[^.]+$/, '')}-nobg.png`;
      addAssets(
        [
          {
            blob: pngBlob,
            asset: {
              id: newId,
              type: 'image',
              name: newName,
              mimeType: 'image/png',
              size: pngBlob.size,
              duration: 3.5,
              width,
              height,
              url,
              thumbnail,
            },
          },
        ],
        false
      );
      updateClip(
        targetClipId,
        (c) => (c.kind === 'overlay' || c.kind === 'video' ? { ...c, assetId: newId } : c),
        true
      );
      setToast('Đã tách nền AI & lưu ảnh PNG trong suốt vào Kho lưu trữ!', 'success');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Tách nền thất bại.', 'error');
    } finally {
      setRemovingBg(false);
    }
  };

  let selected: TimelineClip | null = null;
  for (const t of project.tracks) {
    const found = t.clips.find((c) => c.id === selectedClipId);
    if (found) {
      selected = found;
      break;
    }
  }

  if (!selected) {
    const bgSwatches = ['#000000', '#111827', '#1e1b4b', '#0f766e', '#701a75', '#ffffff'];
    return (
      <div className="h-full overflow-y-auto p-3 space-y-4 text-xs">
        <div className="flex flex-col items-center text-center py-3 px-2 rounded-xl bg-white/[0.03] border border-white/10">
          <Sliders className="w-6 h-6 mb-1.5 text-violet-400 opacity-80" />
          <p className="text-xs font-semibold text-zinc-200">Cài đặt khung hình (Canvas)</p>
          <p className="text-[10px] text-zinc-400 mt-0.5">
            Chạm vào 1 clip trên Timeline để chỉnh chi tiết.
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Tỷ lệ khung hình
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((key) => (
              <button
                key={key}
                onClick={() => setAspectRatio(key)}
                className={`py-2 px-2 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                  project.canvas.aspectRatio === key
                    ? 'bg-violet-600/30 border-violet-500 text-violet-100'
                    : 'bg-white/5 border-white/10 text-zinc-400 hover:bg-white/10'
                }`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Màu nền Canvas
          </p>
          <div className="flex items-center gap-1.5 flex-wrap">
            {bgSwatches.map((hex) => (
              <button
                key={hex}
                onClick={() => setCanvasBgColor(hex)}
                title={hex}
                style={{ backgroundColor: hex }}
                className={`w-7 h-7 rounded-lg border cursor-pointer transition ${
                  project.canvas.bgColor === hex
                    ? 'border-white ring-2 ring-violet-400 scale-105'
                    : 'border-white/20'
                }`}
              />
            ))}
            <input
              type="color"
              value={project.canvas.bgColor || '#000000'}
              onChange={(e) => setCanvasBgColor(e.target.value)}
              aria-label="Màu nền tùy chỉnh"
              className="w-7 h-7 rounded-lg border border-white/20 bg-transparent cursor-pointer"
            />
          </div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-white/10">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Phím tắt nhanh (Laptop)
          </p>
          <div className="space-y-1 text-[10px] text-zinc-400">
            <div className="flex justify-between"><span>Phát / Tạm dừng</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 font-mono">Space</kbd></div>
            <div className="flex justify-between"><span>Cắt đôi clip</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 font-mono">S</kbd></div>
            <div className="flex justify-between"><span>Nhân bản clip</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 font-mono">Ctrl+D</kbd></div>
            <div className="flex justify-between"><span>Hoàn tác / Làm lại</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 font-mono">Ctrl+Z/Y</kbd></div>
            <div className="flex justify-between"><span>Xóa clip</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 font-mono">Del</kbd></div>
          </div>
        </div>
      </div>
    );
  }

  const asset =
    selected.kind === 'text' ? null : project.assets.find((a) => a.id === selected.assetId);
  const duration = Math.max(0.1, selected.end - selected.start);

  return (
    <div className="h-full overflow-y-auto p-2.5 space-y-2.5 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          {selected.kind === 'video' ? (
            <Film className="w-4 h-4 text-violet-400 shrink-0" />
          ) : selected.kind === 'overlay' ? (
            <Layers className="w-4 h-4 text-sky-400 shrink-0" />
          ) : selected.kind === 'text' ? (
            <Type className="w-4 h-4 text-amber-400 shrink-0" />
          ) : (
            <Music className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-zinc-100 truncate">
              {selected.kind === 'text'
                ? 'Chỉnh sửa chữ / phụ đề'
                : selected.kind === 'overlay'
                  ? `Ảnh chèn: ${asset?.name || 'Ảnh'}`
                  : asset?.name || 'Clip media'}
            </p>
            <p className="text-[10px] text-zinc-400 font-mono">
              {formatTime(selected.start)} → {formatTime(selected.end)} ({duration.toFixed(1)}s)
            </p>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          onClick={() => splitClipAtPlayhead(selected!.id)}
          className="py-2 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 flex items-center justify-center gap-1 font-medium text-[11px] cursor-pointer"
        >
          <Scissors className="w-3.5 h-3.5 text-sky-400" />
          Cắt (S)
        </button>
        <button
          onClick={() => duplicateClip(selected!.id)}
          className="py-2 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 flex items-center justify-center gap-1 font-medium text-[11px] cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5 text-emerald-400" />
          Nhân bản
        </button>
        <button
          onClick={() => deleteClip(selected!.id)}
          className="py-2 px-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 flex items-center justify-center gap-1 font-medium text-[11px] cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Xóa
        </button>
      </div>

      {/* Order shift for video clips */}
      {selected.kind === 'video' && (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => moveClipOrder(selected!.id, 'left')}
            className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Đẩy trước
          </button>
          <button
            onClick={() => moveClipOrder(selected!.id, 'right')}
            className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center gap-1 cursor-pointer"
          >
            Đẩy sau <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Video / Image controls */}
      {selected.kind === 'video' && (
        <>
          <div className="space-y-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Hiển thị & Cắt khung
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(['cover', 'blur', 'contain'] as const).map((fit) => (
                <button
                  key={fit}
                  onClick={() =>
                    updateClip(selected!.id, (c) => (c.kind === 'video' ? { ...c, fit } : c), true)
                  }
                  className={`py-1.5 px-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                    selected.fit === fit
                      ? 'bg-violet-600/30 border-violet-500 text-violet-200'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:bg-white/10'
                  }`}
                >
                  {fit === 'cover' ? 'Lấp đầy' : fit === 'blur' ? 'Nền mờ' : 'Vừa khung'}
                </button>
              ))}
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>Phóng to (Zoom)</span>
                <span className="font-mono">{selected.scale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={selected.scale}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'video' ? { ...c, scale: parseFloat(e.target.value) } : c
                  )
                }
                className="w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>Chuyển động ảnh (Ken Burns)</span>
              </div>
              <select
                value={selected.kenBurns || 'none'}
                onChange={(e) =>
                  updateClip(
                    selected!.id,
                    (c) =>
                      c.kind === 'video'
                        ? { ...c, kenBurns: e.target.value as 'none' | 'zoom-in' | 'zoom-out' }
                        : c,
                    true
                  )
                }
                className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 outline-none"
              >
                <option value="none" className="bg-zinc-900">Tĩnh</option>
                <option value="zoom-in" className="bg-zinc-900">Zoom vào dần</option>
                <option value="zoom-out" className="bg-zinc-900">Zoom ra dần</option>
              </select>
            </label>

            {/* CapCut Flip / Rotate */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                onClick={() =>
                  updateClip(
                    selected!.id,
                    (c) => (c.kind === 'video' ? { ...c, flipH: !c.flipH } : c),
                    true
                  )
                }
                title="Lật ngang"
                className={`py-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                  selected.flipH
                    ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                    : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" /> Ngang
              </button>
              <button
                onClick={() =>
                  updateClip(
                    selected!.id,
                    (c) => (c.kind === 'video' ? { ...c, flipV: !c.flipV } : c),
                    true
                  )
                }
                title="Lật dọc"
                className={`py-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                  selected.flipV
                    ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                    : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                }`}
              >
                <FlipVertical2 className="w-3.5 h-3.5" /> Dọc
              </button>
              <button
                onClick={() =>
                  updateClip(
                    selected!.id,
                    (c) =>
                      c.kind === 'video'
                        ? { ...c, rotation: (((c.rotation || 0) + 90) % 360) as 0 | 90 | 180 | 270 }
                        : c,
                    true
                  )
                }
                title="Xoay 90 độ"
                className="py-1.5 rounded-lg border bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10 text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" /> {selected.rotation || 0}°
              </button>
            </div>

            {/* Free Tilt Angle + Transparency */}
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Góc nghiêng</span>
                  <span className="font-mono">{selected.rotationAngle || 0}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={selected.rotationAngle || 0}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, rotationAngle: parseInt(e.target.value, 10) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Độ trong suốt</span>
                  <span className="font-mono">{Math.round((selected.opacity ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={selected.opacity ?? 1}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, opacity: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
            </div>

            {/* Background removal for video or image */}
            <div className="space-y-1.5 pt-1">
              {asset?.type === 'image' && (
                <button
                  type="button"
                  disabled={removingBg}
                  onClick={() => handleSmartRemoveBg(selected!.id, asset.id, asset.name)}
                  className="w-full py-1.5 px-2 rounded-lg bg-gradient-to-r from-emerald-600/30 to-sky-600/30 border border-emerald-400/40 text-emerald-100 text-[10px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {removingBg ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eraser className="w-3 h-3" />}
                  {removingBg ? 'Đang tách nền...' : 'Xóa nền ảnh 1 chạm (PNG trong suốt)'}
                </button>
              )}
              <ChromaKeyControls
                config={selected.chromaKey}
                onInteractionStart={pushHistorySnapshot}
                onChange={(chromaKey) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'video' ? { ...c, chromaKey } : c
                  )
                }
              />
            </div>
          </div>

          {/* Transitions & VFX (CapCut style) */}
          <div className="space-y-2 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-fuchsia-400" /> Chuyển cảnh & Hiệu ứng
              </p>
              <button
                onClick={() =>
                  applyToAllVideoClips({
                    transition: selected.transition || 'none',
                    transitionDuration: selected.transitionDuration ?? 0.4,
                    effect: selected.effect || 'none',
                  })
                }
                className="text-[10px] text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
              >
                Áp tất cả
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(TRANSITION_PRESETS) as TransitionType[]).map((tid) => (
                <button
                  key={tid}
                  onClick={() =>
                    updateClip(
                      selected!.id,
                      (c) => (c.kind === 'video' ? { ...c, transition: tid } : c),
                      true
                    )
                  }
                  className={`py-1.5 px-1 rounded-lg text-[10px] font-medium border transition cursor-pointer ${
                    (selected.transition || 'none') === tid
                      ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-200'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:bg-white/10'
                  }`}
                >
                  {TRANSITION_PRESETS[tid].label}
                </button>
              ))}
            </div>

            {(selected.transition || 'none') !== 'none' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Thời lượng chuyển cảnh</span>
                  <span className="font-mono">{(selected.transitionDuration ?? 0.4).toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1.0}
                  step={0.05}
                  value={selected.transitionDuration ?? 0.4}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, transitionDuration: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
            )}

            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 pt-1">
              Hiệu ứng hình ảnh (VFX)
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(EFFECT_PRESETS) as VideoEffectType[]).map((eid) => (
                <button
                  key={eid}
                  onClick={() =>
                    updateClip(
                      selected!.id,
                      (c) => (c.kind === 'video' ? { ...c, effect: eid } : c),
                      true
                    )
                  }
                  className={`py-1.5 px-1 rounded-lg text-[10px] font-medium border transition cursor-pointer ${
                    (selected.effect || 'none') === eid
                      ? 'bg-violet-500/30 border-violet-400 text-violet-200'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:bg-white/10'
                  }`}
                >
                  {EFFECT_PRESETS[eid].label}
                </button>
              ))}
            </div>
          </div>

          {/* Speed & Audio */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Tốc độ & Âm lượng
            </p>
            {asset?.type === 'video' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-300">
                  <span>Tốc độ phát</span>
                  <span className="font-mono">{selected.speed.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={selected.speed}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) => {
                    const nextSpeed = parseFloat(e.target.value);
                    updateClip(selected!.id, (c) => {
                      if (c.kind !== 'video') return c;
                      const srcDur = Math.max(0.2, c.sourceEnd - c.sourceStart);
                      return {
                        ...c,
                        speed: nextSpeed,
                        end: roundTime(c.start + srcDur / nextSpeed),
                      };
                    });
                  }}
                  className="w-full"
                />
              </label>
            )}

            <AudioEqControls
              volume={selected.volume}
              muted={selected.muted}
              eq={selected.audioEq}
              onInteractionStart={pushHistorySnapshot}
              onToggleMute={() =>
                updateClip(
                  selected!.id,
                  (c) => (c.kind === 'video' ? { ...c, muted: !c.muted } : c),
                  true
                )
              }
              onVolumeChange={(vol) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'video' ? { ...c, volume: vol, muted: vol === 0 } : c
                )
              }
              onEqChange={(audioEq) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'video' ? { ...c, audioEq } : c
                )
              }
            />
          </div>

          {/* Filters & Transitions */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Bộ lọc màu & Chuyển cảnh
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(FILTER_PRESETS) as FilterPresetId[]).map((fid) => (
                <button
                  key={fid}
                  onClick={() =>
                    updateClip(selected!.id, (c) => (c.kind === 'video' ? { ...c, filter: fid } : c), true)
                  }
                  className={`py-1.5 px-1 rounded-lg text-[10px] font-medium border transition cursor-pointer ${
                    selected.filter === fid
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:bg-white/10'
                  }`}
                >
                  {FILTER_PRESETS[fid].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Sáng</span>
                  <span>{Math.round(selected.brightness * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.4}
                  step={0.02}
                  value={selected.brightness}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, brightness: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Tương phản</span>
                  <span>{Math.round(selected.contrast * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.02}
                  value={selected.contrast}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, contrast: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Bão hòa</span>
                  <span>{Math.round((selected.saturation ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={selected.saturation ?? 1}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, saturation: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Độ ấm</span>
                  <span>{Math.round((selected.warmth ?? 0) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={selected.warmth ?? 0}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, warmth: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Tông màu (Hue)</span>
                  <span>{selected.hue ?? 0}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={2}
                  value={selected.hue ?? 0}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, hue: parseInt(e.target.value, 10) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Làm mờ (Blur)</span>
                  <span>{(selected.blur ?? 0).toFixed(1)}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={0.2}
                  value={selected.blur ?? 0}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, blur: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
            </div>

            <button
              onClick={() =>
                applyToAllVideoClips({
                  filter: selected.filter,
                  brightness: selected.brightness,
                  contrast: selected.contrast,
                  saturation: selected.saturation ?? 1,
                  warmth: selected.warmth ?? 0,
                  hue: selected.hue ?? 0,
                  blur: selected.blur ?? 0,
                })
              }
              className="w-full py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-sky-300 cursor-pointer"
            >
              Áp dụng màu này cho tất cả clip
            </button>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Fade vào</span>
                  <span>{selected.fadeIn.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={selected.fadeIn}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, fadeIn: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-zinc-400">
                  <span>Fade ra</span>
                  <span>{selected.fadeOut.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={selected.fadeOut}
                  onPointerDown={pushHistorySnapshot}
                  onChange={(e) =>
                    updateClip(selected!.id, (c) =>
                      c.kind === 'video' ? { ...c, fadeOut: parseFloat(e.target.value) } : c
                    )
                  }
                  className="w-full"
                />
              </label>
            </div>
          </div>
        </>
      )}

      {/* Text controls */}
      {selected.kind === 'text' && (
        <div className="space-y-2">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Nội dung chữ
            </span>
            <textarea
              rows={2}
              value={selected.text}
              onFocus={pushHistorySnapshot}
              onChange={(e) =>
                updateClip(selected!.id, (c) => (c.kind === 'text' ? { ...c, text: e.target.value } : c))
              }
              className="w-full bg-white/5 border border-white/15 rounded-lg p-2 text-xs text-white outline-none focus:border-violet-500 resize-none"
            />
          </label>

          {/* Style presets */}
          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Mẫu kiểu nhanh
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(SUBTITLE_STYLES).map(([key, preset]) => (
                <button
                  key={key}
                  onClick={() =>
                    updateClip(
                      selected!.id,
                      (c) => (c.kind === 'text' ? { ...c, style: { ...c.style, ...preset.style } } : c),
                      true
                    )
                  }
                  className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-zinc-200 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span>Cỡ chữ</span>
              <span className="font-mono">{selected.style.fontSize}px</span>
            </div>
            <input
              type="range"
              min={26}
              max={120}
              step={2}
              value={selected.style.fontSize}
              onPointerDown={pushHistorySnapshot}
              onChange={(e) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'text'
                    ? { ...c, style: { ...c.style, fontSize: parseInt(e.target.value, 10) } }
                    : c
                )
              }
              className="w-full"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span>Vị trí dọc (hoặc kéo trực tiếp trên Preview)</span>
              <span className="font-mono">{Math.round(selected.style.y * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.08}
              max={0.92}
              step={0.01}
              value={selected.style.y}
              onPointerDown={pushHistorySnapshot}
              onChange={(e) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'text'
                    ? { ...c, style: { ...c.style, y: parseFloat(e.target.value) } }
                    : c
                )
              }
              className="w-full"
            />
          </label>

          {/* Quick Text Options: Uppercase, Shadow, Align, Apply All */}
          <div className="grid grid-cols-3 gap-1">
            <button
              onClick={() =>
                updateClip(
                  selected!.id,
                  (c) => (c.kind === 'text' ? { ...c, style: { ...c.style, uppercase: !c.style.uppercase } } : c),
                  true
                )
              }
              className={`py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                selected.style.uppercase
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-white/5 border-white/10 text-zinc-400'
              }`}
            >
              IN HOA
            </button>
            <button
              onClick={() =>
                updateClip(
                  selected!.id,
                  (c) => (c.kind === 'text' ? { ...c, style: { ...c.style, shadow: !c.style.shadow } } : c),
                  true
                )
              }
              className={`py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                selected.style.shadow
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-white/5 border-white/10 text-zinc-400'
              }`}
            >
              Đổ bóng
            </button>
            <button
              onClick={() =>
                applyStyleToAllTextClips({
                  color: selected.style.color,
                  strokeColor: selected.style.strokeColor,
                  strokeWidth: selected.style.strokeWidth,
                  bgColor: selected.style.bgColor,
                  bgOpacity: selected.style.bgOpacity,
                  uppercase: selected.style.uppercase,
                  shadow: selected.style.shadow,
                  fontSize: selected.style.fontSize,
                })
              }
              className="py-1 rounded-lg border bg-sky-500/15 border-sky-500/30 text-sky-200 text-[10px] font-semibold cursor-pointer"
            >
              Áp tất cả
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Màu chữ</span>
              <input
                type="color"
                value={selected.style.color}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'text' ? { ...c, style: { ...c.style, color: e.target.value } } : c
                  )
                }
                className="w-full h-8 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Viền</span>
              <input
                type="color"
                value={selected.style.strokeColor}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'text' ? { ...c, style: { ...c.style, strokeColor: e.target.value } } : c
                  )
                }
                className="w-full h-8 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Nền hộp</span>
              <input
                type="color"
                value={selected.style.bgColor}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'text' ? { ...c, style: { ...c.style, bgColor: e.target.value } } : c
                  )
                }
                className="w-full h-8 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span>Độ mờ nền hộp</span>
              <span className="font-mono">{Math.round(selected.style.bgOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={selected.style.bgOpacity}
              onPointerDown={pushHistorySnapshot}
              onChange={(e) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'text'
                    ? { ...c, style: { ...c.style, bgOpacity: parseFloat(e.target.value) } }
                    : c
                )
              }
              className="w-full"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Bắt đầu (s)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                value={selected.start}
                onChange={(e) =>
                  updateClip(
                    selected!.id,
                    (c) => {
                      const val = clamp(parseFloat(e.target.value) || 0, 0, c.end - 0.2);
                      return { ...c, start: roundTime(val) };
                    },
                    true
                  )
                }
                className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Kết thúc (s)</span>
              <input
                type="number"
                step={0.1}
                min={selected.start + 0.2}
                value={selected.end}
                onChange={(e) =>
                  updateClip(
                    selected!.id,
                    (c) => {
                      const val = Math.max(c.start + 0.2, parseFloat(e.target.value) || c.start + 1);
                      return { ...c, end: roundTime(val) };
                    },
                    true
                  )
                }
                className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1 font-mono"
              />
            </label>
          </div>
        </div>
      )}

      {/* Image overlay controls */}
      {selected.kind === 'overlay' && (
        <div className="space-y-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Ảnh chèn trên video (kéo trực tiếp trên Preview)
          </p>

          {/* 1-click AI BG removal + Chroma Key */}
          {asset && asset.type === 'image' && (
            <button
              type="button"
              disabled={removingBg}
              onClick={() => handleSmartRemoveBg(selected!.id, asset.id, asset.name)}
              className="w-full py-2 px-2 rounded-lg bg-gradient-to-r from-emerald-600/30 to-sky-600/30 border border-emerald-400/40 text-emerald-100 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {removingBg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eraser className="w-3.5 h-3.5" />}
              {removingBg ? 'Đang tách nền...' : 'Xóa nền ảnh 1 chạm (PNG)'}
            </button>
          )}
          <ChromaKeyControls
            config={selected.chromaKey}
            onInteractionStart={pushHistorySnapshot}
            onChange={(chromaKey) =>
              updateClip(selected!.id, (c) =>
                c.kind === 'overlay' ? { ...c, chromaKey } : c
              )
            }
          />

          {/* Layer Z-order */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => moveOverlayLayer(selected!.id, 'up')}
              className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <ArrowUp className="w-3 h-3 text-sky-400" /> Lên lớp ({selected.zIndex ?? 0})
            </button>
            <button
              onClick={() => moveOverlayLayer(selected!.id, 'down')}
              className="py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <ArrowDown className="w-3 h-3 text-amber-400" /> Xuống lớp
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span>Kích thước</span>
              <span className="font-mono">{Math.round(selected.scale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.12}
              max={1.35}
              step={0.02}
              value={selected.scale}
              onPointerDown={pushHistorySnapshot}
              onChange={(e) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'overlay' ? { ...c, scale: parseFloat(e.target.value) } : c
                )
              }
              className="w-full"
            />
          </label>

          {/* Tilt angle + Flip */}
          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span>Góc nghiêng</span>
              <span className="font-mono">{selected.rotation ?? 0}°</span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={selected.rotation ?? 0}
              onPointerDown={pushHistorySnapshot}
              onChange={(e) =>
                updateClip(selected!.id, (c) =>
                  c.kind === 'overlay' ? { ...c, rotation: parseInt(e.target.value, 10) } : c
                )
              }
              className="w-full"
            />
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() =>
                updateClip(
                  selected!.id,
                  (c) => (c.kind === 'overlay' ? { ...c, flipH: !c.flipH } : c),
                  true
                )
              }
              className={`py-1 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                selected.flipH
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'bg-white/5 border-white/10 text-zinc-300'
              }`}
            >
              <FlipHorizontal2 className="w-3 h-3" /> Lật ngang
            </button>
            <button
              onClick={() =>
                updateClip(
                  selected!.id,
                  (c) => (c.kind === 'overlay' ? { ...c, flipV: !c.flipV } : c),
                  true
                )
              }
              className={`py-1 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                selected.flipV
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'bg-white/5 border-white/10 text-zinc-300'
              }`}
            >
              <FlipVertical2 className="w-3 h-3" /> Lật dọc
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Độ trong suốt</span>
                <span>{Math.round(selected.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={selected.opacity}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'overlay' ? { ...c, opacity: parseFloat(e.target.value) } : c
                  )
                }
                className="w-full"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Bo góc</span>
                <span>{selected.borderRadius}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={64}
                step={4}
                value={selected.borderRadius}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'overlay' ? { ...c, borderRadius: parseInt(e.target.value, 10) } : c
                  )
                }
                className="w-full"
              />
            </label>
          </div>

          {/* Overlay light/color filter */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Sáng</span>
                <span>{Math.round((selected.brightness ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={selected.brightness ?? 1}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'overlay' ? { ...c, brightness: parseFloat(e.target.value) } : c
                  )
                }
                className="w-full"
              />
            </label>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Tương phản</span>
                <span>{Math.round((selected.contrast ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={selected.contrast ?? 1}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'overlay' ? { ...c, contrast: parseFloat(e.target.value) } : c
                  )
                }
                className="w-full"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[10px] text-zinc-400">Hiệu ứng xuất hiện</span>
            <select
              value={selected.animation}
              onChange={(e) =>
                updateClip(
                  selected!.id,
                  (c) =>
                    c.kind === 'overlay'
                      ? { ...c, animation: e.target.value as 'none' | 'fade' | 'pop' }
                      : c,
                  true
                )
              }
              className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 outline-none"
            >
              <option value="none" className="bg-zinc-900">Không hiệu ứng</option>
              <option value="pop" className="bg-zinc-900">Bật nhẹ (Pop)</option>
              <option value="fade" className="bg-zinc-900">Mờ dần (Fade)</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Bắt đầu (s)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                value={selected.start}
                onChange={(e) =>
                  updateClip(
                    selected!.id,
                    (c) => ({ ...c, start: roundTime(clamp(parseFloat(e.target.value) || 0, 0, c.end - 0.2)) }),
                    true
                  )
                }
                className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-zinc-400">Kết thúc (s)</span>
              <input
                type="number"
                step={0.1}
                min={selected.start + 0.2}
                value={selected.end}
                onChange={(e) =>
                  updateClip(
                    selected!.id,
                    (c) => ({ ...c, end: roundTime(Math.max(c.start + 0.2, parseFloat(e.target.value) || c.start + 1)) }),
                    true
                  )
                }
                className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-1 font-mono"
              />
            </label>
          </div>
        </div>
      )}

      {/* Audio controls */}
      {selected.kind === 'audio' && (
        <div className="space-y-3">
          <AudioEqControls
            volume={selected.volume}
            muted={selected.muted}
            eq={selected.audioEq}
            onInteractionStart={pushHistorySnapshot}
            onToggleMute={() =>
              updateClip(
                selected!.id,
                (c) => (c.kind === 'audio' ? { ...c, muted: !c.muted } : c),
                true
              )
            }
            onVolumeChange={(vol) =>
              updateClip(selected!.id, (c) =>
                c.kind === 'audio' ? { ...c, volume: vol, muted: vol === 0 } : c
              )
            }
            onEqChange={(audioEq) =>
              updateClip(selected!.id, (c) =>
                c.kind === 'audio' ? { ...c, audioEq } : c
              )
            }
          />

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Fade vào</span>
                <span>{selected.fadeIn.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={3}
                step={0.1}
                value={selected.fadeIn}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'audio' ? { ...c, fadeIn: parseFloat(e.target.value) } : c
                  )
                }
                className="w-full"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Fade ra</span>
                <span>{selected.fadeOut.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                step={0.1}
                value={selected.fadeOut}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) =>
                  updateClip(selected!.id, (c) =>
                    c.kind === 'audio' ? { ...c, fadeOut: parseFloat(e.target.value) } : c
                  )
                }
                className="w-full"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
