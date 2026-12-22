import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { AudioEngine } from '../engine';
import type { SequencerEngine } from '../sequencer/useSequencerEngine';
import { HEADER_WIDTH, formatPosition } from './geometry';

/** The slice of the engine the arrangement view uses directly. */
export type ArrangementEngine = SequencerEngine & Pick<AudioEngine, 'playheadPosition' | 'onPlaybackEnd'>;

interface PlayheadElements {
  scroller: RefObject<HTMLElement | null>;
  line: RefObject<HTMLElement | null>;
  marker: RefObject<HTMLElement | null>;
  /** Where the user is holding the playhead, if they drag it while the song plays. */
  held: RefObject<number | null>;
  /** Set to the step the playhead is drawn at. */
  shown: RefObject<number>;
}

/**
 * Draws the playhead every animation frame from the engine's audible
 * position, straight on the DOM so the timeline doesn't re-render 60 times a
 * second. There's no clock here: when the engine isn't sounding, the playhead
 * rests at the cursor, where Play will start.
 *
 * While playing, the view pages along when the playhead runs out of it. If the
 * user scrolls away instead, it stays put until the playhead is in view again.
 */
export function useArrangementPlayhead(
  engine: ArrangementEngine,
  cursor: number,
  stepWidth: number,
  songMode: boolean,
  { scroller, line, marker, held, shown }: PlayheadElements,
): void {
  const latest = useRef({ cursor, stepWidth, songMode });
  latest.current = { cursor, stepWidth, songMode };

  // Layout effect: the playhead is in place before the first paint.
  useLayoutEffect(() => {
    let frame = 0;
    let following = true;
    let lastScroll = scroller.current?.scrollLeft ?? 0;
    const draw = () => {
      // In pattern mode the engine counts through the pattern, not the timeline.
      const position = latest.current.songMode ? engine.playheadPosition : null;
      const step = held.current ?? position ?? latest.current.cursor;
      shown.current = step;
      const x = step * latest.current.stepWidth;
      if (line.current) line.current.style.transform = `translateX(${x}px)`;
      if (marker.current) marker.current.style.transform = `translateX(${x}px)`;
      const view = scroller.current;
      // Not over the space beside the timeline, under the track names.
      if (line.current) line.current.style.visibility = view && x < view.scrollLeft ? 'hidden' : '';
      if (view && position !== null && held.current === null) {
        const width = view.clientWidth - HEADER_WIDTH;
        const visible = x >= view.scrollLeft && x < view.scrollLeft + width;
        const userScrolled = view.scrollLeft !== lastScroll;
        if (visible) following = true;
        else if (userScrolled) following = false;
        else if (following && width > 0) view.scrollLeft = Math.max(0, x - 24);
      } else {
        following = true;
      }
      lastScroll = view?.scrollLeft ?? 0;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [engine, scroller, line, marker, held, shown]);
}

/** Tell the view when the song reaches its end and the engine stops by itself. */
export function usePlaybackEnd(engine: ArrangementEngine, onEnd: () => void): void {
  useEffect(() => engine.onPlaybackEnd(onEnd), [engine, onEnd]);
}

/** Writes the position into the toolbar's display: what's sounding, or `rest` when stopped. */
export function usePositionReadout(
  engine: Pick<AudioEngine, 'playheadPosition'>,
  rest: number,
  readout: RefObject<HTMLElement | null>,
): void {
  const latestRest = useRef(rest);
  latestRest.current = rest;
  useLayoutEffect(() => {
    let frame = 0;
    const draw = () => {
      const text = formatPosition(engine.playheadPosition ?? latestRest.current);
      if (readout.current && readout.current.textContent !== text) readout.current.textContent = text;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [engine, readout]);
}
