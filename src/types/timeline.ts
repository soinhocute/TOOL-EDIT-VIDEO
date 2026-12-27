export type AspectRatioId = '9:16' | '16:9' | '1:1' | '4:5';

export const ASPECT_RATIOS: Record<
  AspectRatioId,
  { label: string; width: number; height: number; short: string }
> = {
  '9:16': { label: 'Dọc 9:16 (TikTok / Reels)', width: 1080, height: 1920, short: '9:16' },
  '16:9': { label: 'Ngang 16:9 (YouTube)', width: 1920, height: 1080, short: '16:9' },
  '1:1': { label: 'Vuông 1:1 (Feed)', width: 1080, height: 1080, short: '1:1' },
  '4:5': { label: 'Dọc 4:5 (Instagram)', width: 1080, height: 1350, short: '4:5' },
};

export type FilterPresetId =
  | 'none'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'bw'
  | 'vintage'
  | 'cinematic'
  | 'pastel'
  | 'peach'
  | 'cyberpunk'
  | 'japanese'
  | 'crisp';

export const FILTER_PRESETS: Record<FilterPresetId, { label: string; css: string }> = {
  none: { label: 'Gốc', css: 'none' },
  vivid: { label: 'Rực rỡ', css: 'contrast(1.12) saturate(1.32)' },
  warm: { label: 'Ấm áp', css: 'sepia(0.22) saturate(1.22) brightness(1.04)' },
  cool: { label: 'Mát lạnh', css: 'hue-rotate(12deg) saturate(1.08) contrast(1.08)' },
  bw: { label: 'Đen trắng', css: 'grayscale(1) contrast(1.2)' },
  vintage: { label: 'Vintage', css: 'sepia(0.45) contrast(0.95) brightness(1.03) saturate(0.85)' },
  cinematic: { label: 'Điện ảnh', css: 'contrast(1.18) saturate(0.92) brightness(0.97)' },
  pastel: { label: 'Pastel', css: 'brightness(1.08) saturate(0.78) contrast(0.92)' },
  peach: { label: 'Hồng đào', css: 'sepia(0.18) hue-rotate(-14deg) saturate(1.2) brightness(1.05)' },
  cyberpunk: { label: 'Cyberpunk', css: 'contrast(1.22) saturate(1.45) hue-rotate(-24deg)' },
  japanese: { label: 'Phim Nhật', css: 'brightness(1.06) contrast(0.9) saturate(0.88) sepia(0.12)' },
  crisp: { label: 'Đậm nét', css: 'contrast(1.26) saturate(1.16) brightness(1.02)' },
};

export interface ChromaKeyConfig {
  enabled: boolean;
  color: string; // hex color to remove, e.g. "#00ff00" or "#ffffff"
  similarity: number; // 0.05..0.6
  smoothness: number; // 0..0.3
}

export interface AudioEQ {
  bass: number; // -12..+12 dB (180Hz)
  treble: number; // -12..+12 dB (3200Hz)
  clarity: boolean; // gentle highpass noise-cut + 2.5kHz voice boost
  pan: number; // -1 (L) .. +1 (R)
}

export type AssetType = 'video' | 'image' | 'audio';

export interface TimeRange {
  start: number;
  end: number;
}

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  removed?: boolean;
}

export interface MediaAsset {
  id: string;
  type: AssetType;
  name: string;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  /** Transient runtime object URL (not serialized to .veproj.json) */
  url?: string;
  /** Small JPEG data URL thumbnail for quick display & persistence */
  thumbnail?: string;
  /** Normalized 0..1 peak amplitudes for timeline waveform drawing */
  waveform?: number[];
  /** Detected active speech/non-silent ranges in seconds */
  activeRanges?: TimeRange[];
  /** Detected audio beat/onset timestamps in seconds */
  beats?: number[];
  /** Speech-to-text transcript segments with timestamps */
  transcript?: TranscriptSegment[];
  /** Whether asset originates from built-in demo generator */
  isDemo?: boolean;
}

export type TrackType = 'video' | 'overlay' | 'text' | 'audio';

export interface BaseClip {
  id: string;
  start: number; // timeline start in seconds
  end: number; // timeline end in seconds
}

export type TransitionType = 'none' | 'fade' | 'slide-left' | 'slide-up' | 'zoom-in' | 'flash';

export const TRANSITION_PRESETS: Record<TransitionType, { label: string }> = {
  none: { label: 'Không' },
  fade: { label: 'Mờ dần' },
  'slide-left': { label: 'Trượt trái' },
  'slide-up': { label: 'Trượt lên' },
  'zoom-in': { label: 'Phóng vào' },
  flash: { label: 'Chớp sáng' },
};

export type VideoEffectType = 'none' | 'cinema-bars' | 'vignette' | 'shake' | 'pulse' | 'glitch';

export const EFFECT_PRESETS: Record<VideoEffectType, { label: string }> = {
  none: { label: 'Không' },
  'cinema-bars': { label: 'Viền phim' },
  vignette: { label: 'Tối góc' },
  shake: { label: 'Rung lắc' },
  pulse: { label: 'Nhịp tim' },
  glitch: { label: 'Glitch RGB' },
};

export const STICKER_EMOJIS = [
  '🔥', '💯', '⚡', '🎉', '✨', '❤️', '👇', '👉', '🛒', '💸', '⭐', '✅',
  '❌', '🚀', '📌', '🎁', '😱', '😂', '🎯', '⏰', '📢', '💎', '👑', '💥',
];

