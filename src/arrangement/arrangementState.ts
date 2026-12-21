import type { LoopRange, TrackMix, TrackSource } from '../engine';
import { STEPS_PER_BAR } from '../pianoRoll/pianoRollState';

/**
 * Everything the arrangement edits, as plain data. Pure reducer: no React, no
 * Web Audio. Positions and lengths are whole steps (sixteenths).
 *
 * One rule keeps the rest simple: clips on the same track never overlap. Every
 * action either keeps that true or leaves the state unchanged.
 */

export interface ArrangementTrack extends TrackMix {
  id: string;
  name: string;
  source: TrackSource;
}

/** A placement of a pattern on a track. It refers to the pattern by id and holds no notes. */
export interface ArrangementClip {
  id: string;
  trackId: string;
  patternId: string;
  start: number;
  length: number;
}

export interface ArrangementState {
  tracks: readonly ArrangementTrack[];
  clips: readonly ArrangementClip[];
  selectedIds: readonly string[];
  loop: LoopRange & { enabled: boolean };
  /** Where Play starts, in steps. */
  cursor: number;
  /** Grid that edits snap to, in steps. */
  snap: number;
  /** Zoom: width of one bar in pixels. */
  barWidth: number;
}

export type ArrangementAction =
  /** Lands at the first free space at or after `clip.start`. */
  | { type: 'addClip'; clip: ArrangementClip }
  /** `origins` are the clips as they were when the drag began. */
  | { type: 'moveClips'; origins: readonly ArrangementClip[]; delta: number }
  | { type: 'resizeClip'; id: string; length: number }
  /** `newIds[i]` becomes the id of the copy of `ids[i]`. */
  | { type: 'duplicateClips'; ids: readonly string[]; newIds: readonly string[] }
  | { type: 'deleteClips'; ids: readonly string[] }
  | { type: 'select'; id: string | null }
  | { type: 'toggleSelect'; id: string }
  | { type: 'setTrackMix'; trackId: string; mix: Partial<TrackMix> }
  | { type: 'setLoopRange'; start: number; end: number }
  | { type: 'setLoopEnabled'; enabled: boolean }
  | { type: 'setCursor'; step: number }
  | { type: 'setSnap'; snap: number }
  | { type: 'setBarWidth'; barWidth: number };

export const SNAP_OPTIONS = [
  { label: 'Bar', steps: STEPS_PER_BAR },
  { label: 'Beat', steps: STEPS_PER_BAR / 4 },
  { label: '1/16', steps: 1 },
] as const;

/** Bar widths the zoom buttons step through. */
export const ZOOM_LEVELS = [24, 32, 48, 64, 96, 128, 192, 256, 384] as const;
export const MAX_BARS = 500;
export const MAX_STEPS = MAX_BARS * STEPS_PER_BAR;

/** The tracks a project starts with. Another instrument is another entry here plus its engine source. */
export const DEFAULT_TRACKS: readonly ArrangementTrack[] = [
  { id: 'drums', name: 'Drums', source: 'drums', muted: false, soloed: false, volume: 1 },
  { id: 'melody', name: 'Melody', source: 'melody', muted: false, soloed: false, volume: 1 },
];

export function createInitialArrangement(): ArrangementState {
  return {
    tracks: DEFAULT_TRACKS,
    clips: [],
    selectedIds: [],
    loop: { enabled: false, start: 0, end: 4 * STEPS_PER_BAR },
    cursor: 0,
    snap: STEPS_PER_BAR,
    barWidth: 96,
  };
}

