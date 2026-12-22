import { useState, type DragEvent, type MouseEvent } from 'react';
import type { LibraryPattern } from '../project/projectState';
import type { SoundTarget } from '../project/useSoundDrop';
import { isSoundDrag } from '../sounds/sound';
import { TOOLS, movesThings, type ToolId } from '../ui/tools';
import type { ArrangementClip, ArrangementState, ArrangementTrack } from './arrangementState';
import { ClipView } from './ClipView';
import { TRACK_HEIGHT, snapFloor } from './geometry';
import { patternDragType } from './patternDrag';
import type { LoadPeaks } from './RecordingPreview';
import { SoundDropMarker } from './SoundDropMarker';
import type { useTimelineTools } from './useTimelineTools';
import { isFileDrag, pointerX } from '../ui/pointer';

interface TrackLaneProps {
  track: ArrangementTrack;
  state: ArrangementState;
  patterns: ReadonlyMap<string, LibraryPattern>;
  audible: boolean;
  stepWidth: number;
  width: number;
  tool: ToolId;
  /** What the pointer does here, see useTimelineTools. */
  handlers: ReturnType<typeof useTimelineTools>['handlers'];
  onAddClip: (track: ArrangementTrack, start: number) => void;
  /** A double-click on a clip, or Enter on a focused one. */
  onOpenClip: (clip: ArrangementClip) => void;
  /** A pattern was dropped here from the browser. */
  onDropPattern: (track: ArrangementTrack, patternId: string, start: number) => void;
  /** A sound or an audio file was dropped here. */
  onDropSound: (target: SoundTarget, data: DataTransfer) => void;
  bpm: number;
  loadPeaks: LoadPeaks;
}

export function TrackLane({
  track,
  state,
  patterns,
  audible,
  stepWidth,
  width,
  tool,
  handlers,
  onAddClip,
  onOpenClip,
  onDropPattern,
  onDropSound,
  bpm,
  loadPeaks,
}: TrackLaneProps) {
  const { snap, selectedIds } = state;
  const clips = state.clips.filter((c) => c.trackId === track.id);

  // Found by position, not by event target: a captured pointer retargets clicks to the lane.
  const clipAtX = (x: number) => {
    const step = x / stepWidth;
    return clips.find((c) => step >= c.start && step < c.start + c.length);
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    // The other tools act on each click by itself.
    if (tool !== 'select' || e.shiftKey) return;
    const x = pointerX(e);
    const clip = clipAtX(x);
    if (clip) onOpenClip(clip);
    else onAddClip(track, snapFloor(x / stepWidth, snap));
  };

  const [soundOver, setSoundOver] = useState<SoundTarget | null>(null);
  /** What a sound dropped here would do. Null where it can't go. */
  const soundTarget = (e: DragEvent<HTMLDivElement>): SoundTarget | null => {
    if (track.source !== 'melody' || !(isSoundDrag(e.dataTransfer) || isFileDrag(e))) return null;
    const x = pointerX(e);
    const clip = clipAtX(x);
    if (!clip) return { kind: 'space', trackId: track.id, start: snapFloor(x / stepWidth, snap) };
    return patterns.get(clip.patternId)?.source === 'melody' ? { kind: 'melody', patternId: clip.patternId } : null;
  };
  const showSoundOver = (target: SoundTarget | null) => {
    if (JSON.stringify(target) !== JSON.stringify(soundOver)) setSoundOver(target);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    const target = soundTarget(e);
    showSoundOver(target);
    if (target) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    // Only patterns this track can play; anything else keeps the "no drop" cursor.
    if (!e.dataTransfer.types.includes(patternDragType(track.source))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const target = soundTarget(e);
    showSoundOver(null);
    if (target) {
      e.preventDefault();
      onDropSound(target, e.dataTransfer);
      return;
    }
    const patternId = e.dataTransfer.getData(patternDragType(track.source));
    if (!patternId) return;
    e.preventDefault();
    onDropPattern(track, patternId, snapFloor(pointerX(e) / stepWidth, snap));
  };

  return (
    <div
      data-testid={`lane-${track.id}`}
      data-playhead-space
      className={`relative touch-none border-b border-edge transition-opacity ${TOOLS[tool].cursor} ${audible ? '' : 'opacity-40'}`}
      style={{ width, height: TRACK_HEIGHT }}
      onPointerDown={(e) => handlers.onPointerDown(track, e)}
      onPointerMove={(e) => handlers.onPointerMove(track, e)}
      onPointerUp={(e) => handlers.onPointerUp(track, e)}
      onPointerCancel={(e) => handlers.onPointerUp(track, e)}
      onPointerLeave={handlers.onPointerLeave}
      onDoubleClick={onDoubleClick}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) showSoundOver(null);
      }}
    >
      {soundOver?.kind === 'space' && <SoundDropMarker start={soundOver.start} stepWidth={stepWidth} />}
      {clips.map((clip) => {
        const pattern = patterns.get(clip.patternId);
        const target = soundOver?.kind === 'melody' && soundOver.patternId === clip.patternId;
        return (
          pattern && (
            <ClipView
              key={clip.id}
              dropLabel={target ? `Play ${pattern.name} with this sound` : undefined}
              clip={clip}
              pattern={pattern}
              selected={selectedIds.includes(clip.id)}
              stepWidth={stepWidth}
              bpm={bpm}
              loadPeaks={loadPeaks}
              onOpen={onOpenClip}
              movable={movesThings(tool)}
            />
          )
        );
      })}
    </div>
  );
}
