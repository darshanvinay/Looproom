// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pattern } from '../engine';
import { useReducer } from 'react';
import { INSTRUMENTS, STEP_COUNT } from './instruments';
import { Sequencer } from './Sequencer';
import { createInitialState, sequencerReducer } from './sequencerState';
import { useEngineSync, type SequencerEngine } from './useSequencerEngine';

/** A stand-in engine that records what the UI asks of it. */
function createFakeEngine() {
  const engine = {
    isPlaying: false,
    playheadStep: null as number | null,
    pattern: null as Pattern | null,
    bpm: 0,
    volumes: {} as Record<string, number>,
    start: vi.fn(async () => {
      engine.isPlaying = true;
    }),
    stop: vi.fn(() => {
      engine.isPlaying = false;
    }),
    setPattern: vi.fn((pattern: Pattern) => {
      engine.pattern = pattern;
    }),
    setBpm: vi.fn((bpm: number) => {
      engine.bpm = bpm;
    }),
    setInstrumentVolume: vi.fn((id: string, volume: number) => {
      engine.volumes[id] = volume;
    }),
    previewInstrument: vi.fn(async () => {}),
  };
  return engine;
}

/** Owns the state and engine sync, as the project does in the app. */
function Harness({ engine }: { engine: SequencerEngine }) {
  const [state, dispatch] = useReducer(sequencerReducer, undefined, () =>
    createInitialState(INSTRUMENTS.map((i) => i.id), STEP_COUNT),
  );
  useEngineSync(engine, state);
  return <Sequencer engine={engine} state={state} dispatch={dispatch} />;
}

let engine: ReturnType<typeof createFakeEngine>;

beforeEach(() => {
  engine = createFakeEngine();
  render(<Harness engine={engine as unknown as SequencerEngine} />);
});

afterEach(cleanup);

const cell = (label: string, step: number) => screen.getByRole('button', { name: `${label} step ${step}` });

describe('Sequencer', () => {
  it('renders a 16-step row for Kick, Snare, Hi-hat and 808', () => {
    for (const label of ['Kick', 'Snare', 'Hi-hat', '808']) {
      const row = screen.getByRole('group', { name: label });
      expect(within(row).getAllByRole('button', { name: /step \d+$/ })).toHaveLength(16);
    }
  });

  it('starts at 120 BPM with an empty pattern sent to the engine', () => {
    expect(engine.bpm).toBe(120);
    expect(screen.getByRole('spinbutton')).toHaveProperty('value', '120');
    expect(Object.values(engine.pattern!.tracks).flat().some(Boolean)).toBe(false);
  });

  it('toggles a step on click and sends the new pattern to the engine', () => {
    fireEvent.click(cell('Snare', 5));
    expect(cell('Snare', 5).getAttribute('aria-pressed')).toBe('true');
    expect(engine.pattern!.tracks.snare![4]).toBe(true);

    fireEvent.click(cell('Snare', 5));
    expect(cell('Snare', 5).getAttribute('aria-pressed')).toBe('false');
    expect(engine.pattern!.tracks.snare![4]).toBe(false);
  });

  it('plays and stops through the engine', async () => {
    const play = screen.getByRole('button', { name: /play/i });
    const stop = screen.getByRole('button', { name: /stop/i });
    expect(stop).toHaveProperty('disabled', true);

    await act(async () => fireEvent.click(play));
    expect(engine.start).toHaveBeenCalledTimes(1);
    expect(play).toHaveProperty('disabled', true);
    expect(stop).toHaveProperty('disabled', false);

    fireEvent.click(stop);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(play).toHaveProperty('disabled', false);
  });

  it('stays stopped if Stop wins while Play is still starting', async () => {
    engine.start.mockImplementationOnce(async () => {}); // start() resolved but cancelled
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /play/i })));
    expect(screen.getByRole('button', { name: /play/i })).toHaveProperty('disabled', false);
  });

  it('toggles playback with the space bar', async () => {
    await act(async () => fireEvent.keyDown(document.body, { code: 'Space' }));
    expect(engine.start).toHaveBeenCalled();
    fireEvent.keyDown(document.body, { code: 'Space' });
    expect(engine.stop).toHaveBeenCalled();
  });

  it('highlights the step the engine reports as audible', async () => {
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /play/i })));
    engine.playheadStep = 6;
    await act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const label of ['Kick', 'Snare', 'Hi-hat', '808']) {
      expect(cell(label, 7).dataset.current).toBe('true');
      expect(cell(label, 6).dataset.current).toBeUndefined();
    }
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));
    expect(document.querySelector('[data-current]')).toBeNull();
  });

  it('applies BPM changes, waiting for a complete value before clamping', () => {
    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '9' } }); // on the way to 95
    expect(engine.bpm).toBe(120);
    fireEvent.change(input, { target: { value: '95' } });
    expect(engine.bpm).toBe(95);
    fireEvent.change(input, { target: { value: '5000' } });
    fireEvent.blur(input);
    expect(engine.bpm).toBe(999);
    expect(input).toHaveProperty('value', '999');
  });

  it('sets each instrument volume independently', () => {
    const slider = within(screen.getByRole('group', { name: 'Hi-hat' })).getByRole('slider');
    fireEvent.change(slider, { target: { value: '0.25' } });
    expect(engine.volumes.hat).toBe(0.25);
    expect(engine.volumes.kick).toBe(0.8);
  });

  it('previews an instrument without starting playback', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Preview 808' }));
    expect(engine.previewInstrument).toHaveBeenCalledWith('bass');
    expect(engine.start).not.toHaveBeenCalled();
  });

  it('clears the pattern', () => {
    fireEvent.click(cell('Kick', 1));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(cell('Kick', 1).getAttribute('aria-pressed')).toBe('false');
    expect(Object.values(engine.pattern!.tracks).flat().some(Boolean)).toBe(false);
  });
});
