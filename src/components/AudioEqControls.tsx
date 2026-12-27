import React from 'react';
import { Volume2, VolumeX, Mic } from 'lucide-react';
import type { AudioEQ } from '../types/timeline';

interface AudioEqControlsProps {
  volume: number;
  muted: boolean;
  eq?: AudioEQ;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onEqChange: (next: AudioEQ) => void;
  onInteractionStart?: () => void;
}

const DEFAULT_EQ: AudioEQ = {
  bass: 0,
  treble: 0,
  clarity: false,
  pan: 0,
};

export const AudioEqControls: React.FC<AudioEqControlsProps> = ({
  volume,
  muted,
  eq,
  onVolumeChange,
  onToggleMute,
  onEqChange,
  onInteractionStart,
}) => {
  const cur: AudioEQ = eq ? { ...DEFAULT_EQ, ...eq } : DEFAULT_EQ;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleMute}
          className={`p-1.5 rounded-lg border cursor-pointer ${
            muted
              ? 'bg-rose-500/20 border-rose-500/30 text-rose-300'
              : 'bg-white/5 border-white/10 text-zinc-200'
          }`}
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={muted ? 0 : volume}
          onPointerDown={onInteractionStart}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          className="flex-1"
        />
        <span className="font-mono text-[11px] w-9 text-right">
          {Math.round((muted ? 0 : volume) * 100)}%
        </span>
      </div>

      {/* Voice clarity / gentle noise cut */}
      <button
        type="button"
        onClick={() => {
          onInteractionStart?.();
          onEqChange({ ...cur, clarity: !cur.clarity });
        }}
        className={`w-full py-1.5 px-2 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
          cur.clarity
            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
            : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
        }`}
      >
        <Mic className="w-3 h-3" />
        {cur.clarity ? 'Đã bật: Rõ giọng & khử ồn nhẹ' : 'Bật Rõ giọng / Khử ồn nhẹ'}
      </button>

      {/* EQ Sliders */}
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10px] text-zinc-400">
            <span>Bass</span>
            <span className="font-mono">{cur.bass > 0 ? `+${cur.bass}` : cur.bass}dB</span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={cur.bass}
            onPointerDown={onInteractionStart}
            onChange={(e) => onEqChange({ ...cur, bass: parseInt(e.target.value, 10) })}
            className="w-full"
          />
        </label>
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10px] text-zinc-400">
            <span>Treble</span>
            <span className="font-mono">{cur.treble > 0 ? `+${cur.treble}` : cur.treble}dB</span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={cur.treble}
            onPointerDown={onInteractionStart}
            onChange={(e) => onEqChange({ ...cur, treble: parseInt(e.target.value, 10) })}
            className="w-full"
          />
        </label>
      </div>

      <label className="block space-y-0.5">
        <div className="flex justify-between text-[10px] text-zinc-400">
          <span>Cân bằng Trái / Phải (Pan)</span>
          <span className="font-mono">
            {Math.abs(cur.pan) < 0.05
              ? 'Giữa'
              : cur.pan < 0
                ? `L ${Math.round(Math.abs(cur.pan) * 100)}%`
                : `R ${Math.round(cur.pan * 100)}%`}
          </span>
        </div>
        <input
          type="range"
          min={-1}
          max={1}
          step={0.05}
          value={cur.pan}
          onPointerDown={onInteractionStart}
          onChange={(e) => onEqChange({ ...cur, pan: parseFloat(e.target.value) })}
          className="w-full"
        />
      </label>
    </div>
  );
};
