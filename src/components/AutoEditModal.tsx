import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Sparkles,
  Wand2,
  Music,
  Scissors,
  SlidersHorizontal,
  KeyRound,
  Loader2,
  CheckCircle2,
  Cpu,
  MessageSquareText,
  Trash2,
  RotateCcw,
  FileText,
  Link2,
  Search,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { runLocalAutoEdit, type AutoEditPreset } from '../lib/autoEdit';
import { runCloudAIDirector } from '../lib/aiDirector';
import {
  applyTranscriptCutsAndSync,
  createSampleTikTokTranscript,
  exportCaptionsToSrt,
  findMatchingSegmentIdsAI,
  findMatchingSegmentIdsLocal,
  parseSrtOrVtt,
  transcribeAssetWithAI,
} from '../lib/transcript';
import {
  applyRangeCutOrReplace,
  parseRangePromptAI,
  parseRangePromptLocal,
} from '../lib/rangeEditor';
import { downloadBlob, formatTime } from '../lib/id';
import { SUBTITLE_STYLES, type TranscriptSegment } from '../types/timeline';

interface AutoEditModalProps {
  open: boolean;
  onClose: () => void;
}

const PRESETS: Array<{
  id: AutoEditPreset;
  label: string;
  desc: string;
  samplePrompt: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'short-tiktok',
    label: 'TikTok / Reels 30s',
    desc: 'Khung 9:16, tone rực rỡ, thêm tiêu đề & phụ đề',
    samplePrompt:
      'Dựng video dọc 9:16 khoảng 30s kiểu TikTok, màu rực rỡ, thêm tiêu đề "Bí quyết làm nhanh", thêm phụ đề chữ vàng viền đen',
    icon: <Sparkles className="w-4 h-4 text-fuchsia-400" />,
  },
  {
    id: 'remove-silence',
    label: 'Cắt khoảng lặng',
    desc: 'Tự cắt đoạn im lặng bằng Web Audio (0 MB)',
    samplePrompt: 'Cắt gọn toàn bộ khoảng lặng nói chuyện, giữ nhịp nhanh, giảm nhạc nền còn 22%',
    icon: <Scissors className="w-4 h-4 text-sky-400" />,
  },
  {
    id: 'beat-montage',
    label: 'Ghép theo nhịp nhạc',
    desc: 'Tự bắt beat & chuyển cảnh đồng bộ',
    samplePrompt: 'Ghép ảnh và clip tự động theo nhịp beat của nhạc nền, chuyển cảnh mượt',
    icon: <Music className="w-4 h-4 text-emerald-400" />,
  },
  {
    id: 'iterative-tweak',
    label: 'Chỉnh tiếp dự án',
    desc: 'Ra lệnh sửa trực tiếp Timeline hiện tại',
    samplePrompt: 'Giảm nhạc nền 25%, đổi màu cinematic, chữ to hơn',
    icon: <SlidersHorizontal className="w-4 h-4 text-amber-400" />,
  },
];

