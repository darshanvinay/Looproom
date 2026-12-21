import { memo } from 'react';
import type { LibraryPattern } from '../project/projectState';
import type { ArrangementClip } from './arrangementState';
import { RESIZE_HANDLE_PX, formatPosition } from './geometry';
import { TRACK_STYLES } from './trackStyles';

interface ClipViewProps {
  clip: ArrangementClip;
  pattern: LibraryPattern;
  selected: boolean;
  stepWidth: number;
  /** Enter on a focused clip. */
  onSelect: (id: string) => void;
}

/** One coloured clip. Pointer editing is handled by the lane it sits on. */
export const ClipView = memo(function ClipView({ clip, pattern, selected, stepWidth, onSelect }: ClipViewProps) {
  const style = TRACK_STYLES[pattern.source];
  return (
    <div
      role="button"
      tabIndex={0}
      data-clip-id={clip.id}
      aria-pressed={selected}
      aria-label={`${pattern.name}, from ${formatPosition(clip.start)} to ${formatPosition(clip.start + clip.length)}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSelect(clip.id);
      }}
      className={[
        'absolute inset-y-1 cursor-grab touch-none overflow-hidden rounded-md select-none active:cursor-grabbing',
        'outline-none focus-visible:ring-2 focus-visible:ring-amber-300',
        style.clip,
        selected ? 'z-10 shadow-lg ring-2 ring-white brightness-110' : 'ring-1 ring-black/50 ring-inset',
      ].join(' ')}
      style={{ left: clip.start * stepWidth, width: clip.length * stepWidth - 1 }}
    >
      <div className="truncate bg-black/25 px-2 py-0.5 text-[11px] leading-4 font-semibold text-white">{pattern.name}</div>
      <ClipPreview pattern={pattern} length={clip.length} />
      <span className="absolute inset-y-0 right-0 cursor-ew-resize bg-white/15" style={{ width: RESIZE_HANDLE_PX }} aria-hidden />
    </div>
  );
});

/** Miniature of the pattern's hits or notes, repeated the way the clip plays it. */
const ClipPreview = memo(function ClipPreview({ pattern, length }: { pattern: LibraryPattern; length: number }) {
  const { marks, rows } = previewMarks(pattern);
  const patternLength = pattern.content.length;
  const repeats = Array.from({ length: Math.ceil(length / patternLength) }, (_, i) => i * patternLength);
  return (
    <svg
      viewBox={`0 0 ${length} ${rows}`}
      preserveAspectRatio="none"
      className={`absolute inset-x-0 top-6 bottom-1.5 h-[calc(100%-1.875rem)] w-full ${TRACK_STYLES[pattern.source].ink}`}
      aria-hidden
    >
      {repeats.map((offset) => (
        <g key={offset} transform={`translate(${offset} 0)`}>
          {offset > 0 && (
            <line x1={0} x2={0} y1={0} y2={rows} className="stroke-white/50" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          )}
          {marks.map((m) => (
            <rect key={m.key} x={m.x} y={m.row + 0.15} width={m.width} height={0.7} />
          ))}
        </g>
      ))}
    </svg>
  );
});

interface Mark {
  key: string;
  x: number;
  row: number;
  width: number;
}

function previewMarks(pattern: LibraryPattern): { marks: Mark[]; rows: number } {
  if (pattern.source === 'drums') {
    const tracks = Object.entries(pattern.content.tracks);
    const marks = tracks.flatMap(([id, steps], row) =>
      steps.flatMap((on, step) => (on ? [{ key: `${id}-${step}`, x: step + 0.1, row, width: 0.7 }] : [])),
    );
    return { marks, rows: Math.max(1, tracks.length) };
  }
  const { notes } = pattern.content;
  const pitches = notes.map((n) => n.pitch);
  const top = Math.max(...pitches, 0);
  // At least an octave tall, so a one-note melody isn't one huge block.
  const rows = notes.length === 0 ? 1 : Math.max(12, top - Math.min(...pitches) + 1);
  return { marks: notes.map((n) => ({ key: n.id, x: n.start, row: top - n.pitch, width: n.duration - 0.1 })), rows };
}
