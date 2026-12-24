import React, { useState } from 'react';
import {
  X,
  Share2,
  Copy,
  Check,
  Globe,
  Package,
  ShieldCheck,
  Save,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { exportProjectJsonBlob } from '../lib/storage';
import { downloadBlob } from '../lib/id';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const setToast = useEditorStore((s) => s.setToast);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  const isLocal = /localhost|127\.0\.0\.1/.test(currentUrl);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      setToast('Đã sao chép link ứng dụng!', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setToast('Không sao chép được, hãy copy trực tiếp trên thanh địa chỉ.', 'error');
    }
  };

  const handleExportJson = () => {
    const blob = exportProjectJsonBlob(project);
    const safeName = project.name.trim().replace(/\s+/g, '_') || 'du_an';
    downloadBlob(blob, `${safeName}.veproj.json`);
    setToast('Đã xuất file dự án .veproj.json để gửi sang thiết bị khác!', 'success');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-2xl sm:rounded-2xl bg-[#121621] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">Đóng gói & Chia sẻ Link</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
          {/* Current URL */}
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
            <p className="font-semibold text-zinc-200">Link hiện tại của ứng dụng</p>
            <div className="flex gap-1.5">
              <input
                readOnly
                value={currentUrl}
                className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
              />
              <button
                onClick={handleCopy}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Đã copy' : 'Copy'}
              </button>
            </div>
            {isLocal && (
              <p className="text-[10px] text-amber-300 leading-relaxed">
                Bạn đang mở trên <strong>localhost</strong> (chỉ máy bạn thấy). Xem 2 cách bên dưới để tạo link công khai gửi cho bất kỳ ai dùng trên điện thoại & laptop!
              </p>
            )}
          </div>

          {/* Deploy via public link */}
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Globe className="w-4 h-4" />
              Cách 1: Cloudflare Pages + Worker (từ GitHub)
            </div>
            <ol className="list-decimal list-inside text-[11px] text-emerald-50/90 space-y-1 leading-relaxed">
              <li>Kết nối repo <code className="px-1 py-0.5 rounded bg-black/40 font-mono">soinhocute/TOOL-EDIT-VIDEO</code> trên <strong>Cloudflare Pages</strong> (Build: <code className="font-mono">npm run build</code>, Output: <code className="font-mono">dist</code>).</li>
              <li><strong>Pages Functions</strong> (<code className="font-mono">/api/*</code>) tự động chạy proxy từ <code className="font-mono">functions/api/[[path]].js</code>!</li>
              <li>Trong <strong>Settings → Variables & Secrets</strong> thêm <code className="font-mono">GEMINI_API_KEY</code> (và/hoặc <code className="font-mono">GROQ_API_KEY</code>) → chọn chế độ <strong>CF Worker</strong> trong app là ai vào link cũng dùng được ngay.</li>
            </ol>
          </div>

          {/* Send zip package */}
          <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/25 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-violet-300">
              <Package className="w-4 h-4" />
              Cách 2: Đóng gói file .zip gửi người khác
            </div>
            <p className="text-[11px] text-violet-50/90 leading-relaxed">
              Lệnh <code className="px-1 py-0.5 rounded bg-black/40 font-mono">npm run package</code> tạo sẵn file <code className="px-1 py-0.5 rounded bg-black/40 font-mono">ClipMini-Studio-web.zip</code> cực nhẹ để bạn gửi qua Zalo / Google Drive / Email. Có sẵn file cấu hình <code className="font-mono">netlify.toml</code> và <code className="font-mono">vercel.json</code>.
            </p>
          </div>

          {/* Project JSON sharing */}
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-zinc-100">Gửi bản nháp dự án hiện tại</p>
              <p className="text-[10px] text-zinc-400">
                Chỉ vài KB (.veproj.json) — lưu toàn bộ Timeline, phụ đề, vị trí ảnh chèn & cài đặt.
              </p>
            </div>
            <button
              onClick={handleExportJson}
              className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-100 font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-sky-400" />
              Tải .json
            </button>
          </div>

          {/* Security Note */}
          <div className="p-2.5 rounded-xl bg-black/30 border border-white/10 flex items-start gap-2 text-[10px] text-zinc-400 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <span>
              <strong>Bảo mật API Key:</strong> Tool không gắn cứng key vào code. Mỗi người mở link sẽ dùng chế độ cục bộ miễn phí hoặc tự nhập key riêng (lưu trên trình duyệt họ). Nếu muốn mọi người dùng chung key của bạn an toàn, hãy deploy file mẫu <code className="text-zinc-200 font-mono">deploy/worker-proxy.js</code> lên Cloudflare Workers.
            </span>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-white/10 bg-[#0e121b] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
