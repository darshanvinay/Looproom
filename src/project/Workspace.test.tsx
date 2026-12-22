// @vitest-environment jsdom
import { TRACK_HEIGHT } from '../arrangement/geometry';
import { useState } from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetLibrary } from '../assets/assetLibrary';
import { createMemoryAssetStore, wavFile } from '../assets/testing/memoryAssetStore';
import { createClipboard } from '../clipboard/clipboard';
import type { InstrumentConfig, Levels, LoopRange, MixerConfig, Pattern, PlaybackMode, Song } from '../engine';
import type { MixerChannel } from '../mixer/mixerState';
import { CELL_WIDTH, topOfPitch } from '../pianoRoll/geometry';
import { serializeProject } from './persistence/projectDocument';
import { openLastProject, type OpenedProject } from './persistence/projectLibrary';
import { createMemoryStore } from './persistence/testing/memoryStore';
import { AUTOSAVE_DELAY_MS } from './persistence/useProjectPersistence';
import { createInitialProject, projectReducer } from './projectState';
import { Workspace, type WorkspaceEngine } from './Workspace';

/** The user's path through the app, with a stand-in engine that records what it is told. */
function createFakeEngine() {
  let onEnd = () => {};
  const engine = {
    isPlaying: false,
    playheadStep: null as number | null,
    playheadPosition: null as number | null,
    song: null as Song | null,
    mixer: null as MixerConfig | null,
    loop: null as LoopRange | null,
    mode: 'pattern' as PlaybackMode,
    bpm: 0,
    start: vi.fn(async (_fromStep?: number) => void (engine.isPlaying = true)),
    stop: vi.fn(() => void (engine.isPlaying = false)),
    setPlaybackMode: vi.fn((mode: PlaybackMode) => {
      if (mode !== engine.mode) engine.stop();
      engine.mode = mode;
    }),
    setSong: vi.fn((song: Song) => void (engine.song = song)),
    setMixer: vi.fn((mixer: MixerConfig) => void (engine.mixer = mixer)),
    setMelodyChannel: vi.fn(),
    watchLevels: vi.fn(() => () => {}),
    reductionOf: vi.fn((_channel: string, _effect: string) => null as number | null),
    silenceEffects: vi.fn(),
    levelsOf: vi.fn((_id: string) => null as Levels | null),
    setLoop: vi.fn((loop: LoopRange | null) => void (engine.loop = loop)),
    setBpm: vi.fn((bpm: number) => void (engine.bpm = bpm)),
    onPlaybackEnd: (listener: () => void) => {
      onEnd = listener;
      return () => {};
    },
    finish: () => {
      engine.isPlaying = false;
      onEnd();
    },
    setPattern: vi.fn(),
    setInstrumentVolume: vi.fn(),
    previewInstrument: vi.fn(async () => {}),
    setMelody: vi.fn(),
    setMelodyInstrument: vi.fn(),
    auditionInstrument: vi.fn(async (_instrument: InstrumentConfig, _pitches?: readonly number[], _seconds?: number) => {}),
    noteOn: vi.fn(async () => {}),
    noteOff: vi.fn(),
    previewNote: vi.fn(async () => {}),
    setMetronomeEnabled: vi.fn(),
    previewSample: vi.fn(async (_url: string) => {}),
    loadSample: vi.fn(async (_url: string) => 1),
    samplePeaks: vi.fn(async (_url: string, _buckets: number) => [0, 1, 0.5]),
    stopPreview: vi.fn(),
    unloadSample: vi.fn(),
  };
  return engine;
}

let engine: ReturnType<typeof createFakeEngine>;
let store: ReturnType<typeof createMemoryStore>;
let assetStore: ReturnType<typeof createMemoryAssetStore>;

