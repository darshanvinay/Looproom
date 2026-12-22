import type { InstrumentId, AudioSongClip, MelodySongClip, Pattern, Song, SongClip } from '../engine';
import type { ArrangementState } from '../arrangement/arrangementState';
import { trackSourceOf, type LibraryPattern } from './projectState';

/**
 * Turn the arrangement into what the engine plays: look up each clip's
 * pattern id. Patterns are passed by reference, never copied, so many clips
 * of one pattern cost one pattern.
 */
export function buildSong(
  patterns: readonly LibraryPattern[],
  { tracks, clips }: Pick<ArrangementState, 'tracks' | 'clips'>,
  drumRoutes: Readonly<Record<InstrumentId, string>>,
): Song {
  const byId = new Map(patterns.map((p) => [p.id, p]));
  return {
    tracks: tracks.map(({ id, source, muted, channelId }) => {
      const base = { id, muted, channelId };
      const drums: SongClip<Pattern>[] = [];
      const melody: MelodySongClip[] = [];
      const recordings: AudioSongClip[] = [];
      for (const { id: clipId, trackId, patternId, start, length, offset, muted } of clips) {
        const pattern = byId.get(patternId);
        if (muted || trackId !== id || !pattern || trackSourceOf(pattern) !== source) continue;
        if (pattern.source === 'drums') drums.push({ start, length, offset, content: pattern.content });
        else if (pattern.source === 'audio') recordings.push({ id: clipId, start, length, offset, sample: pattern.content.sample });
        else melody.push({ start, length, offset, content: pattern.content, instrument: pattern.instrument, channelId: pattern.channelId });
      }
      return source === 'drums' ? { ...base, source, clips: drums, routes: drumRoutes } : { ...base, source, clips: melody, recordings };
    }),
  };
}
