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
  readout: RefObject<HTMLElement | null>;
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
  { scroller, line, marker, readout }: PlayheadElements,
): void {
  const latest = useRef({ cursor, stepWidth });
  latest.current = { cursor, stepWidth };

  // Layout effect: the playhead is in place before the first paint.
  useLayoutEffect(() => {
    let frame = 0;
    let following = true;
    let lastScroll = scroller.current?.scrollLeft ?? 0;
    const draw = () => {
      const position = engine.playheadPosition;
      const step = position ?? latest.current.cursor;
      const x = step * latest.current.stepWidth;
      if (line.current) line.current.style.transform = `translateX(${x}px)`;
      if (marker.current) marker.current.style.transform = `translateX(${x}px)`;
      if (readout.current) {
        const text = formatPosition(step);
        if (readout.current.textContent !== text) readout.current.textContent = text;
      }
      const view = scroller.current;
      if (view && position !== null) {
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
  }, [engine, scroller, line, marker, readout]);
}

/** Tell the view when the song reaches its end and the engine stops by itself. */
export function usePlaybackEnd(engine: ArrangementEngine, onEnd: () => void): void {
  useEffect(() => engine.onPlaybackEnd(onEnd), [engine, onEnd]);
}
