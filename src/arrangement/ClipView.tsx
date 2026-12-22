import { memo } from 'react';
import type { LibraryPattern } from '../project/projectState';
import { RecordingPreview, type LoadPeaks } from './RecordingPreview';
import type { ArrangementClip } from './arrangementState';
import { RESIZE_HANDLE_PX, formatPosition } from './geometry';
import { TRACK_STYLES } from './trackStyles';
import { FOCUS } from '../ui/styles';

interface ClipViewProps {
  clip: ArrangementClip;
  pattern: LibraryPattern;
  selected: boolean;
  stepWidth: number;
  bpm: number;
  loadPeaks: LoadPeaks;
  /** Shown over the clip while something that can be dropped on it is held there. */
  dropLabel?: string;
  /** The tool in use moves and resizes clips, so the pointer shows it. */
  movable: boolean;
  /** Enter on a focused clip. */
  onOpen: (clip: ArrangementClip) => void;
}

/** One coloured clip. Pointer editing is handled by the lane it sits on. */
export const ClipView = memo(function ClipView({ clip, pattern, selected, stepWidth, bpm, loadPeaks, dropLabel, movable, onOpen }: ClipViewProps) {
  const style = TRACK_STYLES[pattern.source];
  return (
    <div
      role="button"
      tabIndex={0}
      data-clip-id={clip.id}
      aria-pressed={selected}
      aria-label={`${pattern.name}, from ${formatPosition(clip.start)} to ${formatPosition(clip.start + clip.length)}${clip.muted ? ', muted' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(clip);
      }}
      className={[
        'absolute inset-y-px touch-none overflow-hidden rounded-[3px] border bg-[#3c4850] select-none',
        movable ? 'cursor-grab active:cursor-grabbing' : '',
        clip.muted ? 'opacity-40 grayscale' : '',
        FOCUS,
        selected ? 'z-10 border-ink ring-1 ring-ink' : style.border,
      ].join(' ')}
      style={{ left: clip.start * stepWidth, width: clip.length * stepWidth - 1 }}
    >
      <div className={`truncate px-1.5 text-xs leading-4 font-semibold text-on-accent ${style.solid}`}>{pattern.name}</div>
      {pattern.source === 'audio' ? (
        <RecordingPreview recording={pattern.content} length={clip.length} offset={clip.offset ?? 0} bpm={bpm} loadPeaks={loadPeaks} />
      ) : (
        <ClipPreview pattern={pattern} length={clip.length} offset={clip.offset ?? 0} />
      )}
      {dropLabel && (
        <span className="pointer-events-none absolute inset-0 z-10 flex items-center border-2 border-accent bg-app/80 px-2 text-xs font-semibold">
          {dropLabel}
        </span>
      )}
      {movable && (
        <>
          <span className="absolute inset-y-0 left-0 cursor-ew-resize hover:bg-white/20" style={{ width: RESIZE_HANDLE_PX }} aria-hidden />
          <span className="absolute inset-y-0 right-0 cursor-ew-resize hover:bg-white/20" style={{ width: RESIZE_HANDLE_PX }} aria-hidden />
        </>
      )}
    </div>
  );
});

type NotePattern = Exclude<LibraryPattern, { source: 'audio' }>;

/** Miniature of the pattern's hits or notes, repeated the way the clip plays it. */
const ClipPreview = memo(function ClipPreview({ pattern, length, offset }: { pattern: NotePattern; length: number; offset: number }) {
  const { marks, rows } = previewMarks(pattern);
  const patternLength = pattern.content.length;
  const from = ((offset % patternLength) + patternLength) % patternLength;
  const repeats = Array.from({ length: Math.ceil((from + length) / patternLength) }, (_, i) => i * patternLength);
  return (
    <svg
      viewBox={`${from} 0 ${length} ${rows}`}
      preserveAspectRatio="none"
      className={`absolute inset-x-0 top-5 h-[calc(100%-1.5rem)] w-full ${TRACK_STYLES[pattern.source].marks}`}
      aria-hidden
    >
      {repeats.map((repeat) => (
        <g key={repeat} transform={`translate(${repeat} 0)`}>
          {repeat > 0 && (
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

function previewMarks(pattern: NotePattern): { marks: Mark[]; rows: number } {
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
  return { marks: notes.filter((n) => !n.muted).map((n) => ({ key: n.id, x: n.start, row: top - n.pitch, width: n.duration - 0.1 })), rows };
}
