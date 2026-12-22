import { describe, expect, it } from 'vitest';
import type { ArrangementAction } from '../arrangement/arrangementState';
import type { PianoRollAction } from '../pianoRoll/pianoRollState';
import { contentOf } from '../project/persistence/projectDocument';
import { createInitialProject, type ProjectAction } from '../project/projectState';
import type { SequencerAction } from '../sequencer/sequencerState';
import { MAX_STEPS_KEPT, MERGE_MS, createHistory, historyReducer, type HistoryAction, type HistoryState } from './history';

const arrangement = (action: ArrangementAction): ProjectAction => ({ type: 'arrangement', action });
const pianoRoll = (action: PianoRollAction): ProjectAction => ({ type: 'pianoRoll', action });
const sequencer = (action: SequencerAction): ProjectAction => ({ type: 'sequencer', action });
const clip = (id: string, start: number) => arrangement({ type: 'addClip', clip: { id, trackId: 'drums', patternId: 'beat-1', start, length: 16 } });
const note = (id: string, start = 0) => pianoRoll({ type: 'addNote', note: { id, pitch: 60, start, duration: 2, velocity: 100 } });
const bpm = (value: number) => sequencer({ type: 'setBpm', bpm: value });

/** Edits far enough apart not to merge. */
let time = 0;
const edit = (...actions: ProjectAction[]): HistoryAction => ({ type: 'edit', actions, at: (time += 2 * MERGE_MS) });
const undo: HistoryAction = { type: 'undo' };
const redo: HistoryAction = { type: 'redo' };
const begin: HistoryAction = { type: 'beginGesture' };
const end: HistoryAction = { type: 'endGesture' };
const cancel: HistoryAction = { type: 'cancelGesture' };
const run = (actions: HistoryAction[], from = createHistory(createInitialProject())): HistoryState => actions.reduce(historyReducer, from);

/** What projectReducer relies on: each editor shows its library entry, not a copy. */
function expectEditorsInStep({ project }: HistoryState) {
  const open = (id: string) => project.patterns.find((p) => p.id === id)!;
  expect(project.sequencer.pattern).toBe(open(project.openPatternIds.drums).content);
  expect(project.pianoRoll.clip).toBe(open(project.openPatternIds.melody).content);
  expect(open(project.openPatternIds.melody)).toHaveProperty('instrument', project.pianoRoll.instrument);
}

describe('steps', () => {
  it('undoes, redoes, and forgets the redo after a new edit', () => {
    const two = run([edit(clip('a', 0)), edit(clip('b', 16))]);
    const undone = run([undo], two);
    expect(undone.project.arrangement.clips.map((c) => c.id)).toEqual(['a']);
    expect(contentOf(run([redo], undone).project)).toBe(contentOf(two.project));
    expect(run([edit(bpm(90)), redo], undone).project.arrangement.clips).toHaveLength(1);
  });

  it('does not record what only changes the view, and leaves the view alone', () => {
    const state = run([
      edit(clip('a', 0)),
      edit(arrangement({ type: 'setBarWidth', barWidth: 192 }), arrangement({ type: 'setCursor', step: 5 })),
      edit(arrangement({ type: 'select', id: null })),
    ]);
    expect(state.past).toHaveLength(1);
    const { arrangement: view } = run([undo], state).project;
    expect(view).toMatchObject({ clips: [], barWidth: 192, cursor: 5 });
  });

  it('does not record an edit that changes nothing', () => {
    expect(run([edit(bpm(120)), edit({ type: 'mixer', action: { type: 'setChannel', id: 'channel-drums', change: { volume: 1 } } })]).past).toHaveLength(0);
  });

  it('makes actions sent together one step', () => {
    const state = run([edit(arrangement({ type: 'addTrack', id: 't' }), clip('a', 0))]);
    expect(run([undo], state).project.arrangement).toMatchObject({ clips: [], tracks: { length: 2 } });
  });

  it('joins quick changes of one value, but not slow ones or different ones', () => {
    const at = (action: ProjectAction, ms: number): HistoryAction => ({ type: 'edit', actions: [action], at: ms });
    expect(run([at(bpm(90), 0), at(bpm(95), 300), at(bpm(99), 600)]).past).toHaveLength(1);
    expect(run([at(bpm(90), 0), at(bpm(95), MERGE_MS)]).past).toHaveLength(2);
    expect(run([at(bpm(90), 0), at(clip('a', 0), 10), at(bpm(95), 20)]).past).toHaveLength(3);
    expect(run([at(bpm(90), 0), undo, at(bpm(95), 10)]).past).toHaveLength(1);
  });

  it('keeps a limited number', () => {
    const state = run(Array.from({ length: MAX_STEPS_KEPT + 5 }, (_, i) => edit(bpm(i % 2 ? 100 : 110))));
    expect(state.past).toHaveLength(MAX_STEPS_KEPT);
  });
});

