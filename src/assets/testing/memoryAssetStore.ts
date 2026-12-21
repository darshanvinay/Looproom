import type { AssetMetadata } from '../asset';
import { AssetStorageError, type AssetStore, type StorageFailure } from '../assetStore';

/** An AssetStore in memory. Set `failure` to make every call fail that way. */
export function createMemoryAssetStore() {
  const metadata = new Map<string, AssetMetadata>();
  const audio = new Map<string, Blob>();
  const state = { failure: null as StorageFailure | null };
  const check = () => {
    if (state.failure) throw new AssetStorageError(state.failure);
  };
  const store: AssetStore = {
    async list() {
      check();
      return [...metadata.values()];
    },
    async readAudio(id) {
      check();
      return audio.get(id) ?? null;
    },
    async add(asset, blob) {
      check();
      metadata.set(asset.id, asset);
      audio.set(asset.id, blob);
    },
    async updateMetadata(asset) {
      check();
      metadata.set(asset.id, asset);
    },
    async remove(id) {
      check();
      metadata.delete(id);
      audio.delete(id);
    },
  };
  return Object.assign(store, { metadata, audio, state });
}

/** A File that passes for a WAV. Different `content` means different contents. */
export function wavFile(name: string, content = name): File {
  return new File(['RIFF\0\0\0\0WAVE', content], name, { type: 'audio/wav' });
}
