// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, MelodyClip } from '../engine';
import { dragSound, type Sound } from '../sounds/sound';
import { CELL_WIDTH, ROW_HEIGHT, VELOCITY_LANE_HEIGHT, topOfPitch } from './geometry';
import { useReducer, useState } from 'react';
import type { ToolId } from '../ui/tools';
import { PianoRoll, PianoRollTools } from './PianoRoll';
import { createInitialPianoRoll, pianoRollReducer } from './pianoRollState';
import { useMelodySync, type PianoRollEngine } from './usePianoRollEngine';

function createFakeEngine() {
  const engine = {
    clip: null as MelodyClip | null,
    instrument: null as InstrumentConfig | null,
    playheadPosition: null as number | null,
    setMelody: vi.fn((clip: MelodyClip) => {
      engine.clip = clip;
    }),
    setMelodyInstrument: vi.fn((instrument: InstrumentConfig) => {
      engine.instrument = instrument;
    }),
    previewNote: vi.fn(async () => {}),
    noteOn: vi.fn(async () => {}),
    noteOff: vi.fn(),
    previewSample: vi.fn(async (_url: string) => {}),
    loadSample: vi.fn(async (_url: string) => 1),
    bpm: 120,
    auditionInstrument: vi.fn(async () => {}),
  };
  return engine;
}