/** Open the app on whatever is in the store, as a page load does. */
async function open() {
  engine = createFakeEngine();
  const first = await openLastProject(store);
  const assetLibrary = new AssetLibrary(assetStore, {});
  const clipboard = createClipboard();
  function Host() {
    const [[opened, visit], setOpened] = useState<[OpenedProject, number]>([first, 0]);
    return (
      <Workspace
        key={visit}
        engine={engine as unknown as WorkspaceEngine}
        store={store}
        assetLibrary={assetLibrary}
        clipboard={clipboard}
        opened={opened}
        onOpenProject={(next) => setOpened([next, visit + 1])}
      />
    );
  }
  render(<Host />);
  await act(async () => {}); // the list of imported sounds arrives
}
beforeEach(async () => {
  store = createMemoryStore();
  assetStore = createMemoryAssetStore();
  await open();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const BAR = 96; // default zoom; jsdom rects are all at (0, 0)
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
/** Choose a command from a toolbar menu. */
const choose = (menu: string, item: RegExp) => {
  click(menu);
  click(item);
};
const lane = (track: string) => screen.getByTestId(`lane-${track}`);
const clipEls = () => [...document.querySelectorAll<HTMLElement>('[data-clip-id]')];
const placed = (track = 0) => engine.song!.tracks[track]!.clips.map((c) => [c.start, c.length]);
const press = (el: HTMLElement, x: number, init = {}) => fireEvent.pointerDown(el, { button: 0, clientX: x, ...init });

function drag(el: HTMLElement, from: number, to: number) {
  press(el, from);
  fireEvent.pointerMove(el, { clientX: to });
  fireEvent.pointerUp(el);
}
const nextFrames = () =>
  act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

describe('Workspace', () => {
  it('goes from a beat and a melody to a looping arrangement', async () => {
    expect(engine.mode).toBe('song'); // the app opens on the playlist
    click('Channel rack');
    expect(engine.mode).toBe('pattern');
    click('Kick step 1');
    click('Piano roll');
    const grid = screen.getByTestId('note-grid');
    fireEvent.pointerDown(grid, { button: 0, clientX: CELL_WIDTH * 4 + 2, clientY: topOfPitch(60) + 2 });
    fireEvent.pointerUp(grid);

    click('Playlist');
    expect(engine.mode).toBe('song');
    click('Add Beat 1 to the playlist');
    click('Add Melody 1 to the playlist');
    expect(placed(0)).toEqual([[0, 16]]);
    expect(placed(1)).toEqual([[0, 32]]);
    const [drums, melody] = engine.song!.tracks;
    expect(drums!.source === 'drums' && drums!.clips[0]!.content.tracks.kick![0]).toBe(true);
    expect(melody!.source === 'melody' && melody!.clips[0]!.content.notes[0]).toMatchObject({ pitch: 60, start: 4 });

    drag(lane('drums'), 10, 10 + 2 * BAR);
    choose('Edit', /^Duplicate clips/);
    expect(placed(0)).toEqual([[32, 16], [48, 16]]);

    await act(async () => click('Play'));
    expect(engine.start).toHaveBeenLastCalledWith(0);
    expect(button('Play')).toHaveProperty('disabled', true);
    click('Stop');
    expect(engine.isPlaying).toBe(false);

    drag(screen.getByTestId('loop-lane'), 5 * BAR + 5, 7 * BAR - 5);
    expect(engine.loop).toEqual({ start: 80, end: 112 });
    await act(async () => click('Play'));
    expect(engine.start).toHaveBeenLastCalledWith(80); // the cursor is outside the loop
  });

  describe('arrangement', () => {
    it('has nothing to play until there is a clip', () => {
      expect(button('Play')).toHaveProperty('disabled', true);
      fireEvent.keyDown(document.body, { code: 'Space' });
      expect(engine.start).not.toHaveBeenCalled();
    });

    it('places a clip on the bar that was double-clicked', () => {
      fireEvent.doubleClick(lane('drums'), { clientX: 3.7 * BAR });
      expect(placed()).toEqual([[48, 16]]);
    });

    it('snaps moves to the chosen grid; a click alone moves nothing', () => {
      click('Add Beat 1 to the playlist');
      drag(lane('drums'), 10, 12);
      expect(placed()).toEqual([[0, 16]]);
      fireEvent.change(screen.getByRole('combobox', { name: 'Snap' }), { target: { value: '4' } });
      drag(lane('drums'), 10, 10 + BAR * 0.3);
      expect(placed()).toEqual([[4, 16]]);
    });

    it('resizes from the right edge', () => {
      click('Add Beat 1 to the playlist');
      drag(lane('drums'), BAR - 3, 3 * BAR - 3);
      expect(placed()).toEqual([[0, 48]]);
      drag(lane('drums'), 3 * BAR - 3, 5); // never below one grid unit
      expect(placed()).toEqual([[0, 16]]);
    });

    it('selects, multi-selects and moves clips together', () => {
      click('Add Beat 1 to the playlist');
      click('Add Melody 1 to the playlist');
      press(lane('drums'), 10);
      fireEvent.pointerUp(lane('drums'));
      press(lane('melody'), 10, { shiftKey: true });
      expect(clipEls().map((el) => el.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
      drag(lane('melody'), 10, 10 + BAR);
      expect([placed(0), placed(1)]).toEqual([[[16, 16]], [[16, 32]]]);
      press(lane('drums'), 10 * BAR); // empty space deselects
      expect(document.querySelector('[data-clip-id][aria-pressed="true"]')).toBeNull();
    });

    it('duplicates, nudges and deletes from the keyboard', () => {
      click('Add Beat 1 to the playlist');
      fireEvent.keyDown(document.body, { key: 'd', ctrlKey: true });
      expect(placed()).toEqual([[0, 16], [16, 16]]);
      fireEvent.keyDown(document.body, { key: 'ArrowRight' });
      expect(placed()).toEqual([[0, 16], [32, 16]]);
      fireEvent.keyDown(document.body, { key: 'Delete' });
      expect(placed()).toEqual([[0, 16]]);
    });

    it('mutes, solos and sets the volume of a track', () => {
      click('Mute Drums');
      click('Mixer');
      click('Solo Melody');
      fireEvent.change(screen.getByRole('slider', { name: 'Melody volume' }), { target: { value: '0.75' } });
      fireEvent.change(screen.getByRole('slider', { name: 'Melody pan' }), { target: { value: '0.25' } });
      expect(engine.song!.tracks).toMatchObject([{ muted: true }, { muted: false }]);
      expect(engine.mixer!.channels).toMatchObject([{ muted: false, soloed: false }, { soloed: true, volume: 1, pan: -0.5 }]);
    });

    describe('mixer', () => {
      const pick = (name: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
      const channels = () => engine.mixer!.channels as readonly MixerChannel[];
      const undo = () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
      beforeEach(() => click('Mixer'));

      it('adds, names, colours and deletes a channel, with undo', () => {
        click('+ Add channel');
        const field = screen.getByRole('textbox', { name: 'Channel name' });
        fireEvent.change(field, { target: { value: 'Vocals' } });
        fireEvent.blur(field);
        click('purple');
        expect(channels().at(-1)).toMatchObject({ name: 'Vocals', color: 'purple' });
        pick('Send something here', 'track:melody');
        expect(engine.song!.tracks[1]!.channelId).toBe(channels().at(-1)!.id);
        click('Delete channel');
        expect(channels()).toHaveLength(2);
        expect(engine.song!.tracks[1]!.channelId).toBe('master');
        undo();
        expect(channels().at(-1)!.name).toBe('Vocals');
        expect(engine.song!.tracks[1]!.channelId).toBe(channels().at(-1)!.id);
      });

      describe('effects', () => {
        const effects = (channel = 0) => channels()[channel]!.effects;
        beforeEach(() => {
          pick('Add effect', 'eq');
          pick('Add effect', 'distortion');
        });
        const slide = (name: string, value: string) => fireEvent.change(screen.getByRole('slider', { name }), { target: { value } });

        it('adds them to the selected channel and changes their settings', () => {
          expect(effects().map((e) => e.type)).toEqual(['eq', 'distortion']);
          slide('Drive', '1');
          expect(effects()[1]!.settings).toMatchObject({ drive: 36 });
          expect(screen.queryByRole('slider', { name: 'Tone' })).toBeNull(); // under More
          click(/More/);
          fireEvent.change(screen.getByRole('combobox', { name: 'Shape' }), { target: { value: 'tape' } });
          slide('Tone', '0');
          expect(effects()[1]!.settings).toMatchObject({ shape: 'tape', tone: 500 });
          click('Master');
          pick('Add effect', 'eq');
          expect(engine.mixer!.master.effects).toHaveLength(1);
          expect(effects()).toHaveLength(2);
        });

        it('has controls for every effect', async () => {
          const last = () => effects().at(-1)!.settings;
          pick('Add effect', 'compressor');
          slide('Ratio', '1');
          expect(last()).toMatchObject({ ratio: 20 });
          engine.reductionOf.mockReturnValue(12);
          await nextFrames();
          expect(screen.getByTestId('reduction').style.transform).toBe('scaleY(0.5)');
          pick('Add effect', 'delay');
          expect(screen.queryByRole('slider', { name: 'Free time' })).toBeNull();
          fireEvent.change(screen.getByRole('combobox', { name: 'Time' }), { target: { value: 'free' } });
          slide('Free time', '1');
          click(/More/);
          fireEvent.click(screen.getByRole('checkbox', { name: 'Ping-pong' }));
          expect(last()).toMatchObject({ time: 'free', freeTime: 2, pingPong: 'on' });
          pick('Add effect', 'reverb');
          slide('Size', '1');
          slide('Decay', '0');
          expect(last()).toMatchObject({ size: 1, decay: 0.2 });
        });

        it('turns off, moves and deletes one, with undo', () => {
          click('Distortion on');
          expect(effects().map((e) => e.enabled)).toEqual([true, false]);
          click('Move up');
          expect(effects().map((e) => e.type)).toEqual(['distortion', 'eq']);
          click('Delete Distortion');
          expect(effects().map((e) => e.type)).toEqual(['eq']);
          undo();
          undo();
          undo();
          expect(effects().map((e) => [e.type, e.enabled])).toEqual([['eq', true], ['distortion', true]]);
        });

        it('moves one by dragging it, when it is let go', () => {
          const name = button('EQ');
          fireEvent.pointerDown(name, { button: 0, clientY: 100 });
          fireEvent.pointerMove(name, { clientY: 140 });
          expect(effects().map((e) => e.type)).toEqual(['eq', 'distortion']);
          fireEvent.pointerUp(name, { clientY: 140 });
          expect(effects().map((e) => e.type)).toEqual(['distortion', 'eq']);
        });

        it('shapes the EQ with the points on its curve, as one step', () => {
          click('EQ');
          const curve = screen.getByRole('group', { name: 'EQ curve' });
          vi.spyOn(curve, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 300, height: 150 } as DOMRect);
          const point = screen.getByRole('button', { name: /^Mid 2:/ });
          fireEvent.pointerDown(point, { button: 0, clientX: 150, clientY: 75 });
          fireEvent.pointerMove(point, { clientX: 200, clientY: 50 });
          fireEvent.pointerMove(point, { clientX: 300, clientY: 0 });
          fireEvent.pointerUp(point);
          expect(effects()[0]!.settings).toMatchObject({ mid2Frequency: 20000, mid2Gain: 18, mid1Gain: 0 });
          expect(screen.getByRole('slider', { name: 'Mid 2 gain' })).toBeDefined();
          undo();
          expect(effects()[0]!.settings).toMatchObject({ mid2Frequency: 1000, mid2Gain: 0 });
        });
      });

      it('shares one reverb between channels with a send', () => {
        const slide = (name: string, value: string) => fireEvent.change(screen.getByRole('slider', { name }), { target: { value } });
        pick('Add send', 'reverb');
        const [send] = engine.mixer!.sends;
        expect(send).toMatchObject({ name: 'Reverb', effects: [{ type: 'reverb', settings: { mix: 1 } }] });
        expect(screen.queryByRole('region', { name: 'Playing here' })).toBeNull();
        slide('Drums amount', '0.5');
        click('Melody');
        slide('Send to Reverb', '0.2');
        expect(channels().map((c) => c.sends)).toEqual([[{ id: send!.id, amount: 0.5 }], [{ id: send!.id, amount: 0.2 }]]);
        click('Reverb');
        click('Delete Reverb');
        expect(screen.getByRole('note').textContent).toMatch(/louder/);
        click('Delete send');
        expect(engine.mixer!.sends).toEqual([]);
        expect(channels().every((c) => c.sends.length === 0)).toBe(true);
        undo();
        undo();
        expect(engine.mixer!.sends).toHaveLength(1);
        expect(channels()[1]!.sends).toHaveLength(1);
      });

      it('gives a drum sound a channel of its own from the channel rack, in one step', () => {
        click('Channel rack');
        pick('Mixer channel of Kick', 'new');
        const kick = channels().at(-1)!;
        expect(kick).toMatchObject({ name: 'Kick', color: 'orange' });
        expect(engine.song!.tracks[0]).toMatchObject({ routes: { kick: kick.id } });
        undo();
        expect(channels()).toHaveLength(2);
        expect(engine.song!.tracks[0]).toMatchObject({ routes: {} });
      });

      it('plays the open melody through the channel it is given', () => {
        expect(engine.setMelodyChannel).toHaveBeenLastCalledWith('channel-melody');
        click('Piano roll');
        pick('Mixer channel of Melody 1', 'channel-drums');
        expect(engine.setMelodyChannel).toHaveBeenLastCalledWith('channel-drums');
      });

      it('comes back after a reload', async () => {
        vi.useFakeTimers();
        fireEvent.change(screen.getByRole('slider', { name: 'Master volume' }), { target: { value: '0' } });
        click('Solo Drums');
        await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
        const before = engine.mixer;
        cleanup();
        await open();
        expect(engine.mixer).toEqual(before);
        expect(engine.mixer).toMatchObject({ master: { volume: 0 }, channels: [{ soloed: true }, {}] });
      });

      it('shows levels, lights the clip light until it is clicked, and stops measuring when closed', async () => {
        const unwatch = vi.fn();
        engine.watchLevels.mockReturnValue(unwatch);
        click('Mixer');
        engine.levelsOf.mockImplementation((id) => (id === 'master' ? { left: 1.5, right: 0 } : null));
        click('Mixer');
        await nextFrames();
        const bars = [...screen.getByTestId('meter-master').querySelectorAll<HTMLElement>('[style]')];
        expect(bars.map((b) => b.style.transform)).toEqual([expect.stringMatching(/scaleY\(0\.9/), 'scaleY(0)']);
        const light = button('Clear the clip light');
        expect(light.dataset.clipped).toBe('true');
        engine.levelsOf.mockReturnValue(null);
        fireEvent.click(light);
        expect(light.dataset.clipped).toBeUndefined();
        click('Mixer');
        expect(unwatch).toHaveBeenCalledTimes(3);
      });
    });

    it('sets the tempo', () => {
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '90' } });
      expect(engine.bpm).toBe(90);
    });

    it('adjusts and toggles the loop range', () => {
      const loopLane = screen.getByTestId('loop-lane');
      click('Loop');
      expect(engine.loop).toEqual({ start: 0, end: 64 });
      drag(loopLane, 4 * BAR, 6 * BAR); // right edge
      expect(engine.loop).toEqual({ start: 0, end: 96 });
      drag(loopLane, 2 * BAR, 3 * BAR); // body
      expect(engine.loop).toEqual({ start: 16, end: 112 });
      press(loopLane, 3 * BAR);
      fireEvent.pointerUp(loopLane);
      expect(engine.loop).toBeNull();
      click('Add Beat 1 to the playlist');
      choose('Edit', /^Loop selection/);
      expect(engine.loop).toEqual({ start: 0, end: 16 });
    });

    it('plays from where the ruler was clicked, and jumps there while playing', async () => {
      click('Add Beat 1 to the playlist');
      choose('Edit', /^Duplicate clips/);
      const ruler = screen.getByTestId('bar-ruler');
      press(ruler, BAR);
      expect(screen.getByTestId('arrangement-playhead').isConnected).toBe(true);
      await act(async () => void fireEvent.keyDown(document.body, { code: 'Space' }));
      expect(engine.start).toHaveBeenLastCalledWith(16);
      await act(async () => press(ruler, 0));
      expect(engine.stop).toHaveBeenCalled();
      expect(engine.start).toHaveBeenLastCalledWith(0);
    });

    it('drags the playhead by the ruler, and jumps once when the song plays', async () => {
      click('Add Beat 1 to the playlist');
      for (let i = 0; i < 5; i++) choose('Edit', /^Duplicate clips/);
      const ruler = screen.getByTestId('bar-ruler');
      const line = screen.getByTestId('arrangement-playhead');
      drag(ruler, 0, 2 * BAR + 5);
      await nextFrames();
      expect(line.style.transform).toBe(`translateX(${2 * BAR}px)`);

      await act(async () => click('Play'));
      expect(engine.start).toHaveBeenLastCalledWith(32);
      engine.playheadPosition = 33;
      const starts = engine.start.mock.calls.length;
      await act(async () => press(ruler, 2 * BAR));
      for (const bar of [3, 4, 5]) fireEvent.pointerMove(ruler, { clientX: bar * BAR });
      await nextFrames();
      expect(line.style.transform).toBe(`translateX(${5 * BAR}px)`); // held, not where the song is
      expect(engine.start).toHaveBeenCalledTimes(starts + 1); // the press
      await act(async () => void fireEvent.pointerUp(ruler));
      expect(engine.start).toHaveBeenCalledTimes(starts + 2);
      expect(engine.start).toHaveBeenLastCalledWith(80);
    });

    it('drags the playhead by its line over empty space, but not with Escape or over a clip', async () => {
      click('Add Beat 1 to the playlist');
      const line = screen.getByTestId('arrangement-playhead');
      const at = async () => {
        await nextFrames();
        return line.style.transform;
      };
      drag(lane('melody'), 2, 3 * BAR);
      expect(await at()).toBe(`translateX(${3 * BAR}px)`);
      expect(screen.queryByTestId('selection-box')).toBeNull();
      await act(async () => click('Play'));
      engine.playheadPosition = 2;
      await nextFrames();
      press(lane('melody'), 12);
      fireEvent.pointerMove(lane('melody'), { clientX: 2 * BAR });
      expect(await at()).toBe(`translateX(${2 * BAR}px)`);
      const starts = engine.start.mock.calls.length;
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(await at()).toBe('translateX(12px)');
      fireEvent.pointerUp(lane('melody'));
      expect(engine.start).toHaveBeenCalledTimes(starts);
      drag(clipEls()[0]!, 12, 12 + BAR); // the clip moves instead
      expect(placed()).toEqual([[16, 16]]);
    });

    it('follows the engine for the playhead and the end of the song', async () => {
      click('Add Beat 1 to the playlist');
      await act(async () => click('Play'));
      engine.playheadPosition = 6.5;
      await nextFrames();
      expect(screen.getByTestId('arrangement-playhead').style.transform).toBe(`translateX(${(6.5 * BAR) / 16}px)`);
      expect(screen.getByRole('status').textContent).toBe('1.2.3');
      engine.playheadPosition = null;
      act(() => engine.finish());
      expect(button('Play')).toHaveProperty('disabled', false);
      await nextFrames();
      expect(screen.getByTestId('arrangement-playhead').style.transform).toBe('translateX(0px)');
    });

    it('zooms the timeline', () => {
      click('Add Beat 1 to the playlist');
      const before = parseFloat(clipEls()[0]!.style.width);
      click('Zoom in');
      expect(parseFloat(clipEls()[0]!.style.width)).toBeGreaterThan(before);
    });

    it('opens a clip in its editor with a double-click, and edits reach the clip', () => {
      click('Add Beat 1 to the playlist');
      const tap = (track: string) => {
        press(lane(track), 10);
        fireEvent.pointerUp(lane(track));
      };
      const open = (track: string) => {
        tap(track);
        tap(track);
        fireEvent.doubleClick(lane(track), { clientX: 10 });
      };
      tap('drums');
      expect(screen.queryByRole('region', { name: /^Channel rack/ })).toBeNull(); // one click only selects
      expect(clipEls()[0]!.getAttribute('aria-pressed')).toBe('true');
      expect(engine.mode).toBe('song');
      open('drums');
      expect(screen.getByRole('region', { name: 'Channel rack: Beat 1' })).toBeTruthy();
      expect(engine.mode).toBe('pattern');
      click('Snare step 3');
      const track = engine.song!.tracks[0]!;
      expect(track.source === 'drums' && track.clips[0]!.content.tracks.snare![2]).toBe(true);

      click('Add Melody 1 to the playlist');
      open('melody');
      expect(clipEls()).toHaveLength(2); // and none was added
      expect(screen.getByRole('region', { name: 'Piano roll: Melody 1' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Snare step 3' })).toBeNull(); // one editor at a time
    });

    it('does not open a clip that was dragged or resized', () => {
      click('Add Beat 1 to the playlist');
      drag(lane('drums'), 10, 10 + BAR);
      drag(lane('drums'), 2 * BAR - 3, 3 * BAR - 3);
      expect(screen.queryByRole('region', { name: /^Channel rack/ })).toBeNull();
    });

    it('takes a pattern dragged from the browser, on the track that can play it', () => {
      const data = new Map<string, string>();
      const dataTransfer = {
        setData: (type: string, value: string) => void data.set(type, value),
        getData: (type: string) => data.get(type) ?? '',
        get types() {
          return [...data.keys()];
        },
      };
      fireEvent.dragStart(button('Beat 1'), { dataTransfer });
      expect(fireEvent.dragOver(lane('melody'), { dataTransfer })).toBe(true); // not accepted
      fireEvent.drop(lane('melody'), { dataTransfer });
      expect(clipEls()).toHaveLength(0);
      expect(fireEvent.dragOver(lane('drums'), { dataTransfer })).toBe(false); // accepted
      const drop = createEvent.drop(lane('drums'), { dataTransfer });
      Object.defineProperty(drop, 'clientX', { value: 2.5 * BAR }); // jsdom's drag events have no position
      fireEvent(lane('drums'), drop);
      expect(placed()).toEqual([[32, 16]]);
    });
  });

  describe('playing two melodies together', () => {
    const melodies = () => engine.song!.tracks.slice(1).map((t) => t.clips.map((c) => [c.start, c.length]));

    it('drags a melody below the last track to play it with the other', () => {
      click('Add Melody 1 to the playlist');
      choose('Edit', /^Duplicate clips/);
      expect(melodies()).toEqual([[[0, 32], [32, 32]]]);
      const from = { clientX: 2 * BAR + 10, clientY: 10 };
      const to = { clientX: 10, clientY: TRACK_HEIGHT + 10 };
      press(lane('melody'), from.clientX, from);
      fireEvent.pointerMove(lane('melody'), to);
      expect(screen.getByTestId('new-track-drop').style.left).toBe('0px');
      expect(melodies()).toEqual([[[0, 32], [32, 32]]]); // nothing moves until the drop
      fireEvent.pointerUp(lane('melody'));
      expect(screen.queryByTestId('new-track-drop')).toBeNull();
      expect(melodies()).toEqual([[[0, 32]], [[0, 32]]]);
      expect(screen.queryByRole('region', { name: /^Piano roll/ })).toBeNull(); // a drag, not a click

      // And back up, next to the first one.
      const added = document.querySelectorAll<HTMLElement>('[data-testid^="lane-"]')[2]!;
      press(added, 10, { clientY: 10 });
      fireEvent.pointerMove(added, { clientX: 2 * BAR + 10, clientY: 10 - TRACK_HEIGHT });
      fireEvent.pointerUp(added);
      expect(melodies()).toEqual([[[0, 32], [32, 32]], []]);
      click('Remove Track 3');
      expect(engine.song!.tracks).toHaveLength(2);
    });

    it('puts a melody from the browser on a free track', () => {
      click('+ Add track');
      click('Add Melody 1 to the playlist');
      click('Add Melody 1 to the playlist');
      expect(melodies()).toEqual([[[0, 32]], [[0, 32]]]);
    });

    it('keeps a beat on the drum track', () => {
      click('Add Beat 1 to the playlist');
      press(lane('drums'), 10, { clientY: 10 });
      fireEvent.pointerMove(lane('drums'), { clientX: 10, clientY: 5 * TRACK_HEIGHT });
      expect(screen.queryByTestId('new-track-drop')).toBeNull();
      fireEvent.pointerUp(lane('drums'));
      expect(placed()).toEqual([[0, 16]]);
      expect(engine.song!.tracks).toHaveLength(2);
    });
  });

  it('leaves the mouse press on something draggable alone, so the browser can start the drag', () => {
    const pressOn = (el: HTMLElement) => {
      const event = createEvent.mouseDown(el);
      fireEvent(el, event);
      return event.defaultPrevented;
    };
    const row = screen.getByTitle(/^Click to edit Beat 1/);
    row.focus();
    expect(pressOn(row)).toBe(false);
    fireEvent.mouseUp(row);
    expect(document.activeElement).not.toBe(row); // Space still means play
    expect(pressOn(button('Playlist'))).toBe(true);
  });

  it('places the pattern that is open', () => {
    click('Channel rack');
    click('New');
    expect(screen.getByRole('region', { name: 'Channel rack: Beat 2' })).toBeTruthy();
    fireEvent.doubleClick(lane('drums'), { clientX: 5 });
    expect(clipEls()[0]!.textContent).toBe('Beat 2');
  });

  describe('windows', () => {
    it('closes from its tab, its close button or the Playlist tab', () => {
      const isOpen = () => screen.queryByRole('region', { name: 'Mixer' }) !== null;
      for (const close of ['Mixer', 'Close window', 'Playlist']) {
        click('Mixer');
        expect(isOpen()).toBe(true);
        click(close);
        expect(isOpen()).toBe(false);
      }
    });

    it('keeps playing the same thing while windows open and close', async () => {
      click('Add Beat 1 to the playlist');
      await act(async () => click('Play'));
      for (const name of ['Channel rack', 'Piano roll', 'Mixer', 'Playlist']) click(name);
      expect(engine.isPlaying).toBe(true);
      expect(engine.mode).toBe('song');
      click('PAT');
      expect(engine.isPlaying).toBe(false);
      expect(engine.mode).toBe('pattern');
    });

    it('sends Delete to the window that was used last', () => {
      click('Add Melody 1 to the playlist');
      fireEvent.doubleClick(lane('melody'), { clientX: 10 });
      const grid = screen.getByTestId('note-grid');
      fireEvent.pointerDown(grid, { button: 0, clientX: 2, clientY: topOfPitch(60) + 2 });
      fireEvent.pointerUp(grid);
      fireEvent.keyDown(document.body, { key: 'Delete' }); // the note, not the selected clip
      expect(document.querySelector('[data-note-id]')).toBeNull();
      expect(clipEls()).toHaveLength(1);
      press(lane('melody'), 10);
      fireEvent.pointerUp(lane('melody'));
      fireEvent.keyDown(document.body, { key: 'Delete' });
      expect(clipEls()).toHaveLength(0);
    });
  });

  describe('playlist tools', () => {
    const pick = (name: string) => fireEvent.click(screen.getByRole('group', { name: 'Playlist tool' }).querySelector(`[aria-label="${name} tool"]`)!);
    /** Press on a track, move by way of the points, and release. `down` counts tracks. */
    const swipe = (track: string, ...points: [x: number, down?: number][]) => {
      const el = lane(track);
      const at = ([x, down = 0]: [number, number?]) => ({ clientX: x, clientY: down * TRACK_HEIGHT + 5 });
      fireEvent.pointerDown(el, { button: 0, ...at(points[0]!) });
      for (const p of points.slice(1)) fireEvent.pointerMove(el, at(p));
      fireEvent.pointerUp(el, at(points.at(-1)!));
    };
    const undo = () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    const selected = () => clipEls().filter((el) => el.getAttribute('aria-pressed') === 'true').length;

    it('Pencil draws the current pattern, or as long as it is dragged', () => {
      pick('Pencil');
      swipe('drums', [2 * BAR + 5]);
      swipe('drums', [4 * BAR + 5], [6 * BAR + 5]);
      expect(placed()).toEqual([[32, 16], [64, 48]]);
      expect(screen.queryByTestId('note-grid')).toBeNull();
      swipe('drums', [2 * BAR + 40]); // pressing on a clip doesn't draw, or open it
      expect(placed()).toHaveLength(2);
      undo();
      expect(placed()).toEqual([[32, 16]]);
    });

    it('Paint fills the tracks it passes over in one step', () => {
      pick('Paint');
      swipe('drums', [5], [3 * BAR + 5]);
      expect(placed()).toEqual([[0, 16], [16, 16], [32, 16], [48, 16]]);
      undo();
      expect(placed()).toEqual([]);
      swipe('drums', [5], [5, 1]);
      expect([placed(0), placed(1)]).toEqual([[[0, 16]], [[0, 32]]]);
    });

    it('drag selects clips on several tracks, and Delete removes them', () => {
      click('Add Beat 1 to the playlist');
      click('Add Melody 1 to the playlist');
      swipe('drums', [5 * BAR], [1.5 * BAR, 1]);
      expect(selected()).toBe(1); // the beat ends before the box begins
      swipe('drums', [5 * BAR], [BAR / 2, 1]);
      expect(selected()).toBe(2);
      fireEvent.keyDown(document.body, { key: 'Delete' });
      expect(clipEls()).toHaveLength(0);
    });

    it('Slice cuts at the grid, on every track between press and release', () => {
      click('Add Beat 1 to the playlist');
      click('Add Melody 1 to the playlist');
      fireEvent.change(screen.getByLabelText('Snap'), { target: { value: '4' } });
      pick('Slice');
      swipe('drums', [BAR / 2 + 3], [BAR / 2 + 3, 1]);
      expect([placed(0), placed(1)]).toEqual([[[0, 8], [8, 8]], [[0, 8], [8, 24]]]);
      expect(engine.song!.tracks[0]!.clips[1]).toMatchObject({ offset: 8 });
      expect(screen.queryByTestId('slice-line')).toBeNull();
      undo();
      expect([placed(0), placed(1)]).toEqual([[[0, 16]], [[0, 32]]]);
    });

    it('Escape cancels a slice before it is made, then goes back to Select', () => {
      click('Add Beat 1 to the playlist');
      fireEvent.change(screen.getByLabelText('Snap'), { target: { value: '4' } });
      pick('Slice');
      const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });
      fireEvent.pointerDown(lane('drums'), { button: 0, clientX: BAR / 2 });
      escape();
      expect(screen.queryByTestId('slice-line')).toBeNull();
      fireEvent.pointerUp(lane('drums'), { clientX: BAR / 2 });
      expect(placed()).toEqual([[0, 16]]);
      const isOn = (name: string) => screen.getByRole('button', { name: `${name} tool` }).getAttribute('aria-pressed');
      expect(isOn('Slice')).toBe('true');
      escape();
      expect(isOn('Select')).toBe('true');
    });

    it('Mute and Delete act on every clip they touch', () => {
      pick('Paint');
      swipe('drums', [5], [2 * BAR + 5]);
      pick('Mute');
      swipe('drums', [5], [BAR + 5]);
      expect(placed()).toEqual([[32, 16]]); // muted clips aren't played
      expect(clipEls()[0]!.getAttribute('aria-label')).toMatch(/muted$/);
      swipe('drums', [5]);
      expect(placed()).toEqual([[0, 16], [32, 16]]);
      pick('Delete');
      swipe('drums', [5], [2 * BAR + 5]);
      expect(clipEls()).toHaveLength(0);
      undo();
      expect(clipEls()).toHaveLength(3);
    });

    it('Slip moves the music and not the clip', () => {
      click('Add Beat 1 to the playlist');
      pick('Slip');
      swipe('drums', [10], [10 + BAR / 4]);
      expect(placed()).toEqual([[0, 16]]);
      expect(engine.song!.tracks[0]!.clips[0]).toMatchObject({ offset: -4 });
    });

    it('resizes from the left edge', () => {
      click('Add Melody 1 to the playlist');
      drag(clipEls()[0]!, 2, BAR + 2);
      expect(placed(1)).toEqual([[16, 16]]);
      expect(engine.song!.tracks[1]!.clips[0]).toMatchObject({ offset: 16 });
    });

    it('switches tools from the keyboard, in the part of the screen in use', () => {
      fireEvent.keyDown(document.body, { key: 'p' });
      const pressed = (group: string) => screen.getByRole('group', { name: group }).querySelector('[aria-pressed="true"]')!.getAttribute('aria-label');
      expect(pressed('Playlist tool')).toBe('Pencil tool');
      click('Piano roll');
      fireEvent.keyDown(document.body, { key: 'c' });
      expect(pressed('Piano roll tool')).toBe('Slice tool');
      expect(pressed('Playlist tool')).toBe('Pencil tool');
      fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'd' });
      expect(pressed('Piano roll tool')).toBe('Slice tool');
    });
  });

  describe('undo and shortcuts', () => {
    const key = (key: string, init = {}, target: Element = document.body) => fireEvent.keyDown(target, { key, ...init });
    const undo = () => key('z', { ctrlKey: true });
    const redo = () => key('Z', { ctrlKey: true, shiftKey: true });
    const bpmField = () => screen.getByRole('spinbutton');
    const noteEls = () => [...document.querySelectorAll<HTMLElement>('[data-note-id]')];
    const drawNote = (step: number) => {
      const grid = screen.getByTestId('note-grid');
      fireEvent.pointerDown(grid, { button: 0, clientX: step * CELL_WIDTH + 2, clientY: topOfPitch(60) + 2 });
      fireEvent.pointerUp(grid);
    };

    it('undoes and redoes a whole drag as one step', () => {
      click('Add Beat 1 to the playlist');
      const el = lane('drums');
      press(el, 10);
      for (const x of [BAR, 2 * BAR, 3 * BAR]) fireEvent.pointerMove(el, { clientX: 10 + x });
      fireEvent.pointerUp(el);
      expect(placed()).toEqual([[48, 16]]);
      undo();
      expect(placed()).toEqual([[0, 16]]);
      undo();
      expect(placed()).toEqual([]);
      undo(); // nothing left
      redo();
      key('y', { ctrlKey: true });
      expect(placed()).toEqual([[48, 16]]);
    });

    it('cancels a drag with Escape and ignores the rest of it', () => {
      click('Add Beat 1 to the playlist');
      const el = lane('drums');
      press(el, 10);
      fireEvent.pointerMove(el, { clientX: 10 + BAR });
      expect(placed()).toEqual([[16, 16]]);
      key('Escape');
      expect(placed()).toEqual([[0, 16]]);
      fireEvent.pointerMove(el, { clientX: 10 + 2 * BAR });
      fireEvent.pointerUp(el);
      expect(placed()).toEqual([[0, 16]]);
      expect(clipEls()[0]!.getAttribute('aria-pressed')).toBe('true');
      drag(el, 10, 10 + BAR); // the next one works
      expect(placed()).toEqual([[16, 16]]);
    });

    it('undoes a drag to a new track in one step', () => {
      click('Add Melody 1 to the playlist');
      const el = lane('melody');
      press(el, 10, { clientY: 10 });
      fireEvent.pointerMove(el, { clientX: 10, clientY: 10 + TRACK_HEIGHT });
      fireEvent.pointerUp(el, { clientX: 10, clientY: 10 + TRACK_HEIGHT });
      expect(engine.song!.tracks).toHaveLength(3);
      undo();
      expect(engine.song!.tracks).toHaveLength(2);
      expect(placed(1)).toHaveLength(1);
    });

    it('names the step in the Edit menu', () => {
      click('Add Beat 1 to the playlist');
      choose('Edit', /^Undo add clip/);
      expect(placed()).toEqual([]);
      choose('Edit', /^Redo add clip/);
      expect(placed()).toEqual([[0, 16]]);
    });

    it('sends Delete, Escape and undo to the notes while the piano roll is in use', () => {
      click('Piano roll');
      drawNote(0);
      drawNote(8);
      key('Escape'); // from Pencil to Select
      key('Escape');
      key('Delete');
      expect(noteEls()).toHaveLength(2);
      fireEvent.pointerDown(noteEls()[0]!, { button: 0, shiftKey: true, clientX: 2, clientY: topOfPitch(60) + 2 });
      fireEvent.pointerUp(screen.getByTestId('note-grid'));
      key('Backspace');
      expect(noteEls()).toHaveLength(1);
      undo();
      expect(noteEls()).toHaveLength(2);
    });

    it('shows the melody an undo changes', () => {
      click('Piano roll');
      drawNote(0);
      const patterns = () => screen.getByLabelText<HTMLSelectElement>('Current pattern');
      click('New');
      drawNote(4);
      fireEvent.change(patterns(), { target: { value: 'melody-1' } });
      undo();
      expect(patterns().selectedOptions[0]!.text).toBe('Melody 2');
      expect(noteEls()).toHaveLength(0);
      undo(); // the new melody itself
      expect(patterns().selectedOptions[0]!.text).toBe('Melody 1');
      expect(noteEls()).toHaveLength(1);
    });

    it('leaves the keyboard to text fields, but not to sliders', () => {
      click('Add Beat 1 to the playlist');
      fireEvent.change(bpmField(), { target: { value: '90' } });
      fireEvent.blur(bpmField());
      undo();
      expect(engine.bpm).toBe(120);
      fireEvent.change(bpmField(), { target: { value: '90' } });
      for (const init of [{ key: 'z', ctrlKey: true }, { key: 'Delete' }, { key: ' ', code: 'Space' }]) fireEvent.keyDown(bpmField(), init);
      expect(engine.bpm).toBe(90);
      expect(placed()).toEqual([[0, 16]]);
      expect(engine.start).not.toHaveBeenCalled();
      click('Mixer');
      const slider = screen.getAllByRole('slider')[0]!;
      press(lane('drums'), 10);
      key('ArrowRight', {}, slider);
      expect(placed()).toEqual([[0, 16]]);
      key('Delete', {}, slider);
      expect(placed()).toEqual([]);
    });

    it('saves with the shortcut and keeps the browser out of it', async () => {
      await act(async () => {
        expect(key('s', { ctrlKey: true })).toBe(false); // default prevented
      });
      screen.getByRole('dialog', { name: 'Save project' });
    });

    it('copies, cuts and pastes notes with their timing and pitch', () => {
      click('Piano roll');
      drawNote(0);
      drawNote(6);
      const labels = () => noteEls().map((el) => el.getAttribute('aria-label')!.replace(/,.*/, ''));
      key('a', { ctrlKey: true });
      key('c', { ctrlKey: true });
      key('v', { ctrlKey: true });
      expect(labels()).toEqual(['C4 at 1.1.1', 'C4 at 1.2.3', 'C4 at 1.3.1', 'C4 at 1.4.3']);
      key('v', { ctrlKey: true }); // carries on after the last ones
      expect(labels().slice(4)).toEqual(['C4 at 2.1.1', 'C4 at 2.2.3']);
      undo();
      undo();
      fireEvent.pointerDown(screen.getByTestId('note-ruler'), { button: 0, clientX: 16 * CELL_WIDTH });
      fireEvent.pointerUp(screen.getByTestId('note-ruler'));
      key('v', { ctrlKey: true });
      expect(labels().slice(2)).toEqual(['C4 at 2.1.1', 'C4 at 2.2.3']);
      key('x', { ctrlKey: true });
      expect(noteEls()).toHaveLength(2);
      choose('Edit', /^Undo cut notes/);
      expect(noteEls()).toHaveLength(4);
    });

    it('connects all the notes with Control+L, in one step', () => {
      click('Piano roll');
      for (const step of [0, 4, 10]) drawNote(step); // the last one is selected
      const widths = () => noteEls().map((el) => parseFloat(el.style.width));
      const before = widths();
      expect(key('l', { ctrlKey: true })).toBe(false); // default prevented
      const [first, second, last] = widths();
      expect(second! - first!).toBeCloseTo(2 * CELL_WIDTH);
      expect(first).toBeGreaterThan(before[0]!);
      expect(last).toBe(before[2]);
      undo();
      expect(widths()).toEqual(before);
    });

    it('duplicates notes without touching what was copied', () => {
      click('Add Beat 1 to the playlist');
      key('c', { ctrlKey: true });
      click('Piano roll');
      drawNote(0);
      key('d', { ctrlKey: true });
      expect(noteEls()).toHaveLength(2);
      key('v', { ctrlKey: true });
      expect(noteEls()).toHaveLength(2);
      screen.getByText(/^Clips are copied/);
      press(lane('drums'), 10 * BAR);
      fireEvent.pointerUp(lane('drums'));
      key('v', { ctrlKey: true });
      expect(placed()).toEqual([[0, 16], [16, 16]]); // the next free place after the cursor
    });

    it('pastes clips at the cursor, in another project too', async () => {
      click('Channel rack');
      click('Kick step 1');
      click('Add Beat 1 to the playlist');
      press(lane('drums'), 10);
      fireEvent.pointerUp(lane('drums'));
      key('c', { ctrlKey: true });
      fireEvent.pointerDown(screen.getByTestId('bar-ruler'), { button: 0, clientX: 4 * BAR });
      fireEvent.pointerUp(screen.getByTestId('bar-ruler'));
      key('v', { ctrlKey: true });
      expect(placed()).toEqual([[0, 16], [64, 16]]);
      choose('File', /^New project/);
      await act(async () => {});
      await act(async () => click("Don't save"));
      key('v', { ctrlKey: true });
      expect(placed()).toEqual([[0, 16]]);
      expect((engine.song!.tracks[0]!.clips[0]!.content as Pattern).tracks.kick![0]).toBe(true);
      undo();
      expect(screen.queryByTitle(/^Click to edit Beat 1 2/)).toBeNull();
    });

    it('starts afresh in another project', async () => {
      click('Add Beat 1 to the playlist');
      choose('File', /^New project/);
      await act(async () => {});
      await act(async () => click("Don't save"));
      undo();
      expect(placed()).toEqual([]);
    });
  });

  describe('transport', () => {
    beforeEach(() => click('Channel rack'));

    it('plays and stops the open pattern, with buttons or the space bar', async () => {
      await act(async () => click('Play'));
      expect(engine.start).toHaveBeenCalledTimes(1);
      expect(button('Play')).toHaveProperty('disabled', true);
      click('Stop');
      expect(engine.isPlaying).toBe(false);
      await act(async () => void fireEvent.keyDown(document.body, { code: 'Space' }));
      expect(engine.isPlaying).toBe(true);
      fireEvent.keyDown(document.body, { code: 'Space' });
      expect(engine.isPlaying).toBe(false);
    });

    it('silences what still rings when Stop is pressed again', async () => {
      await act(async () => click('Play'));
      click('Stop');
      expect(engine.silenceEffects).not.toHaveBeenCalled();
      click('Stop');
      expect(engine.silenceEffects).toHaveBeenCalledTimes(1);
    });

    it('stays stopped if Stop wins while Play is still starting', async () => {
      engine.start.mockImplementationOnce(async () => {}); // start() resolved but cancelled
      await act(async () => click('Play'));
      expect(button('Play')).toHaveProperty('disabled', false);
    });

    it('waits for a complete BPM value before clamping', () => {
      const input = screen.getByRole('spinbutton');
      fireEvent.change(input, { target: { value: '9' } }); // on the way to 95
      expect(engine.bpm).toBe(120);
      fireEvent.change(input, { target: { value: '95' } });
      expect(engine.bpm).toBe(95);
      fireEvent.change(input, { target: { value: '5000' } });
      fireEvent.blur(input);
      expect(engine.bpm).toBe(999);
    });

    it('switches the metronome', () => {
      click('Metronome');
      expect(engine.setMetronomeEnabled).toHaveBeenLastCalledWith(true);
    });

    it('clears the steps', () => {
      click('Kick step 1');
      click('Clear steps');
      expect(button('Kick step 1').getAttribute('aria-pressed')).toBe('false');
    });
  });

  describe('persistence', () => {
    const setBpm = (bpm: number) => fireEvent.change(screen.getByRole('spinbutton'), { target: { value: String(bpm) } });
    const settle = () => act(async () => {});
    /** What every project holds in a slot. */
    const stored = (slot: string) => [...store.items].filter(([key]) => key.startsWith('looproom:projects:') && key.endsWith(`:${slot}`)).map(([, text]) => text);
    const names = () => stored('info').map((text) => JSON.parse(text).name as string).sort();
    const file = async (item: RegExp) => {
      choose('File', item);
      await settle();
    };
    const answer = async (name: string | RegExp) => {
      click(name);
      await settle();
    };
    const typeName = async (name: string) => {
      fireEvent.change(screen.getByLabelText('Project name'), { target: { value: name } });
      await answer('OK');
    };
    const saveNew = async (name: string) => {
      await file(/^Save$/);
      await typeName(name);
    };
    const dialog = () => screen.queryByRole('dialog');
    const kickIsOn = () => {
      if (!screen.queryByRole('button', { name: 'Kick step 1' })) click('Channel rack');
      return button('Kick step 1').getAttribute('aria-pressed');
    };
    const refresh = async () => {
      window.dispatchEvent(new Event('pagehide'));
      cleanup();
      await open();
    };

    it('brings the song back after a refresh, even right after an edit', async () => {
      click('Channel rack');
      click('Kick step 1');
      setBpm(93);
      click('Add Beat 1 to the playlist');
      click('Mute Melody');
      drag(screen.getByTestId('loop-lane'), 5 * BAR + 5, 7 * BAR - 5);
      await refresh();
      expect(kickIsOn()).toBe('true');
      expect(engine.bpm).toBe(93);
      expect(engine.loop).toEqual({ start: 80, end: 112 });
      expect(placed()).toEqual([[0, 16]]);
      expect(engine.song!.tracks[1]).toMatchObject({ muted: true });
    });

    it('writes once after a burst of edits, and not for a selection', async () => {
      vi.useFakeTimers();
      click('Add Beat 1 to the playlist');
      setBpm(90);
      setBpm(95);
      expect(store.write).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
      expect(store.write).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Changes autosaved')).toBeTruthy();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
      expect(store.write).toHaveBeenCalledTimes(1);
    });

    it('says when autosave fails, and tries again when the page closes', async () => {
      vi.useFakeTimers();
      store.write.mockRejectedValueOnce(new Error('full'));
      setBpm(90);
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
      expect(screen.getByText('Autosave failed')).toBeTruthy();
      window.dispatchEvent(new Event('pagehide'));
      await settle();
      expect(stored('autosave')).toEqual([expect.stringContaining('"bpm":90')]);
      expect(screen.getByText('Changes autosaved')).toBeTruthy();
    });

    it('starts a clean project of its own, leaving the last one and its autosave alone', async () => {
      setBpm(90);
      click('Add Beat 1 to the playlist');
      await saveNew('First');
      setBpm(91);
      click('Piano roll');
      await act(async () => click('Play'));
      await file(/^New project/);
      screen.getByText('Save changes to "First"?');
      await answer('Save');
      expect(engine.isPlaying).toBe(false);
      expect(engine.bpm).toBe(120);
      expect(placed()).toEqual([]);
      expect(screen.queryByTestId('note-grid')).toBeNull();
      button('Project: Untitled project');

      setBpm(140);
      await refresh();
      expect(engine.bpm).toBe(140);
      expect(names()).toEqual(['First', 'Untitled project']);

      await file(/^Open project/);
      await answer(/^First/);
      await answer("Don't save");
      expect(engine.bpm).toBe(91);
      expect(placed()).toEqual([[0, 16]]);
    });

    it('stays in a new project after a refresh, before anything is edited', async () => {
      setBpm(90);
      await saveNew('First');
      await file(/^New project/);
      expect(dialog()).toBeNull(); // nothing would be lost
      await refresh();
      expect(engine.bpm).toBe(120);
      expect(names()).toEqual(['First']);
    });

    it('writes a change that is still waiting to the project it was made in', async () => {
      vi.useFakeTimers();
      await saveNew('First');
      fireEvent.click(button('Zoom in')); // not a change to the music, so nothing is asked
      await file(/^New project/);
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2));
      expect(names()).toEqual(['First']);
      expect(stored('autosave')).toHaveLength(1);
      expect(stored('autosave')[0]).toContain('"barWidth":128');
    });

    it('cancels leaving, also when the save it needs is cancelled', async () => {
      setBpm(90);
      await file(/^New project/);
      await answer('Cancel');
      expect(engine.bpm).toBe(90);
      await file(/^New project/);
      await answer('Save');
      await answer('Cancel'); // the name
      expect(dialog()).toBeNull();
      expect(engine.bpm).toBe(90);
    });

    it('does not leave when saving fails', async () => {
      setBpm(90);
      await saveNew('First');
      setBpm(95);
      await file(/^New project/);
      store.write.mockRejectedValueOnce(new Error('full'));
      await answer('Save');
      expect(screen.getByText(/^Could not save/)).toBeTruthy();
      expect(engine.bpm).toBe(95);
    });

    it('asks for a name on the first save only, and marks unsaved changes', async () => {
      vi.useFakeTimers();
      setBpm(90);
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
      button('Project: Untitled project, unsaved changes');
      await saveNew('Song');
      button('Project: Song');
      expect(document.title).toBe('Song - Looproom');
      expect(screen.getByText(/^Saved at/)).toBeTruthy();
      setBpm(95);
      await file(/^Save$/);
      expect(dialog()).toBeNull();
      expect(stored('saved')).toEqual([expect.stringContaining('"bpm":95')]);
      expect(stored('autosave')).toEqual([]);
    });

    it('saves as a new project, and the first keeps its last save', async () => {
      setBpm(90);
      await saveNew('One');
      setBpm(100);
      await file(/^Save as/);
      await typeName('Two');
      button('Project: Two');
      setBpm(110);
      await file(/^Save$/);
      await file(/^Open project/);
      await answer(/^One/);
      expect(engine.bpm).toBe(90);
      await file(/^Open project/);
      await answer(/^Two/);
      expect(engine.bpm).toBe(110);
    });

    it('duplicates the project as it is, and the first keeps its unsaved changes', async () => {
      setBpm(90);
      await saveNew('One');
      setBpm(100);
      await file(/^Duplicate project/);
      button('Project: One copy');
      setBpm(110);
      await file(/^Save$/);
      await file(/^Open project/);
      await answer(/^One(?! copy)/);
      expect(engine.bpm).toBe(100);
      await refresh();
      expect(engine.bpm).toBe(100);
    });

    it('renames, also a project that is still empty', async () => {
      await file(/^Rename project/);
      await typeName('  Night drive ');
      button('Project: Night drive');
      await refresh();
      button('Project: Night drive');
      fireEvent.click(button('Project: Night drive'));
      fireEvent.change(screen.getByLabelText('Project name'), { target: { value: '  ' } });
      expect(button('OK')).toHaveProperty('disabled', true);
      await answer('Cancel');
      expect(names()).toEqual(['Night drive']);
    });

    it('keeps a recovery copy of discarded work', async () => {
      setBpm(90);
      await file(/^New project/);
      await answer("Don't save");
      expect(engine.bpm).toBe(120);
      await file(/^Open project/);
      screen.getByText(/Discarded without saving/);
      await answer(/^Recover discarded changes/);
      expect(engine.bpm).toBe(90);
      expect(stored('recovery')).toEqual([]);
    });

    it('goes back to the last save once confirmed, and can undo that', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      setBpm(90);
      await saveNew('Song');
      await file(/^Go back/);
      expect(confirm).not.toHaveBeenCalled();
      setBpm(140);
      await file(/^Go back/);
      expect(engine.bpm).toBe(140);
      confirm.mockReturnValue(true);
      await file(/^Go back/);
      expect(engine.bpm).toBe(90);
      await refresh();
      expect(engine.bpm).toBe(90);
      await file(/^Open project/);
      await answer(/^Recover discarded changes/);
      expect(engine.bpm).toBe(140);
    });

    it('leaves the open project alone when the chosen one cannot be read', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await saveNew('Broken');
      const key = [...store.items.keys()].find((k) => k.endsWith(':saved'))!;
      await file(/^New project/);
      setBpm(90);
      store.items.set(key, '{oops');
      await file(/^Open project/);
      await answer(/^Broken/);
      expect(dialog()).toBeNull();
      expect(screen.getByText(/"Broken" could not be read/)).toBeTruthy();
      expect(engine.bpm).toBe(90);
      expect(store.items.get(key)).toBe('{oops');
    });

    it('keeps the keyboard inside a dialog', async () => {
      click('Add Beat 1 to the playlist');
      await file(/^New project/);
      fireEvent.keyDown(document.body, { key: 'Delete' });
      fireEvent.keyDown(button('Save'), { key: 'Delete' });
      fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
      expect(clipEls()).toHaveLength(1);
      expect(engine.start).not.toHaveBeenCalled();
      await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape' }));
      expect(dialog()).toBeNull();
      expect(clipEls()[0]!.getAttribute('aria-pressed')).toBe('true'); // Escape only closed the dialog
    });

    it('asks before closing the page only while autosave is failing', async () => {
      vi.useFakeTimers();
      const closing = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      setBpm(90);
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
      expect(closing()).toBe(false);
      store.write.mockRejectedValueOnce(new Error('full'));
      setBpm(95);
      await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS));
      expect(closing()).toBe(true);
    });

    it('imports the project from before there were several', async () => {
      const at = (bpm: number) => serializeProject(projectReducer(createInitialProject(), { type: 'sequencer', action: { type: 'setBpm', bpm } }));
      cleanup();
      store = createMemoryStore({ autosave: at(77), saved: at(70) });
      await open();
      button('Project: My project, unsaved changes');
      expect(engine.bpm).toBe(77);
      expect(store.items.get('looproom:project:autosave')).toBe(at(77));
    });
  });
});

