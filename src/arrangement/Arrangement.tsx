import { useCallback, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { MASTER_ID, heardChannels, type TrackSource } from '../engine';
import { STEPS_PER_BAR } from '../pianoRoll/pianoRollState';
import type { ProjectDispatch } from '../history/useProjectHistory';
import { lengthInSteps, trackSourceOf, type ProjectState } from '../project/projectState';
import type { SoundDropStatus, SoundTarget } from '../project/useSoundDrop';
import { isSoundDrag } from '../sounds/sound';
import { isFileDrag, pointerX } from '../ui/pointer';
import { FLAT } from '../ui/styles';
import { PLAYLIST_TOOLS, ToolPicker, type ToolId } from '../ui/tools';
import { MAX_TRACKS, SNAP_OPTIONS, canRemoveTrack, newClipId, newTrackId, type ArrangementAction, type ArrangementTrack } from './arrangementState';
import { HEADER_WIDTH, RULER_HEIGHT, snapFloor, timelineBars, zoomStep } from './geometry';
import { TimelineRuler } from './TimelineRuler';
import { TrackHeader } from './TrackHeader';
import type { LoadPeaks } from './RecordingPreview';
import { NewTrackRow } from './NewTrackRow';
import { ToolOverlayView } from './ToolOverlayView';
import { TrackLane } from './TrackLane';
import { useTimelineTools } from './useTimelineTools';
import { usePlayheadDrag } from './usePlayheadDrag';
import { useWheelScroll } from './useWheelScroll';
import { useArrangementPlayhead, type ArrangementEngine } from './useArrangementEngine';

interface ArrangementProps {
  engine: ArrangementEngine;
  project: ProjectState;
  dispatch: ProjectDispatch;
  /** Whether the engine is set to play the song, rather than the open pattern. */
  songMode: boolean;
  tool: ToolId;
  onToolChange: (tool: ToolId) => void;
  /** The pattern Pencil, Paint and double-click put on each kind of track. */
  brushIds: Readonly<Record<TrackSource, string>>;
  /** Escape was pressed during a drag, so nothing more is shown of it. */
  dragCancelled: boolean;
  onSeek: (step: number) => void;
  /** Show a pattern in its editor. */
  onOpenPattern: (patternId: string) => void;
  onDropSound: (target: SoundTarget, data: DataTransfer) => void;
  /** Something that can be dropped here is being dragged. */
  soundDragged: boolean;
  /** How the last drop is going, if there is something to say. */
  soundStatus: SoundDropStatus | null;
  loadPeaks: LoadPeaks;
}

/** The playlist: tracks of clips on a timeline. Always on screen. */
export function Arrangement({
  engine,
  project,
  dispatch: dispatchProject,
  songMode,
  tool,
  onToolChange,
  brushIds,
  dragCancelled,
  onSeek,
  onOpenPattern,
  onDropSound,
  soundDragged,
  soundStatus,
  loadPeaks,
}: ArrangementProps) {
  const { arrangement: state, patterns, mixer } = project;
  const { bpm } = project.sequencer;
  const { tracks, clips, loop, cursor, snap, barWidth } = state;
  const dispatch = useCallback(
    (action: ArrangementAction) => dispatchProject({ type: 'arrangement', action }),
    [dispatchProject],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const held = useRef<number | null>(null);
  const shown = useRef(cursor);

  const stepWidth = barWidth / STEPS_PER_BAR;
  const bars = timelineBars(state);
  const width = bars * barWidth;
  const audible = useMemo(() => heardChannels({ channels: mixer.channels, sends: mixer.sends }), [mixer.channels, mixer.sends]);
  const patternsById = useMemo(() => new Map(patterns.map((p) => [p.id, p])), [patterns]);

  useArrangementPlayhead(engine, cursor, stepWidth, songMode, { scroller, line, marker, held, shown });
  useWheelScroll(scroller, ruler);
  const playhead = usePlayheadDrag({
    engine,
    songMode,
    snap,
    stepWidth,
    bars,
    cancelled: dragCancelled,
    lineGrabbable: tool === 'select',
    scroller,
    ruler,
    shown,
    held,
    onSeek,
  });

  // ── Editing ────────────────────────────────────────────────────────

  const addClip = (track: ArrangementTrack, patternId: string, start: number) => {
    const pattern = patternsById.get(patternId);
    if (!pattern || trackSourceOf(pattern) !== track.source) return;
    dispatch({
      type: 'addClip',
      clip: { id: newClipId(), trackId: track.id, patternId, start, length: lengthInSteps(pattern, bpm) },
    });
  };

  const addTrack = () => dispatch({ type: 'addTrack', id: newTrackId() });
  /** The melody plays from `start` on a track of its own. */
  const dropOnNewTrack = (patternId: string, start: number) => {
    const pattern = patternsById.get(patternId);
    if (!pattern || trackSourceOf(pattern) !== 'melody' || tracks.length >= MAX_TRACKS) return;
    const trackId = newTrackId();
    const clip = { id: newClipId(), trackId, patternId, start, length: lengthInSteps(pattern, bpm) };
    dispatchProject([
      { type: 'arrangement', action: { type: 'addTrack', id: trackId } },
      { type: 'arrangement', action: { type: 'addClip', clip } },
    ], 'add clip');
  };

  const tools = useTimelineTools({
    tool,
    state,
    patterns: patternsById,
    stepWidth,
    dispatch,
    brush: (source) => {
      const pattern = patternsById.get(brushIds[source]);
      return pattern ? { patternId: pattern.id, length: lengthInSteps(pattern, bpm) } : null;
    },
    onOpenPattern,
    onMoveToNewTrack: (origins, delta, rows) =>
      dispatchProject([
        { type: 'arrangement', action: { type: 'addTrack', id: newTrackId() } },
        { type: 'arrangement', action: { type: 'moveClips', origins, delta, rows } },
      ], 'move clips'),
  });

  // A sound held anywhere a track doesn't take it would go on a new track, so no part of the playlist ignores it.
  const [newTrackSound, setNewTrackSound] = useState<number | null>(null);
  const newTrackSoundAt = (e: DragEvent<HTMLDivElement>): number | null => {
    if (e.defaultPrevented || tracks.length >= MAX_TRACKS || !(isSoundDrag(e.dataTransfer) || isFileDrag(e))) return null;
    const x = pointerX(e) + e.currentTarget.scrollLeft - HEADER_WIDTH;
    return snapFloor(Math.max(0, x) / stepWidth, snap);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    const start = newTrackSoundAt(e);
    setNewTrackSound(start);
    if (start === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const start = newTrackSoundAt(e);
    setNewTrackSound(null);
    if (start === null) return;
    e.preventDefault();
    onDropSound({ kind: 'space', trackId: null, start }, e.dataTransfer);
  };

  // ── Zoom ───────────────────────────────────────────────────────────

  // Keep the same bar at the left edge when the zoom changes.
  const drawnBarWidth = useRef(barWidth);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft *= barWidth / drawnBarWidth.current;
    drawnBarWidth.current = barWidth;
  }, [barWidth]);
  const zoomIn = zoomStep(barWidth, 1);
  const zoomOut = zoomStep(barWidth, -1);

  // Beat lines only where there's room for them.
  const lineEvery = (px: number, alpha: number) => ({
    image: `linear-gradient(to right, rgba(10,14,16,${alpha}) 1px, transparent 1px)`,
    size: `${px}px 100%`,
  });
  const gridLines = [
    lineEvery(barWidth, 0.6),
    ...(barWidth >= 64 ? [lineEvery(barWidth / 4, 0.28)] : []),
    ...(barWidth >= 256 ? [lineEvery(stepWidth, 0.14)] : []),
  ];

  return (
    <section className="relative flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Playlist">
      {(soundDragged || soundStatus) && (
        <p
          role={soundStatus?.failed ? 'alert' : 'status'}
          className={`pointer-events-none absolute bottom-4 left-1/2 z-40 -translate-x-1/2 rounded border bg-lcd px-4 py-2.5 font-semibold whitespace-nowrap shadow-xl ${
            soundStatus?.failed ? 'border-red-300 text-red-300' : 'border-accent'
          }`}
        >
          {soundDragged
            ? 'Drop on an empty spot to place the sound, or on a melody to play it with this sound'
            : soundStatus?.text}
        </p>
      )}
      <div className="flex h-8 shrink-0 items-center gap-3 bg-bar px-2.5" role="toolbar" aria-label="Playlist tools">
        <h2 className="mr-1 font-semibold">Playlist</h2>
        <ToolPicker label="Playlist tool" tools={PLAYLIST_TOOLS} value={tool} onChange={onToolChange} />
        <label className="flex items-center gap-1.5">
          <span className="text-quiet">Snap</span>
          <select
            value={snap}
            onChange={(e) => dispatch({ type: 'setSnap', snap: Number(e.target.value) })}
            className={`${FLAT} bg-bar`}
          >
            {SNAP_OPTIONS.map(({ label, steps }) => (
              <option key={steps} value={steps}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-pressed={loop.enabled}
          onClick={() => dispatch({ type: 'setLoopEnabled', enabled: !loop.enabled })}
          className={loop.enabled ? 'h-6 rounded bg-go px-2 font-semibold text-on-accent' : FLAT}
        >
          Loop
        </button>
        <div className="ml-auto flex items-center" role="group" aria-label="Zoom">
          <button
            type="button"
            className={FLAT}
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoomOut === barWidth}
            onClick={() => dispatch({ type: 'setBarWidth', barWidth: zoomOut })}
          >
            −
          </button>
          <button
            type="button"
            className={FLAT}
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoomIn === barWidth}
            onClick={() => dispatch({ type: 'setBarWidth', barWidth: zoomIn })}
          >
            +
          </button>
        </div>
      </div>

      <div
        ref={scroller}
        data-testid="timeline"
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setNewTrackSound(null);
        }}
        className="relative scrollbars min-h-0 flex-1 overflow-auto select-none overscroll-x-contain bg-grid"
      >
        <div className="relative min-h-full" style={{ width: HEADER_WIDTH + width }} {...playhead.handlers}>
          <div className="sticky top-0 z-30 flex bg-lcd" style={{ height: RULER_HEIGHT }}>
            <div
              className="sticky left-0 z-10 shrink-0 border-r-2 border-b border-edge bg-lcd"
              style={{ width: HEADER_WIDTH }}
            />
            <TimelineRuler
              state={state}
              bars={bars}
              stepWidth={stepWidth}
              ruler={ruler}
              marker={marker}
              dispatch={dispatch}
              onPlayheadDown={playhead.onRulerDown}
            />
          </div>

          {/* Grid and loop shading run the full height, behind the tracks. */}
          <div
            className="pointer-events-none absolute bottom-0"
            style={{
              left: HEADER_WIDTH,
              top: RULER_HEIGHT,
              width,
              backgroundImage: gridLines.map((l) => l.image).join(', '),
              backgroundSize: gridLines.map((l) => l.size).join(', '),
            }}
          >
            {loop.enabled && (
              <div
                className="absolute inset-y-0 border-x border-go/60 bg-go/10"
                style={{ left: loop.start * stepWidth, width: (loop.end - loop.start) * stepWidth }}
              />
            )}
          </div>

          {tracks.map((track) => (
            <div key={track.id} className="flex">
              <TrackHeader
                track={track}
                soloed={mixer.channels.some((c) => c.id === track.channelId && c.soloed)}
                onMutedChange={(muted) => dispatch({ type: 'setTrackMuted', trackId: track.id, muted })}
                onRemove={canRemoveTrack(state, track.id) ? () => dispatch({ type: 'removeTrack', id: track.id }) : undefined}
              />
              <TrackLane
                track={track}
                state={state}
                patterns={patternsById}
                audible={!track.muted && (track.channelId === MASTER_ID || audible.has(track.channelId))}
                stepWidth={stepWidth}
                width={width}
                tool={tool}
                handlers={tools.handlers}
                onAddClip={(t, start) => addClip(t, brushIds[t.source], start)}
                onOpenClip={tools.open}
                onDropPattern={addClip}
                onDropSound={onDropSound}
                bpm={bpm}
                loadPeaks={loadPeaks}
              />
            </div>
          ))}

          {tracks.length < MAX_TRACKS && (
            <NewTrackRow
              drop={dragCancelled ? null : tools.newTrackDrop}
              snap={snap}
              stepWidth={stepWidth}
              width={width}
              onAddTrack={addTrack}
              onDropPattern={dropOnNewTrack}
              soundStart={newTrackSound}
            />
          )}

          {clips.length === 0 && (
            <p className="sticky left-36 w-fit p-6 text-quiet">
              Drag a pattern or a sound here from the browser, or double-click a track to place its pattern.
            </p>
          )}

          {tools.overlay && !dragCancelled && <ToolOverlayView overlay={tools.overlay} stepWidth={stepWidth} />}

          <div
            ref={line}
            data-testid="arrangement-playhead"
            className="pointer-events-none absolute bottom-0 z-[15] w-0.5 bg-go"
            style={{ left: HEADER_WIDTH, top: RULER_HEIGHT }}
          />
        </div>
      </div>
    </section>
  );
}
