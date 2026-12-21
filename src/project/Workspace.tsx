import { useCallback, useReducer, useState, type MouseEvent } from 'react';
import { Arrangement } from '../arrangement/Arrangement';
import type { ArrangementEngine } from '../arrangement/useArrangementEngine';
import type { AudioEngine } from '../engine';
import { PianoRoll } from '../pianoRoll/PianoRoll';
import type { PianoRollAction } from '../pianoRoll/pianoRollState';
import { Sequencer } from '../sequencer/Sequencer';
import type { SequencerAction } from '../sequencer/sequencerState';
import { PatternPicker } from './PatternPicker';
import type { RestoredProject } from './persistence/projectStorage';
import type { ProjectStore } from './persistence/projectStore';
import { useProjectPersistence, type AutosaveStatus } from './persistence/useProjectPersistence';
import { projectReducer, type ProjectState } from './projectState';
import { useProjectSync, type ProjectEngine } from './useProjectSync';

type View = 'patterns' | 'arrangement';

const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'patterns', label: 'Patterns' },
  { id: 'arrangement', label: 'Arrangement' },
];

const AUTOSAVE_LABELS: Record<AutosaveStatus, string> = {
  saved: 'Changes autosaved',
  pending: 'Autosaving…',
  failed: 'Autosave failed',
};

const PROJECT_BUTTON = 'rounded-md bg-neutral-800 px-3 py-1.5 font-medium hover:bg-neutral-700';

export type WorkspaceEngine = ProjectEngine & ArrangementEngine & Pick<AudioEngine, 'setPlaybackMode'>;

/**
 * Clicking a button with the mouse doesn't focus it, so Space keeps meaning
 * play/stop afterwards. Tabbing to a button still works as usual.
 */
function keepSpaceForTransport(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest('button')) return;
  e.preventDefault();
  // Still commit whatever was being typed, e.g. a BPM value.
  (document.activeElement as HTMLElement | null)?.blur();
}

interface WorkspaceProps {
  engine: WorkspaceEngine;
  store: ProjectStore;
  /** What to start with. Read once, on mount. */
  restored: RestoredProject;
}

/** Owns the project and shows it as pattern editors or as an arrangement. */
export function Workspace({ engine, store, restored }: WorkspaceProps) {
  const [project, dispatch] = useReducer(projectReducer, restored.project);
  const [view, setView] = useState<View>('patterns');
  // Remounts the views after a load, so none keeps state from the previous project.
  const [loadCount, setLoadCount] = useState(0);
  useProjectSync(engine, project);

  const replaceProject = useCallback(
    (next: ProjectState) => {
      engine.stop();
      dispatch({ type: 'replaceProject', project: next });
      setLoadCount((n) => n + 1);
    },
    [engine],
  );
  const { save, load, notice, autosaveStatus } = useProjectPersistence(store, project, replaceProject, restored.notice);

  const showView = (next: View) => {
    // Each view plays its own thing; changing the mode stops playback.
    engine.setPlaybackMode(next === 'arrangement' ? 'song' : 'pattern');
    setView(next);
  };

  const dispatchSequencer = useCallback((action: SequencerAction) => dispatch({ type: 'sequencer', action }), []);
  const dispatchPianoRoll = useCallback((action: PianoRollAction) => dispatch({ type: 'pianoRoll', action }), []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6" onMouseDown={keepSpaceForTransport}>
      <div className="flex flex-wrap items-center gap-3">
        <nav className="flex gap-1 self-start rounded-lg bg-neutral-900 p-1" aria-label="View">
          {VIEWS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-current={view === id ? 'page' : undefined}
              onClick={() => showView(id)}
              className={`rounded-md px-4 py-1.5 font-semibold ${view === id ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-neutral-200'}`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2" role="group" aria-label="Project">
          <p aria-live="polite" className="text-neutral-400">
            {notice}
          </p>
          <p className={autosaveStatus === 'failed' ? 'text-red-300' : 'text-neutral-500'}>
            {AUTOSAVE_LABELS[autosaveStatus]}
          </p>
          <button type="button" className={PROJECT_BUTTON} onClick={() => void save()}>
            Save
          </button>
          <button type="button" className={PROJECT_BUTTON} onClick={() => void load()}>
            Load
          </button>
        </div>
      </div>

      {view === 'patterns' ? (
        <div key={loadCount} className="mx-auto flex w-full max-w-5xl flex-col gap-6">
          <PatternPicker source="drums" label="Drum pattern" project={project} dispatch={dispatch} />
          <Sequencer engine={engine} state={project.sequencer} dispatch={dispatchSequencer} />
          <PatternPicker source="melody" label="Melody" project={project} dispatch={dispatch} />
          <PianoRoll engine={engine} state={project.pianoRoll} dispatch={dispatchPianoRoll} />
        </div>
      ) : (
        <Arrangement
          key={loadCount}
          engine={engine}
          project={project}
          dispatch={dispatch}
          onEditPattern={(id) => {
            dispatch({ type: 'openPattern', id });
            showView('patterns');
          }}
        />
      )}
    </div>
  );
}
