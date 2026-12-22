import { useRef, useState, type Dispatch, type PointerEvent } from 'react';
import type { TrackSource } from '../engine';
import type { LibraryPattern } from '../project/projectState';
import { pointsBetween, type GridPoint } from '../ui/dragPoints';
import { capturePointer, pointerX, pointerY } from '../ui/pointer';
import { movesThings, type ToolId } from '../ui/tools';
import {
  MAX_TRACKS,
  newClipId,
  type ArrangementAction,
  type ArrangementClip,
  type ArrangementState,
  type ArrangementTrack,
} from './arrangementState';
import { RESIZE_HANDLE_PX, TRACK_HEIGHT, snapFloor, snapRound } from './geometry';

/** Where clips would land on a track that doesn't exist yet. */
export interface NewTrackDrop {
  start: number;
  length: number;
}

/** Drawn over the tracks while a tool is used. */
export type ToolOverlay =
  | { kind: 'marquee'; from: GridPoint; to: GridPoint }
  /** Whole rows, both included. */
  | { kind: 'slice'; step: number; firstRow: number; lastRow: number };

/** What the pointer is doing between pointerdown and pointerup. `row` is the track it went down on. */
type Drag = { row: number } & (
  | {
      kind: 'move';
      grabbed: ArrangementClip;
      /** The selected clips as they were at pointerdown; they all move by one offset. */
      origins: ArrangementClip[];
      downX: number;
      downY: number;
      moved: boolean;
      /** Tracks down from where they were, counting those of the same kind. */
      rows: number;
      /** Released now, the clips would go to a new track at `start`. */
      newTrack: NewTrackDrop | null;
    }
  /** `grip` is the distance from the pointer to the edge, so the edge doesn't jump. */
  | { kind: 'resize'; edge: 'start' | 'end'; grabbed: ArrangementClip; origins: ArrangementClip[]; grip: number }
  | { kind: 'marquee'; from: GridPoint; downX: number; downY: number; moved: boolean; keep: readonly string[] }
  | { kind: 'draw'; clip: ArrangementClip; downX: number; stretched: boolean }
  /** Copies go every `length` steps from `start`, whichever way the pointer goes. */
  | { kind: 'paint'; start: number; last: GridPoint }
  | { kind: 'slice'; step: number; from: number }
  | { kind: 'delete'; last: GridPoint }
  | { kind: 'mute'; last: GridPoint; muted: boolean }
  | { kind: 'slip'; origins: ArrangementClip[]; downX: number; whole: boolean }
);

/** Movement below this is a click, so selecting a clip never nudges it. */
const DRAG_THRESHOLD_PX = 3;

interface Options {
  tool: ToolId;
  state: ArrangementState;
  patterns: ReadonlyMap<string, LibraryPattern>;
  stepWidth: number;
  dispatch: Dispatch<ArrangementAction>;
  /** What Pencil and Paint put on a track of this kind, and how long it is. */
  brush: (source: TrackSource) => { patternId: string; length: number } | null;
  /** A clip was opened: show its pattern. */
  onOpenPattern: (patternId: string) => void;
  /** Clips were dropped below the last track. */
  onMoveToNewTrack: (origins: readonly ArrangementClip[], delta: number, rows: number) => void;
}