describe('dropping sounds on the playlist', () => {
  /** Drag something from the browser over `target` and drop it at `x`. */
  const drop = async (title: RegExp, target: HTMLElement, x: number) => {
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => void data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      get types() {
        return [...data.keys()];
      },
    };
    fireEvent.dragStart(screen.getByTitle(title), { dataTransfer });
    const at = (event: Event) => {
      Object.defineProperty(event, 'clientX', { value: x }); // jsdom's drag events have no position
      return event;
    };
    fireEvent(target, at(createEvent.dragOver(target, { dataTransfer })));
    screen.getByText(/^Drop on an empty spot/);
    await act(async () => void fireEvent(target, at(createEvent.drop(target, { dataTransfer }))));
  };
  type MelodyTrack = Extract<Song['tracks'][number], { source: 'melody' }>;
  const melodyTracks = () => engine.song!.tracks.slice(1) as MelodyTrack[];

  it('places a sample on an empty spot as a recording as long as the sound', async () => {
    engine.loadSample.mockResolvedValueOnce(5); // 5 s at 120 BPM = 40 steps
    await drop(/^Hear 808,/, lane('melody'), 2.5 * BAR);
    expect(melodyTracks()[0]!.recordings).toMatchObject([{ start: 32, length: 40, sample: '/samples/808.wav' }]);
    expect(melodyTracks()[0]!.clips).toEqual([]);
    expect(screen.queryByText(/^Drop on|^Loading/)).toBeNull();
    await act(async () => {});
    screen.getByTestId('waveform');

    // Again further on: the same recording, not another entry in the browser.
    await drop(/^Hear 808,/, lane('melody'), 10 * BAR);
    expect(melodyTracks()[0]!.recordings!.map((r) => r.start)).toEqual([32, 160]);
    expect(screen.getAllByTitle(/^Click to hear 808/)).toHaveLength(1);
  });

  it('puts it on a new track anywhere no track takes it', async () => {
    await drop(/^Hear Kick,/, screen.getByTestId('timeline'), 144 + 1.5 * BAR);
    expect(melodyTracks()).toHaveLength(2);
    expect(melodyTracks()[1]!.recordings).toHaveLength(1);
    await drop(/^Hear Kick,/, lane('drums'), 0);
    expect(melodyTracks()).toHaveLength(3);
  });

  it('gives a melody the sound dropped on its clip, and opens it', async () => {
    click('Add Melody 1 to the playlist');
    await drop(/^Hear 808,/, lane('melody'), 10);
    expect(melodyTracks()[0]!.clips[0]!.instrument).toMatchObject({ type: 'sampler', name: '808' });
    expect(melodyTracks()[0]!.recordings).toEqual([]);
    screen.getByRole('region', { name: /^Piano roll: Melody 1/ });
  });

  it('undoes a drop in one step', async () => {
    await drop(/^Hear Kick,/, screen.getByTestId('timeline'), 144 + 1.5 * BAR);
    expect(screen.getAllByTitle(/^Click to hear Kick/)).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(melodyTracks()).toHaveLength(1); // the clip, its track and the recording
    expect(screen.queryByTitle(/^Click to hear Kick/)).toBeNull();
    choose('Edit', /^Undo$/);
  });

  it('starts a new melody with an instrument dropped on an empty spot', async () => {
    click('Pads');
    await drop(/^Hear Warm Pad,/, lane('melody'), BAR + 5);
    expect(melodyTracks()[0]!.clips).toMatchObject([{ start: 16, length: 32, instrument: { name: 'Warm Pad' } }]);
    screen.getByRole('region', { name: /^Piano roll: Melody 2/ });
  });

  it('says when a sound cannot be used and leaves the playlist alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.loadSample.mockRejectedValueOnce(new Error('damaged'));
    await drop(/^Hear 808,/, lane('melody'), 10);
    expect(screen.getByRole('alert').textContent).toMatch(/"808" can't be played/);
    expect(melodyTracks()[0]!.recordings).toEqual([]);
  });

  it('takes an audio file straight from outside the browser', async () => {
    const dataTransfer = { types: ['Files'], files: [wavFile('My beat.wav')], items: [], getData: () => '' };
    fireEvent.drop(lane('melody'), { dataTransfer });
    await vi.waitFor(() => expect(melodyTracks()[0]!.recordings).toHaveLength(1));
    screen.getByTitle(/^Click to hear My beat/);
  });
});

