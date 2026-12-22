import { describe, expect, it } from 'vitest';
import { createInstrument } from '../sounds/sound';
import type { MelodyClip } from './melody';
import { stepsFromString } from './pattern';
import { advancePosition, effectiveGain, songEventsAtStep, songLength, type Song, type SongTrack } from './song';

const mix = { muted: false, soloed: false, volume: 0.8 };
const beat = { length: 4, tracks: { kick: stepsFromString('x---'), hat: stepsFromString('x-x-') } };
const tune: MelodyClip = { length: 8, notes: [{ id: 'a', pitch: 60, start: 2, duration: 6, velocity: 100 }] };
const instrument = createInstrument('tune-synth');
const drums = (...clips: [start: number, length: number][]): SongTrack => ({
  ...mix,
  id: 'drums',
  source: 'drums',
  clips: clips.map(([start, length]) => ({ start, length, content: beat })),
});
const melody = (...clips: [start: number, length: number][]): SongTrack => ({
  ...mix,
  id: 'melody',
  source: 'melody',
  clips: clips.map(([start, length]) => ({ start, length, content: tune, instrument })),
});
const song = (...tracks: SongTrack[]): Song => ({ tracks });

describe('song', () => {
  it('is as long as its last clip', () => {
    expect(songLength(song())).toBe(0);
    expect(songLength(song(drums([0, 16]), melody([32, 8])))).toBe(40);
  });

  it('plays a clip relative to its own start and nothing outside it', () => {
    const s = song(drums([6, 4]));
    expect(songEventsAtStep(s, 5).hits).toEqual([]);
    expect(songEventsAtStep(s, 6).hits).toEqual(['kick', 'hat']);
    expect(songEventsAtStep(s, 8).hits).toEqual(['hat']);
    expect(songEventsAtStep(s, 10).hits).toEqual([]);
  });

  it('repeats the pattern when the clip is longer, cuts it when shorter', () => {
    const s = song(drums([0, 10]));
    expect([0, 4, 8].map((p) => songEventsAtStep(s, p).hits.includes('kick'))).toEqual([true, true, true]);
    expect(songEventsAtStep(song(drums([0, 2])), 2).hits).toEqual([]);
  });

  it('gives events from every track at the same step', () => {
    const events = songEventsAtStep(song(drums([2, 4]), melody([0, 8])), 2);
    expect(events.hits).toEqual(['kick', 'hat']);
    expect(events.notes).toMatchObject([{ trackId: 'melody', instrumentId: 'tune-synth' }]);
    const two = songEventsAtStep(song(melody([0, 8]), { ...melody([0, 8]), id: 'second' }), 2);
    expect(two.notes.map((n) => n.trackId)).toEqual(['melody', 'second']);
  });

  it('cuts notes at the end of the clip and at the limit', () => {
    expect(songEventsAtStep(song(melody([0, 8])), 2).notes[0]!.duration).toBe(6);
    expect(songEventsAtStep(song(melody([0, 5])), 2).notes[0]!.duration).toBe(3);
    expect(songEventsAtStep(song(melody([0, 8])), 2, 4).notes[0]!.duration).toBe(2);
  });

  it('begins a clip partway into its pattern, in either direction', () => {
    const at = (offset: number, position: number) =>
      songEventsAtStep(song({ ...mix, id: 'd', source: 'drums', clips: [{ start: 10, length: 8, offset, content: beat }] }), position).hits.includes('kick');
    expect([10, 11, 12, 13].map((p) => at(1, p))).toEqual([false, false, false, true]);
    expect([10, 11, 12, 13].map((p) => at(-1, p))).toEqual([false, true, false, false]);
    expect(at(-401, 11)).toBe(true);
  });

  it('plays the same after a clip is sliced', () => {
    const hits = (s: Song) => Array.from({ length: 10 }, (_, p) => songEventsAtStep(s, p).hits);
    const track = (clips: { start: number; length: number; offset?: number }[]): Song =>
      song({ ...mix, id: 'd', source: 'drums', clips: clips.map((c) => ({ ...c, content: beat })) });
    expect(hits(track([{ start: 0, length: 3 }, { start: 3, length: 7, offset: 3 }]))).toEqual(hits(track([{ start: 0, length: 10 }])));
  });

  it('leaves out muted notes', () => {
    const content: MelodyClip = { length: 8, notes: tune.notes.map((n) => ({ ...n, muted: true })) };
    expect(songEventsAtStep(song({ ...mix, id: 'm', source: 'melody', clips: [{ start: 0, length: 8, content, instrument }] }), 2).notes).toEqual([]);
  });

  it('applies mute, then solo, then volume', () => {
    const a = { ...mix };
    const b = { ...mix, soloed: true, volume: 0.5 };
    expect(effectiveGain(a, [a])).toBe(0.8);
    expect(effectiveGain(a, [a, b])).toBe(0);
    expect(effectiveGain(b, [a, b])).toBe(0.5);
    expect(effectiveGain({ ...b, muted: true }, [a, b])).toBe(0);
  });

  it('wraps positions at the loop end only when coming from before it', () => {
    const loop = { start: 16, end: 32 };
    expect(advancePosition(30, 1, loop)).toBe(31);
    expect(advancePosition(31, 1, loop)).toBe(16);
    expect(advancePosition(0, 1, loop)).toBe(1);
    expect(advancePosition(32, 1, loop)).toBe(33);
    expect(advancePosition(31, 1, null)).toBe(32);
    expect(advancePosition(30, 40, loop)).toBe(22); // dropped steps, more than two loops' worth
  });
});
