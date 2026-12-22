import { HEADER_WIDTH, RULER_HEIGHT, TRACK_HEIGHT } from './geometry';
import type { ToolOverlay } from './useTimelineTools';

/** The selection box, or the line where clips will be cut. */
export function ToolOverlayView({ overlay, stepWidth }: { overlay: ToolOverlay; stepWidth: number }) {
  const top = (row: number) => RULER_HEIGHT + Math.max(0, row) * TRACK_HEIGHT;
  if (overlay.kind === 'slice') {
    const { step, firstRow, lastRow } = overlay;
    return (
      <div
        data-testid="slice-line"
        className="pointer-events-none absolute z-[16] w-0 border-l-2 border-dashed border-ink"
        style={{ left: HEADER_WIDTH + step * stepWidth - 1, top: top(firstRow), height: (lastRow - firstRow + 1) * TRACK_HEIGHT }}
      />
    );
  }
  const { from, to } = overlay;
  const [firstRow, lastRow] = [Math.min(from.row, to.row), Math.max(from.row, to.row)];
  return (
    <div
      data-testid="selection-box"
      className="pointer-events-none absolute z-[16] border border-accent bg-accent/15"
      style={{
        left: HEADER_WIDTH + Math.min(from.step, to.step) * stepWidth,
        width: Math.abs(to.step - from.step) * stepWidth,
        top: top(firstRow),
        height: top(lastRow) - top(firstRow),
      }}
    />
  );
}
