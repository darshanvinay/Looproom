import type { ProjectDispatch } from '../history/useProjectHistory';
import type { PianoRollAction } from '../pianoRoll/pianoRollState';
import type { ProjectState } from '../project/projectState';
import type { Pane } from '../commands/commands';
import { copyClips, copyNotes, pasteClipsActions, pastedNotes, type Clipboard, type CopiedNotes } from './clipboard';

const NO_ROOM = 'There is no room to paste here.';

interface Options {
  clipboard: Clipboard;
  project: ProjectState;
  projectId: string;
  dispatch: ProjectDispatch;
  /** The part of the screen in use. */
  pane: Pane;
  /** Tell the user why nothing happened. */
  say: (message: string) => void;
}

/** Copy, Cut, Paste, Duplicate notes and Select all, for the clips or the notes, whichever are in use. */
export function clipboardCommands({ clipboard, project, projectId, dispatch, pane, say }: Options) {
  const { arrangement, pianoRoll } = project;
  const onNotes = pane === 'pianoRoll';
  const selectedNotes = pianoRoll.clip.notes.filter((n) => pianoRoll.selectedIds.includes(n.id));
  const editNotes = (actions: PianoRollAction[], label: string) =>
    dispatch(actions.map((action) => ({ type: 'pianoRoll', action })), label);

  /** True if something was copied. `leaving` puts the paste position where the notes were, instead of after them. */
  const copy = (leaving = false): boolean => {
    if (onNotes) {
      const copied = copyNotes(selectedNotes);
      if (!copied) return false;
      clipboard.content = copied.content;
      editNotes([{ type: 'setCursor', step: copied.origin + (leaving ? 0 : copied.content.span) }], '');
      return true;
    }
    const copied = copyClips(project, projectId);
    if (copied) clipboard.content = copied;
    return copied !== null;
  };

  const cut = () => {
    if (!copy(true)) return;
    if (onNotes) editNotes([{ type: 'deleteNotes', ids: pianoRoll.selectedIds }], 'cut notes');
    else dispatch({ type: 'arrangement', action: { type: 'deleteClips', ids: arrangement.selectedIds } }, 'cut clips');
  };

  const placeNotes = (content: CopiedNotes, start: number, label: string) => {
    const notes = pastedNotes(content, start);
    if (!notes) return say('The notes would go past the longest melody, so they were not added.');
    // The paste position moves along, so pasting again carries on after these.
    editNotes([{ type: 'pasteNotes', notes }, { type: 'setCursor', step: start + content.span }], label);
  };

  const paste = () => {
    const { content } = clipboard;
    if (!content) return say('Nothing has been copied yet.');
    if (onNotes) {
      if (content.kind !== 'notes') return say('Clips are copied. Click the playlist to paste them.');
      return placeNotes(content, pianoRoll.cursor, 'paste notes');
    }
    if (content.kind !== 'clips') return say('Notes are copied. Open the piano roll to paste them.');
    const actions = pasteClipsActions(content, project, projectId, arrangement.cursor);
    if (!actions) return say(NO_ROOM);
    dispatch(actions, 'paste clips');
  };

  const duplicateNotes = () => {
    const copied = copyNotes(selectedNotes);
    if (copied) placeNotes(copied.content, copied.origin + copied.content.span, 'duplicate notes');
  };

  const selectAll = () =>
    onNotes
      ? dispatch({ type: 'pianoRoll', action: { type: 'selectMany', ids: pianoRoll.clip.notes.map((n) => n.id) } })
      : dispatch({ type: 'arrangement', action: { type: 'selectMany', ids: arrangement.clips.map((c) => c.id) } });

  return { copy, cut, paste, duplicateNotes, selectAll };
}
