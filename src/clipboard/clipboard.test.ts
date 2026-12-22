import { describe, expect, it } from 'vitest';
import type { Note } from '../engine';
import type { ArrangementClip } from '../arrangement/arrangementState';
import { createInitialProject, projectReducer, type ProjectAction, type ProjectState } from '../project/projectState';
import { copyClips, copyNotes, pasteClipsActions, pastedNotes, type CopiedClips } from './clipboard';

const run = (actions: ProjectAction[], from = createInitialProject()) => actions.reduce(projectReducer, from);
const note = (id: string, start: number, pitch = 60, duration = 2, velocity = 100): Note => ({ id, pitch, start, duration, velocity });
const shape = (notes: readonly Note[]) => notes.map(({ id: _, ...n }) => n);
const addClip = (id: string, trackId: string, patternId: string, start: number, length = 16): ProjectAction => ({
  type: 'arrangement',
  action: { type: 'addClip', clip: { id, trackId, patternId, start, length } },
});
const select = (...ids: string[]): ProjectAction => ({ type: 'arrangement', action: { type: 'selectMany', ids } });
const placed = ({ arrangement }: ProjectState) => arrangement.clips.map((c) => [c.trackId, c.patternId, c.start, c.length]);

describe('notes', () => {
  const chord = [note('a', 6, 60, 3, 90), note('b', 6, 64, 1), note('c', 13, 72, 2, 20)];

  it('keep their timing, pitch, length and velocity, counted from the beat they begin in', () => {
    const { content, origin } = copyNotes(chord)!;
    expect(origin).toBe(4);
    expect(content.span).toBe(12); // to the end of the beat the last one ends in
    const pasted = pastedNotes(content, 32)!;
    expect(shape(pasted)).toEqual(shape(chord).map((n) => ({ ...n, start: n.start + 28 })));
    expect(new Set([...pasted, ...pastedNotes(content, 32)!, ...chord].map((n) => n.id)).size).toBe(9);
  });

  it('are never squeezed: they fit whole, or not at all', () => {
    const { content } = copyNotes(chord)!;
    expect(pastedNotes(content, 8 * 16 - 11)).not.toBeNull();
    expect(pastedNotes(content, 8 * 16 - 10)).toBeNull();
    expect(copyNotes([])).toBeNull();
  });

  it('lengthen the melody when they need it', () => {
    const paste = (start: number) => run([{ type: 'pianoRoll', action: { type: 'pasteNotes', notes: [note('n', start)] } }]).pianoRoll;
    expect(paste(30).clip.length).toBe(32);
    expect(paste(31).clip).toMatchObject({ length: 64, notes: [{ start: 31, duration: 2 }] });
    expect(paste(100).clip.length).toBe(128);
    expect(paste(31).selectedIds).toEqual(['n']);
    expect(paste(200).clip.notes).toEqual([]);
  });
});

describe('clips', () => {
  const song = run([
    addClip('d', 'drums', 'beat-1', 16),
    { type: 'arrangement', action: { type: 'addTrack', id: 't3' } },
    addClip('m', 't3', 'melody-1', 24, 32),
    select('d', 'm'),
  ]);
  const paste = (content: CopiedClips, into: ProjectState, projectId: string, start: number) =>
    run(pasteClipsActions(content, into, projectId, start)!, into);

  it('keep their tracks and spacing', () => {
    const next = paste(copyClips(song, 'A')!, song, 'A', 64);
    expect(placed(next).slice(2)).toEqual([['drums', 'beat-1', 64, 16], ['t3', 'melody-1', 72, 32]]);
    expect(next.arrangement.selectedIds).toHaveLength(2);
    expect(next.patterns).toHaveLength(2);
  });

  it('move on together when something is in the way', () => {
    const next = paste(copyClips(song, 'A')!, song, 'A', 16);
    expect(placed(next).slice(2)).toEqual([['drums', 'beat-1', 48, 16], ['t3', 'melody-1', 56, 32]]);
  });

  it('follow the pattern as it is now in the same project', () => {
    const copied = copyClips(song, 'A')!;
    const edited = run([{ type: 'sequencer', action: { type: 'toggleStep', instrument: 'kick', step: 0 } }], song);
    expect(paste(copied, edited, 'A', 64).patterns).toHaveLength(2);
  });

  it('bring their patterns and tracks into another project', () => {
    const drummed = run([{ type: 'sequencer', action: { type: 'toggleStep', instrument: 'kick', step: 0 } }], song);
    const other = createInitialProject(); // has a different beat-1, and the same empty melody-1
    const next = paste(copyClips(drummed, 'A')!, other, 'B', 0);
    expect(next.patterns.map((p) => p.name)).toEqual(['Beat 1', 'Melody 1', 'Beat 1 2']);
    expect(next.arrangement.tracks).toHaveLength(3);
    const [drums, melody] = next.arrangement.clips as [ArrangementClip, ArrangementClip];
    expect(next.patterns.find((p) => p.id === drums.patternId)!.content).toEqual(drummed.sequencer.pattern);
    expect(drums.patternId).not.toBe('beat-1');
    expect(melody).toMatchObject({ patternId: 'melody-1', trackId: next.arrangement.tracks[2]!.id, start: 8 });
    // A second time, the pattern is already there.
    expect(paste(copyClips(drummed, 'A')!, next, 'B', 64).patterns).toHaveLength(4 - 1);
  });

  it('are refused when there cannot be enough tracks', () => {
    const content = copyClips(song, 'A')!;
    const far = { ...content, clips: content.clips.map((c) => ({ ...c, row: c.source === 'melody' ? 99 : 0 })) };
    expect(pasteClipsActions(far, song, 'A', 0)).toBeNull();
    expect(copyClips(createInitialProject(), 'A')).toBeNull();
  });
});
