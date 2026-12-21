import type { Note, TrackSource } from '../engine';
import { MAX_TRACKS, newClipId, newTrackId, type ArrangementClip } from '../arrangement/arrangementState';
import { MAX_PASTE_BARS, STEPS_PER_BAR, newNoteId } from '../pianoRoll/pianoRollState';
import { freeName } from '../project/persistence/projectLibrary';
import { newPatternId, type LibraryPattern, type ProjectAction, type ProjectState } from '../project/projectState';

/**
 * What Copy keeps, as plain data, and how it is put back. Positions are
 * relative to the start of what was copied. No React.
 */

const STEPS_PER_BEAT = STEPS_PER_BAR / 4;

export interface CopiedNotes {
  kind: 'notes';
  notes: readonly Note[];
  /** Whole beats from the beat the first note is in to the end of the last one. */
  span: number;
}

export interface CopiedClips {
  kind: 'clips';
  /** `trackId` is where the clip was; `row` counts the tracks of its kind above it. */
  clips: readonly (ArrangementClip & { row: number; source: TrackSource })[];
  /** The patterns they play, so they can be pasted into another project. */
  patterns: readonly LibraryPattern[];
  projectId: string;
}

export type ClipboardContent = CopiedNotes | CopiedClips;

/** Lives above the open project, so it survives opening another one. */
export interface Clipboard {
  content: ClipboardContent | null;
}

export const createClipboard = (): Clipboard => ({ content: null });

const beatFloor = (step: number) => Math.floor(step / STEPS_PER_BEAT) * STEPS_PER_BEAT;
const beatCeil = (step: number) => Math.ceil(step / STEPS_PER_BEAT) * STEPS_PER_BEAT;

/** Null if there are none. `origin` is the beat they begin in. */
export function copyNotes(notes: readonly Note[]): { content: CopiedNotes; origin: number } | null {
  if (notes.length === 0) return null;
  const origin = beatFloor(Math.min(...notes.map((n) => n.start)));
  const end = beatCeil(Math.max(...notes.map((n) => n.start + n.duration)));
  return { origin, content: { kind: 'notes', span: end - origin, notes: notes.map((n) => ({ ...n, start: n.start - origin })) } };
}

/** The copied notes from `start`, each as it was. Null if they'd go past the longest melody there can be. */
export function pastedNotes({ notes }: CopiedNotes, start: number): Note[] | null {
  const placed = notes.map((n) => ({ ...n, id: newNoteId(), start: n.start + start }));
  return placed.every((n) => n.start + n.duration <= MAX_PASTE_BARS * STEPS_PER_BAR) ? placed : null;
}

export function copyClips({ arrangement, patterns }: ProjectState, projectId: string): CopiedClips | null {
  const { clips, selectedIds, tracks } = arrangement;
  const selected = clips.filter((c) => selectedIds.includes(c.id));
  if (selected.length === 0) return null;
  const origin = Math.min(...selected.map((c) => c.start));
  return {
    kind: 'clips',
    projectId,
    clips: selected.map((clip) => {
      const { source } = tracks.find((t) => t.id === clip.trackId)!;
      const row = tracks.filter((t) => t.source === source).findIndex((t) => t.id === clip.trackId);
      return { ...clip, start: clip.start - origin, row, source };
    }),
    patterns: patterns.filter((p) => selected.some((c) => c.patternId === p.id)),
  };
}

/**
 * The edits that put copied clips at `start`, on the tracks they came from.
 * Tracks and patterns this project doesn't have are added. Null if that needs
 * more tracks than there can be.
 */
export function pasteClipsActions(content: CopiedClips, project: ProjectState, projectId: string, start: number): ProjectAction[] | null {
  const actions: ProjectAction[] = [];

  const names = project.patterns.map((p) => p.name);
  const patternIds = new Map<string, string>();
  for (const pattern of content.patterns) {
    // Ids such as `beat-1` are in every project, so elsewhere only the same music counts as the same pattern.
    const here = project.patterns.find((p) => (content.projectId === projectId && p.id === pattern.id) || sameMusic(p, pattern));
    if (here) {
      patternIds.set(pattern.id, here.id);
      continue;
    }
    const id = newPatternId();
    const name = freeName(pattern.name, names);
    names.push(name);
    patternIds.set(pattern.id, id);
    actions.push({ type: 'addCopiedPattern', pattern: { ...pattern, id, name } });
  }

  const { tracks } = project.arrangement;
  const trackIds = { drums: [] as string[], melody: [] as string[] };
  for (const track of tracks) trackIds[track.source].push(track.id);
  let count = tracks.length;
  const clips = content.clips.map(({ row, source, ...clip }): ArrangementClip | null => {
    const ids = trackIds[source];
    while (source === 'melody' && ids.length <= row) {
      if (count >= MAX_TRACKS) return null;
      const id = newTrackId();
      ids.push(id);
      count += 1;
      actions.push({ type: 'arrangement', action: { type: 'addTrack', id } });
    }
    return { ...clip, id: newClipId(), trackId: ids[row]!, patternId: patternIds.get(clip.patternId)!, start: clip.start + start };
  });
  if (clips.includes(null)) return null;
  actions.push({ type: 'arrangement', action: { type: 'pasteClips', clips: clips as ArrangementClip[] } });
  return actions;
}

/** `here` is `copied`, maybe under the name it got when it was pasted before. */
function sameMusic(here: LibraryPattern, copied: LibraryPattern): boolean {
  if (here.name !== copied.name && !here.name.startsWith(`${copied.name} `)) return false;
  const music = (p: LibraryPattern) =>
    JSON.stringify([p.content, p.source === 'melody' ? { ...p.instrument, id: '' } : null]);
  return here.source === copied.source && music(here) === music(copied);
}
