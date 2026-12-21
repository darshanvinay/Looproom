import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssetId, AssetMetadata } from './asset';
import { AssetStorageError } from './assetStore';
import type { AssetLibrary, ImportFile, ImportResult, StorageUsage } from './assetLibrary';

export interface AssetsState {
  status: 'loading' | 'ready' | 'failed';
  assets: readonly AssetMetadata[];
  usage: StorageUsage | null;
  /** Set while importing. */
  progress: { done: number; total: number } | null;
  lastImport: ImportResult | null;
  /** What went wrong with the last rename or delete. */
  error: string | null;
}

export interface Assets extends AssetsState {
  retry: () => void;
  /** Null if it couldn't be done, or another import is still running. */
  importFiles: (files: Promise<ImportFile[]> | ImportFile[]) => Promise<ImportResult | null>;
  rename: (asset: AssetMetadata, name: string) => Promise<void>;
  /** True if it was deleted. */
  remove: (id: AssetId) => Promise<boolean>;
  dismissImport: () => void;
}

const message = (error: unknown) =>
  error instanceof AssetStorageError ? error.message : 'Something went wrong. Please try again.';

/** The imported sounds as React state. The library itself stays the only place they're stored. */
export function useAssets(library: AssetLibrary): Assets {
  const [state, setState] = useState<AssetsState>({
    status: 'loading',
    assets: [],
    usage: null,
    progress: null,
    lastImport: null,
    error: null,
  });
  const update = useCallback((next: Partial<AssetsState>) => setState((s) => ({ ...s, ...next })), []);
  const importing = useRef(false);

  const reload = useCallback(async () => {
    try {
      const assets = await library.list();
      update({ status: 'ready', assets, usage: await library.usage(assets) });
    } catch {
      update({ status: 'failed' });
    }
  }, [library, update]);
  useEffect(() => void reload(), [reload]);

  const importFiles = useCallback(
    async (incoming: Promise<ImportFile[]> | ImportFile[]) => {
      if (importing.current) return null;
      importing.current = true;
      update({ lastImport: null, error: null, progress: { done: 0, total: 0 } });
      try {
        const files = await incoming;
        const total = files.length;
        update({ progress: { done: 0, total } });
        const lastImport = await library.import(files, (done) => update({ progress: { done, total } }));
        update({ lastImport });
        await reload();
        return lastImport;
      } catch (error) {
        update({ error: message(error) });
        return null;
      } finally {
        importing.current = false;
        update({ progress: null });
      }
    },
    [library, reload, update],
  );

  const rename = useCallback(
    async (asset: AssetMetadata, name: string) => {
      try {
        await library.rename(asset, name);
        update({ error: null });
        await reload();
      } catch (error) {
        update({ error: message(error) });
      }
    },
    [library, reload, update],
  );

  const remove = useCallback(
    async (id: AssetId) => {
      try {
        await library.remove(id);
        update({ error: null });
        await reload();
        return true;
      } catch (error) {
        update({ error: message(error) });
        return false;
      }
    },
    [library, reload, update],
  );

  const retry = useCallback(() => {
    update({ status: 'loading' });
    void reload();
  }, [reload, update]);
  const dismissImport = useCallback(() => update({ lastImport: null }), [update]);

  return { ...state, retry, importFiles, rename, remove, dismissImport };
}
