import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { ProjectState } from '../projectState';
import type { ProjectDialogs } from '../ProjectDialogs';
import { contentOf, deserializeProject, serializeProject } from './projectDocument';
import {
  createProject,
  discardChanges,
  freeName,
  listProjects,
  newInfo,
  now,
  openProject,
  recoverChanges,
  type OpenedProject,
} from './projectLibrary';
import type { ProjectInfo, ProjectStore } from './projectStore';

/** Quiet time after the last change before it's written, so a drag is one write. */
export const AUTOSAVE_DELAY_MS = 500;

export type AutosaveStatus = 'saved' | 'pending' | 'failed';

/**
 * Writes the project shortly after each change, and at once when the page is
 * hidden or closed. It always writes to the project in `info`, and what was
 * waiting is written before this unmounts, so a write can't reach another project.
 */
function useAutosave(store: ProjectStore, project: ProjectState, info: RefObject<ProjectInfo>, onSettled: (project: ProjectState) => void) {
  const [status, setStatus] = useState<AutosaveStatus>('saved');
  const seen = useRef(project);
  /** Changed but not written yet. */
  const pending = useRef<ProjectState | null>(null);
  const failed = useRef(false);
  const [initialText] = useState(() => serializeProject(project));
  const lastText = useRef<string | null>(initialText);

  const flush = useCallback(() => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    onSettled(next);
    const text = serializeProject(next);
    if (text === lastText.current) {
      setStatus('saved'); // only something that isn't saved changed, such as the selection
      return;
    }
    lastText.current = text;
    store.write({ ...info.current, updatedAt: now() }, 'autosave', text).then(
      () => {
        failed.current = false;
        setStatus(pending.current ? 'pending' : 'saved');
      },
      () => {
        // Try again on the next change, or when the page closes.
        failed.current = true;
        lastText.current = null;
        pending.current ??= next;
        setStatus('failed');
      },
    );
  }, [store, info, onSettled]);

  /** `written` is stored as the project's last save: there is nothing left to autosave. */
  const settle = useCallback((written: ProjectState) => {
    pending.current = null;
    failed.current = false;
    lastText.current = serializeProject(written);
    setStatus('saved');
  }, []);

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
    // Autosave normally makes leaving safe. Ask only when it isn't working.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (failed.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flush();
    };
  }, [flush]);

  return { status, flush, settle };
}

const STORAGE_FAILED = 'browser storage is full or unavailable.';

/**
 * Autosave plus the File commands, for the project that is open. Save As,
 * Duplicate and Rename carry on in the same workspace; New, Open and going
 * back to the last save hand a different project to `onOpen`.
 */
