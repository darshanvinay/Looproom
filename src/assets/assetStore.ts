import type { AssetId, AssetMetadata } from './asset';

/**
 * Where imported sounds are kept. Metadata and audio are separate, so listing
 * a thousand sounds reads no audio. Everything rejects with an
 * `AssetStorageError` if the store fails.
 */
export interface AssetStore {
  list(): Promise<AssetMetadata[]>;
  /** The original file, or null if it isn't stored. */
  readAudio(id: AssetId): Promise<Blob | null>;
  /** Stores both parts, or neither. */
  add(metadata: AssetMetadata, audio: Blob): Promise<void>;
  updateMetadata(metadata: AssetMetadata): Promise<void>;
  /** Removes both parts. Removing something that isn't there is fine. */
  remove(id: AssetId): Promise<void>;
}

export type StorageFailure = 'full' | 'unavailable';

export class AssetStorageError extends Error {
  constructor(
    readonly reason: StorageFailure,
    options?: { cause?: unknown },
  ) {
    super(reason === 'full' ? 'Browser storage is full.' : 'Browser storage is unavailable.', options);
    this.name = 'AssetStorageError';
  }
}
