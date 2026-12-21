import type { MelodySongClip, Pattern, Song, SongClip } from '../engine';
import type { ArrangementState } from '../arrangement/arrangementState';
import type { LibraryPattern } from './projectState';

/**
 * Turn the arrangement into what the engine plays: look up each clip's
 * pattern id. Patterns are passed by reference, never copied, so many clips
 * of one pattern cost one pattern.
 */
export function buildSong(
  patterns: readonly LibraryPattern[],
  { tracks, clips }: Pick<ArrangementState, 'tracks' | 'clips'>,
): Song {
  const byId = new Map(patterns.map((p) => [p.id, p]));
  return {
    tracks: tracks.map(({ id, source, muted, soloed, volume }) => {
      const mix = { id, muted, soloed, volume };
      const drums: SongClip<Pattern>[] = [];
      const melody: MelodySongClip[] = [];
      for (const { trackId, patternId, start, length } of clips) {
        const pattern = byId.get(patternId);
        if (trackId !== id || pattern?.source !== source) continue;
        if (pattern.source === 'drums') drums.push({ start, length, content: pattern.content });
        else melody.push({ start, length, content: pattern.content, instrument: pattern.instrument });
      }
      return source === 'drums' ? { ...mix, source, clips: drums } : { ...mix, source, clips: melody };
    }),
  };
}
