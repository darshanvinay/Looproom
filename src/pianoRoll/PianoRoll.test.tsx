// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MelodyClip } from '../engine';
import { CELL_WIDTH, ROW_HEIGHT, VELOCITY_LANE_HEIGHT, topOfPitch } from './geometry';
import { useReducer } from 'react';
import { PianoRoll, PianoRollTools } from './PianoRoll';
import { createInitialPianoRoll, pianoRollReducer } from './pianoRollState';
import { useMelodySync, type PianoRollEngine } from './usePianoRollEngine';

function createFakeEngine() {
  const engine = {
    clip: null as MelodyClip | null,
    volume: 0,
    playheadPosition: null as number | null,
    setMelody: vi.fn((clip: MelodyClip) => {
      engine.clip = clip;
    }),
    setMelodyVolume: vi.fn((volume: number) => {
      engine.volume = volume;
    }),
    previewNote: vi.fn(async () => {}),
  };
  return engine;
}

/** Owns the state and engine sync, as the project does in the app. */
function Harness({ engine }: { engine: PianoRollEngine }) {
  const [state, dispatch] = useReducer(pianoRollReducer, undefined, () => createInitialPianoRoll());
  useMelodySync(engine, state);
  return (
    <>
      <PianoRollTools state={state} dispatch={dispatch} />
      <PianoRoll engine={engine} state={state} dispatch={dispatch} />
    </>
  );
}

let engine: ReturnType<typeof createFakeEngine>;

beforeEach(() => {
  engine = createFakeEngine();
  render(<Harness engine={engine as unknown as PianoRollEngine} />);
});
afterEach(cleanup);

// jsdom has no layout: every rect is at (0, 0), so client coordinates are grid coordinates.
const grid = () => screen.getByTestId('note-grid');
const lane = () => screen.getByTestId('velocity-lane');
const at = (step: number, pitch: number) => ({ clientX: step * CELL_WIDTH + 2, clientY: topOfPitch(pitch) + ROW_HEIGHT / 2 });
const notes = () => engine.clip!.notes;
const noteEl = () => document.querySelector<HTMLElement>('[data-note-id]')!;

function draw(step: number, pitch: number, toStep?: number) {
  fireEvent.pointerDown(grid(), { button: 0, ...at(step, pitch) });
  if (toStep !== undefined) fireEvent.pointerMove(grid(), at(toStep, pitch));
  fireEvent.pointerUp(grid());
}

