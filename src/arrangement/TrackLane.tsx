import { useRef, useState, type Dispatch, type DragEvent, type MouseEvent, type PointerEvent } from 'react';
import type { LibraryPattern } from '../project/projectState';
import type { SoundTarget } from '../project/useSoundDrop';
import { isSoundDrag } from '../sounds/sound';
import {
  MAX_TRACKS,
  type ArrangementAction,
  type ArrangementClip,
  type ArrangementState,
  type ArrangementTrack,
} from './arrangementState';
import { ClipView } from './ClipView';
import { RESIZE_HANDLE_PX, TRACK_HEIGHT, snapFloor, snapRound } from './geometry';
import { patternDragType } from './patternDrag';
import type { LoadPeaks } from './RecordingPreview';
import { SoundDropMarker } from './SoundDropMarker';
import { capturePointer, isFileDrag, pointerX, pointerY } from '../ui/pointer';

/** What the pointer is doing between pointerdown and pointerup. */
type Drag =
  | {
      kind: 'move';
      grabbed: ArrangementClip;
      /** The selected clips as they were at pointerdown; they all move by one offset. */
      origins: ArrangementClip[];
      downX: number;
      downY: number;
      moved: boolean;
      /** Released now, the clips would go to a new track at `start`. */
      newTrack: NewTrackDrop | null;
    }
  /** `grip` is the distance from the pointer to the clip's end, so the edge doesn't jump. */
  | { kind: 'resize'; clip: ArrangementClip; grip: number };

