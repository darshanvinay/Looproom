import { STEPS_PER_BAR } from '../pianoRoll/pianoRollState';
import { ZOOM_LEVELS, arrangementEnd, type ArrangementState } from './arrangementState';

/** Pixel layout of the timeline. Pure functions so drag math is testable. */
export const HEADER_WIDTH = 140;
export const LOOP_LANE_HEIGHT = 18;
export const RULER_HEIGHT = 42; // loop lane + bar numbers
export const TRACK_HEIGHT = 58;
/** Grab zone at an edge that resizes instead of moving. */
export const RESIZE_HANDLE_PX = 8;

const MIN_BARS = 100;
/** Empty bars kept after the last clip, so there's always room to add more. */
const SPARE_BARS = 32;

export const snapRound = (step: number, snap: number) => Math.round(step / snap) * snap;
export const snapFloor = (step: number, snap: number) => Math.floor(step / snap) * snap;

/** How many bars the timeline shows. Grows with the song. */
export function timelineBars({ clips, loop }: Pick<ArrangementState, 'clips' | 'loop'>): number {
  const end = Math.max(arrangementEnd(clips), loop.enabled ? loop.end : 0);
  return Math.max(MIN_BARS, Math.ceil(end / STEPS_PER_BAR) + SPARE_BARS);
}

/** Scrolling starts this close to the right edge, which may be the edge of the screen. */
const EDGE_PX = 24;
const MAX_EDGE_SCROLL = 24;

/** How far to scroll per frame while something is dragged to `x`, counted from the left of a view this wide. */
export function edgeScroll(x: number, viewWidth: number): number {
  if (viewWidth <= HEADER_WIDTH + EDGE_PX) return 0;
  const past = x < HEADER_WIDTH ? x - HEADER_WIDTH : Math.max(0, x - (viewWidth - EDGE_PX));
  return Math.sign(past) * Math.min(MAX_EDGE_SCROLL, Math.ceil(Math.abs(past) / 2));
}

/** Number every nth bar, so labels don't collide when zoomed out. */
export function barLabelInterval(barWidth: number): number {
  return barWidth >= 40 ? 1 : 4;
}

/** The next zoom level in or out, or the same width at the limit. */
export function zoomStep(barWidth: number, direction: 1 | -1): number {
  const next =
    direction > 0 ? ZOOM_LEVELS.find((w) => w > barWidth) : [...ZOOM_LEVELS].reverse().find((w) => w < barWidth);
  return next ?? barWidth;
}

/** Transport readout: bar.beat.sixteenth, 1-based. */
export function formatPosition(step: number): string {
  const whole = Math.floor(step);
  return `${Math.floor(whole / STEPS_PER_BAR) + 1}.${(Math.floor(whole / 4) % 4) + 1}.${(whole % 4) + 1}`;
}