describe('gestures', () => {
  const move = (delta: number) => edit(arrangement({ type: 'moveClips', origins: [{ id: 'a', trackId: 'drums', patternId: 'beat-1', start: 0, length: 16 }], delta }));
  const placed = run([edit(clip('a', 0))]);

  it('are one step, named after what changed first', () => {
    const state = run([begin, edit(arrangement({ type: 'select', id: 'a' })), move(4), move(8), end], placed);
    expect(state.past.map((s) => s.label)).toEqual(['add clip', 'move clips']);
    expect(run([undo], state).project.arrangement.clips[0]!.start).toBe(0);
  });

  it('leave no step when they end where they began', () => {
    expect(run([begin, move(4), move(0), end], placed).past).toHaveLength(1);
  });

  it('keep the redo steps when they only select', () => {
    const undone = run([edit(bpm(90)), undo], placed);
    expect(run([begin, edit(arrangement({ type: 'select', id: null })), end], undone).future).toHaveLength(1);
  });

  it('go back when cancelled, until the next one', () => {
    const state = run([begin, move(4), cancel, move(8)], placed);
    expect(state.project).toBe(placed.project);
    expect(run([end], state).past).toHaveLength(1);
    expect(run([begin, move(8), end], state).past).toHaveLength(2);
  });

  it('are what undo undoes while they last', () => {
    expect(run([begin, move(4), undo, end], placed).project.arrangement.clips[0]!.start).toBe(0);
  });

  it('do not block undo when one never ended', () => {
    expect(run([begin, undo], placed).project.arrangement.clips).toEqual([]);
  });
});

describe('patterns', () => {
  const second = edit({ type: 'addPattern', id: 'm2', source: 'melody', copy: false });

  it('opens the melody that changes', () => {
    const state = run([edit(note('n')), second, undo]);
    expect(state.project.openPatternIds.melody).toBe('melody-1');
    const elsewhere = run([edit(note('n')), second, edit(note('o')), edit({ type: 'openPattern', id: 'melody-1' }), undo]);
    expect(elsewhere.project.openPatternIds.melody).toBe('m2');
    expect(elsewhere.project.pianoRoll.clip.notes).toEqual([]);
    expectEditorsInStep(elsewhere);
  });

  it('keeps the open melody when something else is undone', () => {
    const state = run([second, edit(bpm(90)), edit({ type: 'openPattern', id: 'melody-1' }), undo]);
    expect(state.project.openPatternIds.melody).toBe('melody-1');
  });

  it('drops notes and clips that are gone from the selection', () => {
    const state = run([edit(note('n')), edit(note('o', 4)), undo]);
    expect(state.project.pianoRoll.selectedIds).toEqual([]);
  });
});

it('gets back to the start and to the end again after any edits', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 20; round += 1) {
    let state = createHistory(createInitialProject());
    const start = contentOf(state.project);
    for (let i = 0; i < 60; i += 1) {
      const { clips } = state.project.arrangement;
      const { notes } = state.project.pianoRoll.clip;
      const some = <T extends { id: string }>(items: readonly T[]) => items.filter(() => random(2) === 0);
      const id = `${round}-${i}`;
      const choices: (() => HistoryAction[])[] = [
        () => [edit(clip(id, random(20) * 4))],
        () => [begin, ...[1, 2, 3].map(() => edit(arrangement({ type: 'moveClips', origins: some(clips), delta: random(40) - 20 }))), end],
        () => [edit(arrangement({ type: 'deleteClips', ids: some(clips).map((c) => c.id) }))],
        () => [edit(note(id, random(30)))],
        () => [begin, edit(pianoRoll({ type: 'moveNotes', origins: some(notes), deltaStep: random(9) - 4, deltaPitch: random(9) - 4 })), random(3) ? end : cancel, end],
        () => [edit(pianoRoll({ type: 'deleteNotes', ids: some(notes).map((n) => n.id) }))],
        () => [edit(pianoRoll({ type: 'setBars', bars: 1 + random(4) }))],
        () => [edit(sequencer({ type: 'toggleStep', instrument: 'kick', step: random(16) }))],
        () => [edit({ type: 'addPattern', id: `p${id}`, source: random(2) ? 'drums' : 'melody', copy: random(2) === 0 })],
        () => [edit({ type: 'openPattern', id: state.project.patterns[random(state.project.patterns.length)]!.id })],
        () => [undo],
        () => [redo],
      ];
      state = run(choices[random(choices.length)]!(), state);
      expectEditorsInStep(state);
    }
    while (state.future.length > 0) state = run([redo], state);
    const finish = contentOf(state.project);
    const steps = state.past.length;
    const music = (text: string) => ({ ...JSON.parse(text), view: null });
    for (let i = 0; i < steps; i += 1) state = run([undo], state);
    expect(music(contentOf(state.project))).toEqual(music(start));
    for (let i = 0; i < steps; i += 1) state = run([redo], state);
    expect(music(contentOf(state.project))).toEqual(music(finish));
    expectEditorsInStep(state);
  }
});
