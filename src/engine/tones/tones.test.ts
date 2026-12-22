import { describe, expect, it } from 'vitest';
import { midiToFrequency } from '../pitch';
import { FakeAudioContext } from '../testing/fakes';
import { ToneBank } from './toneBank';
import { TONE_IDS, renderTone, type ToneId } from './tones';

const RATE = 44100;

/** How far the sound is from `frequency`, in cents, from how long it takes to repeat. */
function centsOff(samples: Float32Array, frequency: number): number {
  const from = Math.round(0.06 * RATE);
  // Several waves at once, for precision.
  const waves = Math.max(1, Math.floor((900 * frequency) / RATE));
  const expected = (waves * RATE) / frequency;
  const count = Math.min(12000, samples.length - from - Math.ceil(expected * 1.03) - 1);
  const alike = (lag: number) => {
    let [both, a, b] = [0, 0, 0];
    for (let i = from; i < from + count; i++) {
      both += samples[i]! * samples[i + lag]!;
      a += samples[i]! ** 2;
      b += samples[i + lag]! ** 2;
    }
    return both / Math.sqrt(a * b + 1e-12);
  };
  const lags = Array.from({ length: 2 * Math.ceil(expected * 0.02) + 1 }, (_, i) => Math.round(expected) - Math.ceil(expected * 0.02) + i);
  const scores = lags.map(alike);
  const best = scores.indexOf(Math.max(...scores));
  const [before, top, after] = [scores[best - 1] ?? 0, scores[best]!, scores[best + 1] ?? 0];
  const lag = lags[best]! + (before - after) / (2 * (before - 2 * top + after) || 1);
  return 1200 * Math.log2((waves * RATE) / lag / frequency);
}

/** Bells whose overtones aren't in tune with the note, so that repeating says nothing. */
const CLANGING = new Set<ToneId>(['glockenspiel', 'tubularBells', 'glass', 'bowl', 'gong']);

describe('tones', () => {
  it.each(TONE_IDS.filter((id) => !CLANGING.has(id)))('%s is in tune', (id) => {
    for (const pitch of [45, 60, 75]) {
      const { channels } = renderTone(id, midiToFrequency(pitch), RATE);
      expect(Math.abs(centsOff(channels[0]!, midiToFrequency(pitch)))).toBeLessThan(id === 'panFlute' ? 20 : 11);
    }
  });

  it.each(TONE_IDS)('%s ends quietly or repeats without a jump', (id) => {
    const { channels, loops } = renderTone(id, midiToFrequency(57), RATE);
    for (const samples of channels) {
      expect(samples.every(Number.isFinite)).toBe(true);
      if (!loops) {
        expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001);
        continue;
      }
      let largest = 0;
      for (let i = 1; i < samples.length; i++) largest = Math.max(largest, Math.abs(samples[i]! - samples[i - 1]!));
      expect(Math.abs(samples[0]! - samples.at(-1)!)).toBeLessThanOrEqual(largest);
    }
  });

  it('is the same every time', () => {
    const [a, b] = [renderTone('strings', 220, RATE), renderTone('strings', 220, RATE)];
    expect(a.channels[1]).toEqual(b.channels[1]);
  });
});

describe('ToneBank', () => {
  it('works each note out once and plays the ones between from the nearest', () => {
    const bank = new ToneBank(new FakeAudioContext().asReal());
    const note = bank.note('marimba', 60);
    expect(note.pitch).toBe(60);
    expect(bank.note('marimba', 61)).toBe(note);
    expect(bank.note('marimba', 62).pitch).toBe(63);
  });

  it('forgets the tone that was used longest ago when there are too many', () => {
    const bank = new ToneBank(new FakeAudioContext().asReal());
    const first = bank.note('kalimba', 84);
    for (const id of TONE_IDS.filter((t) => t !== 'kalimba').slice(-12)) bank.note(id, 84);
    expect(bank.note('kalimba', 84)).not.toBe(first);
  });
});