/** Owns the state and engine sync, as the project does in the app. */
function Harness({ engine }: { engine: PianoRollEngine }) {
  const [state, dispatch] = useReducer(pianoRollReducer, undefined, () => createInitialPianoRoll());
  useMelodySync(engine, state);
  const [tool, setTool] = useState<ToolId>('pencil');
  return (
    <>
      <PianoRollTools state={state} dispatch={dispatch} />
      <PianoRoll engine={engine} state={state} dispatch={dispatch} tool={tool} onToolChange={setTool} />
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
    const key = screen.getByRole('button', { name: 'A4' });
    fireEvent.pointerDown(key);
    expect(engine.noteOn).toHaveBeenCalledWith(69, 100);
    expect(engine.noteOff).not.toHaveBeenCalled();
    fireEvent.pointerUp(key);
    expect(engine.noteOff).toHaveBeenCalledWith(69);
  });

  it('shows bars and beats on the ruler', () => {
    expect(screen.getByText('1.2')).toBeTruthy();
    expect(screen.getByText('2.4')).toBeTruthy();
  });

  it('sends an empty 2-bar clip to the engine to start', () => {
    expect(engine.clip).toEqual({ length: 32, notes: [] });
    expect(engine.instrument).toMatchObject({ type: 'synth', volume: 0.7 });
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

  it('deletes a note by double-click or right-click', () => {
    draw(0, 60);
    fireEvent.doubleClick(noteEl());
    expect(notes()).toHaveLength(0);

    draw(0, 60);
    fireEvent.contextMenu(noteEl());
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
    fireEvent.change(screen.getByRole('combobox', { name: 'Length' }), { target: { value: '4' } });
    expect(engine.clip!.length).toBe(64);
    fireEvent.change(screen.getByRole('combobox', { name: 'Length' }), { target: { value: '1' } });
    expect(engine.clip).toEqual({ length: 16, notes: [] }); // the note at step 20 no longer fits
    draw(0, 60);
    fireEvent.click(screen.getByRole('button', { name: 'Clear notes' }));
    expect(notes()).toEqual([]);
  });

  it('sets melody volume', () => {
    fireEvent.change(screen.getByRole('slider', { name: 'Piano roll volume' }), { target: { value: '0.3' } });
    expect(engine.instrument!.volume).toBe(0.3);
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

describe('tools', () => {
  const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name: `${name} tool` }));
  const snap = (label: string) => {
    const select = screen.getByLabelText<HTMLSelectElement>('Note snap');
    fireEvent.change(select, { target: { value: [...select.options].find((o) => o.text === label)!.value } });
  };
  const swipe = (...points: { clientX: number; clientY: number }[]) => {
    fireEvent.pointerDown(grid(), { button: 0, ...points[0]! });
    for (const p of points.slice(1)) fireEvent.pointerMove(grid(), p);
    fireEvent.pointerUp(grid(), points.at(-1)!);
  };
  const spots = () => notes().map((n) => [n.pitch, n.start, n.duration]);

  it('Select draws a box around notes, and Shift adds to what is selected', () => {
    draw(0, 60);
    draw(4, 64);
    draw(12, 60);
    pick('Select');
    swipe(at(6, 58), at(0, 65));
    expect(screen.getByText('2 notes selected')).toBeTruthy();
    fireEvent.pointerDown(grid(), { button: 0, shiftKey: true, ...at(11, 62) });
    fireEvent.pointerMove(grid(), at(13, 59));
    screen.getByTestId('note-selection-box');
    fireEvent.pointerUp(grid());
    expect(screen.getByText('3 notes selected')).toBeTruthy();
    expect(screen.queryByTestId('note-selection-box')).toBeNull();
    swipe(at(20, 50)); // a click on nothing
    expect(document.querySelector('[data-selected]')).toBeNull();
    expect(notes()).toHaveLength(3);
  });

  it('Paint repeats notes along the way, however fast', () => {
    pick('Paint');
    swipe(at(2, 60), at(9, 60));
    expect(spots()).toEqual([[60, 2, 2], [60, 4, 2], [60, 6, 2], [60, 8, 2]]);
    swipe(at(9, 60), at(2, 60));
    expect(notes()).toHaveLength(4);
  });

  it('Slice cuts every note between press and release', () => {
    draw(0, 60, 7);
    draw(0, 64, 7);
    draw(0, 70, 7);
    pick('Slice');
    swipe(at(3, 64), at(3, 60));
    expect(spots()).toEqual([[60, 0, 3], [60, 3, 5], [64, 0, 3], [64, 3, 5], [70, 0, 8]]);
  });

  it('Delete and Mute act on everything they touch', () => {
    for (const step of [0, 4, 8]) draw(step, 60);
    pick('Mute');
    swipe(at(0, 60), at(5, 60));
    expect(notes().map((n) => n.muted ?? false)).toEqual([true, true, false]);
    swipe(at(4, 60), at(9, 60)); // the first one decides
    expect(notes().map((n) => n.muted ?? false)).toEqual([true, false, false]);
    pick('Delete');
    swipe(at(0, 60), at(5, 60));
    expect(spots()).toEqual([[60, 8, 2]]);
  });

  it('draws, moves and quantizes on the chosen grid', () => {
    snap('1/8 triplet');
    draw(1.5, 60, 3.5);
    expect(notes()[0]!.start).toBeCloseTo(4 / 3, 6);
    expect(notes()[0]!.duration).toBeCloseTo(8 / 3, 6);
    snap('1/4');
    // Moving keeps it off the beat; Quantize puts it on.
    fireEvent.pointerDown(grid(), { button: 0, ...at(1.5, 60) });
    fireEvent.pointerMove(grid(), at(5.5, 60));
    fireEvent.pointerUp(grid());
    expect(notes()[0]!.start).toBeCloseTo(4 + 4 / 3, 6);
    fireEvent.click(screen.getByRole('button', { name: 'Quantize' }));
    expect(notes()[0]!.start).toBe(4);
  });

  it('changes the velocity of all selected notes together', () => {
    draw(0, 60);
    draw(4, 60);
    fireEvent.change(screen.getByRole('slider', { name: 'Selected note velocity' }), { target: { value: '60' } });
    pick('Select');
    swipe(at(6, 58), at(0, 62));
    const down = (y: number) => ({ clientX: 10, clientY: y });
    fireEvent.pointerDown(lane(), { button: 0, ...down(VELOCITY_LANE_HEIGHT / 2) }); // 100 to 64
    fireEvent.pointerUp(lane());
    expect(notes().map((n) => n.velocity)).toEqual([64, 24]);
  });
});

describe('melody sound', () => {
  /** Drag a sound from the browser and drop it on the notes. */
  const drop = (sound: Sound, step = 0) => {
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => void data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      get types() {
        return [...data.keys()];
      },
    } as unknown as DataTransfer;
    dragSound(dataTransfer, sound);
    fireEvent.dragOver(grid(), { dataTransfer });
    screen.getByText(/^Drop to play/);
    return act(async () => {
      // jsdom's drag events have no pointer position.
      const event = createEvent.drop(grid(), { dataTransfer });
      Object.defineProperty(event, 'clientX', { value: step * CELL_WIDTH + 2 });
      fireEvent(grid(), event);
    });
  };
  const vox: Sound = { kind: 'sample', url: 'asset:vox', name: 'Vox' };
  const volume = () => screen.getByRole('slider', { name: 'Piano roll volume' });

  it('plays the melody with a sample dropped on it', async () => {
    fireEvent.change(volume(), { target: { value: '0.3' } });
    draw(0, 60);
    await drop(vox);
    expect(engine.previewSample).toHaveBeenCalledWith('asset:vox');
    expect(engine.instrument).toMatchObject({
      type: 'sampler',
      name: 'Vox',
      volume: 0.3,
      settings: { oneShot: false, zones: [{ sample: 'asset:vox', rootPitch: 60 }] },
    });
    expect(notes()).toHaveLength(1);
    expect(screen.queryByText(/^Drop to play/)).toBeNull();
  });

  it('starts an empty melody with a note as long as the sample, where it was dropped', async () => {
    await drop(vox, 5);
    expect(notes()).toMatchObject([{ pitch: 60, start: 5, duration: 8 }]); // 1 s at 120 BPM
    await drop({ ...vox, url: 'asset:other' }, 9);
    expect(notes()).toHaveLength(1); // only the sound changes now
  });

  it('assigns the sound even if the browser is not letting audio start yet', async () => {
    engine.previewSample.mockReturnValueOnce(new Promise(() => {}));
    await drop(vox);
    expect(engine.instrument!.name).toBe('Vox');
  });

  it('edits the sampler', async () => {
    await drop(vox);
    fireEvent.change(screen.getByLabelText('Root note'), { target: { value: '48' } });
    fireEvent.click(screen.getByLabelText('Always play to the end'));
    fireEvent.change(screen.getByRole('slider', { name: 'Release' }), { target: { value: '1' } });
    expect(engine.instrument).toMatchObject({ settings: { oneShot: true, release: 4, zones: [{ rootPitch: 48 }] } });
  });

  it('keeps the old sound and says why when a file cannot be played', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.loadSample.mockRejectedValueOnce(new Error('damaged'));
    await drop(vox);
    expect(screen.getByRole('alert').textContent).toMatch(/"Vox" can't be played/);
    expect(engine.instrument!.type).toBe('synth');
  });

  it('switches to a preset and edits it', () => {
    fireEvent.change(screen.getByLabelText('Melody sound'), { target: { value: 'preset:pad' } });
    expect(engine.instrument).toMatchObject({ type: 'synth', presetId: 'pad', name: 'Warm Pad' });
    expect(engine.auditionInstrument).toHaveBeenCalledTimes(1);
    const { oscillators } = (engine.instrument as Extract<InstrumentConfig, { type: 'synth' }>).settings;
    fireEvent.change(screen.getByRole('slider', { name: 'Sustain' }), { target: { value: '0.2' } });
    expect(engine.instrument).toMatchObject({ settings: { oscillators, envelope: { sustain: 0.2, attack: 0.5 } } });
  });

  it('steps through the instruments, group by group', () => {
    const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next instrument' }));
    const list = screen.getByLabelText<HTMLSelectElement>('Melody sound');
    fireEvent.change(list, { target: { value: 'preset:grand-piano' } });
    next();
    expect(engine.instrument).toMatchObject({ name: 'Felt Piano' });
    fireEvent.click(screen.getByRole('button', { name: 'Previous instrument' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous instrument' }));
    expect(engine.instrument).toMatchObject({ name: 'Slow Machine' }); // round to the last
    next();
    expect(engine.instrument).toMatchObject({ name: 'Grand Piano' });
    fireEvent.change(screen.getByRole('slider', { name: 'Reverb' }), { target: { value: '0.6' } });
    expect(engine.instrument).toMatchObject({ settings: { reverb: 0.6, tones: [{ id: 'grand' }] } });
  });

  it('can use a built-in sample from the list', async () => {
    const list = screen.getByLabelText('Melody sound');
    await act(async () => void fireEvent.change(list, { target: { value: 'sample:/samples/808.wav' } }));
    expect(engine.instrument).toMatchObject({ type: 'sampler', name: '808' });
  });
});
