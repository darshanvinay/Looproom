import { useRef, type Dispatch, type PointerEvent, type RefObject } from 'react';
import type { LoopRange } from '../engine';
import type { ArrangementAction, ArrangementState } from './arrangementState';
import { LOOP_LANE_HEIGHT, RESIZE_HANDLE_PX, RULER_HEIGHT, barLabelInterval, formatPosition, snapFloor, snapRound } from './geometry';
import { capturePointer, pointerX } from '../ui/pointer';

type Drag =
  | { kind: 'create'; anchor: number }
  | { kind: 'start' | 'end'; origin: LoopRange }
  | { kind: 'move'; origin: LoopRange; downX: number; moved: boolean };

interface TimelineRulerProps {
  state: ArrangementState;
  bars: number;
  stepWidth: number;
  ruler: RefObject<HTMLDivElement | null>;
  /** Playhead marker, positioned by the playhead hook. */
  marker: RefObject<HTMLDivElement | null>;
  dispatch: Dispatch<ArrangementAction>;
  /** The bar numbers were pressed: the playhead goes there and can be dragged on. */
  onPlayheadDown: (e: PointerEvent<HTMLElement>) => void;
}

/** Loop lane on top (drag to set the loop range), bar numbers below (click or drag to move the playhead). */
export function TimelineRuler({ state, bars, stepWidth, ruler, marker, dispatch, onPlayheadDown }: TimelineRulerProps) {
  const { loop, snap, barWidth } = state;
  const drag = useRef<Drag | null>(null);
  const setRange = (start: number, end: number) => dispatch({ type: 'setLoopRange', start, end });

  const onLoopDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const x = pointerX(e);
    const left = loop.start * stepWidth;
    const right = loop.end * stepWidth;
    const origin = { start: loop.start, end: loop.end };
    if (Math.abs(x - left) <= RESIZE_HANDLE_PX) drag.current = { kind: 'start', origin };
    else if (Math.abs(x - right) <= RESIZE_HANDLE_PX) drag.current = { kind: 'end', origin };
    else if (x > left && x < right) drag.current = { kind: 'move', origin, downX: x, moved: false };
    else drag.current = { kind: 'create', anchor: x / stepWidth };
    capturePointer(e);
  };

  const onLoopMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const x = pointerX(e);
    const step = Math.max(0, x / stepWidth);
    switch (d.kind) {
      case 'create': {
        // Cover every grid cell between where the drag began and the pointer.
        const from = snapFloor(Math.min(d.anchor, step), snap);
        setRange(from, Math.max(from + snap, Math.ceil(Math.max(d.anchor, step) / snap) * snap));
        break;
      }
      case 'start':
        setRange(Math.min(snapRound(step, snap), d.origin.end - 1), d.origin.end);
        break;
      case 'end':
        setRange(d.origin.start, Math.max(snapRound(step, snap), d.origin.start + 1));
        break;
      case 'move': {
        if (!d.moved && Math.abs(x - d.downX) < 3) break;
        d.moved = true;
        const start = Math.max(0, snapRound(d.origin.start + (x - d.downX) / stepWidth, snap));
        setRange(start, start + d.origin.end - d.origin.start);
        break;
      }
    }
  };

  const onLoopUp = () => {
    const d = drag.current;
    if (d?.kind === 'move' && !d.moved) dispatch({ type: 'setLoopEnabled', enabled: !loop.enabled });
    drag.current = null;
  };

  const interval = barLabelInterval(barWidth);
  return (
    <div ref={ruler} className="relative border-b border-edge bg-lcd select-none" style={{ width: bars * barWidth, height: RULER_HEIGHT }}>
      <div
        data-testid="loop-lane"
        title="Drag to set the loop range. Click the range to turn it on or off."
        className="relative cursor-crosshair touch-none overflow-hidden"
        style={{ height: LOOP_LANE_HEIGHT }}
        onPointerDown={onLoopDown}
        onPointerMove={onLoopMove}
        onPointerUp={onLoopUp}
        onPointerCancel={() => (drag.current = null)}
      >
        <div
          data-testid="loop-range"
          data-enabled={loop.enabled || undefined}
          className={`absolute inset-y-0.5 flex cursor-grab items-center justify-between rounded-sm px-2 text-[10px] leading-none font-bold ${
            loop.enabled ? 'bg-go text-on-accent' : 'bg-bar text-quiet'
          }`}
          style={{ left: loop.start * stepWidth, width: (loop.end - loop.start) * stepWidth }}
        >
          <span className="absolute inset-y-0 left-0 cursor-ew-resize" style={{ width: RESIZE_HANDLE_PX }} />
          <span className="truncate">Loop</span>
          <span className="absolute inset-y-0 right-0 cursor-ew-resize" style={{ width: RESIZE_HANDLE_PX }} />
        </div>
      </div>
      <div
        data-testid="bar-ruler"
        title="Click or drag to move the playhead"
        className="relative cursor-pointer touch-none"
        style={{ height: RULER_HEIGHT - LOOP_LANE_HEIGHT - 1 }}
        onPointerDown={onPlayheadDown}
      >
        {Array.from({ length: Math.ceil(bars / interval) }, (_, i) => i * interval).map((bar) => (
          <span
            key={bar}
            className="pointer-events-none absolute inset-y-0 border-l border-bar pt-1 pl-1.5 font-lcd text-sm leading-none text-ink"
            style={{ left: bar * barWidth }}
          >
            {bar + 1}
          </span>
        ))}
      </div>
      <div
        ref={marker}
        data-testid="playhead-marker"
        className="pointer-events-none absolute bottom-0 left-0 -ml-[5px] h-0 w-0 border-x-[6px] border-t-[9px] border-x-transparent border-t-go"
      />
      <span className="sr-only">
        Loop {loop.enabled ? 'on' : 'off'}, from {formatPosition(loop.start)} to {formatPosition(loop.end)}
      </span>
    </div>
  );
}
