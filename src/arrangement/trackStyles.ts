import type { LibraryPattern } from '../project/projectState';

/** Tailwind classes that colour a track and its clips. */
export const TRACK_STYLES: Record<LibraryPattern['source'], { solid: string; border: string; marks: string }> = {
  drums: { solid: 'bg-drums', border: 'border-drums', marks: 'fill-drums' },
  melody: { solid: 'bg-melody', border: 'border-melody', marks: 'fill-melody' },
  audio: { solid: 'bg-audio', border: 'border-audio', marks: 'fill-audio' },
};
