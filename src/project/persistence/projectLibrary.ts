import { createInitialProject, type ProjectState } from '../projectState';
import { contentOf, deserializeProject, serializeProject } from './projectDocument';
import type { ProjectInfo, ProjectStore, StoredProject } from './projectStore';

/**
 * Creating, finding and opening projects in any `ProjectStore`. No React, no
 * browser APIs.
 */

/** A project ready to be worked on. */
export interface OpenedProject {
  info: ProjectInfo;
  project: ProjectState;
  /** The music as last saved (see `contentOf`), to tell whether there are unsaved changes. Null if that can't be known. */
  savedContent: string | null;
  /** Something to tell the user, if it didn't go normally. */
  notice: string | null;
}

export type OpenResult = { ok: true; opened: OpenedProject } | { ok: false; notice: string };

const UNTITLED = 'Untitled project';
/** Fixed, so importing twice (two tabs, or a retry) gives one project. */
const IMPORTED_ID = 'imported-project';

export const now = () => new Date().toISOString();

/** `name`, or `name 2` and so on if it's taken. */
export function freeName(name: string, taken: readonly string[]): string {
  let candidate = name;
  for (let n = 2; taken.includes(candidate); n += 1) candidate = `${name} ${n}`;
  return candidate;
}

export function newInfo(name: string): ProjectInfo {
  const time = now();
  return { id: crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, name, createdAt: time, updatedAt: time, savedAt: null };
}

/** An empty project with an identity of its own. Nothing is stored until it's edited, saved or renamed. */
export async function createProject(store: ProjectStore, notice: string | null = null): Promise<OpenedProject> {
  const names = await store.list().then(
    (all) => all.map((p) => p.info.name),
    () => [],
  );
  const project = createInitialProject();
  return { info: newInfo(freeName(UNTITLED, names)), project, savedContent: contentOf(project), notice };
}

/** Most recently edited first. */
export async function listProjects(store: ProjectStore): Promise<StoredProject[]> {
  return (await store.list()).sort((a, b) => b.info.updatedAt.localeCompare(a.info.updatedAt));
}

/** Thrown away before it was ever saved: only its recovery copy is left. */
export const isDiscarded = ({ slots }: StoredProject) => slots.includes('recovery') && slots.length === 1;

/** The working copy of a project, else its last save. Never changes the project it can't read. */
export async function openProject(store: ProjectStore, id: string): Promise<OpenResult> {
  try {
    const info = (await store.list()).find((p) => p.info.id === id)?.info;
    if (!info) return { ok: false, notice: 'That project is no longer in this browser.' };
    const autosaveText = await store.read(id, 'autosave');
    const savedText = await store.read(id, 'saved');
    const autosave = autosaveText === null ? null : deserializeProject(autosaveText);
    const saved = savedText === null ? null : deserializeProject(savedText);
    const savedContent = saved?.ok ? contentOf(saved.project) : saved ? null : contentOf(createInitialProject());
    if (autosave?.ok) return { ok: true, opened: { info, project: autosave.project, savedContent, notice: null } };
    if (autosave) console.warn(`Looproom: unreadable autosave of "${info.name}" (${autosave.reason})`);
    if (!saved?.ok) {
      if (saved) console.warn(`Looproom: unreadable save of "${info.name}" (${saved.reason})`);
      return { ok: false, notice: `"${info.name}" could not be read. Nothing in it was changed.` };
    }
    // The next edit overwrites the autosave, so keep a copy of what was there.
    if (autosaveText !== null) await store.write(info, 'recovery', autosaveText).catch(() => {});
    const notice = autosave ? 'Your latest changes could not be read. Opened your last save.' : null;
    return { ok: true, opened: { info, project: saved.project, savedContent, notice } };
  } catch {
    return { ok: false, notice: 'Could not open the project: browser storage is unavailable.' };
  }
}

/**
 * Make a project's recovery copy its working copy again. A working copy that
 * was there becomes the recovery copy. Null if it went well, else what to say.
 */
export async function recoverChanges(store: ProjectStore, info: ProjectInfo, text: string): Promise<string | null> {
  try {
    const replaced = await store.read(info.id, 'autosave');
    await store.write({ ...info, updatedAt: now() }, 'autosave', text);
    if (replaced !== null) await store.write(info, 'recovery', replaced);
    else if ((await store.read(info.id, 'recovery')) === text) await store.clear(info.id, 'recovery');
    return null;
  } catch {
    return 'Could not recover the changes: browser storage is full or unavailable.';
  }
}

/**
 * Put a project back to its last save, keeping `project` as its recovery copy.
 * Of projects that were never saved, only the last one thrown away is kept.
 */
export async function discardChanges(store: ProjectStore, info: ProjectInfo, project: ProjectState): Promise<void> {
  if (info.savedAt === null) {
    for (const other of await store.list()) if (isDiscarded(other)) await store.remove(other.info.id);
  }
  await store.write({ ...info, updatedAt: now() }, 'recovery', serializeProject(project));
  await store.clear(info.id, 'autosave');
}

/** Names of stored projects, other than `exceptId`, that use an address such as `asset:…` in any version. */
export async function projectsUsing(store: ProjectStore, address: string, exceptId: string): Promise<string[]> {
  const names: string[] = [];
  for (const { info, slots } of await store.list()) {
    if (info.id === exceptId) continue;
    const texts = await Promise.all(slots.map((slot) => store.read(info.id, slot)));
    if (texts.some((text) => text?.includes(JSON.stringify(address)))) names.push(info.name);
  }
  return names;
}

/** The one project the app kept before it could keep several. The original stays where it was. */
async function importLegacyProject(store: ProjectStore): Promise<OpenedProject | null> {
  const autosave = await store.readLegacy('autosave');
  const saved = await store.readLegacy('saved');
  const recovery = await store.readLegacy('recovery');
  if (autosave === null && saved === null) return null;
  const info: ProjectInfo = { ...newInfo('My project'), id: IMPORTED_ID, savedAt: saved === null ? null : now() };
  try {
    if (autosave !== null) await store.write(info, 'autosave', autosave);
    if (saved !== null) await store.write(info, 'saved', saved);
  } catch {
    await store.remove(info.id).catch(() => {}); // all of it or nothing, so the next start tries again
    const text = [autosave, saved].map((t) => (t === null ? null : deserializeProject(t))).find((r) => r?.ok);
    if (!text?.ok) return null;
    return { info, project: text.project, savedContent: null, notice: 'Browser storage is full, so changes may not be kept.' };
  }
  if (recovery !== null) await store.write(info, 'recovery', recovery).catch(() => {});
  const result = await openProject(store, info.id);
  return result.ok ? result.opened : null;
}

/** What to start with: the project that was open last, else a new one. Always resolves. */
export async function openLastProject(store: ProjectStore): Promise<OpenedProject> {
  try {
    const last = await store.lastOpened();
    const all = await listProjects(store);
    if (last === null && all.length === 0) {
      const imported = await importLegacyProject(store);
      if (imported) return imported;
      const unreadable = (await store.list()).length > 0;
      return createProject(store, unreadable ? 'Your project could not be read. Started a new one.' : null);
    }
    const id = last ?? all.find((p) => !isDiscarded(p))?.info.id;
    // A new project that was never edited isn't stored, so there may be nothing under the last id.
    const entry = all.find((p) => p.info.id === id);
    if (!entry || isDiscarded(entry)) return createProject(store);
    const result = await openProject(store, entry.info.id);
    return result.ok ? result.opened : createProject(store, `${result.notice} Started a new one.`);
  } catch {
    return createProject(store, 'Browser storage is unavailable, so changes may not be kept.');
  }
}
