import { MASTER_ID } from '../engine';
import type { ProjectState } from '../project/projectState';
import { INSTRUMENTS } from '../sequencer/instruments';

/** What plays through which channel, read from the project. Pure functions. */

/** Something that can be sent to a channel. */
export type RouteSource = { kind: 'track' | 'melody' | 'drum'; id: string };

export interface RoutedSource {
  source: RouteSource;
  name: string;
  /** The channel it goes to. Null for a melody or drum sound that goes where its track goes. */
  channelId: string | null;
  /** A track that is muted on the playlist. */
  muted: boolean;
}

/** Every track, then the melodies and drum sounds, with where each one goes. */
export function routedSources({ patterns, arrangement, mixer }: ProjectState): RoutedSource[] {
  return [
    ...arrangement.tracks.map(
      ({ id, name, channelId, muted }): RoutedSource => ({ source: { kind: 'track', id }, name, channelId, muted }),
    ),
    ...INSTRUMENTS.map(
      ({ id, label }): RoutedSource => ({ source: { kind: 'drum', id }, name: label, channelId: mixer.drumRoutes[id] ?? null, muted: false }),
    ),
    ...patterns.flatMap((p): RoutedSource[] =>
      p.source === 'melody'
        ? [{ source: { kind: 'melody', id: p.id }, name: p.name, channelId: p.channelId ?? null, muted: false }]
        : [],
    ),
  ];
}

/**
 * The channel for the melody open in the piano roll, which isn't on any track
 * while it's edited: its own, else that of the first track it is placed on,
 * else that of the first melody track.
 */
export function openMelodyChannel({ patterns, openPatternIds, arrangement }: Pick<ProjectState, 'patterns' | 'openPatternIds' | 'arrangement'>): string {
  const open = patterns.find((p) => p.id === openPatternIds.melody);
  if (open?.source === 'melody' && open.channelId !== undefined) return open.channelId;
  const tracks = arrangement.tracks.filter((t) => t.source === 'melody');
  const placed = tracks.find((t) => arrangement.clips.some((c) => c.trackId === t.id && c.patternId === openPatternIds.melody));
  return (placed ?? tracks[0])?.channelId ?? MASTER_ID;
}
