import { vi } from 'vitest';
import { createLocalProjectStore, type ProjectSlot, type ProjectStore } from '../projectStore';

/** Just enough of a browser `Storage`, over a Map. */
export function createFakeStorage(items = new Map<string, string>()): Storage {
  return {
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  };
}

/** The real local store, over memory. `legacy` is what the one-project version of the app left behind. */
export function createMemoryStore(legacy: Partial<Record<ProjectSlot, string>> = {}) {
  const items = new Map(Object.entries(legacy).map(([slot, text]) => [`looproom:project:${slot}`, text]));
  const storage = createFakeStorage(items);
  const tab = createFakeStorage();
  const store: ProjectStore = createLocalProjectStore(() => storage, () => tab);
  return { ...store, items, write: vi.fn(store.write), list: vi.fn(store.list) };
}
