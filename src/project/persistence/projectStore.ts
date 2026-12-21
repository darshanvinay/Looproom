/**
 * Where projects are kept. It moves text and knows nothing about the music in
 * it, so a cloud store only has to implement these calls. They are async for
 * that reason; local storage itself answers at once.
 *
 * - `autosave`: the working copy, restored after a refresh.
 * - `saved`:    the version the user last saved.
 * - `recovery`: work the user chose not to keep, or an autosave that couldn't be read.
 */
export type ProjectSlot = 'autosave' | 'saved' | 'recovery';
export const PROJECT_SLOTS: readonly ProjectSlot[] = ['autosave', 'saved', 'recovery'];

/** What identifies a project. Kept beside the music, so renaming doesn't touch it. */
export interface ProjectInfo {
  id: string;
  name: string;
  /** ISO times. */
  createdAt: string;
  updatedAt: string;
  /** Null until the user saves it for the first time. */
  savedAt: string | null;
}

export interface StoredProject {
  info: ProjectInfo;
  /** The slots that hold something. */
  slots: readonly ProjectSlot[];
}

/** Every call rejects if the store can't be reached. */
export interface ProjectStore {
  list(): Promise<StoredProject[]>;
  /** Null if nothing is stored. */
  read(id: string, slot: ProjectSlot): Promise<string | null>;
  /** Stores the text and then the info. Rejects if either wasn't stored. */
  write(info: ProjectInfo, slot: ProjectSlot, text: string): Promise<void>;
  writeInfo(info: ProjectInfo): Promise<void>;
  /** Empties one slot. */
  clear(id: string, slot: ProjectSlot): Promise<void>;
  /** Removes a project and everything in it. */
  remove(id: string): Promise<void>;
  /** The project to open on startup. */
  lastOpened(): Promise<string | null>;
  setLastOpened(id: string): Promise<void>;
  /** What the app stored when it kept only one project. Never changed. */
  readLegacy(slot: ProjectSlot): Promise<string | null>;
}

const PREFIX = 'looproom:projects:';
const LAST_OPENED = 'looproom:last-project';
const LEGACY_PREFIX = 'looproom:project:';
const INFO = ':info';

const infoKey = (id: string) => PREFIX + id + INFO;
const slotKey = (id: string, slot: ProjectSlot) => `${PREFIX}${id}:${slot}`;

/** Damaged info must not hide a project, so anything missing gets a stand-in. */
function parseInfo(id: string, text: string): ProjectInfo {
  let data: Partial<Record<keyof ProjectInfo, unknown>> = {};
  try {
    data = Object(JSON.parse(text));
  } catch {
    // Use the stand-ins.
  }
  const time = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);
  const epoch = new Date(0).toISOString();
  return {
    id,
    name: typeof data.name === 'string' && data.name.trim() ? data.name : 'Untitled project',
    createdAt: time(data.createdAt) ?? epoch,
    updatedAt: time(data.updatedAt) ?? epoch,
    savedAt: time(data.savedAt),
  };
}

/**
 * The storages are read on each use because merely touching
 * `window.localStorage` throws when the browser blocks site data; inside an
 * async function that becomes a rejection like any other failure.
 *
 * There is no `await` before `setItem`, so a write made while the page is
 * closing completes.
 *
 * The last opened project is also kept per tab, so refreshing one tab doesn't
 * open the project of another.
 */
export function createLocalProjectStore(
  getStorage: () => Storage = () => window.localStorage,
  getTabStorage: () => Storage = () => window.sessionStorage,
): ProjectStore {
  const putInfo = (info: ProjectInfo) => getStorage().setItem(infoKey(info.id), JSON.stringify(info));
  return {
    async list() {
      const storage = getStorage();
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '');
      return keys
        .filter((key) => key.startsWith(PREFIX) && key.endsWith(INFO))
        .map((key) => {
          const id = key.slice(PREFIX.length, -INFO.length);
          return {
            info: parseInfo(id, storage.getItem(key) ?? ''),
            slots: PROJECT_SLOTS.filter((slot) => storage.getItem(slotKey(id, slot)) !== null),
          };
        });
    },
    async read(id, slot) {
      return getStorage().getItem(slotKey(id, slot));
    },
    async write(info, slot, text) {
      getStorage().setItem(slotKey(info.id, slot), text);
      putInfo(info);
    },
    async writeInfo(info) {
      putInfo(info);
    },
    async clear(id, slot) {
      getStorage().removeItem(slotKey(id, slot));
    },
    async remove(id) {
      const storage = getStorage();
      for (const slot of PROJECT_SLOTS) storage.removeItem(slotKey(id, slot));
      storage.removeItem(infoKey(id));
    },
    async lastOpened() {
      return getTabStorage().getItem(LAST_OPENED) ?? getStorage().getItem(LAST_OPENED);
    },
    async setLastOpened(id) {
      getTabStorage().setItem(LAST_OPENED, id);
      getStorage().setItem(LAST_OPENED, id);
    },
    async readLegacy(slot) {
      return getStorage().getItem(LEGACY_PREFIX + slot);
    },
  };
}
