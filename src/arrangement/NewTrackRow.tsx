import type { DragEvent } from 'react';
import { FOCUS } from '../ui/styles';
import { HEADER_WIDTH, TRACK_HEIGHT, snapFloor } from './geometry';
import { patternDragType } from './patternDrag';
import type { NewTrackDrop } from './useTimelineTools';
import { SoundDropMarker } from './SoundDropMarker';
import { pointerX } from '../ui/pointer';

interface NewTrackRowProps {
  /** A clip being dragged here, drawn where it would land. */
  drop: NewTrackDrop | null;
  snap: number;
  stepWidth: number;
  width: number;
  onAddTrack: () => void;
  /** A melody was dropped here from the browser. */
  onDropPattern: (patternId: string, start: number) => void;
  /** Where a sound being dragged would start, on a new track. */
  soundStart: number | null;
}

/** The space under the last track: drop a melody here to play it on a track of its own. */
export function NewTrackRow({ drop, snap, stepWidth, width, onAddTrack, onDropPattern, soundStart }: NewTrackRowProps) {
  const type = patternDragType('melody');
  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(type)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const patternId = e.dataTransfer.getData(type);
    if (!patternId) return;
    e.preventDefault();
    onDropPattern(patternId, snapFloor(pointerX(e) / stepWidth, snap));
  };
  return (
    <div className="flex" style={{ height: TRACK_HEIGHT }}>
      <div className="sticky left-0 z-20 shrink-0 border-r-2 border-edge bg-panel p-1.5" style={{ width: HEADER_WIDTH }}>
        <button
          type="button"
          title="Add a melody track. Clips on different tracks play at the same time."
          onClick={onAddTrack}
          className={`h-7 w-full rounded px-2 text-left text-quiet hover:bg-raised hover:text-ink ${FOCUS}`}
        >
          + Add track
        </button>
      </div>
      <div
        data-testid="new-track-lane"
        data-playhead-space
        className={`relative ${drop ? 'bg-melody/10' : ''}`}
        style={{ width }}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        {soundStart !== null && <SoundDropMarker start={soundStart} stepWidth={stepWidth} />}
        {drop && (
          <div
            data-testid="new-track-drop"
            className="absolute inset-y-px rounded-[3px] border border-dashed border-melody bg-melody/25 px-1.5 text-xs leading-5"
            style={{ left: drop.start * stepWidth, width: drop.length * stepWidth - 1 }}
          >
            New track
          </div>
        )}
      </div>
    </div>
  );
}