let idCounter = 0;
/** Fresh clip id. Generated outside the reducer so it stays pure. */
export function newClipId(): string {
  idCounter += 1;
  return `clip-${Date.now().toString(36)}-${idCounter}`;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const endOf = (clip: ArrangementClip) => clip.start + clip.length;
const overlaps = (a: ArrangementClip, b: ArrangementClip) =>
  a.trackId === b.trackId && a.start < endOf(b) && b.start < endOf(a);

export function arrangementEnd(clips: readonly ArrangementClip[]): number {
  return clips.reduce((end, clip) => Math.max(end, endOf(clip)), 0);
}

/** Smallest shift >= `delta` at which none of `moving` overlaps any of `others`. */
function firstFreeShift(moving: readonly ArrangementClip[], others: readonly ArrangementClip[], delta: number): number {
  let shift = delta;
  for (;;) {
    let pushed = false;
    for (const clip of moving) {
      const blocker = others.find((o) => overlaps({ ...clip, start: clip.start + shift }, o));
      if (blocker) {
        shift = endOf(blocker) - clip.start; // always further right, so this ends
        pushed = true;
      }
    }
    if (!pushed) return shift;
  }
}

export function arrangementReducer(state: ArrangementState, action: ArrangementAction): ArrangementState {
  switch (action.type) {
    case 'addClip': {
      const { clip } = action;
      if (state.clips.some((c) => c.id === clip.id) || !state.tracks.some((t) => t.id === clip.trackId)) return state;
      const wanted = { ...clip, start: Math.max(0, Math.round(clip.start)), length: Math.max(1, Math.round(clip.length)) };
      const placed = { ...wanted, start: wanted.start + firstFreeShift([wanted], state.clips, 0) };
      if (endOf(placed) > MAX_STEPS) return state;
      return { ...state, clips: [...state.clips, placed], selectedIds: [placed.id] };
    }
    case 'moveClips': {
      const origins = action.origins.filter((o) => state.clips.some((c) => c.id === o.id));
      if (origins.length === 0) return state;
      // Clamp the shared offset, so a group keeps its spacing at the edges.
      const minStart = Math.min(...origins.map((o) => o.start));
      const delta = clamp(Math.round(action.delta), -minStart, MAX_STEPS - arrangementEnd(origins));
      const moved = new Map(origins.map((o) => [o.id, { ...o, start: o.start + delta }]));
      const others = state.clips.filter((c) => !moved.has(c.id));
      // Blocked by another clip: stay at the last position that fitted.
      if ([...moved.values()].some((m) => others.some((o) => overlaps(m, o)))) return state;
      if (state.clips.every((c) => (moved.get(c.id)?.start ?? c.start) === c.start)) return state;
      return { ...state, clips: state.clips.map((c) => (moved.has(c.id) ? { ...c, start: moved.get(c.id)!.start } : c)) };
    }
    case 'resizeClip': {
      const clip = state.clips.find((c) => c.id === action.id);
      if (!clip) return state;
      const nextStart = Math.min(
        MAX_STEPS,
        ...state.clips.filter((c) => c.trackId === clip.trackId && c.start > clip.start).map((c) => c.start),
      );
      const length = clamp(Math.round(action.length), 1, nextStart - clip.start);
      if (length === clip.length) return state;
      return { ...state, clips: state.clips.map((c) => (c === clip ? { ...c, length } : c)) };
    }
    case 'duplicateClips': {
      const copies: ArrangementClip[] = [];
      action.ids.forEach((id, i) => {
        const source = state.clips.find((c) => c.id === id);
        const newId = action.newIds[i];
        if (source && newId) copies.push({ ...source, id: newId });
      });
      if (copies.length === 0) return state;
      // Right after the originals, or the first place the whole group fits.
      const span = arrangementEnd(copies) - Math.min(...copies.map((c) => c.start));
      const shift = firstFreeShift(copies, state.clips, span);
      const placed = copies.map((c) => ({ ...c, start: c.start + shift }));
      if (arrangementEnd(placed) > MAX_STEPS) return state;
      return { ...state, clips: [...state.clips, ...placed], selectedIds: placed.map((c) => c.id) };
    }
    case 'deleteClips': {
      const clips = state.clips.filter((c) => !action.ids.includes(c.id));
      if (clips.length === state.clips.length) return state;
      return { ...state, clips, selectedIds: state.selectedIds.filter((id) => !action.ids.includes(id)) };
    }
    case 'select':
      if (action.id === null) return state.selectedIds.length === 0 ? state : { ...state, selectedIds: [] };
      if (!state.clips.some((c) => c.id === action.id)) return state;
      return { ...state, selectedIds: [action.id] };
    case 'toggleSelect': {
      if (!state.clips.some((c) => c.id === action.id)) return state;
      const selectedIds = state.selectedIds.includes(action.id)
        ? state.selectedIds.filter((id) => id !== action.id)
        : [...state.selectedIds, action.id];
      return { ...state, selectedIds };
    }
    case 'setTrackMix': {
      const { mix } = action;
      if (mix.volume !== undefined && !Number.isFinite(mix.volume)) return state;
      const next = mix.volume === undefined ? mix : { ...mix, volume: clamp(mix.volume, 0, 1) };
      return { ...state, tracks: state.tracks.map((t) => (t.id === action.trackId ? { ...t, ...next } : t)) };
    }
    case 'setLoopRange': {
      const start = clamp(Math.round(Math.min(action.start, action.end)), 0, MAX_STEPS - 1);
      const end = clamp(Math.round(Math.max(action.start, action.end)), start + 1, MAX_STEPS);
      return { ...state, loop: { enabled: true, start, end } };
    }
    case 'setLoopEnabled':
      return { ...state, loop: { ...state.loop, enabled: action.enabled } };
    case 'setCursor':
      return { ...state, cursor: clamp(Math.round(action.step), 0, MAX_STEPS) };
    case 'setSnap':
      return SNAP_OPTIONS.some((o) => o.steps === action.snap) ? { ...state, snap: action.snap } : state;
    case 'setBarWidth':
      return { ...state, barWidth: clamp(action.barWidth, ZOOM_LEVELS[0], ZOOM_LEVELS.at(-1)!) };
  }
}
