import React from 'react';
import {
  Scissors,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Volume2,
  VolumeX,
  Sliders,
  Type,
  Music,
  Film,
  Layers,
  Copy,
} from 'lucide-react';
import {
  FILTER_PRESETS,
  SUBTITLE_STYLES,
  type FilterPresetId,
  type TimelineClip,
} from '../types/timeline';
import { useEditorStore } from '../store/useEditorStore';
import { clamp, formatTime, roundTime } from '../lib/id';

export const InspectorPanel: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const updateClip = useEditorStore((s) => s.updateClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const moveClipOrder = useEditorStore((s) => s.moveClipOrder);

  let selected: TimelineClip | null = null;
  for (const t of project.tracks) {
    const found = t.clips.find((c) => c.id === selectedClipId);
    if (found) {
      selected = found;
      break;
    }
  }

  if (!selected) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center text-zinc-400">
        <Sliders className="w-8 h-8 mb-2 opacity-40" />
        <p className="text-xs font-semibold text-zinc-300">Chưa chọn đoạn clip nào</p>
        <p className="text-[11px] mt-1 leading-relaxed">
          Chạm vào một block Video, Chữ/Phụ đề hoặc Nhạc nền trên Timeline để chỉnh sửa chi tiết.
        </p>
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

            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  updateClip(
                    selected!.id,
                    (c) => (c.kind === 'video' ? { ...c, muted: !c.muted } : c),
                    true
                  )
                }
                className={`p-1.5 rounded-lg border cursor-pointer ${
                  selected.muted
                    ? 'bg-rose-500/20 border-rose-500/30 text-rose-300'
                    : 'bg-white/5 border-white/10 text-zinc-200'
                }`}
              >
                {selected.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selected.muted ? 0 : selected.volume}
                onPointerDown={pushHistorySnapshot}
                onChange={(e) => {
                  const vol = parseFloat(e.target.value);
                  updateClip(selected!.id, (c) =>
                    c.kind === 'video' ? { ...c, volume: vol, muted: vol === 0 } : c
                  );
                }}
                className="flex-1"
              />
              <span className="font-mono text-[11px] w-9 text-right">
                {Math.round((selected.muted ? 0 : selected.volume) * 100)}%
              </span>
            </div>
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
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span>Kích thước</span>
              <span className="font-mono">{Math.round(selected.scale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1.1}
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
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Độ mờ</span>
                <span>{Math.round(selected.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.15}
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
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                updateClip(
                  selected!.id,
                  (c) => (c.kind === 'audio' ? { ...c, muted: !c.muted } : c),
                  true
                )
              }
              className={`p-1.5 rounded-lg border cursor-pointer ${
                selected.muted
                  ? 'bg-rose-500/20 border-rose-500/30 text-rose-300'
                  : 'bg-white/5 border-white/10 text-zinc-200'
              }`}
            >
              {selected.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={selected.muted ? 0 : selected.volume}
              onPointerDown={pushHistorySnapshot}
              onChange={(e) => {
                const vol = parseFloat(e.target.value);
                updateClip(selected!.id, (c) =>
                  c.kind === 'audio' ? { ...c, volume: vol, muted: vol === 0 } : c
                );
              }}
              className="flex-1"
            />
            <span className="font-mono text-[11px] w-9 text-right">
              {Math.round((selected.muted ? 0 : selected.volume) * 100)}%
            </span>
          </div>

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
