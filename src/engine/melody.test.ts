import { describe, expect, it } from 'vitest';
import { createEmptyClip, notesAtStep, type MelodyClip, type Note } from './melody';

const note = (id: string, start: number, pitch = 60): Note => ({ id, pitch, start, duration: 1, velocity: 100 });

describe('melody', () => {
  const clip: MelodyClip = { length: 8, notes: [note('a', 0), note('b', 2.5), note('c', 2, 64), note('d', 7)] };

  it('finds notes starting in a step, with their offset', () => {
    expect(notesAtStep(clip, 0).map((e) => e.note.id)).toEqual(['a']);
    expect(notesAtStep(clip, 1)).toEqual([]);
    const step2 = notesAtStep(clip, 2);
    expect(step2.map((e) => [e.note.id, e.offset])).toEqual([
      ['b', 0.5],
      ['c', 0],
    ]);
  });

  it('wraps absolute steps around the clip length', () => {
    expect(notesAtStep(clip, 8)).toEqual(notesAtStep(clip, 0));
    expect(notesAtStep(clip, 8 * 1000 + 7).map((e) => e.note.id)).toEqual(['d']);
  });

  it('finds every note exactly once per loop', () => {
    const found = Array.from({ length: 8 }, (_, step) => notesAtStep(clip, step)).flat();
    expect(found.map((e) => e.note.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores notes past the end of the clip', () => {
    expect(notesAtStep({ length: 4, notes: [note('x', 4)] }, 4)).toEqual([]);
  });

  it('creates empty clips and rejects bad lengths', () => {
    expect(createEmptyClip(16)).toEqual({ length: 16, notes: [] });
    expect(() => createEmptyClip(0)).toThrow(RangeError);
    expect(() => createEmptyClip(2.5)).toThrow(RangeError);
  });
});