export function useProjectPersistence(
  store: ProjectStore,
  opened: OpenedProject,
  project: ProjectState,
  dialogs: Pick<ProjectDialogs, 'askName' | 'askUnsaved' | 'pickProject'>,
  onOpen: (next: OpenedProject) => void,
) {
  const [info, setInfoState] = useState(opened.info);
  const infoRef = useRef(opened.info);
  const setInfo = useCallback((next: ProjectInfo) => {
    infoRef.current = next;
    setInfoState(next);
  }, []);
  const [notice, setNotice] = useState(opened.notice);
  const savedContent = useRef(opened.savedContent);
  const [unsaved, setUnsaved] = useState(() => contentOf(opened.project) !== opened.savedContent);
  const latest = useRef(project);
  latest.current = project;

  const checkUnsaved = useCallback((p: ProjectState) => setUnsaved(contentOf(p) !== savedContent.current), []);
  const autosave = useAutosave(store, project, infoRef, checkUnsaved);
  const { flush, settle } = autosave;

  useEffect(() => void store.setLastOpened(info.id).catch(() => {}), [store, info.id]);

  /** Stores what is on screen as the last save of `target`, which becomes the open project. */
  const writeSave = async (target: ProjectInfo): Promise<boolean> => {
    const written = latest.current;
    const time = now();
    const next = { ...target, savedAt: time, updatedAt: time };
    const previousId = infoRef.current.id;
    try {
      await store.write(next, 'saved', serializeProject(written));
    } catch {
      setNotice(`Could not save: ${STORAGE_FAILED}`);
      return false;
    }
    savedContent.current = contentOf(written);
    setInfo(next);
    setUnsaved(contentOf(latest.current) !== savedContent.current);
    if (latest.current === written) {
      settle(written);
      // The save is now the newest version. After Save As, the first project goes back to its own last save.
      await store.clear(previousId, 'autosave').catch(() => {});
    }
    setNotice(`Saved at ${new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    return true;
  };

  const save = async (): Promise<boolean> => {
    const current = infoRef.current;
    if (current.savedAt !== null) return writeSave(current);
    const name = await dialogs.askName('Save project', current.name);
    return name !== null && writeSave({ ...infoRef.current, name });
  };

  const saveAs = async () => {
    const current = infoRef.current;
    if (current.savedAt === null) return void (await save());
    const name = await dialogs.askName('Save as a new project', `${current.name} copy`);
    if (name !== null) await writeSave(newInfo(name));
  };

  /** Continue in a copy. The original keeps everything, unsaved changes included. */
  const duplicate = async () => {
    flush();
    const copied = latest.current;
    try {
      const names = (await store.list()).map((p) => p.info.name);
      const time = now();
      const copy = { ...newInfo(freeName(`${infoRef.current.name} copy`, names)), savedAt: time, updatedAt: time };
      await store.write(copy, 'saved', serializeProject(copied));
      savedContent.current = contentOf(copied);
      setInfo(copy);
      setUnsaved(false);
      settle(copied);
      setNotice(`This is now "${copy.name}"`);
    } catch {
      setNotice(`Could not duplicate the project: ${STORAGE_FAILED}`);
    }
  };

  const rename = async () => {
    const name = await dialogs.askName('Rename project', infoRef.current.name);
    if (name === null || name === infoRef.current.name) return;
    const next = { ...infoRef.current, name, updatedAt: now() };
    try {
      const stored = (await store.list()).some((p) => p.info.id === next.id);
      // An unedited new project isn't stored yet; its name is something to keep.
      if (stored) await store.writeInfo(next);
      else await store.write(next, 'autosave', serializeProject(latest.current));
      setInfo(next);
    } catch {
      setNotice(`Could not rename the project: ${STORAGE_FAILED}`);
    }
  };

  const hasUnsavedChanges = () => contentOf(latest.current) !== savedContent.current;

  /** Drop the changes since the last save, keeping a recovery copy. */
  const discard = async () => {
    const dropped = latest.current;
    flush();
    try {
      await discardChanges(store, infoRef.current, dropped);
      settle(dropped); // so nothing writes them again
      return true;
    } catch {
      setNotice(`Could not keep a recovery copy, so nothing was discarded: ${STORAGE_FAILED}`);
      return false;
    }
  };

  /** False if the user wants to stay, or the project couldn't be put away safely. */
  const leave = async (): Promise<boolean> => {
    if (hasUnsavedChanges()) {
      const answer = await dialogs.askUnsaved(infoRef.current.name);
      if (answer === null) return false;
      return answer === 'save' ? save() : discard();
    }
    flush();
    return true;
  };

  const newProject = async () => {
    if (await leave()) onOpen(await createProject(store));
  };

  const open = async () => {
    const projects = await listProjects(store).catch(() => null);
    if (!projects) return setNotice('Could not list your projects: browser storage is unavailable.');
    const choice = await dialogs.pickProject(projects, infoRef.current.id);
    if (!choice) return;
    const entry = projects.find((p) => p.info.id === choice.id)!;
    if (!choice.recover) {
      if (choice.id === infoRef.current.id) return;
      // Look before leaving, so a project that can't be read costs nothing.
      const readable = await openProject(store, choice.id);
      if (!readable.ok) return setNotice(readable.notice);
      if (!(await leave())) return;
    } else {
      const text = await store.read(choice.id, 'recovery').catch(() => null);
      if (text === null || !isReadable(text)) return setNotice('The discarded changes could not be read. Nothing was changed.');
      if (!(await leave())) return;
      const target = choice.id === infoRef.current.id ? infoRef.current : entry.info;
      const problem = await recoverChanges(store, target, text);
      if (problem) return setNotice(problem);
    }
    const result = await openProject(store, choice.id);
    if (result.ok) onOpen(result.opened);
    else setNotice(result.notice);
  };

  const revert = async () => {
    const { id, name, savedAt } = infoRef.current;
    if (savedAt === null || !hasUnsavedChanges()) return setNotice('There are no changes since your last save.');
    if (!isReadable((await store.read(id, 'saved').catch(() => null)) ?? '')) {
      return setNotice('Your last save could not be read. Nothing was changed.');
    }
    if (!window.confirm(`Go back to the last save of "${name}"? You can get the changes back from File, Open.`)) return;
    if (!(await discard())) return;
    const result = await openProject(store, id);
    if (result.ok) onOpen({ ...result.opened, notice: 'Went back to your last save' });
    else setNotice(result.notice);
  };

  return { info, unsaved, notice, autosaveStatus: autosave.status, save, saveAs, duplicate, rename, newProject, open, revert };
}

const isReadable = (text: string) => deserializeProject(text).ok;
