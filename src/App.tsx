import { useEffect, useState } from 'react';
import { FolderPlus, Sliders, Sparkles, Scissors, Download, X } from 'lucide-react';
import { useEditorStore, getProjectDuration } from './store/useEditorStore';
import { TopBar } from './components/TopBar';
import { MediaPanel } from './components/MediaPanel';
import { PreviewPlayer } from './components/PreviewPlayer';
import { InspectorPanel } from './components/InspectorPanel';
import { Timeline } from './components/Timeline';
import { AutoEditModal } from './components/AutoEditModal';
import { ExportModal } from './components/ExportModal';
import { ShareModal } from './components/ShareModal';

type MobileSheet = 'none' | 'media' | 'inspector';

export function App() {
  const initFromStorage = useEditorStore((s) => s.initFromStorage);
  const toast = useEditorStore((s) => s.toast);
  const clearToast = useEditorStore((s) => s.clearToast);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);

  const [autoEditOpen, setAutoEditOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>('none');

  // Restore last project from IndexedDB
  useEffect(() => {
    initFromStorage();
  }, [initFromStorage]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => clearToast(), 3500);
    return () => window.clearTimeout(t);
  }, [toast, clearToast]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const state = useEditorStore.getState();

      if (e.code === 'Space') {
        e.preventDefault();
        state.togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        state.undo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        state.redo();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        state.splitClipAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (state.selectedClipId) {
          e.preventDefault();
          state.duplicateClip(state.selectedClipId);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selectedClipId) {
          e.preventDefault();
          state.deleteClip(state.selectedClipId);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.setPlayhead(Math.max(0, state.playhead - 0.2));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        state.setPlayhead(Math.min(getProjectDuration(state.project), state.playhead + 0.2));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#0b0d12] text-zinc-100 overflow-hidden">
      <TopBar
        onOpenAutoEdit={() => setAutoEditOpen(true)}
        onOpenExport={() => setExportOpen(true)}
        onOpenShare={() => setShareOpen(true)}
      />

      {/* Main Workspace */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Desktop & Tablet Landscape (lg+) */}
        <div className="hidden lg:flex flex-1 min-h-0 flex-col">
          <div className="flex-1 min-h-0 grid grid-cols-[270px_1fr_290px]">
            <aside className="border-r border-white/10 bg-[#0f1219] min-h-0 overflow-hidden">
              <MediaPanel onOpenAutoEdit={() => setAutoEditOpen(true)} />
            </aside>
            <section className="min-h-0 min-w-0 overflow-hidden">
              <PreviewPlayer />
            </section>
            <aside className="border-l border-white/10 bg-[#0f1219] min-h-0 overflow-hidden">
              <InspectorPanel />
            </aside>
          </div>
          <div className="h-[215px] shrink-0">
            <Timeline />
          </div>
        </div>

        {/* Mobile & Small Tablet (< lg) — CapCut-style vertical layout */}
        <div className="flex lg:hidden flex-1 min-h-0 flex-col relative">
          <section className="flex-1 min-h-0 overflow-hidden">
            <PreviewPlayer />
          </section>
          <div className="h-[195px] shrink-0">
            <Timeline />
          </div>

          {/* Mobile Bottom Navigation Bar */}
          <nav
            style={{ paddingBottom: 'var(--safe-bottom)' }}
            className="shrink-0 bg-[#10141e] border-t border-white/10 grid grid-cols-5 text-[10px] font-medium text-zinc-300"
          >
            <button
              onClick={() => setMobileSheet(mobileSheet === 'media' ? 'none' : 'media')}
              className={`py-2 flex flex-col items-center gap-0.5 ${
                mobileSheet === 'media' ? 'text-sky-400' : ''
              }`}
            >
              <FolderPlus className="w-4 h-4" />
              <span>Media</span>
            </button>
            <button
              onClick={() => setAutoEditOpen(true)}
              className="py-2 flex flex-col items-center gap-0.5 text-violet-300"
            >
              <Sparkles className="w-4 h-4" />
              <span>Tự động</span>
            </button>
            <button
              onClick={() => setMobileSheet(mobileSheet === 'inspector' ? 'none' : 'inspector')}
              className={`py-2 flex flex-col items-center gap-0.5 ${
                mobileSheet === 'inspector'
                  ? 'text-amber-300'
                  : selectedClipId
                    ? 'text-white'
                    : 'text-zinc-500'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Chỉnh sửa</span>
            </button>
            <button
              onClick={() => useEditorStore.getState().splitClipAtPlayhead()}
              className="py-2 flex flex-col items-center gap-0.5"
            >
              <Scissors className="w-4 h-4" />
              <span>Cắt đôi</span>
            </button>
            <button
              onClick={() => setExportOpen(true)}
              className="py-2 flex flex-col items-center gap-0.5 text-sky-400"
            >
              <Download className="w-4 h-4" />
              <span>Xuất</span>
            </button>
          </nav>

          {/* Mobile Bottom Sheet Overlay */}
          {mobileSheet !== 'none' && (
            <div className="absolute inset-0 z-40 flex flex-col justify-end bg-black/55 backdrop-blur-[2px]">
              <div className="flex-1" onClick={() => setMobileSheet('none')} />
              <div className="h-[62%] bg-[#121621] border-t border-white/15 rounded-t-2xl flex flex-col overflow-hidden shadow-2xl">
                <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between shrink-0">
                  <span className="text-xs font-bold text-white">
                    {mobileSheet === 'media' ? 'Kho Media & Tạo Demo' : 'Chỉnh sửa Clip'}
                  </span>
                  <button
                    onClick={() => setMobileSheet('none')}
                    className="p-1 rounded-lg text-zinc-400 hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden">
                  {mobileSheet === 'media' ? (
                    <MediaPanel
                      onOpenAutoEdit={() => {
                        setMobileSheet('none');
                        setAutoEditOpen(true);
                      }}
                    />
                  ) : (
                    <InspectorPanel />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Modals */}
      <AutoEditModal open={autoEditOpen} onClose={() => setAutoEditOpen(false)} />
      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] max-w-[92vw]">
          <div
            onClick={clearToast}
            className={`px-4 py-2 rounded-xl text-xs font-medium shadow-2xl border backdrop-blur cursor-pointer ${
              toast.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-100'
                : toast.type === 'error'
                  ? 'bg-rose-950/90 border-rose-500/40 text-rose-100'
                  : 'bg-zinc-900/90 border-white/15 text-zinc-100'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
