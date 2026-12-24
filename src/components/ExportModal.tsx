import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Cpu, CheckCircle2, Loader2, AlertCircle } from 'lucide-react';
import { useEditorStore, getProjectDuration } from '../store/useEditorStore';
import {
  exportProjectVideo,
  getExportDimensions,
  supportsWebCodecsMP4,
  type ExportResult,
} from '../lib/exporter';
import { downloadBlob, formatBytes, formatTime } from '../lib/id';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const blobMap = useEditorStore((s) => s.blobMap);
  const setToast = useEditorStore((s) => s.setToast);

  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [quality, setQuality] = useState<'compact' | 'balanced' | 'high'>('balanced');
  const [hasWebCodecs, setHasWebCodecs] = useState<boolean | null>(null);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      supportsWebCodecsMP4().then(setHasWebCodecs);
      setError(null);
      setResult(null);
      setProgress(0);
      setStatus('');
    }
  }, [open]);

  if (!open) return null;

  const dims = getExportDimensions(project, resolution);
  const duration = getProjectDuration(project);

  const handleStart = async () => {
    setExporting(true);
    setError(null);
    setResult(null);
    setProgress(2);
    setStatus('Đang khởi tạo bộ xuất video...');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await exportProjectVideo(project, blobMap, {
        resolution,
        fps,
        quality,
        signal: controller.signal,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStatus(msg);
        },
      });
      setResult(res);
      downloadBlob(res.blob, res.filename);
      setToast(`Đã xuất video ${res.filename} (${formatBytes(res.blob.size)})!`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xuất video thất bại.');
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setExporting(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#121621] border border-white/15 shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-bold text-white">Xuất video trực tiếp trên máy</h2>
          </div>
          <button
            onClick={() => {
              if (exporting) handleCancel();
              onClose();
            }}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {/* Engine Badge */}
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
            <Cpu className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100">
                {hasWebCodecs === null
                  ? 'Đang kiểm tra bộ mã hoá...'
                  : hasWebCodecs
                    ? 'WebCodecs MP4 (Phần cứng • Siêu nhẹ)'
                    : 'Chế độ tương thích (MediaRecorder Fallback)'}
              </p>
              <p className="text-[10px] text-zinc-400">
                {dims.width}×{dims.height} • {fps}fps • Thời lượng {formatTime(duration)}
              </p>
            </div>
          </div>

          {/* Options */}
          <div className="space-y-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block mb-1.5">
                Độ phân giải
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(['720p', '1080p'] as const).map((r) => (
                  <button
                    key={r}
                    disabled={exporting}
                    onClick={() => setResolution(r)}
                    className={`py-2 rounded-xl border font-semibold cursor-pointer ${
                      resolution === r
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-white/5 border-white/10 text-zinc-400'
                    }`}
                  >
                    {r} {r === '720p' ? '(Nhanh, nhẹ)' : '(Nét cao)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block mb-1.5">
                  FPS
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {([24, 30, 60] as const).map((f) => (
                    <button
                      key={f}
                      disabled={exporting}
                      onClick={() => setFps(f)}
                      className={`py-1.5 rounded-lg border font-mono cursor-pointer ${
                        fps === f
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-white/5 border-white/10 text-zinc-400'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block mb-1.5">
                  Dung lượng / Nét
                </span>
                <select
                  disabled={exporting}
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as typeof quality)}
                  className="w-full py-1.5 px-2 rounded-lg bg-white/5 border border-white/10 text-zinc-200 outline-none"
                >
                  <option value="compact" className="bg-zinc-900">Nhẹ nhất</option>
                  <option value="balanced" className="bg-zinc-900">Cân bằng</option>
                  <option value="high" className="bg-zinc-900">Rõ nét cao</option>
                </select>
              </div>
            </div>
          </div>

          {/* Progress */}
          {(exporting || result) && (
            <div className="space-y-2 p-3 rounded-xl bg-black/35 border border-white/10">
              <div className="flex justify-between text-[11px]">
                <span className="text-zinc-200 truncate">{status}</span>
                <span className="font-mono font-bold text-sky-300">{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{ width: `${progress}%` }}
                  className="h-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all duration-150"
                />
              </div>
              {result && (
                <div className="flex items-center justify-between pt-1 text-[11px] text-emerald-300">
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {result.filename} ({formatBytes(result.blob.size)})
                  </span>
                  <button
                    onClick={() => downloadBlob(result.blob, result.filename)}
                    className="underline font-semibold cursor-pointer"
                  >
                    Tải lại
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-white/10 bg-[#0e121b] flex justify-end gap-2">
          {exporting ? (
            <button
              onClick={handleCancel}
              className="px-4 py-2 rounded-xl bg-rose-500/20 text-rose-200 font-semibold cursor-pointer"
            >
              Hủy xuất
            </button>
          ) : (
            <>
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-200 cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={handleStart}
                disabled={duration <= 0.1}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Bắt đầu xuất
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
