import React from 'react';
import { Eraser } from 'lucide-react';
import type { ChromaKeyConfig } from '../types/timeline';

interface ChromaKeyControlsProps {
  config?: ChromaKeyConfig;
  onChange: (next: ChromaKeyConfig) => void;
  onInteractionStart?: () => void;
}

const DEFAULT_CK: ChromaKeyConfig = {
  enabled: false,
  color: '#00ff00',
  similarity: 0.28,
  smoothness: 0.1,
};

const COLOR_PRESETS = [
  { label: 'Xanh lá', hex: '#00ff00' },
  { label: 'Xanh dương', hex: '#0066ff' },
  { label: 'Trắng', hex: '#ffffff' },
  { label: 'Đen', hex: '#000000' },
];

export const ChromaKeyControls: React.FC<ChromaKeyControlsProps> = ({
  config,
  onChange,
  onInteractionStart,
}) => {
  const cur: ChromaKeyConfig = config ? { ...DEFAULT_CK, ...config } : DEFAULT_CK;

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          onInteractionStart?.();
          onChange({ ...cur, enabled: !cur.enabled });
        }}
        className={`w-full py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
          cur.enabled
            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
            : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
        }`}
      >
        <Eraser className="w-3 h-3" />
        {cur.enabled ? 'Đang bật Xóa phông (Chroma Key)' : 'Bật Xóa phông màu (Chroma Key)'}
      </button>

      {cur.enabled && (
        <div className="p-2 rounded-lg bg-black/30 border border-white/10 space-y-2">
          <div className="flex items-center gap-1 flex-wrap">
            {COLOR_PRESETS.map((p) => (
              <button
                key={p.hex}
                type="button"
                onClick={() => onChange({ ...cur, color: p.hex })}
                title={p.label}
                style={{ backgroundColor: p.hex }}
                className={`w-6 h-6 rounded-md border cursor-pointer ${
                  cur.color.toLowerCase() === p.hex
                    ? 'border-white ring-2 ring-emerald-400'
                    : 'border-white/25'
                }`}
              />
            ))}
            <input
              type="color"
              value={cur.color}
              onChange={(e) => onChange({ ...cur, color: e.target.value })}
              aria-label="Chọn màu cần xóa"
              className="w-7 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
            />
            <span className="text-[9px] text-zinc-400 ml-1">Màu cần xóa</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Độ nhạy</span>
                <span>{Math.round(cur.similarity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.6}
                step={0.01}
                value={cur.similarity}
                onPointerDown={onInteractionStart}
                onChange={(e) => onChange({ ...cur, similarity: parseFloat(e.target.value) })}
                className="w-full"
              />
            </label>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-zinc-400">
                <span>Mượt viền</span>
                <span>{Math.round(cur.smoothness * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.01}
                max={0.3}
                step={0.01}
                value={cur.smoothness}
                onPointerDown={onInteractionStart}
                onChange={(e) => onChange({ ...cur, smoothness: parseFloat(e.target.value) })}
                className="w-full"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
