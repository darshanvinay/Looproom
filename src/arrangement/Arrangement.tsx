import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type Dispatch } from 'react';
import { effectiveGain } from '../engine';
import { STEPS_PER_BAR } from '../pianoRoll/pianoRollState';
import type { ProjectAction, ProjectState } from '../project/projectState';
import { Transport } from '../sequencer/Transport';
import { useSpaceBar, useTransport } from '../sequencer/useSequencerEngine';
import { SNAP_OPTIONS, arrangementEnd, newClipId, type ArrangementAction, type ArrangementTrack } from './arrangementState';
import { HEADER_WIDTH, RULER_HEIGHT, snapFloor, timelineBars, zoomStep } from './geometry';
import { TimelineRuler } from './TimelineRuler';
import { TrackHeader } from './TrackHeader';
import { TrackLane } from './TrackLane';
import { useArrangementPlayhead, usePlaybackEnd, type ArrangementEngine } from './useArrangementEngine';

interface ArrangementProps {
  engine: ArrangementEngine;
  project: ProjectState;
  dispatch: Dispatch<ProjectAction>;
  /** Open a pattern in the sequencer or piano roll. */
  onEditPattern: (patternId: string) => void;
}

const TOOL_BUTTON =
  'rounded-md bg-neutral-800 px-3 py-2 font-medium hover:bg-neutral-700 disabled:opacity-40 disabled:hover:bg-neutral-800';