describe('PianoRoll', () => {
  it('labels the keyboard with note names and octaves', () => {
    for (const name of ['C2', 'C#4', 'A4', 'C6']) expect(screen.getByRole('button', { name })).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'A4' }));
    expect(engine.previewNote).toHaveBeenCalledWith(69, 100);
  });

  it('shows bars and beats on the ruler', () => {
    expect(screen.getByText('1.2')).toBeTruthy();
    expect(screen.getByText('2.4')).toBeTruthy();
  });

  it('sends an empty 2-bar clip to the engine to start', () => {
    expect(engine.clip).toEqual({ length: 32, notes: [] });
    expect(engine.volume).toBe(0.7);
  });

  it('creates a note on click with the default length and auditions it', () => {
    draw(4, 60);
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({ pitch: 60, start: 4, duration: 2, velocity: 100 });
    expect(engine.previewNote).toHaveBeenCalledWith(60, 100);
  });

  it('click-and-drag draws the length', () => {
    draw(0, 64, 5.5);
    expect(notes()[0]).toMatchObject({ pitch: 64, start: 0, duration: 6 });
    draw(8, 64); // the next note uses the last drawn length
    expect(notes()[1]).toMatchObject({ start: 8, duration: 6 });
  });

  it('drags a note vertically to change pitch, previewing each new pitch', () => {
    draw(0, 60);
    engine.previewNote.mockClear();
    // Pointerdown on the note itself, so the grid sees a note under the pointer.
    fireEvent.pointerDown(noteEl(), { button: 0, ...at(0, 60) });
    fireEvent.pointerMove(grid(), at(0, 63));
    fireEvent.pointerMove(grid(), at(1, 65));
    fireEvent.pointerUp(grid());
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({ pitch: 65, start: 1 });
    expect(engine.previewNote).toHaveBeenCalledWith(63, 100);
    expect(engine.previewNote).toHaveBeenCalledWith(65, 100);
  });

  it('resizes a note from its right edge', () => {
    draw(0, 60); // 2 steps long
    const edge = { clientX: 2 * CELL_WIDTH - 3, clientY: at(0, 60).clientY };
    fireEvent.pointerDown(noteEl(), { button: 0, ...edge });
    fireEvent.pointerMove(grid(), { clientX: 7 * CELL_WIDTH, clientY: edge.clientY });
    fireEvent.pointerUp(grid());
    expect(notes()[0]).toMatchObject({ start: 0, duration: 7, pitch: 60 });
  });

  it('deletes a note by double-click, right-click or the Delete key', () => {
    draw(0, 60);
    fireEvent.doubleClick(noteEl());
    expect(notes()).toHaveLength(0);

    draw(0, 60);
    fireEvent.contextMenu(noteEl());
    expect(notes()).toHaveLength(0);

    draw(0, 60);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(notes()).toHaveLength(0);
  });

  it('only deletes the note that was targeted', () => {
    draw(0, 60);
    draw(8, 67);
    fireEvent.contextMenu(document.querySelectorAll('[data-note-id]')[0]!);
    expect(notes().map((n) => n.pitch)).toEqual([67]);
  });

  it('edits velocity in the lane and with the slider', () => {
    draw(0, 60);
    fireEvent.pointerDown(lane(), { button: 0, clientX: 10, clientY: VELOCITY_LANE_HEIGHT / 2 });
    fireEvent.pointerMove(lane(), { clientX: 10, clientY: 0 });
    fireEvent.pointerUp(lane());
    expect(notes()[0]!.velocity).toBe(127);

    fireEvent.change(screen.getByRole('slider', { name: 'Selected note velocity' }), { target: { value: '40' } });
    expect(notes()[0]!.velocity).toBe(40);
  });

  it('disables the velocity slider with nothing selected', () => {
    expect(screen.getByRole('slider', { name: 'Selected note velocity' })).toHaveProperty('disabled', true);
  });

  it('changes the loop length and clears notes', () => {
    draw(20, 60);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '4' } });
    expect(engine.clip!.length).toBe(64);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '1' } });
    expect(engine.clip).toEqual({ length: 16, notes: [] }); // the note at step 20 no longer fits
    draw(0, 60);
    fireEvent.click(screen.getByRole('button', { name: 'Clear notes' }));
    expect(notes()).toEqual([]);
  });

  it('sets melody volume', () => {
    fireEvent.change(screen.getByRole('slider', { name: 'Piano roll volume' }), { target: { value: '0.3' } });
    expect(engine.volume).toBe(0.3);
  });

  it('moves the playhead with the engine, wrapped to the clip', async () => {
    const line = screen.getByTestId('piano-roll-playhead');
    expect(line.hidden).toBe(true);
    engine.playheadPosition = 32 + 4.5; // second time round a 32-step clip
    await act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(line.hidden).toBe(false);
    expect(line.style.transform).toBe(`translateX(${4.5 * CELL_WIDTH}px)`);
    expect(line.dataset.step).toBe('4');
    engine.playheadPosition = null;
    await act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(line.hidden).toBe(true);
  });

  describe('multiple selection', () => {
    const notesEls = () => [...document.querySelectorAll<HTMLElement>('[data-note-id]')];
    const selectedCount = () => document.querySelectorAll('[data-selected]').length;

    function drawThree() {
      draw(0, 60); // 2 steps each
      draw(4, 64);
      draw(8, 67);
    }

    it('shift-click adds and removes notes from the selection', () => {
      drawThree(); // the last drawn note is selected
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      fireEvent.pointerDown(notesEls()[1]!, { button: 0, shiftKey: true, ...at(4, 64) });
      fireEvent.pointerUp(grid());
      expect(selectedCount()).toBe(3);
      expect(screen.getByText('3 notes selected')).toBeTruthy();
      fireEvent.pointerDown(notesEls()[1]!, { button: 0, shiftKey: true, ...at(4, 64) });
      fireEvent.pointerUp(grid());
      expect(selectedCount()).toBe(2);
      expect(notes()).toHaveLength(3); // Shift-clicks never add or move notes
      expect(notes().map((n) => n.start)).toEqual([0, 4, 8]);
    });

    it('dragging one selected edge extends every selected note', () => {
      drawThree();
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      // Grab the right edge of the first note (ends at step 2) and pull it 3 steps right.
      const y = at(0, 60).clientY;
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, clientX: 2 * CELL_WIDTH - 3, clientY: y });
      fireEvent.pointerMove(grid(), { clientX: 5 * CELL_WIDTH - 3, clientY: y });
      fireEvent.pointerUp(grid());
      expect(notes().map((n) => n.duration)).toEqual([5, 2, 5]); // the unselected middle note is untouched
      expect(selectedCount()).toBe(2);
    });

    it('drags the whole selection together', () => {
      drawThree();
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, ...at(0, 60) });
      fireEvent.pointerMove(grid(), at(1, 62));
      fireEvent.pointerUp(grid());
      expect(notes().map((n) => [n.start, n.pitch])).toEqual([
        [1, 62],
        [4, 64],
        [9, 69],
      ]);
    });

    it('a plain click on one note of a group selects just it', () => {
      drawThree();
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      expect(selectedCount()).toBe(1);
    });

    it('Delete removes all selected notes, Escape deselects', () => {
      drawThree();
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(selectedCount()).toBe(0);
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      fireEvent.pointerDown(notesEls()[2]!, { button: 0, shiftKey: true, ...at(8, 67) });
      fireEvent.pointerUp(grid());
      fireEvent.keyDown(document.body, { key: 'Delete' });
      expect(notes().map((n) => n.pitch)).toEqual([64]);
    });

    it('the velocity slider sets every selected note', () => {
      drawThree();
      fireEvent.pointerDown(notesEls()[0]!, { button: 0, shiftKey: true, ...at(0, 60) });
      fireEvent.pointerUp(grid());
      fireEvent.change(screen.getByRole('slider', { name: 'Selected note velocity' }), { target: { value: '50' } });
      expect(notes().map((n) => n.velocity)).toEqual([50, 100, 50]);
    });

    it('shift-click on empty grid does not draw a note', () => {
      fireEvent.pointerDown(grid(), { button: 0, shiftKey: true, ...at(3, 60) });
      fireEvent.pointerUp(grid());
      expect(notes()).toEqual([]);
    });
  });
});
