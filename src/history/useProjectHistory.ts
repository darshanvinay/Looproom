import { useCallback, useEffect, useReducer } from 'react';
import type { ProjectAction, ProjectState } from '../project/projectState';
import { createHistory, hasEdits, historyReducer } from './history';

/** Several actions at once are undone together. */
export type ProjectDispatch = (action: ProjectAction | readonly ProjectAction[], label?: string) => void;

/** The project, with undo and redo. */
export function useProjectHistory(initial: ProjectState) {
  const [state, dispatchHistory] = useReducer(historyReducer, initial, createHistory);

  const dispatch: ProjectDispatch = useCallback(
    (action, label) =>
      dispatchHistory({ type: 'edit', actions: 'type' in action ? [action] : action, label, at: Date.now() }),
    [],
  );
  const undo = useCallback(() => dispatchHistory({ type: 'undo' }), []);
  const redo = useCallback(() => dispatchHistory({ type: 'redo' }), []);
  const cancelGesture = useCallback(() => dispatchHistory({ type: 'cancelGesture' }), []);

  // Every drag, on a clip, note, slider or knob, is one step, without each of them having to say so.
  useEffect(() => {
    let held = false;
    const begin = (e: PointerEvent) => {
      // A native drop-down swallows the release, so its press doesn't start anything.
      if (e.button !== 0 || (e.target as Element | null)?.closest?.('select')) return;
      held = true;
      dispatchHistory({ type: 'beginGesture' });
    };
    const end = () => {
      if (held) dispatchHistory({ type: 'endGesture' });
      held = false;
    };
    // Some releases are never reported, such as on a scrollbar. Moving with no button down tells. (Only real events say which are.)
    const endIfReleased = (e: PointerEvent) => {
      if (e.isTrusted && e.buttons === 0) end();
    };
    // The start is seen before the element that is pressed, and the end after it, so its last edit is included.
    const ends = ['pointerup', 'pointercancel', 'contextmenu', 'dragend', 'blur'] as const;
    window.addEventListener('pointerdown', begin, true);
    window.addEventListener('pointermove', endIfReleased, true);
    for (const type of ends) window.addEventListener(type, end);
    return () => {
      window.removeEventListener('pointerdown', begin, true);
      window.removeEventListener('pointermove', endIfReleased, true);
      for (const type of ends) window.removeEventListener(type, end);
    };
  }, []);

  return {
    project: state.project,
    dispatch,
    undo,
    redo,
    cancelGesture,
    /** A drag is under way and has changed something. */
    gestureActive: hasEdits(state),
    /** The pointer is held down, and Escape hasn't been pressed since. */
    pointerHeld: state.gesture !== null && !state.gesture.cancelled,
    gestureCancelled: state.gesture?.cancelled ?? false,
    /** What Undo and Redo would do, or null if there is nothing. */
    undoLabel: state.past.at(-1)?.label ?? null,
    redoLabel: state.future.at(-1)?.label ?? null,
  };
}
