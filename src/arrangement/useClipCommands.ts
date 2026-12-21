import { useCallback, type Dispatch } from 'react';
import { arrangementEnd, newClipId, type ArrangementAction, type ArrangementState } from './arrangementState';

/** What can be done to the selected clips, from the Edit menu or the keyboard. */
export function useClipCommands(state: ArrangementState, dispatch: Dispatch<ArrangementAction>) {
  const { clips, selectedIds } = state;
  const duplicate = useCallback(
    () => dispatch({ type: 'duplicateClips', ids: selectedIds, newIds: selectedIds.map(newClipId) }),
    [dispatch, selectedIds],
  );
  const remove = useCallback(() => dispatch({ type: 'deleteClips', ids: selectedIds }), [dispatch, selectedIds]);
  const loopSelection = useCallback(() => {
    const selected = clips.filter((c) => selectedIds.includes(c.id));
    if (selected.length === 0) return;
    dispatch({ type: 'setLoopRange', start: Math.min(...selected.map((c) => c.start)), end: arrangementEnd(selected) });
  }, [dispatch, clips, selectedIds]);
  return { hasSelection: selectedIds.length > 0, duplicate, remove, loopSelection };
}
