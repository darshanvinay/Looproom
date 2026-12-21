import { useRef, type Dispatch, type MouseEvent, type PointerEvent } from 'react';
import type { LibraryPattern } from '../project/projectState';
import type { ArrangementAction, ArrangementClip, ArrangementState, ArrangementTrack } from './arrangementState';
import { ClipView } from './ClipView';
import { RESIZE_HANDLE_PX, TRACK_HEIGHT, snapFloor, snapRound } from './geometry';
import { capturePointer, pointerX } from './pointer';

/** What the pointer is doing between pointerdown and pointerup. */
type Drag =
  | {
      kind: 'move';
      grabbed: ArrangementClip;
      /** The selected clips as they were at pointerdown; they all move by one offset. */
      origins: ArrangementClip[];
      downX: number;
      moved: boolean;
    }
  /** `grip` is the distance from the pointer to the clip's end, so the edge doesn't jump. */
  | { kind: 'resize'; clip: ArrangementClip; grip: number };

/** Movement below this is a click, so selecting a clip never nudges it. */
const DRAG_THRESHOLD_PX = 3;

interface TrackLaneProps {
  track: ArrangementTrack;
  state: ArrangementState;
  patterns: ReadonlyMap<string, LibraryPattern>;
  audible: boolean;
  stepWidth: number;
  width: number;
  dispatch: Dispatch<ArrangementAction>;
  onAddClip: (track: ArrangementTrack, start: number) => void;
  onEditPattern: (patternId: string) => void;
}

export function TrackLane({
  track,
  state,
  patterns,
  audible,
  stepWidth,
  width,
  dispatch,
  onAddClip,
  onEditPattern,
}: TrackLaneProps) {
  const drag = useRef<Drag | null>(null);
  const { snap, selectedIds } = state;
  const clips = state.clips.filter((c) => c.trackId === track.id);

  // Found by position, not by event target: a captured pointer retargets clicks to the lane.
  const clipAtX = (x: number) => {
    const step = x / stepWidth;
    return clips.find((c) => step >= c.start && step < c.start + c.length);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const x = pointerX(e);
    const clip = clipAtX(x);
    if (!clip) {
      dispatch({ type: 'select', id: null });
      return;
    }
    if (e.shiftKey) {
      dispatch({ type: 'toggleSelect', id: clip.id });
      return;
    }
    const inSelection = selectedIds.includes(clip.id);
    if (!inSelection) dispatch({ type: 'select', id: clip.id });
    const end = (clip.start + clip.length) * stepWidth;
    // On a sliver of a clip, leave some room to grab it for moving.
    const handle = Math.min(RESIZE_HANDLE_PX, (clip.length * stepWidth) / 3);
    drag.current =
      end - x <= handle
        ? { kind: 'resize', clip, grip: end - x }
        : {
            kind: 'move',
            grabbed: clip,
            origins: inSelection ? state.clips.filter((c) => selectedIds.includes(c.id)) : [clip],
            downX: x,
            moved: false,
          };
    capturePointer(e);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const x = pointerX(e);
    if (d.kind === 'move') {
      if (!d.moved && Math.abs(x - d.downX) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      const { start } = d.grabbed;
      const delta = snapRound(start + (x - d.downX) / stepWidth, snap) - start;
      dispatch({ type: 'moveClips', origins: d.origins, delta });
    } else {
      const { id, start } = d.clip;
      const firstEnd = snapFloor(start, snap) + snap; // the first grid line after the start
      const end = Math.max(firstEnd, snapRound((x + d.grip) / stepWidth, snap));
      dispatch({ type: 'resizeClip', id, length: end - start });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    // A plain click on one clip of a group selects just that clip.
    if (d?.kind === 'move' && !d.moved && d.origins.length > 1) dispatch({ type: 'select', id: d.grabbed.id });
    drag.current = null;
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    const x = pointerX(e);
    const clip = clipAtX(x);
    if (clip) onEditPattern(clip.patternId);
    else onAddClip(track, snapFloor(x / stepWidth, snap));
  };

  return (
    <div
      data-testid={`lane-${track.id}`}
      className={`relative border-b border-neutral-800 transition-opacity ${audible ? '' : 'opacity-40'}`}
      style={{ width, height: TRACK_HEIGHT }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    >
      {clips.map((clip) => {
        const pattern = patterns.get(clip.patternId);
        return (
          pattern && (
            <ClipView
              key={clip.id}
              clip={clip}
              pattern={pattern}
              selected={selectedIds.includes(clip.id)}
              stepWidth={stepWidth}
              onSelect={(id) => dispatch({ type: 'select', id })}
            />
          )
        );
      })}
    </div>
  );
}