export function Arrangement({ engine, project, dispatch: dispatchProject, onEditPattern }: ArrangementProps) {
  const { arrangement: state, patterns, openPatternIds, sequencer } = project;
  const { tracks, clips, selectedIds, loop, cursor, snap, barWidth } = state;
  const dispatch = useCallback(
    (action: ArrangementAction) => dispatchProject({ type: 'arrangement', action }),
    [dispatchProject],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLOutputElement>(null);

  const stepWidth = barWidth / STEPS_PER_BAR;
  const bars = timelineBars(state);
  const width = bars * barWidth;
  const patternsById = useMemo(() => new Map(patterns.map((p) => [p.id, p])), [patterns]);

  // ── Playback ───────────────────────────────────────────────────────

  const { playing, play, stop, refresh } = useTransport(engine);
  usePlaybackEnd(engine, refresh);
  useArrangementPlayhead(engine, cursor, stepWidth, { scroller, line, marker, readout });

  const songEnd = arrangementEnd(clips);
  const canPlay = songEnd > 0;

  const playFrom = (step: number) => {
    if (!canPlay) return;
    let from = step;
    if (loop.enabled && (from < loop.start || from >= loop.end)) from = loop.start;
    else if (!loop.enabled && from >= songEnd) from = 0;
    void play(from);
  };
  const seek = (step: number) => {
    dispatch({ type: 'setCursor', step });
    if (engine.isPlaying) {
      stop();
      playFrom(step);
    }
  };
  useSpaceBar(() => (engine.isPlaying ? stop() : playFrom(cursor)));

  // ── Editing ────────────────────────────────────────────────────────

  const addClip = (track: ArrangementTrack, start: number) => {
    const pattern = patternsById.get(openPatternIds[track.source]);
    if (!pattern) return;
    dispatch({
      type: 'addClip',
      clip: { id: newClipId(), trackId: track.id, patternId: pattern.id, start, length: pattern.content.length },
    });
  };
  const duplicate = () => dispatch({ type: 'duplicateClips', ids: selectedIds, newIds: selectedIds.map(newClipId) });
  const remove = () => dispatch({ type: 'deleteClips', ids: selectedIds });
  const selectedClips = clips.filter((c) => selectedIds.includes(c.id));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (selectedIds.length === 0 || (e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
      const nudge = e.key === 'ArrowLeft' ? -snap : e.key === 'ArrowRight' ? snap : 0;
      if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else if (e.key === 'Escape') dispatch({ type: 'select', id: null });
      else if (e.key.toLowerCase() === 'd' && (e.metaKey || e.ctrlKey)) duplicate();
      else if (nudge !== 0 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        dispatch({ type: 'moveClips', origins: selectedClips, delta: nudge });
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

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
    image: `linear-gradient(to right, rgba(255,255,255,${alpha}) 1px, transparent 1px)`,
    size: `${px}px 100%`,
  });
  const gridLines = [
    lineEvery(barWidth, 0.16),
    ...(barWidth >= 64 ? [lineEvery(barWidth / 4, 0.06)] : []),
    ...(barWidth >= 256 ? [lineEvery(stepWidth, 0.03)] : []),
  ];

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3" aria-label="Arrangement">
      <Transport
        playing={playing}
        canPlay={canPlay}
        bpm={sequencer.bpm}
        onPlay={() => playFrom(cursor)}
        onStop={stop}
        onBpmChange={(bpm) => dispatchProject({ type: 'sequencer', action: { type: 'setBpm', bpm } })}
      >
        <output
          ref={readout}
          aria-label="Position (bar.beat.sixteenth)"
          title="Bar . beat . sixteenth"
          className="w-24 rounded-md bg-neutral-900 px-3 py-2 text-center font-mono text-amber-200 tabular-nums"
        />
        <button type="button" className={TOOL_BUTTON} onClick={() => seek(0)}>
          Back to start
        </button>
        <button
          type="button"
          aria-pressed={loop.enabled}
          onClick={() => dispatch({ type: 'setLoopEnabled', enabled: !loop.enabled })}
          className={loop.enabled ? 'rounded-md bg-emerald-600 px-3 py-2 font-medium hover:bg-emerald-500' : TOOL_BUTTON}
        >
          Loop
        </button>
      </Transport>

      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Clip tools">
        <button type="button" className={TOOL_BUTTON} disabled={selectedIds.length === 0} onClick={duplicate}>
          Duplicate
        </button>
        <button type="button" className={TOOL_BUTTON} disabled={selectedIds.length === 0} onClick={remove}>
          Delete
        </button>
        <button
          type="button"
          className={TOOL_BUTTON}
          disabled={selectedClips.length === 0}
          onClick={() =>
            dispatch({
              type: 'setLoopRange',
              start: Math.min(...selectedClips.map((c) => c.start)),
              end: arrangementEnd(selectedClips),
            })
          }
        >
          Loop selection
        </button>
        <label className="ml-auto flex items-center gap-2">
          <span className="text-neutral-400">Snap</span>
          <select
            value={snap}
            onChange={(e) => dispatch({ type: 'setSnap', snap: Number(e.target.value) })}
            className="rounded-md bg-neutral-800 px-2 py-2"
          >
            {SNAP_OPTIONS.map(({ label, steps }) => (
              <option key={steps} value={steps}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <span className="px-1 text-neutral-400">Zoom</span>
          <button
            type="button"
            className={TOOL_BUTTON}
            aria-label="Zoom out"
            disabled={zoomOut === barWidth}
            onClick={() => dispatch({ type: 'setBarWidth', barWidth: zoomOut })}
          >
            −
          </button>
          <button
            type="button"
            className={TOOL_BUTTON}
            aria-label="Zoom in"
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
        className="relative min-h-72 flex-1 overflow-auto overscroll-x-contain rounded-md border border-neutral-800 bg-neutral-950"
      >
        <div className="relative min-h-full" style={{ width: HEADER_WIDTH + width }}>
          <div className="sticky top-0 z-30 flex bg-neutral-900" style={{ height: RULER_HEIGHT }}>
            <div
              className="sticky left-0 z-10 flex shrink-0 items-end border-r border-b border-neutral-700 bg-neutral-900 px-4 pb-1.5 text-xs text-neutral-500"
              style={{ width: HEADER_WIDTH }}
            >
              Tracks
            </div>
            <TimelineRuler
              state={state}
              bars={bars}
              stepWidth={stepWidth}
              marker={marker}
              dispatch={dispatch}
              onSeek={seek}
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
                className="absolute inset-y-0 border-x border-emerald-500/60 bg-emerald-500/10"
                style={{ left: loop.start * stepWidth, width: (loop.end - loop.start) * stepWidth }}
              />
            )}
          </div>

          {tracks.map((track) => (
            <div key={track.id} className="flex">
              <TrackHeader
                track={track}
                patterns={patterns.filter((p) => p.source === track.source)}
                openPatternId={openPatternIds[track.source]}
                onMixChange={(mix) => dispatch({ type: 'setTrackMix', trackId: track.id, mix })}
                onChoosePattern={(id) => dispatchProject({ type: 'openPattern', id })}
                onAddClip={() => addClip(track, snapFloor(cursor, snap))}
              />
              <TrackLane
                track={track}
                state={state}
                patterns={patternsById}
                audible={effectiveGain({ ...track, volume: 1 }, tracks) > 0}
                stepWidth={stepWidth}
                width={width}
                dispatch={dispatch}
                onAddClip={addClip}
                onEditPattern={onEditPattern}
              />
            </div>
          ))}

          {clips.length === 0 && (
            <p className="sticky left-60 w-fit p-6 text-neutral-400">
              Double-click a track to place its pattern there, or use + Add.
            </p>
          )}

          <div
            ref={line}
            data-testid="arrangement-playhead"
            className="pointer-events-none absolute bottom-0 z-[15] w-0.5 bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.8)]"
            style={{ left: HEADER_WIDTH, top: RULER_HEIGHT }}
          />
        </div>
      </div>

      <p className="text-neutral-500">
        Drag a clip to move it, or its right edge to resize · Shift-click to select several · ⌘/Ctrl+D duplicates, Delete
        removes, arrow keys nudge · double-click a clip to edit its pattern · drag along the top of the ruler to set the loop
      </p>
    </section>
  );
}