/** The playlist's tools: turns what the pointer does on a track into edits. */
export function useTimelineTools(options: Options) {
  const { tool, state, patterns, stepWidth, dispatch, brush, onOpenPattern, onMoveToNewTrack } = options;
  const { tracks, clips, snap, selectedIds } = state;
  const drag = useRef<Drag | null>(null);
  const [overlay, setOverlay] = useState<ToolOverlay | null>(null);
  const [newTrackDrop, setNewTrackDrop] = useState<NewTrackDrop | null>(null);

  // By position, not by event target: a captured pointer sends everything to the lane it went down on.
  const clipAt = ({ step, row }: GridPoint) => {
    const track = tracks[Math.floor(row)];
    return clips.find((c) => c.trackId === track?.id && step >= c.start && step < c.start + c.length);
  };
  const pointAt = (e: PointerEvent<HTMLElement>, row: number): GridPoint => ({
    step: Math.max(0, pointerX(e) / stepWidth),
    row: row + pointerY(e) / TRACK_HEIGHT,
  });
  const sweep = (from: GridPoint, to: GridPoint) => pointsBetween(from, to, stepWidth / 4);
  const clipsOn = (points: readonly GridPoint[]) => [...new Set(points.map(clipAt).filter((c) => c !== undefined))];

  /** Select just this clip, even out of a group, and show its pattern. */
  const open = (clip: ArrangementClip) => {
    dispatch({ type: 'select', id: clip.id });
    onOpenPattern(clip.patternId);
  };

  const eraseAt = (points: readonly GridPoint[]) => {
    const ids = clipsOn(points).map((c) => c.id);
    if (ids.length > 0) dispatch({ type: 'deleteClips', ids });
  };
  const muteAt = (points: readonly GridPoint[], muted: boolean) => {
    const ids = clipsOn(points).map((c) => c.id);
    if (ids.length > 0) dispatch({ type: 'setClipsMuted', ids, muted });
  };
  const paintAt = (points: readonly GridPoint[], start: number) => {
    const wanted = new Map<string, ArrangementClip>();
    for (const { step, row } of points) {
      const track = tracks[Math.floor(row)];
      const pattern = track && brush(track.source);
      if (!pattern) continue;
      const at = start + Math.floor((step - start) / pattern.length) * pattern.length;
      const key = `${track.id} ${at}`;
      if (!wanted.has(key)) wanted.set(key, { id: newClipId(), trackId: track.id, start: at, ...pattern });
    }
    if (wanted.size > 0) dispatch({ type: 'paintClips', clips: [...wanted.values()] });
  };

  /** Take hold of a clip, to move it or to resize it at an edge. */
  const grab = (e: PointerEvent<HTMLElement>, clip: ArrangementClip, row: number): Drag => {
    const inSelection = selectedIds.includes(clip.id);
    if (!inSelection) dispatch({ type: 'select', id: clip.id });
    const origins = inSelection ? clips.filter((c) => selectedIds.includes(c.id)) : [clip];
    const x = pointerX(e);
    const left = clip.start * stepWidth;
    const right = (clip.start + clip.length) * stepWidth;
    // On a sliver of a clip, leave some room to grab it for moving.
    const handle = Math.min(RESIZE_HANDLE_PX, (right - left) / 3);
    if (right - x <= handle) return { kind: 'resize', row, edge: 'end', grabbed: clip, origins, grip: right - x };
    if (x - left < handle) return { kind: 'resize', row, edge: 'start', grabbed: clip, origins, grip: left - x };
    return { kind: 'move', row, grabbed: clip, origins, downX: x, downY: pointerY(e), moved: false, rows: 0, newTrack: null };
  };

  const begin = (track: ArrangementTrack, e: PointerEvent<HTMLElement>): Drag | null => {
    const row = tracks.indexOf(track);
    const at = pointAt(e, row);
    // Rows by the track that was pressed; the position within it doesn't matter.
    const on = { step: at.step, row };
    const clip = clipAt(on);
    if (movesThings(tool) && clip) {
      if (!e.shiftKey) return grab(e, clip, row);
      dispatch({ type: 'toggleSelect', id: clip.id });
      return null;
    }
    switch (tool) {
      case 'select':
        if (!e.shiftKey) dispatch({ type: 'select', id: null });
        return { kind: 'marquee', row, from: at, downX: pointerX(e), downY: pointerY(e), moved: false, keep: e.shiftKey ? selectedIds : [] };
      case 'pencil': {
        const pattern = brush(track.source);
        if (!pattern || e.shiftKey) return null;
        const drawn = { id: newClipId(), trackId: track.id, start: snapFloor(at.step, snap), ...pattern };
        dispatch({ type: 'drawClip', clip: drawn });
        return { kind: 'draw', row, clip: drawn, downX: pointerX(e), stretched: false };
      }
      case 'paint': {
        const start = snapFloor(at.step, snap);
        paintAt([on], start);
        return { kind: 'paint', row, start, last: on };
      }
      case 'slice': {
        const step = snapRound(at.step, snap);
        setOverlay({ kind: 'slice', step, firstRow: row, lastRow: row });
        return { kind: 'slice', row, step, from: row };
      }
      case 'delete':
        eraseAt([on]);
        return { kind: 'delete', row, last: on };
      case 'mute': {
        // What happens to the first clip happens to the rest.
        const muted = clip ? !clip.muted : true;
        muteAt([on], muted);
        return { kind: 'mute', row, last: on, muted };
      }
      case 'slip': {
        if (!clip) return null;
        const inSelection = selectedIds.includes(clip.id);
        if (!inSelection) dispatch({ type: 'select', id: clip.id });
        const origins = inSelection ? clips.filter((c) => selectedIds.includes(c.id)) : [clip];
        // Notes and drum hits stay on the sixteenths; a recording may need less than one.
        const whole = origins.some((c) => patterns.get(c.patternId)?.source !== 'audio');
        return { kind: 'slip', row, origins, downX: pointerX(e), whole };
      }
    }
  };

  const onPointerDown = (track: ArrangementTrack, e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    drag.current = begin(track, e);
    if (drag.current) capturePointer(e);
  };

  const move = (d: Extract<Drag, { kind: 'move' }>, x: number, y: number) => {
    if (!d.moved && Math.max(Math.abs(x - d.downX), Math.abs(y - d.downY)) < DRAG_THRESHOLD_PX) return;
    d.moved = true;
    const { source } = tracks[d.row]!;
    const sameKind = tracks.filter((t) => t.source === source);
    const delta = snapRound(d.grabbed.start + (x - d.downX) / stepWidth, snap) - d.grabbed.start;
    // Every track is the same height, so the row follows from the distance to the first one.
    const row = d.row + Math.floor(y / TRACK_HEIGHT);
    const canAdd = source === 'melody' && tracks.length < MAX_TRACKS;
    const newTrack = canAdd && row >= tracks.length ? { start: Math.max(0, d.grabbed.start + delta), length: d.grabbed.length } : null;
    if (newTrack?.start !== d.newTrack?.start) setNewTrackDrop(newTrack);
    d.newTrack = newTrack;
    if (newTrack) return; // the clips stay where they are until the drop
    // Over a track of another kind, the clips stay on the last one they could be on.
    const over = tracks[row];
    if (over && over.source === source) d.rows = sameKind.indexOf(over) - sameKind.indexOf(tracks[d.row]!);
    dispatch({ type: 'moveClips', origins: d.origins, delta, rows: d.rows });
  };

  const resize = ({ edge, grabbed, origins, grip }: Extract<Drag, { kind: 'resize' }>, x: number) => {
    const { start, length } = grabbed;
    const end = start + length;
    const to = snapRound((x + grip) / stepWidth, snap);
    // At least up to the grid line nearest the other edge.
    const delta =
      edge === 'end' ? Math.max(snapFloor(start, snap) + snap, to) - end : Math.min(Math.ceil(end / snap) * snap - snap, to) - start;
    dispatch({ type: 'resizeClips', origins, edge, delta });
  };

  const onPointerMove = (track: ArrangementTrack, e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) {
      if (tool !== 'slice') return;
      // Show where a click would cut.
      const row = tracks.indexOf(track);
      const step = snapRound(pointerX(e) / stepWidth, snap);
      setOverlay((o) => (o?.kind === 'slice' && o.step === step && o.firstRow === row ? o : { kind: 'slice', step, firstRow: row, lastRow: row }));
      return;
    }
    const x = pointerX(e);
    const at = pointAt(e, d.row);
    switch (d.kind) {
      case 'move':
        move(d, x, pointerY(e));
        break;
      case 'resize':
        resize(d, x);
        break;
      case 'marquee': {
        if (!d.moved && Math.max(Math.abs(x - d.downX), Math.abs(pointerY(e) - d.downY)) < DRAG_THRESHOLD_PX) return;
        d.moved = true;
        setOverlay({ kind: 'marquee', from: d.from, to: at });
        const [firstRow, lastRow] = [d.from.row, at.row].sort((a, b) => a - b) as [number, number];
        const [start, end] = [d.from.step, at.step].sort((a, b) => a - b) as [number, number];
        const inside = clips.filter((c) => {
          const row = tracks.findIndex((t) => t.id === c.trackId);
          return row + 1 > firstRow && row <= lastRow && c.start < end && c.start + c.length > start;
        });
        dispatch({ type: 'selectMany', ids: [...d.keep, ...inside.map((c) => c.id)] });
        break;
      }
      case 'draw': {
        // A plain click keeps the pattern's length; dragging draws the length.
        if (!d.stretched && Math.abs(x - d.downX) < DRAG_THRESHOLD_PX) return;
        d.stretched = true;
        // Nothing was drawn if another clip was in the way.
        const drawn = clips.find((c) => c.id === d.clip.id);
        if (!drawn) return;
        const length = Math.max(snap, Math.ceil(at.step / snap) * snap - drawn.start);
        dispatch({ type: 'resizeClips', origins: [drawn], edge: 'end', delta: length - drawn.length });
        break;
      }
      case 'paint':
        paintAt(sweep(d.last, at), d.start);
        d.last = at;
        break;
      case 'slice': {
        const row = Math.min(tracks.length - 1, Math.max(0, Math.floor(at.row)));
        setOverlay({ kind: 'slice', step: d.step, firstRow: Math.min(d.from, row), lastRow: Math.max(d.from, row) });
        break;
      }
      case 'delete':
        eraseAt(sweep(d.last, at));
        d.last = at;
        break;
      case 'mute':
        muteAt(sweep(d.last, at), d.muted);
        d.last = at;
        break;
      case 'slip': {
        const delta = (x - d.downX) / stepWidth;
        dispatch({ type: 'slipClips', origins: d.origins, delta: d.whole ? Math.round(delta) : delta });
        break;
      }
    }
  };

  const onPointerUp = (_track: ArrangementTrack, e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    setNewTrackDrop(null);
    setOverlay(null);
    if (!d || e.type === 'pointercancel') return;
    if (d.kind === 'slice') {
      const row = Math.min(tracks.length - 1, Math.max(0, Math.floor(pointAt(e, d.row).row)));
      const [first, last] = [Math.min(d.from, row), Math.max(d.from, row)];
      const cuts = clips
        .filter((c) => {
          const at = tracks.findIndex((t) => t.id === c.trackId);
          return at >= first && at <= last && c.start < d.step && d.step < c.start + c.length;
        })
        .map((c) => ({ id: c.id, newId: newClipId() }));
      if (cuts.length > 0) dispatch({ type: 'sliceClips', cuts, at: d.step });
    } else if (d.kind === 'move') {
      // A click picks one clip out of a selected group.
      if (!d.moved && tool === 'select') dispatch({ type: 'select', id: d.grabbed.id });
      if (!d.newTrack) return;
      const sameKind = tracks.filter((t) => t.source === tracks[d.row]!.source);
      onMoveToNewTrack(d.origins, d.newTrack.start - d.grabbed.start, sameKind.length - sameKind.indexOf(tracks[d.row]!));
    }
  };

  const onPointerLeave = () => {
    if (!drag.current) setOverlay(null);
  };

  return { overlay, newTrackDrop, open, clipAt, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerLeave } };
}
