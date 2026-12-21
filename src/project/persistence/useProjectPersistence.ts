import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectState } from '../projectState';
import { hasSameContent, serializeProject } from './projectDocument';
import { loadProject, saveProject } from './projectStorage';
import type { ProjectStore } from './projectStore';

/** Quiet time after the last change before it's written, so a drag is one write. */
export const AUTOSAVE_DELAY_MS = 500;

export type AutosaveStatus = 'saved' | 'pending' | 'failed';

/** Writes the project shortly after each change, and at once when the page is hidden or closed. */
function useAutosave(store: ProjectStore, project: ProjectState): AutosaveStatus {
  const [status, setStatus] = useState<AutosaveStatus>('saved');
  const seen = useRef(project);
  /** Changed but not written yet. */
  const pending = useRef<ProjectState | null>(null);
  const [initialText] = useState(() => serializeProject(project));
  const lastText = useRef<string | null>(initialText);

  const flush = useCallback(() => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    const text = serializeProject(next);
    if (text === lastText.current) {
      setStatus('saved'); // only something that isn't saved changed, such as the selection
      return;
    }
    lastText.current = text;
    store.write('autosave', text).then(
      () => setStatus(pending.current ? 'pending' : 'saved'),
      () => {
        // Try again on the next change, or when the page closes.
        lastText.current = null;
        pending.current ??= next;
        setStatus('failed');
      },
    );
  }, [store]);

  useEffect(() => {
    if (seen.current === project) return;
    seen.current = project;
    pending.current = project;
    setStatus('pending');
    const timer = setTimeout(flush, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [project, flush]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flush();
    };
  }, [flush]);

  return status;
}

/** Autosave plus the Save and Load commands. `notice` reports how the last command went. */
export function useProjectPersistence(
  store: ProjectStore,
  project: ProjectState,
  onLoad: (project: ProjectState) => void,
  initialNotice: string | null,
) {
  const autosaveStatus = useAutosave(store, project);
  const [notice, setNotice] = useState(initialNotice);
  const latest = useRef(project);
  latest.current = project;

  const save = useCallback(async () => {
    try {
      await saveProject(store, 'saved', latest.current);
      setNotice(`Saved at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    } catch {
      setNotice('Could not save: browser storage is full or unavailable.');
    }
  }, [store]);

  const load = useCallback(async () => {
    const result = await loadProject(store, 'saved');
    switch (result.status) {
      case 'missing':
        return setNotice('There is no saved project yet.');
      case 'unavailable':
        return setNotice('Could not load: browser storage is unavailable.');
      case 'invalid':
        console.warn(`Looproom: the saved project is unreadable (${result.reason})`);
        return setNotice('The saved project could not be read. Nothing was changed.');
      case 'loaded':
        // Autosave will replace the working copy, so ask before dropping newer work.
        if (
          !hasSameContent(result.project, latest.current) &&
          !window.confirm('Load your saved project? Changes made since you last saved will be lost.')
        ) {
          return;
        }
        onLoad(result.project);
        setNotice('Loaded your saved project');
    }
  }, [store, onLoad]);

  return { save, load, notice, autosaveStatus };
}
