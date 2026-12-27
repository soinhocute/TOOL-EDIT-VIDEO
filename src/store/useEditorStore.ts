import { create } from 'zustand';
import {
  ASPECT_RATIOS,
  DEFAULT_TEXT_STYLE,
  createEmptyProject,
  type AIConfig,
  type AspectRatioId,
  type AudioClip,
  type MediaAsset,
  type OverlayClip,
  type TextClip,
  type TimelineClip,
  type TimelineProject,
  type TranscriptSegment,
  type VideoClip,
} from '../types/timeline';
import { clamp, roundTime, uid } from '../lib/id';
import {
  deleteAssetBlob,
  loadLastProjectFromDB,
  saveAssetBlob,
  saveProjectToDB,
  saveToMediaLibrary,
} from '../lib/storage';
import { syncMusicToVideoTrack } from '../lib/transcript';

function ensureStandardTracks(project: TimelineProject): TimelineProject {
  if (project.tracks.some((t) => t.type === 'overlay')) return project;
  const tracks = [...project.tracks];
  const textIdx = tracks.findIndex((t) => t.type === 'text');
  tracks.splice(textIdx >= 0 ? textIdx + 1 : 0, 0, {
    id: 't_overlay',
    type: 'overlay',
    label: 'Ảnh chèn',
    clips: [],
  });
  return { ...project, tracks };
}

const AI_CONFIG_KEY = 'clipmini_ai_config_v1';
const MAX_HISTORY = 40;

export function getProjectDuration(project: TimelineProject): number {
  let max = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clip.end > max) max = clip.end;
    }
  }
  return roundTime(max);
}

function loadAIConfig(): AIConfig {
  const envWorker = (import.meta.env.VITE_WORKER_URL || '').replace(/\/$/, '');
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AIConfig>;
      return {
        provider: parsed.provider || 'local',
        apiKey: parsed.apiKey || '',
        model: parsed.model || 'gemini-2.5-flash',
        baseUrl: parsed.baseUrl || 'https://api.openai.com/v1',
        workerUrl: parsed.workerUrl ?? envWorker,
        sttProvider: parsed.sttProvider || 'auto',
        sttApiKey: parsed.sttApiKey || '',
      };
    }
  } catch {
    // ignore
  }
  return {
    provider: 'local',
    apiKey: '',
    model: 'gemini-2.5-flash',
    baseUrl: 'https://api.openai.com/v1',
    workerUrl: envWorker,
    sttProvider: 'auto',
    sttApiKey: '',
  };
}

let saveTimer: number | undefined;
function scheduleSave(project: TimelineProject) {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveProjectToDB(project);
  }, 450);
}

interface EditorState {
  project: TimelineProject;
  /** Runtime blob storage keyed by assetId for export & re-saving */
  blobMap: Map<string, Blob>;
  selectedClipId: string | null;
  playhead: number;
  isPlaying: boolean;
  zoom: number; // pixels per second
  past: TimelineProject[];
  future: TimelineProject[];
  aiConfig: AIConfig;
  toast: { message: string; type: 'info' | 'success' | 'error' } | null;
  initialized: boolean;

  // Actions
  initFromStorage: () => Promise<void>;
  setToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;
  setAIConfig: (partial: Partial<AIConfig>) => void;

  setPlayhead: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setZoom: (z: number) => void;
  selectClip: (clipId: string | null) => void;

  renameProject: (name: string) => void;
  setAspectRatio: (ratio: AspectRatioId) => void;
  setCanvasBgColor: (color: string) => void;
  applyToAllVideoClips: (patch: Partial<VideoClip>) => void;
  applyStyleToAllTextClips: (style: Partial<TextClip['style']>) => void;
  addStickerClip: (emoji: string) => void;
  resetProject: () => void;
  loadImportedProject: (project: TimelineProject) => void;
  applyProjectSnapshot: (project: TimelineProject, recordHistory?: boolean) => void;

  addAssets: (items: Array<{ asset: MediaAsset; blob: Blob }>, autoAppend?: boolean) => void;
  relinkAssetFile: (assetId: string, blob: Blob, url: string) => void;
  removeAsset: (assetId: string) => void;

