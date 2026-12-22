import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { STEPS_PER_BAR } from '../pianoRoll/pianoRollState';
import { capturePointer } from '../ui/pointer';
import { edgeScroll, snapRound } from './geometry';
import type { ArrangementEngine } from './useArrangementEngine';

/** Movement below this is a click. */
const DRAG_THRESHOLD_PX = 3;
/** How near the playhead's line counts as on it. */
const GRAB_PX = 4;

interface Drag {
  pointerId: number;
  downX: number;
  x: number;
  moved: boolean;
  /** The song was playing, so it jumps once, on release, instead of stuttering along. */
  playing: boolean;
  /** Where the song was last sent. */
  sent: number | null;
}

interface Options {
  engine: Pick<ArrangementEngine, 'isPlaying'>;
  songMode: boolean;
  snap: number;
  stepWidth: number;
  bars: number;
  /** Escape was pressed: leave the playhead where the song is. */
  cancelled: boolean;
  /** The line can be grabbed over empty space. Tools that draw or cut need that space themselves. */
  lineGrabbable: boolean;
  scroller: RefObject<HTMLElement | null>;
  /** Its left edge is the start of the timeline. */
  ruler: RefObject<HTMLElement | null>;
  /** The step the playhead is drawn at. */
  shown: RefObject<number>;
  /** Written while a song that plays is held, for the playhead to be drawn there. */
  held: RefObject<number | null>;
  onSeek: (step: number) => void;
}

/** Dragging the playhead, by the ruler or by its line. Near the edge of the view, the timeline scrolls along. */
export function usePlayheadDrag(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const drag = useRef<Drag | null>(null);
  const frame = useRef(0);

  const finish = () => {
    drag.current = null;
    options.held.current = null;
    cancelAnimationFrame(frame.current);
  };
  useEffect(() => {
    if (options.cancelled) finish();
  }, [options.cancelled]);
  useEffect(() => finish, []);

  const timelineX = (clientX: number) => clientX - (latest.current.ruler.current?.getBoundingClientRect().left ?? 0);
  const stepAt = (clientX: number) => {
    const { stepWidth, snap, bars } = latest.current;
    return Math.min(bars * STEPS_PER_BAR, Math.max(0, snapRound(timelineX(clientX) / stepWidth, snap)));
  };
  const send = (d: Drag, step: number) => {
    if (step === d.sent) return;
    d.sent = step;
    latest.current.onSeek(step);
  };
  const follow = (d: Drag) => {
    const { engine, songMode, held } = latest.current;
    const step = stepAt(d.x);
    d.playing ||= songMode && engine.isPlaying;
    if (d.playing) held.current = step;
    else send(d, step);
  };
  /** Runs while dragging, because a pointer held still at the edge sends no events. */
  const scrollAlong = () => {
    const d = drag.current;
    const view = latest.current.scroller.current;
    if (!d || !view) return;
    const { left } = view.getBoundingClientRect();
    const by = edgeScroll(d.x - left, view.clientWidth);
    if (by !== 0) {
      view.scrollLeft += by;
      follow(d);
    }
    frame.current = requestAnimationFrame(scrollAlong);
  };

  const begin = (e: PointerEvent<HTMLElement>): Drag => {
    finish();
    const { engine, songMode } = options;
    const playing = songMode && engine.isPlaying;
    return (drag.current = { pointerId: e.pointerId, downX: e.clientX, x: e.clientX, moved: false, playing, sent: null });
  };

  const onRulerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button === 0) send(begin(e), stepAt(e.clientX));
  };
  /** On the playhead's line, with nothing else there to press. */
  const onLine = (e: PointerEvent<HTMLElement>) => {
    const target = e.target as Element;
    return (
      options.lineGrabbable &&
      !e.shiftKey &&
      // A track, or the space under them all.
      (target === e.currentTarget || target.closest('[data-playhead-space]') !== null) &&
      target.closest('[data-clip-id]') === null &&
      Math.abs(timelineX(e.clientX) - options.shown.current * options.stepWidth) <= GRAB_PX
    );
  };
  /** For everything around the ruler and the tracks, before they get the press themselves. */
  const onPointerDownCapture = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !onLine(e)) return;
    e.stopPropagation();
    begin(e);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    // The pointer's shape, see index.css. Not state: this changes with every move.
    e.currentTarget.toggleAttribute('data-on-playhead', d !== null || onLine(e));
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX;
    if (!d.moved) {
      if (Math.abs(d.x - d.downX) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      // Not sooner: a captured pointer would keep a double-click from the track under it.
      capturePointer(e);
      frame.current = requestAnimationFrame(scrollAlong);
    }
    follow(d);
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    finish();
    if (d.moved && e.type !== 'pointercancel') send(d, stepAt(d.x));
  };

  return {
    onRulerDown,
    /** For the element around the whole timeline. */
    handlers: { onPointerDownCapture, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