export const AutoEditModal: React.FC<AutoEditModalProps> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const blobMap = useEditorStore((s) => s.blobMap);
  const aiConfig = useEditorStore((s) => s.aiConfig);
  const setAIConfig = useEditorStore((s) => s.setAIConfig);
  const setAssetTranscript = useEditorStore((s) => s.setAssetTranscript);
  const syncMusicToVideo = useEditorStore((s) => s.syncMusicToVideo);
  const applyProjectSnapshot = useEditorStore((s) => s.applyProjectSnapshot);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setToast = useEditorStore((s) => s.setToast);

  const [tab, setTab] = useState<'range' | 'transcript' | 'prompt'>('range');
  const [preset, setPreset] = useState<AutoEditPreset>('short-tiktok');
  const [prompt, setPrompt] = useState(PRESETS[0].samplePrompt);
  const [showKeySettings, setShowKeySettings] = useState(false);
  const [workerStatus, setWorkerStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Range cut & replace state ("cắt 14-18s nối lại" / "cắt 14-18s chèn ảnh")
  const imageAssets = useMemo(
    () => project.assets.filter((a) => a.type === 'image'),
    [project.assets]
  );
  const [rangePrompt, setRangePrompt] = useState('Cắt đoạn từ giây 14-18 rồi nối khít 2 đầu lại');
  const [rangeStart, setRangeStart] = useState<string>('14');
  const [rangeEnd, setRangeEnd] = useState<string>('18');
  const [rangeMode, setRangeMode] = useState<'remove' | 'replace'>('remove');
  const [replaceImageId, setReplaceImageId] = useState<string>('');
  const [shiftCaptionsOpt, setShiftCaptionsOpt] = useState(true);
  const chosenImageId =
    imageAssets.find((a) => a.id === replaceImageId)?.id || imageAssets[0]?.id || '';

  // Transcript / semantic cut state
  const targetAssets = useMemo(
    () => project.assets.filter((a) => a.type === 'video' || a.type === 'audio'),
    [project.assets]
  );
  const firstVideo = targetAssets.find((a) => a.type === 'video') || targetAssets[0];
  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const activeAsset =
    targetAssets.find((a) => a.id === selectedAssetId) ||
    firstVideo ||
    null;

  const [draftSegments, setDraftSegments] = useState<TranscriptSegment[] | null>(null);
  const [cutQuery, setCutQuery] = useState('xóa đoạn nhân vật nói về giá tiền');
  const [showSrtBox, setShowSrtBox] = useState(false);
  const [srtText, setSrtText] = useState('');
  const [syncMusicOpt, setSyncMusicOpt] = useState(true);
  const [genCaptionsOpt, setGenCaptionsOpt] = useState(true);
  const [autoPunchZoomOpt, setAutoPunchZoomOpt] = useState(true);
  const [captionStyleKey, setCaptionStyleKey] = useState<keyof typeof SUBTITLE_STYLES>('tiktokYellow');
  const srtFileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const segments: TranscriptSegment[] =
    draftSegments ?? activeAsset?.transcript ?? [];

  const updateSegments = (next: TranscriptSegment[]) => {
    setDraftSegments(next);
    if (activeAsset) setAssetTranscript(activeAsset.id, next);
  };

  const handleSelectPreset = (p: (typeof PRESETS)[number]) => {
    setPreset(p.id);
    setPrompt(p.samplePrompt);
    setSummary(null);
    setError(null);
  };

  const handleRunPromptEdit = async () => {
    setError(null);
    setSummary(null);
    setRunning(true);
    try {
      if (aiConfig.provider === 'local') {
        const res = runLocalAutoEdit(project, prompt, preset);
        applyProjectSnapshot(res.project, true);
        setSummary(res.summary);
        setToast('Đã tự động dựng xong! Bạn có thể sửa trực tiếp trên Timeline.', 'success');
      } else {
        const res = await runCloudAIDirector(project, prompt, aiConfig);
        applyProjectSnapshot(res.project, true);
        setSummary(res.summary);
        setToast('AI Director đã cập nhật Timeline thành công!', 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi tự động dựng video.');
    } finally {
      setRunning(false);
    }
  };

  const handleTranscribe = async () => {
    if (!activeAsset) {
      setError('Hãy tải lên 1 video TikTok trong mục Media trước.');
      return;
    }
    const blob = blobMap.get(activeAsset.id);
    if (!blob) {
      setError('Không tìm thấy dữ liệu file video gốc (hãy liên kết lại file trong mục Media).');
      return;
    }
    setError(null);
    setSummary(null);
    setRunning(true);
    try {
      const segs = await transcribeAssetWithAI(activeAsset, blob, aiConfig);
      if (segs.length === 0) {
        setError('Không phát hiện lời thoại rõ ràng trong video.');
      } else {
        updateSegments(segs);
        setToast(`Đã tách thành công ${segs.length} câu thoại có mốc thời gian!`, 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tách lời thoại.');
    } finally {
      setRunning(false);
    }
  };

  const handleParseSrt = (raw: string) => {
    const parsed = parseSrtOrVtt(raw);
    if (parsed.length === 0) {
      setError('Không đọc được định dạng .SRT/.VTT. Hãy kiểm tra lại mốc thời gian dạng 00:00:01,000 --> 00:00:04,000.');
      return;
    }
    setError(null);
    updateSegments(parsed);
    setShowSrtBox(false);
    setToast(`Đã nhập ${parsed.length} câu phụ đề từ file SRT/VTT!`, 'success');
  };

  const handleSrtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    handleParseSrt(text);
  };

  const handleLoadSampleTranscript = () => {
    const dur = activeAsset?.duration || 12;
    const sample = createSampleTikTokTranscript(dur);
    setError(null);
    updateSegments(sample);
    setToast('Đã nạp kịch bản TikTok mẫu — bấm "Tìm & đánh dấu xóa" để thử cắt đoạn giá tiền!', 'info');
  };

  const handleSmartFindCut = async () => {
    if (segments.length === 0) {
      setError('Chưa có lời thoại. Hãy bấm "Tự nghe & tách lời", nhập .SRT hoặc "Nạp kịch bản mẫu".');
      return;
    }
    setError(null);
    setRunning(true);
    try {
      const ids =
        aiConfig.provider === 'worker' || (aiConfig.provider !== 'local' && aiConfig.apiKey.trim())
          ? await findMatchingSegmentIdsAI(segments, cutQuery, aiConfig)
          : findMatchingSegmentIdsLocal(segments, cutQuery);

      if (ids.length === 0) {
        setError('Không tìm thấy câu thoại nào khớp với yêu cầu. Thử ghi từ khóa cụ thể hơn (ví dụ: "giá", "199k", "zalo").');
      } else {
        const idSet = new Set(ids);
        const next = segments.map((s) => (idSet.has(s.id) ? { ...s, removed: true } : s));
        updateSegments(next);
        setToast(`Đã đánh dấu xóa ${ids.length} đoạn thoại khớp yêu cầu!`, 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi phân tích câu thoại.');
    } finally {
      setRunning(false);
    }
  };

  const handleRunRangeCut = async () => {
    setError(null);
    setSummary(null);
    setRunning(true);
    try {
      // First check if user typed explicit numeric range in prompt or use the numeric inputs directly
      const hasPromptRange = /\d+(?:\.\d+)?\s*(?:-|–|—|đến|tới|to)\s*\d+/.test(rangePrompt.toLowerCase());
      let ranges: Array<{ start: number; end: number }> = [];
      let mode: 'remove' | 'replace' = rangeMode;
      let targetImgId = chosenImageId;

      if (hasPromptRange) {
        if (aiConfig.provider === 'worker' || (aiConfig.provider === 'gemini' && aiConfig.apiKey.trim())) {
          const parsed = await parseRangePromptAI(project, rangePrompt, aiConfig, chosenImageId || undefined);
          ranges = parsed.ranges;
          mode = parsed.mode === 'replace' || rangeMode === 'replace' ? 'replace' : 'remove';
          targetImgId = parsed.replaceAssetId || chosenImageId;
        } else {
          const parsed = parseRangePromptLocal(rangePrompt, chosenImageId || undefined);
          ranges = parsed.ranges;
          mode = parsed.mode === 'replace' || rangeMode === 'replace' ? 'replace' : 'remove';
        }
      }

      if (ranges.length === 0) {
        const s = parseFloat(rangeStart);
        const e = parseFloat(rangeEnd);
        if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s + 0.1) {
          throw new Error('Hãy nhập khoảng giây hợp lệ (ví dụ: Từ 14 đến 18) hoặc ghi rõ trong ô yêu cầu.');
        }
        ranges = [{ start: s, end: e }];
      }

      const res = applyRangeCutOrReplace(project, {
        ranges,
        mode,
        replaceAssetId: mode === 'replace' ? targetImgId : undefined,
        syncMusic: syncMusicOpt,
        shiftCaptions: shiftCaptionsOpt,
        autoPunchZoom: autoPunchZoomOpt,
      });
      applyProjectSnapshot(res.project, true);
      setSummary(res.summary);
      setToast(
        mode === 'replace'
          ? 'Đã cắt đoạn & chèn ảnh đúng vào vị trí đó!'
          : 'Đã cắt bỏ đoạn video & nối khít 2 đầu!',
        'success'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cắt/thay đoạn video.');
    } finally {
      setRunning(false);
    }
  };

  const handleApplyTranscriptCut = () => {
    if (!activeAsset) {
      setError('Hãy chọn 1 video để áp dụng cắt sửa.');
      return;
    }
    if (segments.length === 0) {
      setError('Chưa có dữ liệu lời thoại.');
      return;
    }
    setError(null);
    const res = applyTranscriptCutsAndSync(project, activeAsset.id, segments, {
      syncMusic: syncMusicOpt,
      generateCaptions: genCaptionsOpt,
      captionStyleKey,
      autoPunchZoom: autoPunchZoomOpt,
    });
    applyProjectSnapshot(res.project, true);
    setSummary(res.summary);
    setToast('Đã cắt đoạn thoại, nối khít video & đồng bộ phụ đề/nhạc nền!', 'success');
  };

  const toggleSegRemoved = (segId: string) => {
    updateSegments(
      segments.map((s) => (s.id === segId ? { ...s, removed: !s.removed } : s))
    );
  };

  const removedCount = segments.filter((s) => s.removed).length;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl bg-[#121621] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-fuchsia-600 flex items-center justify-center">
              <Wand2 className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Tự động Edit & Cắt theo lời thoại</h2>
              <p className="text-[11px] text-zinc-400">
                Xóa đoạn cụ thể (vd: giá tiền) • Khớp nhạc ↔ Video • Tạo caption đồng bộ
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-3 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/30 border border-white/10 text-[11px] font-semibold">
            <button
              onClick={() => {
                setTab('range');
                setError(null);
              }}
              className={`py-2 rounded-lg flex items-center justify-center gap-1 transition cursor-pointer ${
                tab === 'range'
                  ? 'bg-violet-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              Cắt & Thay đoạn
            </button>
            <button
              onClick={() => {
                setTab('transcript');
                setError(null);
              }}
              className={`py-2 rounded-lg flex items-center justify-center gap-1 transition cursor-pointer ${
                tab === 'transcript'
                  ? 'bg-violet-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              Theo lời thoại
            </button>
            <button
              onClick={() => {
                setTab('prompt');
                setError(null);
              }}
              className={`py-2 rounded-lg flex items-center justify-center gap-1 transition cursor-pointer ${
                tab === 'prompt'
                  ? 'bg-violet-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Tự động nhanh
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Engine Mode Switch */}
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="flex items-center gap-2 text-xs min-w-0">
              {aiConfig.provider === 'local' ? (
                <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <KeyRound className="w-4 h-4 text-violet-400 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="font-semibold text-zinc-100 truncate">
                  {aiConfig.provider === 'local'
                    ? 'Cục bộ (0 MB, không cần API key)'
                    : aiConfig.provider === 'worker'
                      ? 'Cloudflare Worker (Không cần Key trên máy)'
                      : aiConfig.provider === 'gemini'
                        ? 'AI Cloud: Google Gemini'
                        : 'AI Cloud: OpenAI / Groq'}
                </p>
                <p className="text-[10px] text-zinc-400 truncate">
                  {aiConfig.provider === 'local'
                    ? 'Cắt từ khóa tiếng Việt + khớp nhạc + nhập .SRT miễn phí.'
                    : aiConfig.provider === 'worker'
                      ? 'Gọi qua proxy bảo mật /api/* (giấu key trong Cloudflare Secrets).'
                      : 'Hỗ trợ tự nghe tách lời (STT) & cắt thông minh theo ngữ nghĩa.'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowKeySettings((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-zinc-200 shrink-0 cursor-pointer"
            >
              {showKeySettings ? 'Ẩn cấu hình' : 'Cấu hình AI'}
            </button>
          </div>

          {showKeySettings && (
            <div className="p-3 rounded-xl bg-black/30 border border-white/10 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'local', label: 'Cục bộ (Free)' },
                  { id: 'worker', label: 'CF Worker' },
                  { id: 'gemini', label: 'Gemini API' },
                  { id: 'openai-compatible', label: 'OpenAI / Groq' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => {
                      setWorkerStatus(null);
                      setAIConfig({
                        provider: opt.id as typeof aiConfig.provider,
                        model:
                          opt.id === 'gemini' || opt.id === 'worker'
                            ? 'gemini-2.5-flash'
                            : opt.id === 'openai-compatible'
                              ? 'gpt-4o-mini'
                              : '',
                      });
                    }}
                    className={`py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      aiConfig.provider === opt.id
                        ? 'bg-violet-600/30 border-violet-500 text-violet-200'
                        : 'bg-white/5 border-white/10 text-zinc-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {aiConfig.provider === 'worker' && (
                <div className="space-y-2">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="URL Worker (để trống = dùng /api cùng tên miền)"
                      value={aiConfig.workerUrl || ''}
                      onChange={(e) => setAIConfig({ workerUrl: e.target.value })}
                      className="flex-1 bg-white/5 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setWorkerStatus('Đang kiểm tra...');
                        try {
                          const base = (aiConfig.workerUrl || '').trim().replace(/\/$/, '');
                          const res = await fetch(`${base}/api/health`);
                          if (!res.ok) throw new Error(`HTTP ${res.status}`);
                          const data = (await res.json()) as {
                            providers?: { gemini?: boolean; groq?: boolean; openai?: boolean };
                          };
                          const p = data.providers || {};
                          setWorkerStatus(
                            `Kết nối OK! Gemini: ${p.gemini ? '✅' : '❌'} • Groq: ${p.groq ? '✅' : '❌'} • OpenAI: ${p.openai ? '✅' : '❌'}`
                          );
                        } catch (err) {
                          setWorkerStatus(
                            `Chưa kết nối được Worker (${err instanceof Error ? err.message : 'lỗi'}).`
                          );
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Kiểm tra
                    </button>
                  </div>
                  {workerStatus && (
                    <p className="text-[10px] text-zinc-300 font-mono">{workerStatus}</p>
                  )}
                  <div className="pt-1 border-t border-white/10 flex items-center gap-2">
                    <span className="text-[10px] text-zinc-400 shrink-0">Nguồn tách lời (STT):</span>
                    <select
                      value={aiConfig.sttProvider || 'auto'}
                      onChange={(e) =>
                        setAIConfig({ sttProvider: e.target.value as typeof aiConfig.sttProvider })
                      }
                      className="flex-1 bg-white/5 border border-white/15 rounded-lg px-2 py-1 text-[11px] outline-none"
                    >
                      <option value="auto" className="bg-zinc-900">Tự động (Gemini Audio qua Worker)</option>
                      <option value="groq" className="bg-zinc-900">Groq Whisper (qua Worker)</option>
                      <option value="openai" className="bg-zinc-900">OpenAI Whisper (qua Worker)</option>
                      <option value="gemini" className="bg-zinc-900">Gemini Audio (qua Worker)</option>
                    </select>
                  </div>
                </div>
              )}

              {aiConfig.provider !== 'local' && aiConfig.provider !== 'worker' && (
                <>
                  <input
                    type="password"
                    placeholder="Dán API Key (chỉ lưu cục bộ trên máy bạn)..."
                    value={aiConfig.apiKey}
                    onChange={(e) => setAIConfig({ apiKey: e.target.value })}
                    className="w-full bg-white/5 border border-white/15 rounded-lg px-2.5 py-2 text-xs outline-none focus:border-violet-500"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Model (vd: gemini-2.5-flash)"
                      value={aiConfig.model}
                      onChange={(e) => setAIConfig({ model: e.target.value })}
                      className="bg-white/5 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                    />
                    {aiConfig.provider === 'openai-compatible' && (
                      <input
                        type="text"
                        placeholder="Base URL (vd: https://api.groq.com/openai/v1)"
                        value={aiConfig.baseUrl}
                        onChange={(e) => setAIConfig({ baseUrl: e.target.value })}
                        className="bg-white/5 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs outline-none"
                      />
                    )}
                  </div>
                  <div className="pt-1 border-t border-white/10 flex items-center gap-2">
                    <span className="text-[10px] text-zinc-400 shrink-0">Nguồn tách lời (STT):</span>
                    <select
                      value={aiConfig.sttProvider || 'auto'}
                      onChange={(e) =>
                        setAIConfig({ sttProvider: e.target.value as typeof aiConfig.sttProvider })
                      }
                      className="flex-1 bg-white/5 border border-white/15 rounded-lg px-2 py-1 text-[11px] outline-none"
                    >
                      <option value="auto" className="bg-zinc-900">Tự động theo provider trên</option>
                      <option value="gemini" className="bg-zinc-900">Gemini Audio</option>
                      <option value="groq" className="bg-zinc-900">Groq Whisper (nhanh nhất)</option>
                      <option value="openai" className="bg-zinc-900">OpenAI Whisper</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 0: AI Cut & Replace Exact Range (e.g. 14s-18s join OR insert image) */}
          {tab === 'range' && (
            <div className="space-y-3 text-xs">
              <div className="p-2.5 rounded-xl bg-violet-500/10 border border-violet-500/25 text-[11px] text-violet-100 leading-relaxed">
                Gõ yêu cầu kiểu tự nhiên (vd: <em>&quot;cắt đoạn từ giây 14-18 và nối lại&quot;</em> hoặc <em>&quot;cắt từ 2-5s rồi chèn ảnh vào chỗ đó&quot;</em>) — tool sẽ tự cắt đúng 2 đầu, bỏ đoạn giữa, <strong>nối khít 2 đoạn</strong> hoặc <strong>chèn ảnh thay thế</strong>!
              </div>

              <textarea
                rows={2}
                value={rangePrompt}
                onChange={(e) => setRangePrompt(e.target.value)}
                placeholder='Ví dụ: "Cắt bỏ đoạn 14-18s rồi nối lại" hoặc "Cắt 0:14 đến 0:18 và chèn ảnh"'
                className="w-full rounded-xl bg-black/35 border border-white/15 p-2.5 text-xs text-white outline-none focus:border-violet-500 resize-none"
              />

              {/* Explicit Mode */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRangeMode('remove')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                    rangeMode === 'remove'
                      ? 'bg-rose-500/25 border-rose-400 text-rose-100'
                      : 'bg-white/5 border-white/10 text-zinc-400'
                  }`}
                >
                  Cắt bỏ & Nối khít 2 đầu
                </button>
                <button
                  type="button"
                  onClick={() => setRangeMode('replace')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                    rangeMode === 'replace'
                      ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                      : 'bg-white/5 border-white/10 text-zinc-400'
                  }`}
                >
                  Cắt & Chèn ảnh vào chỗ đó
                </button>
              </div>

              {/* Exact Numeric Fallback Inputs */}
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-zinc-400">
                    <span>Từ giây</span>
                    <button
                      type="button"
                      onClick={() => setRangeStart(useEditorStore.getState().playhead.toFixed(1))}
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      Lấy vạch phát
                    </button>
                  </div>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className="w-full bg-black/35 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-zinc-400">
                    <span>Đến giây</span>
                    <button
                      type="button"
                      onClick={() => setRangeEnd(useEditorStore.getState().playhead.toFixed(1))}
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      Lấy vạch phát
                    </button>
                  </div>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="w-full bg-black/35 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white outline-none"
                  />
                </label>
              </div>

              {rangeMode === 'replace' && (
                <label className="block space-y-1">
                  <span className="text-[10px] text-zinc-400">Chọn ảnh để chèn vào đoạn đã cắt</span>
                  {imageAssets.length === 0 ? (
                    <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2">
                      Chưa có ảnh nào trong dự án. Hãy thêm ảnh trong mục <strong>Media</strong> (hoặc lấy từ <strong>Kho lưu trữ</strong>) trước nhé.
                    </p>
                  ) : (
                    <select
                      value={chosenImageId}
                      onChange={(e) => setReplaceImageId(e.target.value)}
                      className="w-full bg-black/35 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white outline-none"
                    >
                      {imageAssets.map((img) => (
                        <option key={img.id} value={img.id} className="bg-zinc-900">
                          {img.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-zinc-200 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncMusicOpt}
                    onChange={(e) => setSyncMusicOpt(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Tự khớp lại nhạc nền
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shiftCaptionsOpt}
                    onChange={(e) => setShiftCaptionsOpt(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Dịch chuyển phụ đề/ảnh chèn
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoPunchZoomOpt}
                    onChange={(e) => setAutoPunchZoomOpt(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Zoom nhẹ chỗ nối
                </label>
              </div>
            </div>
          )}

          {/* TAB 1: Transcript & Semantic Cut */}
          {tab === 'transcript' && (
            <div className="space-y-3 text-xs">
              {targetAssets.length === 0 ? (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-100 text-[11px] leading-relaxed">
                  Hãy tải lên <strong>video TikTok (file MP4/MOV)</strong> trong mục <strong>Media</strong> trước. Sau đó quay lại đây để tự tách lời thoại, xóa đoạn cụ thể (như giá tiền), khớp nhạc nền và tạo phụ đề đồng bộ!
                </div>
              ) : (
                <>
                  {/* Select video + action buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={activeAsset?.id || ''}
                      onChange={(e) => {
                        setSelectedAssetId(e.target.value);
                        setDraftSegments(null);
                      }}
                      className="flex-1 min-w-[160px] bg-white/5 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none"
                    >
                      {targetAssets.map((a) => (
                        <option key={a.id} value={a.id} className="bg-zinc-900">
                          {a.name} ({formatTime(a.duration)})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleTranscribe}
                      disabled={running}
                      className="px-3 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageSquareText className="w-3.5 h-3.5" />}
                      Tự tách lời (STT)
                    </button>
                    <button
                      onClick={() => srtFileRef.current?.click()}
                      className="px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-amber-300" />
                      Nhập .SRT
                    </button>
                    <button
                      onClick={() => setShowSrtBox((v) => !v)}
                      className="px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 cursor-pointer"
                    >
                      Dán SRT
                    </button>
                    <button
                      onClick={() => {
                        const srt = exportCaptionsToSrt(project);
                        if (!srt) {
                          setToast('Chưa có phụ đề nào trên Timeline để xuất .SRT.', 'info');
                          return;
                        }
                        downloadBlob(
                          new Blob([srt], { type: 'text/plain;charset=utf-8' }),
                          `${project.name.trim().replace(/\s+/g, '_') || 'phude'}.srt`
                        );
                        setToast('Đã tải file phụ đề .SRT!', 'success');
                      }}
                      title="Xuất phụ đề hiện tại trên Timeline ra file .SRT"
                      className="px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 cursor-pointer"
                    >
                      Xuất .SRT
                    </button>
                    <button
                      onClick={handleLoadSampleTranscript}
                      className="px-2.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 cursor-pointer"
                    >
                      Nạp mẫu
                    </button>
                  </div>

                  {showSrtBox && (
                    <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-2">
                      <textarea
                        rows={4}
                        value={srtText}
                        onChange={(e) => setSrtText(e.target.value)}
                        placeholder={`Dán nội dung .SRT hoặc .VTT vào đây:\n1\n00:00:00,000 --> 00:00:03,000\nXin chào mọi người...`}
                        className="w-full rounded-lg bg-black/40 border border-white/15 p-2 text-[11px] font-mono text-zinc-100 outline-none resize-none"
                      />
                      <button
                        onClick={() => handleParseSrt(srtText)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-black font-bold text-[11px] cursor-pointer"
                      >
                        Đọc phụ đề SRT
                      </button>
                    </div>
                  )}

                  {/* Semantic cut prompt */}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={cutQuery}
                      onChange={(e) => setCutQuery(e.target.value)}
                      placeholder='Ví dụ: "xóa đoạn nhân vật nói về giá tiền", "xóa phần liên hệ zalo"...'
                      className="flex-1 bg-black/35 border border-white/15 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
                    />
                    <button
                      onClick={handleSmartFindCut}
                      disabled={running || segments.length === 0}
                      className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40"
                    >
                      <Search className="w-3.5 h-3.5" />
                      Tìm & đánh dấu xóa
                    </button>
                  </div>

                  {/* Interactive transcript list */}
                  {segments.length > 0 && (
                    <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                      {segments.map((seg) => (
                        <div
                          key={seg.id}
                          onClick={() => setPlayhead(seg.start)}
                          className={`flex items-start gap-2 p-2 rounded-xl border transition cursor-pointer ${
                            seg.removed
                              ? 'bg-rose-950/35 border-rose-500/40 opacity-75'
                              : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                          }`}
                        >
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-black/40 text-zinc-300 shrink-0 mt-0.5">
                            {formatTime(seg.start)}
                          </span>
                          <p
                            className={`flex-1 text-[11px] leading-relaxed ${
                              seg.removed ? 'line-through text-rose-200' : 'text-zinc-100'
                            }`}
                          >
                            {seg.text}
                          </p>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSegRemoved(seg.id);
                            }}
                            title={seg.removed ? 'Khôi phục đoạn này' : 'Đánh dấu xóa đoạn này'}
                            className={`p-1.5 rounded-lg shrink-0 cursor-pointer ${
                              seg.removed
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/30'
                            }`}
                          >
                            {seg.removed ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Options */}
                  <div className="space-y-2 pt-1 text-[11px] text-zinc-200">
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={syncMusicOpt}
                          onChange={(e) => setSyncMusicOpt(e.target.checked)}
                          className="accent-violet-500"
                        />
                        Khớp nhạc nền với video mới
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={genCaptionsOpt}
                          onChange={(e) => setGenCaptionsOpt(e.target.checked)}
                          className="accent-violet-500"
                        />
                        Tạo caption đồng bộ
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoPunchZoomOpt}
                          onChange={(e) => setAutoPunchZoomOpt(e.target.checked)}
                          className="accent-violet-500"
                        />
                        Zoom nhảy cảnh nhẹ (1.0× ↔ 1.12×)
                      </label>
                    </div>
                    {genCaptionsOpt && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] text-zinc-400">Kiểu phụ đề:</span>
                        {Object.entries(SUBTITLE_STYLES).map(([key, preset]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setCaptionStyleKey(key as keyof typeof SUBTITLE_STYLES)}
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-medium cursor-pointer ${
                              captionStyleKey === key
                                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                : 'bg-white/5 border-white/10 text-zinc-400 hover:bg-white/10'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: Prompt Quick Edit */}
          {tab === 'prompt' && (
            <div className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Chọn kịch bản nhanh
                  </p>
                  <button
                    onClick={() => {
                      const msg = syncMusicToVideo();
                      setSummary([msg]);
                      setToast(msg, 'success');
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] font-semibold text-emerald-200 cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    Khớp nhạc ↔ Video ngay
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => handleSelectPreset(p)}
                      className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
                        preset === p.id
                          ? 'bg-violet-600/20 border-violet-500/70'
                          : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        {p.icon}
                        <span>{p.label}</span>
                      </div>
                      <p className="text-[10px] text-zinc-400 mt-1">{p.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Mô tả yêu cầu chỉnh sửa của bạn
                </span>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder='Ví dụ: Dựng dọc 9:16 30s, cắt khoảng lặng, thêm tiêu đề "5 mẹo quay đẹp", giảm nhạc nền còn 20%...'
                  className="w-full rounded-xl bg-black/30 border border-white/15 p-3 text-xs text-white outline-none focus:border-violet-500 resize-none leading-relaxed"
                />
              </label>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              {error}
            </div>
          )}

          {summary && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Đã áp dụng lên Timeline:
              </div>
              <ul className="list-disc list-inside text-[11px] text-emerald-100 space-y-0.5">
                {summary.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#0e121b] flex items-center justify-end gap-2 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            {summary ? 'Chỉnh tiếp trên Timeline' : 'Đóng'}
          </button>
          {tab === 'range' ? (
            <button
              onClick={handleRunRangeCut}
              disabled={running}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-violet-600 hover:brightness-110 text-xs font-bold text-white flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-40"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
              {rangeMode === 'replace' ? 'Cắt & Chèn ảnh ngay' : 'Cắt & Nối khít 2 đầu'}
            </button>
          ) : tab === 'transcript' ? (
            <button
              onClick={handleApplyTranscriptCut}
              disabled={running || segments.length === 0}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 hover:brightness-110 text-xs font-bold text-white flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-40"
            >
              <Scissors className="w-3.5 h-3.5" />
              Áp dụng cắt ({removedCount} đoạn) & đồng bộ
            </button>
          ) : (
            <button
              onClick={handleRunPromptEdit}
              disabled={running}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:brightness-110 text-xs font-bold text-white flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-50"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {running ? 'Đang dựng...' : 'Thực hiện tự động Edit'}
            </button>
          )}
        </div>
      </div>

      <input
        ref={srtFileRef}
        type="file"
        accept=".srt,.vtt,.txt"
        className="hidden"
        onChange={handleSrtFile}
      />
    </div>
  );
};
