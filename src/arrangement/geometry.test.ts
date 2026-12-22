import { describe, expect, it } from 'vitest';
import { createInitialArrangement } from './arrangementState';
import { barLabelInterval, formatPosition, edgeScroll, snapFloor, snapRound, timelineBars, zoomStep } from './geometry';

describe('arrangement geometry', () => {
  it('snaps to the grid', () => {
    expect(snapRound(23, 16)).toBe(16);
    expect(snapRound(24, 16)).toBe(32);
    expect(snapFloor(31.9, 16)).toBe(16);
    expect(snapRound(5.4, 1)).toBe(5);
  });

  it('grows the timeline with the song and the loop', () => {
    const state = createInitialArrangement();
    expect(timelineBars(state)).toBe(100);
    const clips = [{ id: 'a', trackId: 'drums', patternId: 'p', start: 16 * 99, length: 16 }];
    expect(timelineBars({ ...state, clips })).toBe(132);
    expect(timelineBars({ ...state, loop: { enabled: true, start: 0, end: 16 * 150 } })).toBe(182);
  });

  it('scrolls faster the further something is dragged past the edge', () => {
    expect(edgeScroll(500, 1000)).toBe(0);
    expect(edgeScroll(980, 1000)).toBe(2);
    expect(edgeScroll(2000, 1000)).toBe(24);
    expect(edgeScroll(130, 1000)).toBe(-5);
    expect(edgeScroll(-500, 1000)).toBe(-24);
  });

  it('zooms through fixed levels and stops at the ends', () => {
    expect(zoomStep(96, 1)).toBe(128);
    expect(zoomStep(96, -1)).toBe(64);
    expect(zoomStep(384, 1)).toBe(384);
    expect(zoomStep(24, -1)).toBe(24);
    expect(barLabelInterval(96)).toBe(1);
    expect(barLabelInterval(24)).toBe(4);
  });

  it('formats positions as bar.beat.sixteenth', () => {
    expect(formatPosition(0)).toBe('1.1.1');
    expect(formatPosition(16 * 4 + 6.9)).toBe('5.2.3');
  });
});
