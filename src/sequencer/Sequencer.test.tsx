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
function Harness({ engine, playing }: { engine: SequencerEngine; playing: boolean }) {
  const [state, dispatch] = useReducer(sequencerReducer, undefined, () =>
    createInitialState(INSTRUMENTS.map((i) => i.id), STEP_COUNT),
  );
  useEngineSync(engine, state);
  return <Sequencer engine={engine} state={state} dispatch={dispatch} playing={playing} />;
}

let engine: ReturnType<typeof createFakeEngine>;
let setPlaying: (playing: boolean) => void;

beforeEach(() => {
  engine = createFakeEngine();
  const ui = (playing: boolean) => <Harness engine={engine as unknown as SequencerEngine} playing={playing} />;
  const { rerender } = render(ui(false));
  setPlaying = (playing) => rerender(ui(playing));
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

  it('starts with an empty pattern sent to the engine', () => {
    expect(engine.bpm).toBe(120);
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

  it('highlights the step the engine reports as audible', async () => {
    engine.playheadStep = 6;
    setPlaying(true);
    await act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const label of ['Kick', 'Snare', 'Hi-hat', '808']) {
      expect(cell(label, 7).dataset.current).toBe('true');
      expect(cell(label, 6).dataset.current).toBeUndefined();
    }
    setPlaying(false);
    expect(document.querySelector('[data-current]')).toBeNull();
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

  it('shows the sound of the drum whose name was clicked', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Preview Snare' }));
    const sound = within(screen.getByRole('group', { name: 'Sound' }));
    expect(sound.getAllByText('Snare')).toHaveLength(2); // its name, and what it plays
    fireEvent.change(sound.getByRole('slider'), { target: { value: '0.3' } });
    expect(engine.volumes.snare).toBe(0.3);
  });
});
