import type { TrackSource } from '../engine';
import { projectReducer, type LibraryPattern, type ProjectAction, type ProjectState } from '../project/projectState';
import { labelOf, mergeKeyOf } from './editLabels';

/**
 * Undo and redo, as a reducer around `projectReducer`. Pure: no React.
 *
 * A step is the project as it was before an edit. Projects share everything
 * that didn't change, so keeping many is cheap, and no edit has to know how to
 * reverse itself.
 *
 * Only the music is undone. Selection, zoom, cursor, snap and which patterns
 * are open stay as they are.
 */

export interface HistoryStep {
  /** What was done, such as "move clips". */
  label: string;
  project: ProjectState;
}

/** Edits between pressing and releasing the pointer. Together they are one step. */
interface Gesture {
  before: ProjectState;
  /** From the first edit that changed the music. */
  label: string | null;
  /** Escape was pressed: ignore the rest of it. */
  cancelled: boolean;
}

export interface HistoryState {
  project: ProjectState;
  /** Oldest first. */
  past: readonly HistoryStep[];
  /** The next one to redo is last. */
  future: readonly HistoryStep[];
  gesture: Gesture | null;
  /** The last edit, if the next one like it should join its step. */
  last: { key: string; at: number } | null;
}

export type HistoryAction =
  /** One step, however many actions. `at` is the time in ms. */
  | { type: 'edit'; actions: readonly ProjectAction[]; label?: string; at: number }
  | { type: 'beginGesture' }
  | { type: 'endGesture' }
  | { type: 'cancelGesture' }
  | { type: 'undo' }
  | { type: 'redo' };

export const MAX_STEPS_KEPT = 200;
/** Typing a tempo or holding an arrow key on a slider is one step if the edits come this close together. */
export const MERGE_MS = 1000;

export function createHistory(project: ProjectState): HistoryState {
  return { project, past: [], future: [], gesture: null, last: null };
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  const { project, past, future, gesture } = state;
  switch (action.type) {
    case 'edit': {
      if (gesture?.cancelled) return state;
      const next = action.actions.reduce(projectReducer, project);
      if (next === project) return state;
      if (sameReferences(next, project)) return { ...state, project: next };
      const label = action.label ?? labelOf(action.actions[0]!);
      if (gesture) return { ...state, project: next, gesture: { ...gesture, label: gesture.label ?? label } };
      if (sameMusic(next, project)) return { ...state, project: next };
      const key = action.actions.length === 1 ? mergeKeyOf(action.actions[0]!) : null;
      const joins = key !== null && state.last?.key === key && action.at - state.last.at < MERGE_MS && past.length > 0;
      return {
        project: next,
        past: joins ? past : push(past, { label, project }),
        future: [],
        gesture: null,
        last: key === null ? null : { key, at: action.at },
      };
    }
    case 'beginGesture':
      // If the last one never ended (released outside the window), it ends now.
      return { ...endGesture(state), gesture: { before: state.project, label: null, cancelled: false } };
    case 'endGesture':
      return endGesture(state);
    case 'cancelGesture':
      // Even if nothing has changed yet: a tool may only act when the pointer is released.
      return gesture && !gesture.cancelled ? { ...state, project: gesture.before, gesture: { ...gesture, cancelled: true } } : state;
    case 'undo': {
      // In the middle of a drag, the drag is what there is to undo.
      if (hasEdits(state)) return historyReducer(state, { type: 'cancelGesture' });
      const step = past.at(-1);
      if (!step || gesture?.cancelled) return state;
      return afterJump(state, step, past.slice(0, -1), [...future, { label: step.label, project }]);
    }
    case 'redo': {
      const step = future.at(-1);
      if (!step || gesture?.cancelled || hasEdits(state)) return state;
      return afterJump(state, step, [...past, { label: step.label, project }], future.slice(0, -1));
    }
  }
}

/** A drag that has changed something and can still be cancelled. */
export function hasEdits({ project, gesture }: HistoryState): boolean {
  return gesture !== null && !gesture.cancelled && !sameReferences(project, gesture.before);
}

function endGesture(state: HistoryState): HistoryState {
  const { gesture, project } = state;
  if (!gesture) return state;
  if (gesture.cancelled || sameReferences(project, gesture.before) || sameMusic(project, gesture.before)) {
    return { ...state, gesture: null };
  }
  return {
    project,
    past: push(state.past, { label: gesture.label ?? 'edit', project: gesture.before }),
    future: [],
    gesture: null,
    last: null,
  };
}

function afterJump(state: HistoryState, step: HistoryStep, past: readonly HistoryStep[], future: readonly HistoryStep[]): HistoryState {
  const project = withMusicOf(state.project, step.project);
  return { project, past, future, last: null, gesture: state.gesture && { ...state.gesture, before: project } };
}

const push = (steps: readonly HistoryStep[], step: HistoryStep) => [...steps, step].slice(-MAX_STEPS_KEPT);

/** Everything undo covers. The rest of the project is where the user is, not what they made. */
function musicOf({ patterns, sequencer, arrangement, mixer }: ProjectState) {
  return [patterns, sequencer.bpm, sequencer.volumes, arrangement.tracks, arrangement.clips, arrangement.loop, mixer] as const;
}

function sameReferences(a: ProjectState, b: ProjectState): boolean {
  const other = musicOf(b);
  return musicOf(a).every((part, i) => part === other[i]);
}

/** Also true for new objects with the same values, such as a clip dragged away and back. */
function sameMusic(a: ProjectState, b: ProjectState): boolean {
  const other = musicOf(b);
  return musicOf(a).every((part, i) => part === other[i] || JSON.stringify(part) === JSON.stringify(other[i]));
}

/** `target`'s music, seen from where the user is in `current`. */
function withMusicOf(current: ProjectState, target: ProjectState): ProjectState {
  const { patterns } = target;
  const drums = patternToShow('drums', current, target);
  const melody = patternToShow('melody', current, target);
  const clipIds = new Set(target.arrangement.clips.map((c) => c.id));
  const noteIds = new Set(melody.content.notes.map((n) => n.id));
  const { tracks, clips, loop } = target.arrangement;
  return {
    patterns,
    openPatternIds: { drums: drums.id, melody: melody.id },
    // The editors share their pattern object with the library, as projectReducer expects.
    sequencer: { pattern: drums.content, bpm: target.sequencer.bpm, volumes: target.sequencer.volumes },
    pianoRoll: {
      ...current.pianoRoll,
      clip: melody.content,
      instrument: melody.instrument,
      selectedIds: melody.id === current.openPatternIds.melody ? current.pianoRoll.selectedIds.filter((id) => noteIds.has(id)) : [],
    },
    arrangement: { ...current.arrangement, tracks, clips, loop, selectedIds: current.arrangement.selectedIds.filter((id) => clipIds.has(id)) },
    mixer: target.mixer,
  };
}

/** The open pattern, unless another one is what changes: then that one, so the user sees it happen. */
function patternToShow<S extends TrackSource>(source: S, current: ProjectState, target: ProjectState) {
  type Shown = LibraryPattern & { source: S };
  const all = target.patterns.filter((p): p is Shown => p.source === source);
  const before = new Map(current.patterns.map((p) => [p.id, p]));
  const changed = all.filter((p) => before.get(p.id) !== p);
  const open = all.find((p) => p.id === current.openPatternIds[source]);
  if (open && (changed.length === 0 || changed.includes(open))) return open;
  return changed[0] ?? all.find((p) => p.id === target.openPatternIds[source]) ?? all[0]!;
}
