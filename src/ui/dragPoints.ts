/** A position in rows and steps. Both may have fractions. */
export interface GridPoint {
  step: number;
  row: number;
}

/**
 * Points from one position to the next, close enough together that a fast
 * pointer doesn't jump over anything. `perStep` and `perRow` say how finely to
 * look. The first position is left out.
 */
export function pointsBetween(from: GridPoint, to: GridPoint, perStep: number, perRow = 2): GridPoint[] {
  const count = Math.max(1, Math.ceil(Math.max(Math.abs(to.step - from.step) * perStep, Math.abs(to.row - from.row) * perRow)));
  return Array.from({ length: count }, (_, i) => {
    const part = (i + 1) / count;
    return { step: from.step + (to.step - from.step) * part, row: from.row + (to.row - from.row) * part };
  });
}
