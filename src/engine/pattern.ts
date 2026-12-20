/**
 * A step-sequencer pattern: for each instrument, a row of on/off steps.
 * This is plain data (no Web Audio), so it can later be stored in Zustand,
 * persisted to IndexedDB, or synced between collaborators unchanged.
 */

export type InstrumentId = string;

export interface Pattern {
  /** Number of steps before the pattern loops. */
  length: number;
  /** Rows keyed by instrument. Each row should have `length` entries. */
  tracks: Readonly<Record<InstrumentId, readonly boolean[]>>;
}

export function createEmptyPattern(length: number, instrumentIds: InstrumentId[]): Pattern {
  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError(`Pattern length must be a positive integer, got ${length}`);
  }
  const tracks: Record<InstrumentId, boolean[]> = {};
  for (const id of instrumentIds) {
    tracks[id] = Array.from({ length }, () => false);
  }
  return { length, tracks };
}

/**
 * Which instruments should play at a given absolute step?
 * `absoluteStep` keeps counting up forever; we wrap it to the pattern here.
 */
export function instrumentsAtStep(pattern: Pattern, absoluteStep: number): InstrumentId[] {
  const index = absoluteStep % pattern.length;
  const active: InstrumentId[] = [];
  for (const [id, steps] of Object.entries(pattern.tracks)) {
    if (steps[index]) active.push(id);
  }
  return active;
}

/**
 * Readable shorthand for writing rows by hand: 'x' (or 'X') is on, anything
 * else is off. stepsFromString('x---x---') -> [true, false, false, false, true, ...]
 */
export function stepsFromString(row: string): boolean[] {
  return Array.from(row, (char) => char === 'x' || char === 'X');
}