/** Where a clip would land on a track that doesn't exist yet. */
export interface NewTrackDrop {
  start: number;
  length: number;
}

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
  /** Clips are being dragged below the last track, or (null) no longer are. */
  onNewTrackHover: (drop: NewTrackDrop | null) => void;
  /** Clips were dropped below the last track. */
  onMoveToNewTrack: (origins: readonly ArrangementClip[], delta: number, rows: number) => void;
  /** A clip was clicked, not dragged. */
  onOpenPattern: (patternId: string) => void;
  /** A pattern was dropped here from the browser. */
  onDropPattern: (track: ArrangementTrack, patternId: string, start: number) => void;
  /** A sound or an audio file was dropped here. */
  onDropSound: (target: SoundTarget, data: DataTransfer) => void;
  bpm: number;
  loadPeaks: LoadPeaks;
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
  onNewTrackHover,
  onMoveToNewTrack,
  onOpenPattern,
  onDropPattern,
  onDropSound,
  bpm,
  loadPeaks,
}: TrackLaneProps) {
  const drag = useRef<Drag | null>(null);
  const { snap, selectedIds } = state;
  const clips = state.clips.filter((c) => c.trackId === track.id);

  // Found by position, not by event target: a captured pointer retargets clicks to the lane.
  const clipAtX = (x: number) => {
    const step = x / stepWidth;
    return clips.find((c) => step >= c.start && step < c.start + c.length);
  };

  /** Select just this clip, even out of a group, and show its pattern. */
  const open = (clip: ArrangementClip) => {
    dispatch({ type: 'select', id: clip.id });
    onOpenPattern(clip.patternId);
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
            downY: pointerY(e),
            moved: false,
            newTrack: null,
          };
    capturePointer(e);
  };

  const sameKind = state.tracks.filter((t) => t.source === track.source);
  const dragDelta = (d: Extract<Drag, { kind: 'move' }>, x: number) =>
    snapRound(d.grabbed.start + (x - d.downX) / stepWidth, snap) - d.grabbed.start;

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const x = pointerX(e);
    if (d.kind === 'move') {
      const y = pointerY(e);
      if (!d.moved && Math.max(Math.abs(x - d.downX), Math.abs(y - d.downY)) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      const delta = dragDelta(d, x);
      // Every track is the same height, so the row follows from the distance to this one.
      const row = state.tracks.indexOf(track) + Math.floor(y / TRACK_HEIGHT);
      const canAdd = track.source === 'melody' && state.tracks.length < MAX_TRACKS;
      const newTrack = canAdd && row >= state.tracks.length ? { start: Math.max(0, d.grabbed.start + delta), length: d.grabbed.length } : null;
      if (newTrack?.start !== d.newTrack?.start) onNewTrackHover(newTrack);
      d.newTrack = newTrack;
      if (newTrack) return; // the clips stay where they are until the drop
      const rows = sameKind.indexOf(state.tracks[row] ?? track) - sameKind.indexOf(track);
      // Over a track of another kind, the clips stay on the last one they could be on.
      if (state.tracks[row] && !sameKind.includes(state.tracks[row])) return;
      dispatch({ type: 'moveClips', origins: d.origins, delta, rows });
    } else {
      const { id, start } = d.clip;
      const firstEnd = snapFloor(start, snap) + snap; // the first grid line after the start
      const end = Math.max(firstEnd, snapRound((x + d.grip) / stepWidth, snap));
      dispatch({ type: 'resizeClip', id, length: end - start });
    }
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind !== 'move') return;
    if (!d.moved) open(d.grabbed);
    if (!d.newTrack) return;
    onNewTrackHover(null);
    if (e.type === 'pointercancel') return;
    onMoveToNewTrack(d.origins, d.newTrack.start - d.grabbed.start, sameKind.length - sameKind.indexOf(track));
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    const x = pointerX(e);
    if (!clipAtX(x)) onAddClip(track, snapFloor(x / stepWidth, snap));
  };

  const [soundOver, setSoundOver] = useState<SoundTarget | null>(null);
  /** What a sound dropped here would do. Null where it can't go. */
  const soundTarget = (e: DragEvent<HTMLDivElement>): SoundTarget | null => {
    if (track.source !== 'melody' || !(isSoundDrag(e.dataTransfer) || isFileDrag(e))) return null;
    const x = pointerX(e);
    const clip = clipAtX(x);
    if (!clip) return { kind: 'space', trackId: track.id, start: snapFloor(x / stepWidth, snap) };
    return patterns.get(clip.patternId)?.source === 'melody' ? { kind: 'melody', patternId: clip.patternId } : null;
  };
  const showSoundOver = (target: SoundTarget | null) => {
    if (JSON.stringify(target) !== JSON.stringify(soundOver)) setSoundOver(target);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    const target = soundTarget(e);
    showSoundOver(target);
    if (target) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    // Only patterns this track can play; anything else keeps the "no drop" cursor.
    if (!e.dataTransfer.types.includes(patternDragType(track.source))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const target = soundTarget(e);
    showSoundOver(null);
    if (target) {
      e.preventDefault();
      onDropSound(target, e.dataTransfer);
      return;
    }
    const patternId = e.dataTransfer.getData(patternDragType(track.source));
    if (!patternId) return;
    e.preventDefault();
    onDropPattern(track, patternId, snapFloor(pointerX(e) / stepWidth, snap));
  };

  return (
    <div
      data-testid={`lane-${track.id}`}
      className={`relative border-b border-edge transition-opacity ${audible ? '' : 'opacity-40'}`}
      style={{ width, height: TRACK_HEIGHT }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) showSoundOver(null);
      }}
    >
      {soundOver?.kind === 'space' && <SoundDropMarker start={soundOver.start} stepWidth={stepWidth} />}
      {clips.map((clip) => {
        const pattern = patterns.get(clip.patternId);
        const target = soundOver?.kind === 'melody' && soundOver.patternId === clip.patternId;
        return (
          pattern && (
            <ClipView
              key={clip.id}
              dropLabel={target ? `Play ${pattern.name} with this sound` : undefined}
              clip={clip}
              pattern={pattern}
              selected={selectedIds.includes(clip.id)}
              stepWidth={stepWidth}
              bpm={bpm}
              loadPeaks={loadPeaks}
              onOpen={open}
            />
          )
        );
      })}
    </div>
  );
}
