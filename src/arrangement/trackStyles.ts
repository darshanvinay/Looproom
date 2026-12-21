import type { TrackSource } from '../engine';

/** Tailwind classes that colour a track and its clips. */
export const TRACK_STYLES: Record<TrackSource, { solid: string; border: string; marks: string }> = {
  drums: { solid: 'bg-drums', border: 'border-drums', marks: 'fill-drums' },
  melody: { solid: 'bg-melody', border: 'border-melody', marks: 'fill-melody' },
};
