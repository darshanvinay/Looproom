import type { TrackSource } from '../engine';

/**
 * Data type for dragging a pattern from the browser to a track. The source is
 * part of the type because a drop target can read types, but not data, while
 * the drag is still going on.
 */
export const patternDragType = (source: TrackSource) => `application/x-looproom-${source}`;
