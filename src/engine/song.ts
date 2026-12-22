import type { InstrumentConfig } from './instrumentConfig';
import { notesAtStep, type MelodyClip, type Note } from './melody';
import { instrumentsAtStep, type InstrumentId, type Pattern } from './pattern';

/**
 * A song: tracks of clips on one timeline, as the engine plays it.
 *
 * Time is in steps, like everything else the scheduler counts, so a song has
 * no notion of seconds and a tempo change can't move a clip off the grid.
 * Clips point at their pattern by reference; two clips of the same pattern
 * share one object.
 *
 * Plain data and pure functions: no Web Audio, no React.
 */

/** Which of the engine's sound sources a track plays through. */
export type TrackSource = 'drums' | 'melody';

export interface SongClip<Content> {
  /** First step on the timeline. */
  start: number;
  /** Length in steps. Longer than the pattern repeats it; shorter cuts it off. */
  length: number;
  /** Step of the pattern the clip begins at. Any whole number: patterns repeat both ways. */
  offset?: number;
  content: Content;
}

/** A melody and the instrument that plays it. */
export interface MelodySongClip extends SongClip<MelodyClip> {
  instrument: InstrumentConfig;
  /** The mixer channel of this melody, if it doesn't use its track's. */
  channelId?: string;
}

/** A recording on the timeline. It plays once, and is cut at the end of the clip. */
export interface AudioSongClip {
  id: string;
  start: number;
  length: number;
  /** Where in the recording the clip begins, in steps. Below 0, the clip begins with silence. */
  offset?: number;
  /** Any address SampleLibrary can load. */
  sample: string;
}

interface SongTrackBase {
  id: string;
  /** Its clips are silent, whichever mixer channels they go to. */
  muted: boolean;
  /** The mixer channel it plays through. The Master if left out. */
  channelId?: string;
}

/**
 * There can be any number of melody tracks: each has its own copy of the
 * instruments its clips use. The drum sounds exist once, so there is at most one drum track.
 */
export type SongTrack = SongTrackBase &
  (
    | {
        source: 'drums';
        clips: readonly SongClip<Pattern>[];
        /** Mixer channels of the drum sounds that don't use the track's. */
        routes?: Readonly<Record<InstrumentId, string>>;
      }
    | { source: 'melody'; clips: readonly MelodySongClip[]; recordings?: readonly AudioSongClip[] }
  );

export interface Song {
  tracks: readonly SongTrack[];
}

/** A half-open range of steps: `start` plays, `end` doesn't. */
export interface LoopRange {
  start: number;
  end: number;
}

/** The step where the last clip ends; 0 for an empty song. */
export function songLength(song: Song): number {
  let end = 0;
  for (const track of song.tracks) {
    for (const clip of track.clips) end = Math.max(end, clip.start + clip.length);
    if (track.source === 'melody') for (const r of track.recordings ?? []) end = Math.max(end, r.start + r.length);
  }
  return end;
}

/**
 * Move a timeline position forward by `delta` steps. Crossing the loop's end
 * wraps to its start. Playback that begins at or after the loop's end is
 * outside the loop and just carries on.
 */
export function advancePosition(position: number, delta: number, loop: LoopRange | null): number {
  const next = position + delta;
  if (!loop || position >= loop.end || next < loop.end) return next;
  return loop.start + ((next - loop.end) % (loop.end - loop.start));
}

export interface SongNote {
  /** The track that plays it. */
  trackId: string;
  instrumentId: string;
  note: Note;
  /** Where in the step the note starts: 0 <= offset < 1. */
  offset: number;
  /** Length in steps, cut at the end of the clip (and of the loop, if any). */
  duration: number;
}

export interface SongEvents {
  hits: InstrumentId[];
  notes: SongNote[];
}

/** Everything that starts at timeline step `position`. Notes never sound past `limit`. */
export function songEventsAtStep(song: Song, position: number, limit = Infinity): SongEvents {
  const events: SongEvents = { hits: [], notes: [] };
  for (const track of song.tracks) {
    if (track.source === 'drums') {
      for (const clip of track.clips) {
        if (covers(clip, position)) events.hits.push(...instrumentsAtStep(clip.content, patternStep(clip, position)));
      }
    } else {
      for (const clip of track.clips) {
        if (!covers(clip, position)) continue;
        const end = Math.min(clip.start + clip.length, limit);
        for (const { note, offset } of notesAtStep(clip.content, patternStep(clip, position))) {
          const duration = Math.min(note.duration, end - position - offset);
          if (duration > 0) events.notes.push({ trackId: track.id, instrumentId: clip.instrument.id, note, offset, duration });
        }
      }
    }
  }
  return events;
}

/** The step of its pattern a clip plays at `position`. */
function patternStep({ start, offset = 0, content }: SongClip<{ length: number }>, position: number): number {
  const step = (position - start + offset) % content.length;
  return step < 0 ? step + content.length : step;
}

export function covers(clip: { start: number; length: number }, position: number): boolean {
  return position >= clip.start && position < clip.start + clip.length;
}
