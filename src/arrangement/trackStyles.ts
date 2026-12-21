import type { TrackSource } from '../engine';

/** Tailwind classes that colour a track and its clips. */
export const TRACK_STYLES: Record<TrackSource, { stripe: string; clip: string; ink: string }> = {
  drums: { stripe: 'bg-sky-400', clip: 'bg-sky-600', ink: 'fill-sky-100' },
  melody: { stripe: 'bg-violet-400', clip: 'bg-violet-600', ink: 'fill-violet-100' },
};