export interface VideoClip extends BaseClip {
  kind: 'video';
  assetId: string;
  sourceStart: number;
  sourceEnd: number;
  speed: number; // 0.25 .. 4
  volume: number; // 0 .. 2
  muted: boolean;
  fit: 'cover' | 'contain' | 'blur';
  scale: number; // 0.5 .. 2.5
  offsetX: number; // -0.5 .. 0.5
  offsetY: number; // -0.5 .. 0.5
  flipH?: boolean;
  flipV?: boolean;
  rotation?: 0 | 90 | 180 | 270;
  /** Free tilt angle in degrees (-180..180) */
  rotationAngle?: number;
  /** Transparency 0..1 */
  opacity?: number;
  filter: FilterPresetId;
  brightness: number; // 0.5 .. 1.5
  contrast: number; // 0.5 .. 1.5
  saturation?: number; // 0 .. 2
  warmth?: number; // -1 .. 1
  hue?: number; // -180 .. 180 deg
  blur?: number; // 0 .. 10 px
  chromaKey?: ChromaKeyConfig;
  audioEq?: AudioEQ;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  kenBurns?: 'none' | 'zoom-in' | 'zoom-out';
  transition?: TransitionType;
  transitionDuration?: number; // seconds (0.15..1.0)
  effect?: VideoEffectType;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number; // px relative to canvas width 1080
  bold: boolean;
  uppercase?: boolean;
  shadow?: boolean;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  bgColor: string;
  bgOpacity: number;
  x: number; // 0..1 normalized center X
  y: number; // 0..1 normalized center Y
  align: 'left' | 'center' | 'right';
  animation: 'none' | 'fade' | 'pop';
}

export interface TextClip extends BaseClip {
  kind: 'text';
  text: string;
  style: TextStyle;
}

export interface OverlayClip extends BaseClip {
  kind: 'overlay';
  assetId: string;
  x: number; // 0..1 normalized center X
  y: number; // 0..1 normalized center Y
  scale: number; // 0.1..1.2 fraction of canvas width
  rotation?: number; // -180..180 degrees
  flipH?: boolean;
  flipV?: boolean;
  zIndex?: number; // layer stacking order (higher = on top)
  opacity: number; // 0..1
  borderRadius: number; // px relative to 1080 canvas width
  filter?: FilterPresetId;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  chromaKey?: ChromaKeyConfig;
  animation: 'none' | 'fade' | 'pop';
}

export interface AudioClip extends BaseClip {
  kind: 'audio';
  assetId: string;
  sourceStart: number;
  sourceEnd: number;
  volume: number; // 0 .. 2
  muted: boolean;
  audioEq?: AudioEQ;
  fadeIn: number;
  fadeOut: number;
}

export type TimelineClip = VideoClip | OverlayClip | TextClip | AudioClip;

export interface TimelineTrack {
  id: string;
  type: TrackType;
  label: string;
  muted?: boolean;
  hidden?: boolean;
  clips: TimelineClip[];
}

export interface ProjectCanvas {
  aspectRatio: AspectRatioId;
  width: number;
  height: number;
  fps: number;
  bgColor: string;
}

export interface TimelineProject {
  version: '1.0';
  id: string;
  name: string;
  updatedAt: number;
  canvas: ProjectCanvas;
  assets: MediaAsset[];
  tracks: TimelineTrack[];
}

export interface AIConfig {
  provider: 'local' | 'worker' | 'gemini' | 'openai-compatible';
  apiKey: string;
  model: string;
  baseUrl: string;
  /** Optional external Cloudflare Worker URL; empty string uses same-origin /api */
  workerUrl?: string;
  /** Optional separate STT endpoint (e.g. Groq Whisper) — falls back to apiKey/provider if empty */
  sttProvider?: 'auto' | 'groq' | 'openai' | 'gemini';
  sttApiKey?: string;
}

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  fontSize: 58,
  bold: true,
  color: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 8,
  bgColor: '#000000',
  bgOpacity: 0.45,
  x: 0.5,
  y: 0.78,
  align: 'center',
  animation: 'pop',
};

export const SUBTITLE_STYLES: Record<string, { label: string; style: Partial<TextStyle> }> = {
  tiktokYellow: {
    label: 'Vàng TikTok',
    style: { color: '#FFD400', strokeColor: '#000000', strokeWidth: 10, bgOpacity: 0, bold: true },
  },
  cleanWhite: {
    label: 'Trắng sạch',
    style: { color: '#FFFFFF', strokeColor: '#000000', strokeWidth: 6, bgColor: '#000000', bgOpacity: 0.55, bold: true },
  },
  neonCyber: {
    label: 'Tím Neon',
    style: { color: '#F5F3FF', strokeColor: '#6D28D9', strokeWidth: 10, bgColor: '#1E1B4B', bgOpacity: 0.55, bold: true },
  },
  minimal: {
    label: 'Tối giản',
    style: { color: '#111827', strokeColor: '#FFFFFF', strokeWidth: 0, bgColor: '#FFFFFF', bgOpacity: 0.92, bold: true },
  },
};

export function createEmptyProject(name = 'Dự án mới'): TimelineProject {
  return {
    version: '1.0',
    id: `proj_${Date.now().toString(36)}`,
    name,
    updatedAt: Date.now(),
    canvas: {
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
      fps: 30,
      bgColor: '#000000',
    },
    assets: [],
    tracks: [
      { id: 't_text', type: 'text', label: 'Chữ / Phụ đề', clips: [] },
      { id: 't_overlay', type: 'overlay', label: 'Ảnh chèn', clips: [] },
      { id: 't_video', type: 'video', label: 'Video / Ảnh', clips: [] },
      { id: 't_audio', type: 'audio', label: 'Nhạc nền', clips: [] },
    ],
  };
}
