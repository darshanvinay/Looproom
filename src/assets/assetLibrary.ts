import {
  MAX_FILE_BYTES,
  createMetadata,
  detectMimeType,
  formatBytes,
  looksLikeAudio,
  type AssetId,
  type AssetMetadata,
} from './asset';
import { AssetStorageError, type AssetStore } from './assetStore';

/**
 * Importing and managing sounds, on top of any `AssetStore`. No React and no
 * Web Audio.
 */

/** A file to import, with the folder it was in ('' if none). */
export interface ImportFile {
  file: File;
  folder: string;
}

export interface ImportResult {
  added: AssetMetadata[];
  /** Files whose contents were already in the library. */
  duplicates: AssetMetadata[];
  /** `reason` is a sentence for the user. */
  rejected: { fileName: string; reason: string }[];
}

export interface StorageUsage {
  /** Bytes of imported sounds. */
  used: number;
  /** Bytes the browser says are left for this site, or null if it won't say. */
  available: number | null;
}

/** The parts of `navigator.storage` used here. Missing in some browsers and on insecure pages. */
export type StorageInfo = Partial<Pick<StorageManager, 'estimate' | 'persist'>>;

export class AssetLibrary {
  constructor(
    private readonly store: AssetStore,
    private readonly storageInfo: StorageInfo | undefined = globalThis.navigator?.storage,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(): Promise<AssetMetadata[]> {
    return this.store.list();
  }

  /**
   * Import files one at a time, so a large pack is never in memory all at once.
   * A bad file is reported and skipped. A storage failure stops the import;
   * what was added before it stays.
   */
  async import(files: readonly ImportFile[], onProgress?: (done: number) => void): Promise<ImportResult> {
    const result: ImportResult = { added: [], duplicates: [], rejected: [] };
    if (files.length === 0) return result;
    const known = new Map((await this.store.list()).map((a) => [a.id, a]));

    for (const [index, { file, folder }] of files.entries()) {
      const reject = (reason: string) => result.rejected.push({ fileName: file.name, reason });
      try {
        const problem = checkFile(file);
        if (problem) {
          reject(problem);
          continue;
        }
        const data = await file.arrayBuffer();
        const mimeType = detectMimeType(data);
        if (!mimeType) {
          reject('This is not a WAV or MP3 file.');
          continue;
        }
        const id = await contentId(data);
        const existing = known.get(id);
        if (existing) {
          result.duplicates.push(existing);
          continue;
        }
        const metadata = createMetadata({ fileName: file.name, folder, size: file.size, mimeType }, id, this.now());
        // A copy, not `file`: some browsers store a File as a link to the original, which may move.
        await this.store.add(metadata, new Blob([data], { type: mimeType }));
        known.set(id, metadata);
        result.added.push(metadata);
      } catch (error) {
        if (error instanceof AssetStorageError) {
          const reason = error.reason === 'full' ? 'Browser storage is full.' : 'Browser storage is unavailable.';
          for (const { file: skipped } of files.slice(index)) result.rejected.push({ fileName: skipped.name, reason });
          break;
        }
        reject('The file could not be read.');
      } finally {
        onProgress?.(index + 1);
      }
    }
    // Ask the browser not to clear these when it runs low on space. It may say no.
    if (result.added.length > 0) void this.storageInfo?.persist?.().catch(() => {});
    return result;
  }

  /** Returns the renamed asset. An empty name changes nothing. */
  async rename(asset: AssetMetadata, name: string): Promise<AssetMetadata> {
    const trimmed = name.trim();
    if (!trimmed || trimmed === asset.name) return asset;
    const renamed = { ...asset, name: trimmed };
    await this.store.updateMetadata(renamed);
    return renamed;
  }

  remove(id: AssetId): Promise<void> {
    return this.store.remove(id);
  }

  /** The audio file's bytes, for decoding. Rejects if the asset is missing. */
  async readAudio(id: AssetId): Promise<ArrayBuffer> {
    const audio = await this.store.readAudio(id);
    if (!audio) throw new Error('This sound is no longer in your library.');
    return audio.arrayBuffer();
  }

  async usage(assets: readonly AssetMetadata[]): Promise<StorageUsage> {
    const used = assets.reduce((total, asset) => total + asset.size, 0);
    try {
      const estimate = await this.storageInfo?.estimate?.();
      if (estimate?.quota === undefined) return { used, available: null };
      return { used, available: Math.max(0, estimate.quota - (estimate.usage ?? 0)) };
    } catch {
      return { used, available: null };
    }
  }
}

function checkFile(file: File): string | null {
  if (!looksLikeAudio(file.name)) return 'Only WAV and MP3 files can be imported.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_FILE_BYTES) return `The file is larger than ${formatBytes(MAX_FILE_BYTES)}.`;
  return null;
}

/** The same bytes always give the same id: this is what finds duplicates. */
async function contentId(data: ArrayBuffer): Promise<AssetId> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
