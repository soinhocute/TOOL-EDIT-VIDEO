import React, { useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Sparkles,
  Download,
  FolderOpen,
  Save,
  Trash2,
  Film,
  MoreVertical,
  Share2,
} from 'lucide-react';
import { ASPECT_RATIOS, type AspectRatioId } from '../types/timeline';
import { useEditorStore } from '../store/useEditorStore';
import { exportProjectJsonBlob, parseImportedProjectJson } from '../lib/storage';
import { downloadBlob } from '../lib/id';

interface TopBarProps {
  onOpenAutoEdit: () => void;
  onOpenExport: () => void;
  onOpenShare: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenAutoEdit, onOpenExport, onOpenShare }) => {
  const project = useEditorStore((s) => s.project);
  const pastLen = useEditorStore((s) => s.past.length);
  const futureLen = useEditorStore((s) => s.future.length);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const renameProject = useEditorStore((s) => s.renameProject);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const resetProject = useEditorStore((s) => s.resetProject);
  const loadImportedProject = useEditorStore((s) => s.loadImportedProject);
  const setToast = useEditorStore((s) => s.setToast);

  const importRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const handleSaveJson = () => {
    const blob = exportProjectJsonBlob(project);
    const safeName = project.name.trim().replace(/\s+/g, '_') || 'du_an';
    downloadBlob(blob, `${safeName}.veproj.json`);
    setToast('Đã tải file dự án (.veproj.json) siêu nhẹ!', 'success');
    setMenuOpen(false);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseImportedProjectJson(file);
      loadImportedProject(parsed);
      setToast('Đã mở file dự án! Nếu thiếu media gốc, hãy liên kết lại trong mục Media.', 'success');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Không mở được file dự án', 'error');
    }
    setMenuOpen(false);
  };

  const handleReset = () => {
    setMenuOpen(false);
    if (window.confirm('Tạo dự án mới và xóa dữ liệu hiện tại?')) {
      resetProject();
      setToast('Đã tạo dự án trống mới', 'info');
    }
  };

  return (
    <header className="h-13 shrink-0 border-b border-white/10 bg-[#10131a]/95 px-2.5 md:px-4 flex items-center justify-between gap-2 z-30">
      {/* Left: Brand + Project Name */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-sky-500 flex items-center justify-center shrink-0 shadow-lg shadow-violet-900/30">
          <Film className="w-4.5 h-4.5 text-white" />
        </div>
        <div className="min-w-0 flex flex-col leading-tight">
          <input
            type="text"
            value={project.name}
            onChange={(e) => renameProject(e.target.value)}
            aria-label="Tên dự án"
            className="bg-transparent text-xs md:text-sm font-semibold text-white outline-none focus:bg-white/5 rounded px-1 -ml-1 truncate max-w-[125px] sm:max-w-[180px] md:max-w-[230px]"
          />
          <span className="text-[10px] text-zinc-400 px-1 -ml-1 hidden sm:block">
            ClipMini Studio • Local-first
          </span>
        </div>
      </div>

      {/* Center: Undo/Redo & Aspect ratio (desktop) */}
      <div className="flex items-center gap-1 md:gap-2">
        <button
          onClick={undo}
          disabled={pastLen === 0}
          title="Hoàn tác (Ctrl+Z)"
          className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          onClick={redo}
          disabled={futureLen === 0}
          title="Làm lại (Ctrl+Y)"
          className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="h-5 w-px bg-white/10 mx-1 hidden md:block" />

        <select
          value={project.canvas.aspectRatio}
          onChange={(e) => setAspectRatio(e.target.value as AspectRatioId)}
          aria-label="Tỷ lệ khung hình"
          className="hidden md:block whitespace-nowrap bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-xs text-zinc-200 pl-2.5 pr-6 py-1.5 outline-none cursor-pointer shrink-0"
        >
          {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((key) => (
            <option key={key} value={key} className="bg-zinc-900">
              {ASPECT_RATIOS[key].label}
            </option>
          ))}
        </select>
      </div>

      {/* Right: Auto-Edit, Project Menu, Export */}
      <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
        <button
          onClick={onOpenAutoEdit}
          className="flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white text-xs font-semibold shadow-md shadow-violet-900/30 transition cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Tự động Edit</span>
          <span className="sm:hidden">AI</span>
        </button>

        <button
          onClick={onOpenShare}
          title="Đóng gói & Chia sẻ Link"
          aria-label="Đóng gói và chia sẻ link"
          className="flex items-center gap-1.5 p-1.5 md:px-2.5 md:py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 text-xs font-medium transition cursor-pointer shrink-0"
        >
          <Share2 className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden xl:inline">Chia sẻ</span>
        </button>

        <button
          onClick={onOpenExport}
          aria-label="Xuất video MP4"
          className="flex items-center gap-1.5 px-2.5 md:px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold transition cursor-pointer shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Xuất MP4</span>
        </button>

        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            title="Quản lý dự án"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 transition cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[#181c26] border border-white/10 shadow-2xl p-1.5 z-50 text-xs">
                <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Khung hình (Nhanh)
                </div>
                <div className="grid grid-cols-4 gap-1 px-1.5 pb-1.5">
                  {(Object.keys(ASPECT_RATIOS) as AspectRatioId[]).map((key) => (
                    <button
                      key={key}
                      onClick={() => {
                        setAspectRatio(key);
                        setMenuOpen(false);
                      }}
                      className={`py-1 rounded-md text-[10px] font-semibold transition ${
                        project.canvas.aspectRatio === key
                          ? 'bg-violet-600 text-white'
                          : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      {key}
                    </button>
                  ))}
                </div>
                <div className="h-px bg-white/10 my-1" />
                <button
                  onClick={handleSaveJson}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-200 hover:bg-white/10 transition"
                >
                  <Save className="w-3.5 h-3.5 text-sky-400" />
                  Lưu file dự án (.json)
                </button>
                <button
                  onClick={() => importRef.current?.click()}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-zinc-200 hover:bg-white/10 transition"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                  Mở file dự án (.json)
                </button>
                <div className="h-px bg-white/10 my-1" />
                <button
                  onClick={handleReset}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-400 hover:bg-rose-500/15 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Tạo dự án mới
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <input
        ref={importRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportJson}
      />
    </header>
  );
};
