import type { MediaAsset, TimelineProject } from '../types/timeline';

const DB_NAME = 'clipmini_db_v1';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_BLOBS = 'blobs';
const STORE_LIBRARY = 'library';
const LAST_PROJECT_KEY = 'clipmini_last_project_id';

export interface LibraryEntry extends MediaAsset {
  savedAt: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        db.createObjectStore(STORE_LIBRARY, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function stripRuntimeUrls(project: TimelineProject): TimelineProject {
  return {
    ...project,
    assets: project.assets.map((a) => {
      const { url: _url, ...rest } = a;
      return rest;
    }),
  };
}

export async function saveAssetBlob(assetId: string, blob: Blob): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).put(blob, assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('Could not persist asset blob:', err);
  }
}

export async function getAssetBlob(assetId: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(assetId);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

export async function deleteAssetBlob(assetId: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).delete(assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveProjectToDB(project: TimelineProject): Promise<void> {
  try {
    const clean = stripRuntimeUrls(project);
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(clean);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
  } catch (err) {
    console.warn('Could not persist project:', err);
  }
}

export async function loadLastProjectFromDB(): Promise<{
  project: TimelineProject;
  blobMap: Map<string, Blob>;
} | null> {
  try {
    const lastId = localStorage.getItem(LAST_PROJECT_KEY);
    if (!lastId) return null;
    const db = await openDB();
    const project = await new Promise<TimelineProject | null>((resolve) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(lastId);
      req.onsuccess = () => resolve((req.result as TimelineProject) || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    if (!project) return null;

    const blobMap = new Map<string, Blob>();
    const hydratedAssets: MediaAsset[] = [];
    for (const asset of project.assets) {
      const blob = await getAssetBlob(asset.id);
      if (blob) {
        blobMap.set(asset.id, blob);
        hydratedAssets.push({ ...asset, url: URL.createObjectURL(blob) });
      } else {
        hydratedAssets.push(asset);
      }
    }
    return {
      project: { ...project, assets: hydratedAssets },
      blobMap,
    };
  } catch {
    return null;
  }
}

export function exportProjectJsonBlob(project: TimelineProject): Blob {
  const clean = stripRuntimeUrls(project);
  return new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
}

export async function parseImportedProjectJson(file: File): Promise<TimelineProject> {
  const text = await file.text();
  const parsed = JSON.parse(text) as TimelineProject;
  if (!parsed || parsed.version !== '1.0' || !Array.isArray(parsed.tracks) || !parsed.canvas) {
    throw new Error('File dự án .veproj.json không đúng định dạng.');
  }
  return {
    ...parsed,
    updatedAt: Date.now(),
    assets: Array.isArray(parsed.assets) ? parsed.assets : [],
  };
}

/**
 * Global Persistent Local Media Library (reusable across projects in IndexedDB).
 */
export async function saveToMediaLibrary(asset: MediaAsset, blob: Blob): Promise<void> {
  try {
    const { url: _url, ...clean } = asset;
    const entry: LibraryEntry = { ...clean, savedAt: Date.now() };
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_LIBRARY, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_LIBRARY).put(entry);
      tx.objectStore(STORE_BLOBS).put(blob, `lib_${asset.id}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('Could not save to media library:', err);
  }
}

export async function listMediaLibrary(): Promise<LibraryEntry[]> {
  try {
    const db = await openDB();
    const items = await new Promise<LibraryEntry[]>((resolve) => {
      const tx = db.transaction(STORE_LIBRARY, 'readonly');
      const req = tx.objectStore(STORE_LIBRARY).getAll();
      req.onsuccess = () => resolve((req.result as LibraryEntry[]) || []);
      req.onerror = () => resolve([]);
    });
    db.close();
    return items.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  } catch {
    return [];
  }
}

export async function loadLibraryItemBlob(assetId: string): Promise<Blob | null> {
  const byLibKey = await getAssetBlob(`lib_${assetId}`);
  if (byLibKey) return byLibKey;
  return getAssetBlob(assetId);
}

export async function deleteFromMediaLibrary(assetId: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_LIBRARY, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_LIBRARY).delete(assetId);
      tx.objectStore(STORE_BLOBS).delete(`lib_${assetId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}
