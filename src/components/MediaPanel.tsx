import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Plus,
  Type,
  Music,
  Image as ImageIcon,
  Video,
  Trash2,
  Wand2,
  AlertTriangle,
  Link2,
  Loader2,
  Layers,
  Smile,
  HardDrive,
  Search,
  FolderOpen,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { createDemoMediaPack, ingestMediaFile } from '../lib/media';
import { formatBytes, formatTime, uid } from '../lib/id';
import { STICKER_EMOJIS } from '../types/timeline';
import {
  deleteFromMediaLibrary,
  listMediaLibrary,
  loadLibraryItemBlob,
  type LibraryEntry,
} from '../lib/storage';

interface MediaPanelProps {
  onOpenAutoEdit: () => void;
}

export const MediaPanel: React.FC<MediaPanelProps> = ({ onOpenAutoEdit }) => {
  const assets = useEditorStore((s) => s.project.assets);
  const addAssets = useEditorStore((s) => s.addAssets);
  const addAssetToTimeline = useEditorStore((s) => s.addAssetToTimeline);
  const addOverlayClip = useEditorStore((s) => s.addOverlayClip);
  const addTextClip = useEditorStore((s) => s.addTextClip);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const removeAsset = useEditorStore((s) => s.removeAsset);
  const relinkAssetFile = useEditorStore((s) => s.relinkAssetFile);
  const setToast = useEditorStore((s) => s.setToast);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const relinkInputRef = useRef<HTMLInputElement>(null);
  const [relinkTargetId, setRelinkTargetId] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState<string | null>(null);
  const [showStickers, setShowStickers] = useState(false);
  const [panelTab, setPanelTab] = useState<'project' | 'library'>('project');
  const [libraryItems, setLibraryItems] = useState<LibraryEntry[]>([]);
  const [libSearch, setLibSearch] = useState('');
  const loading = loadingText !== null;

  const refreshLibrary = async () => {
    const items = await listMediaLibrary();
    setLibraryItems(items);
  };

  useEffect(() => {
    if (panelTab === 'library') {
      refreshLibrary();
    }
  }, [panelTab, assets.length]);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setLoadingText(`Đang phân tích 0/${files.length}...`);
    try {
      const results = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setLoadingText(`Đang phân tích ${i + 1}/${files.length}...`);
        try {
          const item = await ingestMediaFile(file);
          results.push(item);
        } catch (err) {
          setToast(err instanceof Error ? err.message : `Lỗi đọc file ${file.name}`, 'error');
        }
      }
      if (results.length > 0) {
        addAssets(results, true);
        setToast(`Đã thêm ${results.length} file vào dự án & Kho lưu trữ cục bộ!`, 'success');
        if (panelTab === 'library') refreshLibrary();
      }
    } finally {
      setLoadingText(null);
    }
  };

  const handleUseFromLibrary = async (entry: LibraryEntry, asOverlay = false) => {
    const existing = assets.find((a) => a.name === entry.name && a.size === entry.size);
    if (existing) {
      if (asOverlay && existing.type === 'image') {
        addOverlayClip(existing.id);
        setToast('Đã chèn ảnh từ dự án lên video!', 'success');
      } else {
        addAssetToTimeline(existing.id);
        setToast('Đã chèn media vào Timeline!', 'success');
      }
      return;
    }

    const blob = await loadLibraryItemBlob(entry.id);
    if (!blob) {
      setToast('File gốc không còn trong bộ nhớ trình duyệt.', 'error');
      return;
    }
    const { savedAt: _s, ...base } = entry;
    const newId = uid(entry.type === 'video' ? 'vid' : entry.type === 'image' ? 'img' : 'aud');
    const url = URL.createObjectURL(blob);
    addAssets([{ asset: { ...base, id: newId, url }, blob }], !asOverlay);
    if (asOverlay && entry.type === 'image') {
      addOverlayClip(newId);
    }
    setToast(`Đã lấy "${entry.name}" từ Kho lưu trữ!`, 'success');
  };

  const handleDeleteFromLibrary = async (id: string) => {
    await deleteFromMediaLibrary(id);
    setLibraryItems((prev) => prev.filter((item) => item.id !== id));
    setToast('Đã xóa khỏi Kho lưu trữ cục bộ', 'info');
  };

  const handleCreateDemo = async () => {
    setLoadingText('Đang tạo gói Demo...');
    try {
      const demoItems = await createDemoMediaPack();
      addAssets(demoItems, true);
      setToast('Đã tạo 3 cảnh mẫu + nhạc beat 120 BPM! Bấm Play hoặc "Tự động Edit" để thử ngay.', 'success');
    } catch {
      setToast('Không thể tạo dữ liệu mẫu.', 'error');
    } finally {
      setLoadingText(null);
    }
  };

  const handleRelinkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !relinkTargetId) return;
    const url = URL.createObjectURL(file);
    relinkAssetFile(relinkTargetId, file, url);
    setRelinkTargetId(null);
    setToast('Đã liên kết lại file media gốc!', 'success');
  };

  const totalLibBytes = libraryItems.reduce((sum, a) => sum + (a.size || 0), 0);
  const filteredLib = libSearch.trim()
    ? libraryItems.filter((a) => a.name.toLowerCase().includes(libSearch.toLowerCase()))
    : libraryItems;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Action Header */}
      <div className="p-2.5 space-y-2 border-b border-white/10 shrink-0">
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={loading}
          className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-dashed border-white/25 text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-sky-400" />}
          {loadingText || 'Thêm Video / Ảnh / Nhạc'}
        </button>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => addTextClip('Tiêu đề nổi bật', undefined, 3)}
            className="py-1.5 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-zinc-200 flex items-center justify-center gap-1 transition cursor-pointer"
          >
            <Type className="w-3.5 h-3.5 text-amber-400" />
            Chữ
          </button>
          <button
            onClick={() => setShowStickers((v) => !v)}
            className={`py-1.5 px-1.5 rounded-lg border text-[10px] font-medium flex items-center justify-center gap-1 transition cursor-pointer ${
              showStickers
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-200'
            }`}
          >
            <Smile className="w-3.5 h-3.5 text-amber-300" />
            Sticker
          </button>
          <button
            onClick={onOpenAutoEdit}
            className="py-1.5 px-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-[10px] font-semibold text-violet-200 flex items-center justify-center gap-1 transition cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5 text-violet-300" />
            Dựng AI
          </button>
        </div>

        {showStickers && (
          <div className="p-2 rounded-xl bg-black/35 border border-white/10 grid grid-cols-6 gap-1">
            {STICKER_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                onClick={() => {
                  addStickerClip(emoji);
                  setToast(`Đã thêm nhãn dán ${emoji} — kéo trên Preview để đặt vị trí!`, 'success');
                }}
                className="h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-lg transition cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Project vs Persistent Local Vault tabs */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-black/35 border border-white/10 text-[10px] font-semibold">
          <button
            onClick={() => setPanelTab('project')}
            className={`py-1.5 rounded-md flex items-center justify-center gap-1 transition cursor-pointer ${
              panelTab === 'project' ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FolderOpen className="w-3 h-3" /> Dự án ({assets.length})
          </button>
          <button
            onClick={() => setPanelTab('library')}
            className={`py-1.5 rounded-md flex items-center justify-center gap-1 transition cursor-pointer ${
              panelTab === 'library' ? 'bg-sky-500/25 text-sky-200' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <HardDrive className="w-3 h-3" /> Kho lưu trữ
          </button>
        </div>
      </div>

      {/* Tab 1: Current Project Media */}
      {panelTab === 'project' ? (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {assets.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-3 py-8 gap-3">
              <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-400">
                <Video className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-semibold text-zinc-200">Chưa có media nào</p>
                <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                  Tải video/ảnh/nhạc từ thiết bị (tự lưu vào Kho cục bộ để dùng lại), hoặc tạo bộ Demo thử ngay.
                </p>
              </div>
              <button
                onClick={handleCreateDemo}
                disabled={loading}
                className="mt-1 px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 text-white text-xs font-semibold shadow-lg hover:brightness-110 transition cursor-pointer disabled:opacity-50"
              >
                Tạo gói Demo thử ngay
              </button>
            </div>
          ) : (
            assets.map((asset) => {
              const missing = !asset.url;
              return (
                <div
                  key={asset.id}
                  className="group flex items-center gap-2 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition"
                >
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center relative">
                    {asset.thumbnail ? (
                      <img src={asset.thumbnail} alt={asset.name} className="w-full h-full object-cover" />
                    ) : asset.type === 'audio' ? (
                      <Music className="w-5 h-5 text-emerald-400" />
                    ) : asset.type === 'image' ? (
                      <ImageIcon className="w-5 h-5 text-sky-400" />
                    ) : (
                      <Video className="w-5 h-5 text-violet-400" />
                    )}
                    <span className="absolute bottom-0.5 right-0.5 text-[8px] px-1 rounded bg-black/75 text-zinc-200 font-mono">
                      {formatTime(asset.duration).replace(/\.\d+$/, '')}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-zinc-100 truncate">{asset.name}</p>
                    <div className="flex items-center gap-1 mt-0.5 text-[9px] text-zinc-400 flex-wrap">
                      <span>{formatBytes(asset.size)}</span>
                      {asset.beats && asset.beats.length > 0 && (
                        <span className="px-1 rounded bg-emerald-500/15 text-emerald-300">
                          {asset.beats.length} beat
                        </span>
                      )}
                      {asset.transcript && asset.transcript.length > 0 && (
                        <span className="px-1 rounded bg-amber-500/15 text-amber-300">
                          {asset.transcript.length} sub
                        </span>
                      )}
                    </div>
                    {missing && (
                      <button
                        onClick={() => {
                          setRelinkTargetId(asset.id);
                          relinkInputRef.current?.click();
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[10px] text-amber-300 hover:text-amber-200"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        <Link2 className="w-3 h-3" /> Liên kết lại
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      onClick={() => addAssetToTimeline(asset.id)}
                      title="Chèn vào Timeline chính"
                      className="p-1.5 rounded-lg bg-sky-500/20 text-sky-300 hover:bg-sky-500/35 transition cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    {asset.type === 'image' && (
                      <button
                        onClick={() => {
                          addOverlayClip(asset.id);
                          setToast('Đã chèn ảnh lên trên video — kéo trực tiếp trên Preview!', 'success');
                        }}
                        title="Chèn ảnh đè lên video (Overlay / Logo)"
                        className="p-1.5 rounded-lg bg-violet-500/20 text-violet-300 hover:bg-violet-500/35 transition cursor-pointer"
                      >
                        <Layers className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      onClick={() => removeAsset(asset.id)}
                      title="Xóa khỏi dự án"
                      className="p-1.5 rounded-lg text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300 transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Tab 2: Persistent Local Media Vault (IndexedDB across projects) */
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="px-2.5 pt-2 shrink-0 space-y-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Tìm video/ảnh/nhạc đã lưu..."
                className="w-full bg-black/35 border border-white/10 rounded-lg pl-7 pr-2 py-1.5 text-[11px] text-zinc-100 outline-none focus:border-sky-500"
              />
            </div>
            <div className="flex justify-between text-[10px] text-zinc-400 px-0.5">
              <span>{libraryItems.length} file cục bộ</span>
              <span className="font-mono text-sky-300">{formatBytes(totalLibBytes)}</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {filteredLib.length === 0 ? (
              <div className="text-center py-8 px-3 text-[11px] text-zinc-400 leading-relaxed">
                <HardDrive className="w-7 h-7 mx-auto mb-2 opacity-35" />
                Kho lưu trữ đang trống. Mọi video/ảnh/nhạc bạn tải lên sẽ tự động lưu tại đây (trình duyệt máy bạn) để dùng lại cho các dự án sau!
              </div>
            ) : (
              filteredLib.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-2 p-2 rounded-xl bg-sky-500/[0.05] hover:bg-sky-500/[0.1] border border-sky-400/15 transition"
                >
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center">
                    {entry.thumbnail ? (
                      <img src={entry.thumbnail} alt={entry.name} className="w-full h-full object-cover" />
                    ) : entry.type === 'audio' ? (
                      <Music className="w-5 h-5 text-emerald-400" />
                    ) : entry.type === 'image' ? (
                      <ImageIcon className="w-5 h-5 text-sky-400" />
                    ) : (
                      <Video className="w-5 h-5 text-violet-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-zinc-100 truncate">{entry.name}</p>
                    <p className="text-[9px] text-zinc-400">
                      {formatBytes(entry.size)} • {formatTime(entry.duration).replace(/\.\d+$/, '')}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      onClick={() => handleUseFromLibrary(entry, false)}
                      title="Dùng lại trong Timeline"
                      className="px-1.5 py-1 rounded-md bg-sky-500/20 text-sky-200 text-[9px] font-semibold cursor-pointer"
                    >
                      + Dùng
                    </button>
                    {entry.type === 'image' ? (
                      <button
                        onClick={() => handleUseFromLibrary(entry, true)}
                        title="Chèn đè lên video"
                        className="px-1.5 py-0.5 rounded-md bg-violet-500/20 text-violet-200 text-[9px] cursor-pointer"
                      >
                        Lớp
                      </button>
                    ) : null}
                    <button
                      onClick={() => handleDeleteFromLibrary(entry.id)}
                      title="Xóa khỏi Kho cục bộ"
                      className="p-1 rounded-md text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer flex justify-center"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {panelTab === 'project' && assets.length > 0 && (
        <div className="p-2 border-t border-white/10 shrink-0 text-[10px] text-zinc-500 flex items-center justify-between">
          <span>{assets.length} file trong dự án</span>
          <button
            onClick={handleCreateDemo}
            disabled={loading}
            className="text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
          >
            + Thêm demo
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        className="hidden"
        onChange={handleFiles}
      />
      <input
        ref={relinkInputRef}
        type="file"
        accept="video/*,image/*,audio/*"
        className="hidden"
        onChange={handleRelinkFile}
      />
    </div>
  );
};