  addAssetToTimeline: (assetId: string, atTime?: number) => void;
  addOverlayClip: (assetId: string, atTime?: number, duration?: number) => void;
  addTextClip: (text?: string, atTime?: number, duration?: number) => void;
  setAssetTranscript: (assetId: string, transcript: TranscriptSegment[]) => void;
  syncMusicToVideo: () => string;
  updateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip, recordHistory?: boolean) => void;
  pushHistorySnapshot: () => void;
  deleteClip: (clipId: string) => void;
  duplicateClip: (clipId: string) => void;
  splitClipAtPlayhead: (clipId?: string) => void;
  moveClipOrder: (clipId: string, direction: 'left' | 'right') => void;
  moveOverlayLayer: (clipId: string, direction: 'up' | 'down') => void;
  toggleTrackMute: (trackId: string) => void;
  undo: () => void;
  redo: () => void;
}

export const useEditorStore = create<EditorState>((set, get) => {
  const commit = (
    nextProject: TimelineProject,
    recordHistory = true,
    extra: Partial<EditorState> = {}
  ) => {
    const prev = get().project;
    const updated: TimelineProject = { ...nextProject, updatedAt: Date.now() };
    const past = recordHistory ? [...get().past.slice(-MAX_HISTORY + 1), prev] : get().past;
    const future = recordHistory ? [] : get().future;
    scheduleSave(updated);
    set({ project: updated, past, future, ...extra });
  };

  return {
    project: createEmptyProject('Video TikTok mới'),
    blobMap: new Map<string, Blob>(),
    selectedClipId: null,
    playhead: 0,
    isPlaying: false,
    zoom: 64,
    past: [],
    future: [],
    aiConfig: loadAIConfig(),
    toast: null,
    initialized: false,

    initFromStorage: async () => {
      if (get().initialized) return;
      const loaded = await loadLastProjectFromDB();
      if (loaded) {
        set({
          project: ensureStandardTracks(loaded.project),
          blobMap: loaded.blobMap,
          initialized: true,
        });
      } else {
        set({ initialized: true });
      }
    },

    setToast: (message, type = 'info') => {
      set({ toast: { message, type } });
    },

    clearToast: () => set({ toast: null }),

    setAIConfig: (partial) => {
      const next = { ...get().aiConfig, ...partial };
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(next));
      set({ aiConfig: next });
    },

    setPlayhead: (t) => {
      set({ playhead: Math.max(0, t) });
    },

    setIsPlaying: (isPlaying) => {
      const { project, playhead } = get();
      const dur = getProjectDuration(project);
      if (isPlaying && dur > 0 && playhead >= dur - 0.05) {
        set({ playhead: 0, isPlaying: true });
      } else {
        set({ isPlaying });
      }
    },

    togglePlay: () => {
      const { isPlaying } = get();
      get().setIsPlaying(!isPlaying);
    },

    setZoom: (z) => set({ zoom: clamp(z, 20, 180) }),

    selectClip: (selectedClipId) => set({ selectedClipId }),

    renameProject: (name) => {
      commit({ ...get().project, name }, false);
    },

    setAspectRatio: (ratio) => {
      const spec = ASPECT_RATIOS[ratio];
      commit({
        ...get().project,
        canvas: {
          ...get().project.canvas,
          aspectRatio: ratio,
          width: spec.width,
          height: spec.height,
        },
      });
    },

    setCanvasBgColor: (bgColor) => {
      commit({
        ...get().project,
        canvas: { ...get().project.canvas, bgColor },
      });
    },

    applyToAllVideoClips: (patch) => {
      const { project } = get();
      const nextTracks = project.tracks.map((t) =>
        t.type === 'video'
          ? {
              ...t,
              clips: t.clips.map((c) => (c.kind === 'video' ? { ...c, ...patch } : c)),
            }
          : t
      );
      commit({ ...project, tracks: nextTracks }, true);
      get().setToast('Đã áp dụng cho toàn bộ clip video/ảnh!', 'success');
    },

    applyStyleToAllTextClips: (stylePatch) => {
      const { project } = get();
      const nextTracks = project.tracks.map((t) =>
        t.type === 'text'
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.kind === 'text' ? { ...c, style: { ...c.style, ...stylePatch } } : c
              ),
            }
          : t
      );
      commit({ ...project, tracks: nextTracks }, true);
      get().setToast('Đã đồng bộ kiểu chữ cho toàn bộ phụ đề!', 'success');
    },

    addStickerClip: (emoji) => {
      const { project, playhead } = get();
      const start = roundTime(playhead);
      const newClip: TextClip = {
        id: uid('st'),
        kind: 'text',
        text: emoji,
        start,
        end: roundTime(start + 2.5),
        style: {
          ...DEFAULT_TEXT_STYLE,
          fontSize: 120,
          strokeWidth: 0,
          bgOpacity: 0,
          x: 0.5,
          y: 0.35,
          animation: 'pop',
        },
      };
      const nextTracks = project.tracks.map((t) =>
        t.type === 'text'
          ? { ...t, clips: [...t.clips, newClip].sort((a, b) => a.start - b.start) }
          : t
      );
      commit({ ...project, tracks: nextTracks }, true, { selectedClipId: newClip.id });
    },

    resetProject: () => {
      const prevAssets = get().project.assets;
      prevAssets.forEach((a) => {
        if (a.url) URL.revokeObjectURL(a.url);
        deleteAssetBlob(a.id);
      });
      const fresh = createEmptyProject('Dự án mới');
      set({
        project: fresh,
        blobMap: new Map(),
        selectedClipId: null,
        playhead: 0,
        isPlaying: false,
        past: [],
        future: [],
      });
      saveProjectToDB(fresh);
    },

    loadImportedProject: (imported) => {
      // Preserve runtime URLs if any asset matches by id or name+size
      const currentAssets = get().project.assets;
      const mergedAssets = imported.assets.map((a) => {
        const match = currentAssets.find(
          (cur) => cur.id === a.id || (cur.name === a.name && cur.size === a.size)
        );
        return match?.url ? { ...a, url: match.url } : a;
      });
      commit(
        ensureStandardTracks({ ...imported, assets: mergedAssets }),
        true,
        { selectedClipId: null, playhead: 0, isPlaying: false }
      );
    },

    applyProjectSnapshot: (nextProject, recordHistory = true) => {
      commit(nextProject, recordHistory);
    },

    addAssets: (items, autoAppend = false) => {
      const { project, blobMap } = get();
      const nextBlobMap = new Map(blobMap);
      const newAssets: MediaAsset[] = [];

      for (const { asset, blob } of items) {
        nextBlobMap.set(asset.id, blob);
        newAssets.push(asset);
        saveAssetBlob(asset.id, blob);
        if (!asset.isDemo) {
          saveToMediaLibrary(asset, blob);
        }
      }

      const nextProject: TimelineProject = {
        ...project,
        assets: [...project.assets, ...newAssets],
        tracks: project.tracks.map((t) => ({ ...t, clips: [...t.clips] })),
      };

      if (autoAppend) {
        const videoTrack = nextProject.tracks.find((t) => t.type === 'video');
        const audioTrack = nextProject.tracks.find((t) => t.type === 'audio');
        for (const asset of newAssets) {
          if ((asset.type === 'video' || asset.type === 'image') && videoTrack) {
            const start = videoTrack.clips.reduce((m, c) => Math.max(m, c.end), 0);
            const dur = asset.type === 'image' ? 3.5 : Math.max(0.5, asset.duration);
            const clip: VideoClip = {
              id: uid('vc'),
              kind: 'video',
              assetId: asset.id,
              start: roundTime(start),
              end: roundTime(start + dur),
              sourceStart: 0,
              sourceEnd: roundTime(dur),
              speed: 1,
              volume: 1,
              muted: false,
              fit: 'cover',
              scale: 1,
              offsetX: 0,
              offsetY: 0,
              filter: 'none',
              brightness: 1,
              contrast: 1,
              fadeIn: 0,
              fadeOut: 0,
              kenBurns: asset.type === 'image' ? 'zoom-in' : 'none',
            };
            videoTrack.clips.push(clip);
          } else if (asset.type === 'audio' && audioTrack) {
            const start = audioTrack.clips.reduce((m, c) => Math.max(m, c.end), 0);
            const clip: AudioClip = {
              id: uid('ac'),
              kind: 'audio',
              assetId: asset.id,
              start: roundTime(start),
              end: roundTime(start + asset.duration),
              sourceStart: 0,
              sourceEnd: roundTime(asset.duration),
              volume: 0.7,
              muted: false,
              fadeIn: 0.3,
              fadeOut: 0.6,
            };
            audioTrack.clips.push(clip);
          }
        }
      }

      commit(nextProject, true, { blobMap: nextBlobMap });
    },

    relinkAssetFile: (assetId, blob, url) => {
      const { project, blobMap } = get();
      const nextBlobMap = new Map(blobMap);
      nextBlobMap.set(assetId, blob);
      saveAssetBlob(assetId, blob);
      const nextAssets = project.assets.map((a) => {
        if (a.id !== assetId) return a;
        if (a.url) URL.revokeObjectURL(a.url);
        return { ...a, url };
      });
      commit({ ...project, assets: nextAssets }, false, { blobMap: nextBlobMap });
    },

    removeAsset: (assetId) => {
      const { project, blobMap } = get();
      const target = project.assets.find((a) => a.id === assetId);
      if (target?.url) URL.revokeObjectURL(target.url);
      deleteAssetBlob(assetId);
      const nextBlobMap = new Map(blobMap);
      nextBlobMap.delete(assetId);
      const nextProject: TimelineProject = {
        ...project,
        assets: project.assets.filter((a) => a.id !== assetId),
        tracks: project.tracks.map((t) => ({
          ...t,
          clips: t.clips.filter((c) => (c.kind === 'text' ? true : c.assetId !== assetId)),
        })),
      };
      commit(nextProject, true, { blobMap: nextBlobMap, selectedClipId: null });
    },

    addAssetToTimeline: (assetId, atTime) => {
      const { project } = get();
      const asset = project.assets.find((a) => a.id === assetId);
      if (!asset) return;

      const trackType = asset.type === 'audio' ? 'audio' : 'video';
      const nextTracks = project.tracks.map((t) => {
        if (t.type !== trackType) return t;
        const defaultStart = t.clips.reduce((m, c) => Math.max(m, c.end), 0);
        const start = roundTime(atTime !== undefined ? atTime : defaultStart);
        const dur = asset.type === 'image' ? 3.5 : Math.max(0.5, asset.duration);

        let newClip: TimelineClip;
        if (trackType === 'audio') {
          newClip = {
            id: uid('ac'),
            kind: 'audio',
            assetId: asset.id,
            start,
            end: roundTime(start + dur),
            sourceStart: 0,
            sourceEnd: roundTime(dur),
            volume: 0.7,
            muted: false,
            fadeIn: 0.3,
            fadeOut: 0.5,
          };
        } else {
          newClip = {
            id: uid('vc'),
            kind: 'video',
            assetId: asset.id,
            start,
            end: roundTime(start + dur),
            sourceStart: 0,
            sourceEnd: roundTime(dur),
            speed: 1,
            volume: 1,
            muted: false,
            fit: 'cover',
            scale: 1,
            offsetX: 0,
            offsetY: 0,
            filter: 'none',
            brightness: 1,
            contrast: 1,
            fadeIn: 0,
            fadeOut: 0,
            kenBurns: asset.type === 'image' ? 'zoom-in' : 'none',
          };
        }

        return { ...t, clips: [...t.clips, newClip].sort((a, b) => a.start - b.start) };
      });

      commit({ ...project, tracks: nextTracks }, true);
    },

    addOverlayClip: (assetId, atTime, duration = 3) => {
      const { project, playhead } = get();
      const asset = project.assets.find((a) => a.id === assetId);
      if (!asset || asset.type === 'audio') return;
      const start = roundTime(atTime !== undefined ? atTime : playhead);
      const newClip: OverlayClip = {
        id: uid('ov'),
        kind: 'overlay',
        assetId: asset.id,
        start,
        end: roundTime(start + duration),
        x: 0.5,
        y: 0.34,
        scale: 0.42,
        opacity: 1,
        borderRadius: 24,
        animation: 'pop',
      };
      const ensured = ensureStandardTracks(project);
      const nextTracks = ensured.tracks.map((t) =>
        t.type === 'overlay'
          ? { ...t, clips: [...t.clips, newClip].sort((a, b) => a.start - b.start) }
          : t
      );
      commit({ ...ensured, tracks: nextTracks }, true, { selectedClipId: newClip.id });
    },

    setAssetTranscript: (assetId, transcript) => {
      const { project } = get();
      const nextAssets = project.assets.map((a) =>
        a.id === assetId ? { ...a, transcript } : a
      );
      commit({ ...project, assets: nextAssets }, false);
    },

    syncMusicToVideo: () => {
      const res = syncMusicToVideoTrack(get().project);
      commit(res.project, true);
      return res.message;
    },

    addTextClip: (text = 'Nội dung chữ mới', atTime, duration = 3) => {
      const { project, playhead } = get();
      const start = roundTime(atTime !== undefined ? atTime : playhead);
      const newClip: TextClip = {
        id: uid('tx'),
        kind: 'text',
        text,
        start,
        end: roundTime(start + duration),
        style: { ...DEFAULT_TEXT_STYLE },
      };
      const nextTracks = project.tracks.map((t) =>
        t.type === 'text'
          ? { ...t, clips: [...t.clips, newClip].sort((a, b) => a.start - b.start) }
          : t
      );
      commit({ ...project, tracks: nextTracks }, true, { selectedClipId: newClip.id });
    },

    pushHistorySnapshot: () => {
      const { project, past } = get();
      set({ past: [...past.slice(-MAX_HISTORY + 1), project], future: [] });
    },

    updateClip: (clipId, updater, recordHistory = false) => {
      const { project } = get();
      const nextTracks = project.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => (c.id === clipId ? updater(c) : c)),
      }));
      commit({ ...project, tracks: nextTracks }, recordHistory);
    },

    deleteClip: (clipId) => {
      const { project, selectedClipId } = get();
      const nextTracks = project.tracks.map((t) => ({
        ...t,
        clips: t.clips.filter((c) => c.id !== clipId),
      }));
      commit(
        { ...project, tracks: nextTracks },
        true,
        { selectedClipId: selectedClipId === clipId ? null : selectedClipId }
      );
    },

    duplicateClip: (clipId) => {
      const { project } = get();
      let newId: string | null = null;
      const nextTracks = project.tracks.map((t) => {
        const orig = t.clips.find((c) => c.id === clipId);
        if (!orig) return t;
        const dur = Math.max(0.2, orig.end - orig.start);
        const start = roundTime(orig.end);
        const end = roundTime(start + dur);
        const copyId = uid(orig.kind === 'video' ? 'vc' : orig.kind === 'text' ? 'tx' : orig.kind === 'overlay' ? 'ov' : 'ac');
        newId = copyId;
        const copy: TimelineClip =
          orig.kind === 'text'
            ? { ...orig, id: copyId, start, end, style: { ...orig.style } }
            : { ...orig, id: copyId, start, end };
        return {
          ...t,
          clips: [...t.clips, copy].sort((a, b) => a.start - b.start),
        };
      });
      if (newId) {
        commit({ ...project, tracks: nextTracks }, true, { selectedClipId: newId });
        get().setToast('Đã nhân bản clip ngay phía sau!', 'success');
      }
    },

    splitClipAtPlayhead: (explicitClipId) => {
      const { project, playhead, selectedClipId } = get();
      const targetId = explicitClipId ?? selectedClipId;
      let splitDone = false;

      const nextTracks = project.tracks.map((t) => {
        const idx = t.clips.findIndex((c) => {
          const matchesId = targetId ? c.id === targetId : true;
          return matchesId && playhead > c.start + 0.12 && playhead < c.end - 0.12;
        });
        if (idx === -1 || splitDone) return t;
        const orig = t.clips[idx];
        const splitAt = roundTime(playhead);
        splitDone = true;

        if (orig.kind === 'text') {
          const right: TextClip = { ...orig, id: uid('tx'), start: splitAt };
          const left: TextClip = { ...orig, end: splitAt };
          const clips = [...t.clips];
          clips.splice(idx, 1, left, right);
          return { ...t, clips };
        }

        if (orig.kind === 'overlay') {
          const right: OverlayClip = { ...orig, id: uid('ov'), start: splitAt };
          const left: OverlayClip = { ...orig, end: splitAt };
          const clips = [...t.clips];
          clips.splice(idx, 1, left, right);
          return { ...t, clips };
        }

        if (orig.kind === 'video') {
          const elapsedTimeline = splitAt - orig.start;
          const midSource = roundTime(orig.sourceStart + elapsedTimeline * orig.speed);
          const left: VideoClip = { ...orig, end: splitAt, sourceEnd: midSource, fadeOut: 0 };
          const right: VideoClip = {
            ...orig,
            id: uid('vc'),
            start: splitAt,
            sourceStart: midSource,
            fadeIn: 0,
          };
          const clips = [...t.clips];
          clips.splice(idx, 1, left, right);
          return { ...t, clips };
        }

        const midSource = roundTime(orig.sourceStart + (splitAt - orig.start));
        const left: AudioClip = { ...orig, end: splitAt, sourceEnd: midSource, fadeOut: 0 };
        const right: AudioClip = {
          ...orig,
          id: uid('ac'),
          start: splitAt,
          sourceStart: midSource,
          fadeIn: 0,
        };
        const clips = [...t.clips];
        clips.splice(idx, 1, left, right);
        return { ...t, clips };
      });

      if (splitDone) {
        commit({ ...project, tracks: nextTracks }, true);
        get().setToast('Đã cắt đôi clip tại vạch phát', 'success');
      } else {
        get().setToast('Đặt vạch phát vào giữa clip để cắt đôi', 'info');
      }
    },

    moveClipOrder: (clipId, direction) => {
      const { project } = get();
      const nextTracks = project.tracks.map((t) => {
        if (t.type !== 'video') return t;
        const sorted = [...t.clips].sort((a, b) => a.start - b.start);
        const idx = sorted.findIndex((c) => c.id === clipId);
        if (idx === -1) return t;
        const swapIdx = direction === 'left' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= sorted.length) return t;
        [sorted[idx], sorted[swapIdx]] = [sorted[swapIdx], sorted[idx]];

        // Ripple re-pack sequentially so there are no overlaps
        let cursor = 0;
        const repacked = sorted.map((c) => {
          const dur = Math.max(0.2, c.end - c.start);
          const next = { ...c, start: roundTime(cursor), end: roundTime(cursor + dur) };
          cursor += dur;
          return next;
        });
        return { ...t, clips: repacked };
      });
      commit({ ...project, tracks: nextTracks }, true);
    },

    moveOverlayLayer: (clipId, direction) => {
      const { project } = get();
      const nextTracks = project.tracks.map((t) => {
        if (t.type !== 'overlay') return t;
        return {
          ...t,
          clips: t.clips.map((c) => {
            if (c.id !== clipId || c.kind !== 'overlay') return c;
            const cur = c.zIndex ?? 0;
            return { ...c, zIndex: direction === 'up' ? cur + 1 : Math.max(-5, cur - 1) };
          }),
        };
      });
      commit({ ...project, tracks: nextTracks }, true);
    },

    toggleTrackMute: (trackId) => {
      const { project } = get();
      const nextTracks = project.tracks.map((t) =>
        t.id === trackId ? { ...t, muted: !t.muted } : t
      );
      commit({ ...project, tracks: nextTracks }, true);
    },

    undo: () => {
      const { past, future, project } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      scheduleSave(previous);
      set({
        project: previous,
        past: past.slice(0, -1),
        future: [project, ...future.slice(0, MAX_HISTORY - 1)],
      });
    },

    redo: () => {
      const { past, future, project } = get();
      if (future.length === 0) return;
      const next = future[0];
      scheduleSave(next);
      set({
        project: next,
        past: [...past.slice(-MAX_HISTORY + 1), project],
        future: future.slice(1),
      });
    },
  };
});