describe('Imported sounds', () => {
  const pick = async (...files: File[]) => {
    await act(async () => void fireEvent.change(screen.getByLabelText('Sound files to import'), { target: { files } }));
    await vi.waitFor(() => expect(screen.queryByText(/^(Importing|Reading)/)).toBeNull());
  };
  const search = (value: string) => fireEvent.change(screen.getByLabelText('Search the browser'), { target: { value } });

  it('imports files, reports problems, and keeps the sounds after a reload', async () => {
    await pick(wavFile('Deep 808.wav'), wavFile('Vox.wav'), new File(['hello'], 'fake.wav'));
    screen.getByText('2 added, 1 not imported.');
    screen.getByText(/fake\.wav: This is not a WAV or MP3 file/);
    cleanup();
    await open();
    const imported = within(screen.getByRole('region', { name: 'Imported' }));
    fireEvent.click(imported.getByRole('button', { name: '808s' }));
    imported.getByRole('button', { name: 'Deep 808' });
  });

  it('finds built-in instruments by name or by kind', () => {
    const shown = () => within(screen.getByRole('region', { name: 'Instruments' })).queryAllByTitle(/^Hear /).map((b) => b.textContent);
    expect(shown()).toEqual([]); // the groups start closed
    search('choir');
    expect(shown()).toEqual(['Choir Aah', 'Choir Ooh', 'Frozen Choir']);
    search('808s');
    expect(shown()).toHaveLength(5);
    fireEvent.click(screen.getByTitle(/^Hear Deep 808,/));
    expect(engine.auditionInstrument).toHaveBeenLastCalledWith(expect.objectContaining({ presetId: 'deep-808' }), [60], 0.9);
  });

  it('previews a sound, and says so when it cannot be played', async () => {
    await pick(wavFile('Kick.wav', 'a'));
    const [id] = assetStore.metadata.keys();
    search('kick.wav'); // names have no extension
    screen.getByText('No imported sounds match.');
    search('kicks'); // the type
    const row = () => screen.getByTitle(/^Hear Kick, .*\(Kick\.wav/);
    await act(async () => void fireEvent.click(row()));
    expect(engine.previewSample).toHaveBeenCalledWith(`asset:${id}`);
    expect(screen.queryByRole('alert')).toBeNull();

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.previewSample.mockRejectedValueOnce(new Error('damaged'));
    await act(async () => void fireEvent.click(row()));
    expect(screen.getByRole('alert').textContent).toMatch(/can't be played/);
  });

  it('renames and deletes a sound', async () => {
    await pick(wavFile('Vox.wav'));
    click('Vocals');
    click('Rename Vox');
    const field = screen.getByLabelText('New name for Vox');
    fireEvent.change(field, { target: { value: 'Ad lib' } });
    await act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));
    const id = [...assetStore.metadata.values()].find((a) => a.name === 'Ad lib')!.id;

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    await act(async () => click('Delete Ad lib'));
    expect(assetStore.audio.size).toBe(1);
    await act(async () => click('Delete Ad lib'));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(assetStore.audio.size).toBe(0);
    expect(engine.unloadSample).toHaveBeenCalledWith(`asset:${id}`);
    screen.getByText(/^Drop WAV or MP3 files/);
  });

  it('takes an audio file dropped straight on the piano roll', async () => {
    const files = [wavFile('Vox.wav')];
    const dataTransfer = { types: ['Files'], files, items: [], getData: () => '' };
    fireEvent.dragEnter(button('Piano roll'), { dataTransfer }); // holding it over the tab opens the window
    const grid = screen.getByTestId('note-grid');
    fireEvent.dragOver(grid, { dataTransfer });
    fireEvent.drop(grid, { dataTransfer });
    await vi.waitFor(() => expect(engine.setMelodyInstrument.mock.lastCall).toMatchObject([{ type: 'sampler', name: 'Vox' }]));
    expect(assetStore.audio.size).toBe(1);
    fireEvent.drop(grid, { dataTransfer: { ...dataTransfer, files: [new File(['x'], 'notes.txt')] } });
    await vi.waitFor(() => screen.getByText(/could not be imported/));
  });

  it('plays a melody with an imported sound, and says so when the sound is deleted', async () => {
    await pick(wavFile('Vox.wav'));
    const [id] = assetStore.metadata.keys();
    click('Piano roll');
    const list = screen.getByLabelText('Melody sound');
    await act(async () => void fireEvent.change(list, { target: { value: `sample:asset:${id}` } }));
    click('Add Melody 1 to the playlist');
    const melody = () => engine.song!.tracks[1] as Extract<Song['tracks'][number], { source: 'melody' }>;
    expect(melody().clips[0]!.instrument).toMatchObject({ type: 'sampler', name: 'Vox' });
    expect(screen.queryByText('no sound')).toBeNull();

    // A melody of its own keeps its own sound.
    click('New');
    expect(engine.setMelodyInstrument.mock.lastCall).toMatchObject([{ type: 'synth' }]);
    expect(melody().clips[0]!.instrument.type).toBe('sampler');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    click('Vocals');
    await act(async () => click('Delete Vox'));
    expect(confirm.mock.lastCall![0]).toMatch(/Melody 1 will go silent/);
    expect(confirm.mock.lastCall![0]).not.toMatch(/other projects/);
    screen.getByText('no sound');
    fireEvent.click(screen.getByTitle(/^Click to edit Melody 1/));
    expect(screen.getByRole('alert').textContent).toMatch(/"Vox" is missing/);

    await pick(wavFile('Vox.wav')); // the same file repairs it
    expect(screen.queryByText('no sound')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers a retry when storage cannot be opened', async () => {
    cleanup();
    assetStore.state.failure = 'unavailable';
    await open();
    screen.getByText(/could not be opened/);
    assetStore.state.failure = null;
    await act(async () => click('Try again'));
    screen.getByText(/^Drop WAV or MP3 files/);
  });
});
