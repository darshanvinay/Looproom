import { createInitialProject, type ProjectState } from '../projectState';
import { deserializeProject, serializeProject } from './projectDocument';
import type { ProjectSlot, ProjectStore } from './projectStore';

/** Saving and loading whole projects through any `ProjectStore`. No React, no browser APIs. */

export type LoadResult =
  | { status: 'loaded'; project: ProjectState }
  | { status: 'missing' }
  /** Something is stored, but it isn't a project this version can read. */
  | { status: 'invalid'; text: string; reason: string }
  | { status: 'unavailable' };

export async function loadProject(store: ProjectStore, slot: ProjectSlot): Promise<LoadResult> {
  let text: string | null;
  try {
    text = await store.read(slot);
  } catch {
    return { status: 'unavailable' };
  }
  if (text === null) return { status: 'missing' };
  const result = deserializeProject(text);
  return result.ok
    ? { status: 'loaded', project: result.project }
    : { status: 'invalid', text, reason: result.reason };
}

/** Rejects if the store couldn't keep it. */
export function saveProject(store: ProjectStore, slot: ProjectSlot, project: ProjectState): Promise<void> {
  return store.write(slot, serializeProject(project));
}

export interface RestoredProject {
  project: ProjectState;
  /** Something to tell the user, if it didn't go normally. */
  notice: string | null;
}

/**
 * The project to start with: the autosave, else the last manual save, else a
 * new project. Always resolves, so bad data can't stop the app from opening.
 */
export async function restoreProject(store: ProjectStore): Promise<RestoredProject> {
  const autosave = await loadProject(store, 'autosave');
  if (autosave.status === 'loaded') return { project: autosave.project, notice: null };
  if (autosave.status === 'unavailable') {
    return { project: createInitialProject(), notice: 'Browser storage is unavailable, so changes may not be kept.' };
  }

  const unreadable = autosave.status === 'invalid';
  if (unreadable) {
    console.warn(`Looproom: ignored an unreadable autosave (${autosave.reason})`);
    // The next edit overwrites the autosave, so keep a copy of what was there.
    await store.write('recovery', autosave.text).catch(() => {});
  }
  const saved = await loadProject(store, 'saved');
  if (saved.status === 'loaded') {
    return {
      project: saved.project,
      notice: unreadable ? 'Your latest changes could not be read. Opened your last saved project.' : null,
    };
  }
  return {
    project: createInitialProject(),
    notice: unreadable || saved.status === 'invalid' ? 'Your project could not be read. Started a new one.' : null,
  };
}
