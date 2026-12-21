import { useCallback, useState, type ReactNode } from 'react';
import { Dialog } from '../ui/Dialog';
import { FLAT, FOCUS, LCD, RAISED, RAISED_ON } from '../ui/styles';
import { isDiscarded } from './persistence/projectLibrary';
import type { StoredProject } from './persistence/projectStore';

export interface ProjectChoice {
  id: string;
  /** Bring back its discarded changes, rather than open it as it is. */
  recover: boolean;
}

/** Questions the File commands ask. Each answers null if the user cancels. */
export interface ProjectDialogs {
  askName: (title: string, initial: string) => Promise<string | null>;
  askUnsaved: (projectName: string) => Promise<'save' | 'discard' | null>;
  pickProject: (projects: readonly StoredProject[], openId: string) => Promise<ProjectChoice | null>;
  /** The question being asked. Render it. */
  dialog: ReactNode;
}

const BUTTON = `h-8 px-3 font-semibold ${FOCUS}`;
const MAX_NAME_LENGTH = 80;

export function useProjectDialogs(): ProjectDialogs {
  const [dialog, setDialog] = useState<ReactNode>(null);

  const ask = useCallback(
    <T,>(render: (answer: (value: T | null) => void) => ReactNode) =>
      new Promise<T | null>((resolve) =>
        setDialog(
          render((value) => {
            setDialog(null);
            resolve(value);
          }),
        ),
      ),
    [],
  );

  const askName = useCallback(
    (title: string, initial: string) => ask<string>((answer) => <NameDialog key={title} title={title} initial={initial} onAnswer={answer} />),
    [ask],
  );
  const askUnsaved = useCallback(
    (name: string) =>
      ask<'save' | 'discard'>((answer) => (
        <Dialog key="unsaved" title={`Save changes to "${name}"?`} onCancel={() => answer(null)}>
          <p className="text-quiet">If you don't save, a recovery copy of your changes is kept under File, Open project.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={`${RAISED} ${BUTTON} mr-auto`} onClick={() => answer('discard')}>
              Don't save
            </button>
            <button type="button" className={`${RAISED} ${BUTTON}`} onClick={() => answer(null)}>
              Cancel
            </button>
            <button type="button" data-autofocus className={`${RAISED_ON} ${BUTTON}`} onClick={() => answer('save')}>
              Save
            </button>
          </div>
        </Dialog>
      )),
    [ask],
  );
  const pickProject = useCallback(
    (projects: readonly StoredProject[], openId: string) =>
      ask<ProjectChoice>((answer) => <OpenDialog key="open" projects={projects} openId={openId} onAnswer={answer} />),
    [ask],
  );

  return { askName, askUnsaved, pickProject, dialog };
}

function NameDialog({ title, initial, onAnswer }: { title: string; initial: string; onAnswer: (name: string | null) => void }) {
  const [name, setName] = useState(initial);
  return (
    <Dialog title={title} onCancel={() => onAnswer(null)}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onAnswer(name.trim());
        }}
      >
        <input
          data-autofocus
          aria-label="Project name"
          maxLength={MAX_NAME_LENGTH}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`h-9 px-2.5 ${LCD} ${FOCUS}`}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className={`${RAISED} ${BUTTON}`} onClick={() => onAnswer(null)}>
            Cancel
          </button>
          <button type="submit" disabled={!name.trim()} className={`${RAISED_ON} ${BUTTON} disabled:opacity-40`}>
            OK
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const editedAt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

interface OpenDialogProps {
  projects: readonly StoredProject[];
  openId: string;
  onAnswer: (choice: ProjectChoice | null) => void;
}

function OpenDialog({ projects, openId, onAnswer }: OpenDialogProps) {
  return (
    <Dialog title="Open project" onCancel={() => onAnswer(null)}>
      {projects.length === 0 && <p className="text-quiet">There are no projects in this browser yet.</p>}
      <ul className="-mx-2 min-h-0 overflow-auto">
        {projects.map((entry) => {
          const { info, slots } = entry;
          const discarded = isDiscarded(entry);
          const state = discarded
            ? 'Discarded without saving'
            : info.id === openId
              ? 'Open now'
              : info.savedAt === null
                ? 'Not saved yet'
                : null;
          const about = (
            <>
              <span className="block truncate font-semibold">{info.name}</span>
              <span className="block text-xs text-quiet">
                {state && `${state} · `}
                {editedAt(info.updatedAt)}
              </span>
            </>
          );
          return (
            <li key={info.id} className="flex items-center gap-2 rounded hover:bg-raised">
              {discarded || info.id === openId ? (
                <div className="min-w-0 flex-1 px-2 py-1.5">{about}</div>
              ) : (
                <button
                  type="button"
                  className={`min-w-0 flex-1 rounded px-2 py-1.5 text-left ${FOCUS}`}
                  onClick={() => onAnswer({ id: info.id, recover: false })}
                >
                  {about}
                </button>
              )}
              {slots.includes('recovery') && (
                <button
                  type="button"
                  aria-label={`Recover discarded changes to ${info.name}`}
                  title="Bring back the changes you chose not to save"
                  className={`${FLAT} ${FOCUS} text-quiet`}
                  onClick={() => onAnswer({ id: info.id, recover: true })}
                >
                  Recover changes
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex justify-end">
        <button type="button" className={`${RAISED} ${BUTTON}`} onClick={() => onAnswer(null)}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
