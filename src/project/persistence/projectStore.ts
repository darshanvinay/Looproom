/**
 * Where saved projects are kept. It moves text and knows nothing about what's
 * in it, so a cloud store only has to implement these two calls. They are
 * async for that reason; local storage itself answers at once.
 *
 * - `autosave`: the working copy, restored after a refresh.
 * - `saved`:    the version the user last saved with the Save button.
 * - `recovery`: an autosave that couldn't be read, kept so it isn't overwritten.
 */
export type ProjectSlot = 'autosave' | 'saved' | 'recovery';

export interface ProjectStore {
  /** Null if nothing is stored. Rejects if the store can't be reached. */
  read(slot: ProjectSlot): Promise<string | null>;
  /** Rejects if the text wasn't stored. */
  write(slot: ProjectSlot, text: string): Promise<void>;
}

const KEY_PREFIX = 'looproom:project:';

/**
 * `getStorage` is called on each use because merely touching
 * `window.localStorage` throws when the browser blocks site data; inside an
 * async function that becomes a rejection like any other failure.
 *
 * There is no `await` before `setItem`, so a write made while the page is
 * closing completes.
 */
export function createLocalProjectStore(getStorage: () => Storage = () => window.localStorage): ProjectStore {
  return {
    async read(slot) {
      return getStorage().getItem(KEY_PREFIX + slot);
    },
    async write(slot, text) {
      getStorage().setItem(KEY_PREFIX + slot, text);
    },
  };
}
