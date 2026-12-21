import { useCallback, useReducer, useState, type MouseEvent } from 'react';
import { Arrangement } from '../arrangement/Arrangement';
import type { ArrangementEngine } from '../arrangement/useArrangementEngine';
import type { AudioEngine } from '../engine';
import { PianoRoll } from '../pianoRoll/PianoRoll';
import type { PianoRollAction } from '../pianoRoll/pianoRollState';
import { Sequencer } from '../sequencer/Sequencer';
import type { SequencerAction } from '../sequencer/sequencerState';
import { PatternPicker } from './PatternPicker';
import { createInitialProject, projectReducer } from './projectState';
import { useProjectSync, type ProjectEngine } from './useProjectSync';

type View = 'patterns' | 'arrangement';

const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'patterns', label: 'Patterns' },
  { id: 'arrangement', label: 'Arrangement' },
];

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

/** Owns the project and shows it as pattern editors or as an arrangement. */
export function Workspace({ engine }: { engine: WorkspaceEngine }) {
  const [project, dispatch] = useReducer(projectReducer, undefined, createInitialProject);
  const [view, setView] = useState<View>('patterns');
  useProjectSync(engine, project);

  const showView = (next: View) => {
    // Each view plays its own thing; changing the mode stops playback.
    engine.setPlaybackMode(next === 'arrangement' ? 'song' : 'pattern');
    setView(next);
  };

  const dispatchSequencer = useCallback((action: SequencerAction) => dispatch({ type: 'sequencer', action }), []);
  const dispatchPianoRoll = useCallback((action: PianoRollAction) => dispatch({ type: 'pianoRoll', action }), []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6" onMouseDown={keepSpaceForTransport}>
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

      {view === 'patterns' ? (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
          <PatternPicker source="drums" label="Drum pattern" project={project} dispatch={dispatch} />
          <Sequencer engine={engine} state={project.sequencer} dispatch={dispatchSequencer} />
          <PatternPicker source="melody" label="Melody" project={project} dispatch={dispatch} />
          <PianoRoll engine={engine} state={project.pianoRoll} dispatch={dispatchPianoRoll} />
        </div>
      ) : (
        <Arrangement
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
