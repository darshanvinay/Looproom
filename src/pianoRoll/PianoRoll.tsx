import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import { DEFAULT_ROOT_PITCH, isBlackKey, noteName, presetById, type Note } from '../engine';
import {
  CELL_WIDTH,
  GRID_HEIGHT,
  KEYBOARD_WIDTH,
  PITCHES_TOP_DOWN,
  ROW_HEIGHT,
  RULER_HEIGHT,
  STEPS_PER_BEAT,
  VELOCITY_LANE_HEIGHT,
  beatLabel,
  pitchAtY,
  positionLabel,
  stepAtX,
  topOfPitch,
  velocityAtY,
} from './geometry';
import { droppedSound, isSoundDrag, withSound, type Sound } from '../sounds/sound';
import { isFileDrag } from '../ui/pointer';
import { pointsBetween, type GridPoint } from '../ui/dragPoints';
import { FLAT } from '../ui/styles';
import { PIANO_ROLL_TOOLS, TOOLS, ToolPicker, movesThings, type ToolId } from '../ui/tools';
import { InstrumentPanel, type SampleChoice } from './InstrumentPanel';
import { Keyboard } from './Keyboard';
import {
  BAR_OPTIONS,
  DEFAULT_VELOCITY,
  HIGHEST_PITCH,
  LOWEST_PITCH,
  NOTE_SNAP_OPTIONS,
  STEPS_PER_BAR,
  newNoteId,
  type PianoRollAction,
  type PianoRollState,
} from './pianoRollState';
import { usePlayheadLine, type PianoRollEngine } from './usePianoRollEngine';

/** What the pointer is doing between pointerdown and pointerup. */
type Drag =
  | {
      kind: 'move';
      id: string;
      /** The selected notes as they were at pointerdown; the whole group moves by one offset. */
      origins: Note[];
      downStep: number;
      downPitch: number;
      lastPitch: number;
      moved: boolean;
    }
  | { kind: 'resize'; downStep: number; origins: Note[]; moved: boolean }
  | { kind: 'create'; id: string; start: number; stretched: boolean }
  /** The selected notes as they were; they all change by as much as the first one. */
  | { kind: 'velocity'; origins: Note[] }
  | { kind: 'marquee'; from: GridPoint; moved: boolean; keep: readonly string[] }
  /** Notes go every `length` steps from `start`, whichever way the pointer goes. */
  | { kind: 'paint'; start: number; length: number; last: GridPoint }
  | { kind: 'slice'; step: number; from: number }
  | { kind: 'delete'; last: GridPoint }
  | { kind: 'mute'; last: GridPoint; muted: boolean };

/** Drawn over the notes while a tool is used. */
type Overlay = { kind: 'marquee'; from: GridPoint; to: GridPoint } | { kind: 'slice'; step: number; from: number; to: number };

/** Movement below this is a click. */
const DRAG_THRESHOLD_PX = 3;

/** Width of the grab zone at a note's right edge that resizes instead of moving. */
const RESIZE_HANDLE_PX = 8;

const relative = (e: PointerEvent<HTMLElement>) => {
  const rect = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
};

/** Keep receiving moves after the pointer leaves the element. Best-effort: throws for inactive pointers. */
const capture = (e: PointerEvent<HTMLElement>) => {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // Synthetic events (tests) have no active pointer; dragging still works inside the element.
  }
};

const noteColor = (velocity: number) =>
  `color-mix(in srgb, var(--color-melody) ${Math.round(45 + 55 * (velocity / 127))}%, var(--color-grid))`;
/** Soft notes are dark, so their names need light text. */
const noteInk = (velocity: number) => (velocity < 56 ? 'text-ink' : 'text-on-accent');

interface PianoRollProps {
  engine: PianoRollEngine;
  /** Owned by the project, which also keeps the engine in sync with it (useProjectSync). */
  state: PianoRollState;
  dispatch: Dispatch<PianoRollAction>;
  /** Several edits that are undone together. */
  dispatchTogether?: (actions: readonly PianoRollAction[]) => void;
  /** Whether this pattern is what's playing, so the playhead can follow along. */
  showPlayhead?: boolean;
  tool?: ToolId;
  onToolChange?: (tool: ToolId) => void;
  /** Escape was pressed during a drag, so nothing more is shown of it. */
  dragCancelled?: boolean;
  importedSounds?: readonly SampleChoice[];
  /** Add files dropped from outside the browser to the library. Gives the first one, or null if none could be used. */
  onImportFiles?: (data: DataTransfer) => Promise<Sound | null>;
  /** The melody's imported sound is gone from the library. */
  soundMissing?: boolean;
  /** Picks the melody's mixer channel. */
  channel?: ReactNode;
}

export function PianoRoll({
  engine,
  state,
  dispatch,
  dispatchTogether = (actions) => actions.forEach(dispatch),
  showPlayhead = true,
  tool = 'pencil',
  onToolChange = () => {},
  dragCancelled = false,
  importedSounds = [],
  onImportFiles,
  soundMissing = false,
  channel,
}: PianoRollProps) {
  const { clip, selectedIds, instrument, snap } = state;
  const snapTo = (step: number) => Math.round(step / snap) * snap;
  /** The start of the grid cell a position is in. Positions a hair before a line count as on it. */
  const cellAt = (step: number) => Math.floor(step / snap + 1e-6) * snap;

  const stateRef = useRef(state);
  stateRef.current = state;
  const drag = useRef<Drag | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const gridArea = useRef<HTMLDivElement>(null);
  const playheadLine = useRef<HTMLDivElement>(null);
  usePlayheadLine(engine, clip.length, showPlayhead, playheadLine);

  const gridWidth = clip.length * CELL_WIDTH;
  const selectedSet = new Set(selectedIds);
  const preview = (pitch: number, velocity = DEFAULT_VELOCITY) => void engine.previewNote(pitch, velocity);

  // Open with C5..C2 in view rather than the top of the range.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = topOfPitch(72);
  }, []);

  /** How much longer a note gets when its end is dragged by `by` steps, to a grid line at least a cell on. */
  const resizedEnd = ({ start, duration }: Note, by: number) =>
    Math.max(cellAt(start) + snap, snapTo(start + duration + by)) - start - duration;

  const [overlay, setOverlay] = useState<Overlay | null>(null);

  // Rows count down from the highest pitch, as they are drawn.
  const rowOf = (note: Note) => HIGHEST_PITCH - note.pitch;
  const noteAt = ({ step, row }: GridPoint) =>
    // The last one is drawn on top.
    stateRef.current.clip.notes.filter((n) => rowOf(n) === Math.floor(row) && step >= n.start && step < n.start + n.duration).at(-1);
  const sweep = (from: GridPoint, to: GridPoint) => pointsBetween(from, to, CELL_WIDTH / 4);
  const idsOn = (points: readonly GridPoint[]) => [...new Set(points.map((p) => noteAt(p)?.id).filter((id) => id !== undefined))];
  const eraseAt = (points: readonly GridPoint[]) => {
    const ids = idsOn(points);
    if (ids.length > 0) dispatch({ type: 'deleteNotes', ids });
  };
  const muteAt = (points: readonly GridPoint[], muted: boolean) => {
    const ids = idsOn(points);
    if (ids.length > 0) dispatch({ type: 'setMuted', ids, muted });
  };
  const paintAt = (points: readonly GridPoint[], start: number, length: number) => {
    const wanted = new Map<string, Note>();
    for (const { step, row } of points) {
      const pitch = HIGHEST_PITCH - Math.floor(row);
      if (pitch < LOWEST_PITCH || pitch > HIGHEST_PITCH) continue;
      const at = start + Math.floor((step - start) / length + 1e-6) * length;
      const key = `${pitch} ${at}`;
      if (!wanted.has(key)) wanted.set(key, { id: newNoteId(), pitch, start: at, duration: length, velocity: DEFAULT_VELOCITY });
    }
    if (wanted.size > 0) dispatch({ type: 'paintNotes', notes: [...wanted.values()] });
  };

  const endDrag = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    setOverlay(null);
    if (d?.kind === 'slice' && e.type !== 'pointercancel') {
      const to = relative(e).y / ROW_HEIGHT;
      const [first, last] = [Math.floor(Math.min(d.from, to)), Math.floor(Math.max(d.from, to))];
      const cuts = clip.notes
        .filter((n) => rowOf(n) >= first && rowOf(n) <= last && n.start < d.step && d.step < n.start + n.duration)
        .map((n) => ({ id: n.id, newId: newNoteId() }));
      if (cuts.length > 0) dispatch({ type: 'sliceNotes', cuts, at: d.step });
    }
    // A plain click (no drag) on a note inside a group selects just that note.
    if (d?.kind === 'move' && !d.moved && d.origins.length > 1) dispatch({ type: 'select', id: d.id });
    drag.current = null;
  };

  // ── Sound ──────────────────────────────────────────────────────────

  const [soundError, setSoundError] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [loadingSound, setLoadingSound] = useState<string | null>(null);
  const latestChoice = useRef(0);
  useEffect(() => setSoundError(null), [instrument.id]);

  /** Bring C4, where a sample plays at its original pitch, into view. */
  const showNote = (pitch: number) => {
    const view = scroller.current;
    if (!view) return;
    const top = topOfPitch(pitch);
    const height = view.clientHeight - RULER_HEIGHT - VELOCITY_LANE_HEIGHT;
    if (top < view.scrollTop || top + ROW_HEIGHT > view.scrollTop + height) view.scrollTop = top - height / 2;
  };

  /**
   * Use the sound for this melody if it can be loaded, and play it once. An
   * empty melody also gets a first note, at `step`, as long as the sample:
   * otherwise there would be nothing to see or play yet.
   */
  const chooseSound = async (sound: Sound, step = 0) => {
    const choice = ++latestChoice.current;
    setSoundError(null);
    const next = withSound(instrument, sound);
    if (sound.kind === 'preset') {
      setLoadingSound(null);
      dispatch({ type: 'setInstrument', instrument: next });
      const demo = presetById(sound.id)?.demo;
      void engine.auditionInstrument(next, demo?.pitches, demo?.seconds);
      return;
    }
    let seconds: number | null = null;
    setLoadingSound(sound.name);
    try {
      seconds = await engine.loadSample(sound.url);
    } catch (error) {
      console.warn('Looproom: could not load a sound for the sampler', error);
    }
    if (choice === latestChoice.current) setLoadingSound(null);
    // While it loaded, the user may have picked another sound or opened another melody.
    if (choice !== latestChoice.current || stateRef.current.instrument.id !== instrument.id) return;
    if (seconds === null) {
      setSoundError(`"${sound.name}" can't be played. The file may be missing or damaged.`);
      return;
    }
    void engine.previewSample(sound.url).catch(() => {});
    const setInstrument = { type: 'setInstrument', instrument: { ...next, volume: stateRef.current.instrument.volume } } as const;
    const { notes, length } = stateRef.current.clip;
    if (notes.length > 0) {
      dispatch(setInstrument);
      return;
    }
    const start = Math.min(Math.floor(step), length - 1);
    const steps = Math.ceil((seconds * engine.bpm * STEPS_PER_BEAT) / 60);
    const note = {
      id: newNoteId(),
      pitch: DEFAULT_ROOT_PITCH,
      start,
      duration: Math.min(Math.max(1, steps), length - start),
      velocity: DEFAULT_VELOCITY,
    };
    dispatchTogether([setInstrument, { type: 'addNote', note }]);
    showNote(DEFAULT_ROOT_PITCH);
  };

  const onDragOver = (e: DragEvent) => {
    if (!isSoundDrag(e.dataTransfer) && !(onImportFiles && isFileDrag(e))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };
  const onDrop = (e: DragEvent) => {
    setDropping(false);
    // Dropped beside the notes, on the sound's settings: the melody's first note goes at the start.
    const rect = gridArea.current?.getBoundingClientRect();
    const overNotes = (e.target as HTMLElement).closest('[data-testid="note-grid"]') !== null;
    const step = rect && overNotes ? stepAtX(e.clientX - rect.left, clip.length) : 0;
    const sound = droppedSound(e.dataTransfer);
    if (sound) {
      e.preventDefault();
      void chooseSound(sound, step);
    } else if (onImportFiles && isFileDrag(e)) {
      e.preventDefault();
      void onImportFiles(e.dataTransfer).then((imported) => {
        if (imported) void chooseSound(imported, step);
        else setSoundError('That could not be imported. Use a WAV or MP3 file.');
      });
    }
  };

  // ── Note grid ──────────────────────────────────────────────────────

  const onGridPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const { x, y } = relative(e);
    const { clip: current, defaultDuration, selectedIds: selection } = stateRef.current;
    const step = stepAtX(x, current.length);
    const pitch = pitchAtY(y);
    const at = { step, row: y / ROW_HEIGHT };
    const note = noteAt(at);

    if (!movesThings(tool)) {
      drag.current = beginTool(at, note);
    } else if (note) {
      const onEdge = (note.start + note.duration) * CELL_WIDTH - x <= RESIZE_HANDLE_PX;
      const wasSelected = selection.includes(note.id);
      if (e.shiftKey && !onEdge) {
        // Shift-click adds or removes a note from the selection; no drag.
        dispatch({ type: 'toggleSelect', id: note.id });
        if (!wasSelected) preview(note.pitch, note.velocity);
        return;
      }
      // Grabbing a note outside the selection selects just it (or adds it, with Shift on an edge).
      let ids: readonly string[] = selection;
      if (!wasSelected) {
        ids = e.shiftKey ? [...selection, note.id] : [note.id];
        dispatch(e.shiftKey ? { type: 'toggleSelect', id: note.id } : { type: 'select', id: note.id });
      }
      // The grabbed note goes first: it's the one whose length becomes the default.
      const origins = [note, ...current.notes.filter((n) => n.id !== note.id && ids.includes(n.id))];
      drag.current = onEdge
        ? { kind: 'resize', downStep: step, origins, moved: false }
        : { kind: 'move', id: note.id, origins, downStep: step, downPitch: pitch, lastPitch: note.pitch, moved: false };
      preview(note.pitch, note.velocity);
    } else if (e.shiftKey) {
      // Shift-click on empty space never draws a note, so a missed Shift-click can't add one.
      if (tool !== 'select') return;
      drag.current = { kind: 'marquee', from: at, moved: false, keep: selection };
    } else if (tool === 'select') {
      dispatch({ type: 'select', id: null });
      drag.current = { kind: 'marquee', from: at, moved: false, keep: [] };
    } else {
      const id = newNoteId();
      const start = Math.min(cellAt(step), cellAt(current.length - snap));
      dispatch({
        type: 'addNote',
        note: { id, pitch, start, duration: defaultDuration, velocity: DEFAULT_VELOCITY },
      });
      drag.current = { kind: 'create', id, start, stretched: false };
      preview(pitch);
    }
    capture(e);
  };

  /** The tools that act on whatever the pointer touches. */
  const beginTool = (at: GridPoint, note: Note | undefined): Drag | null => {
    switch (tool) {
      case 'paint': {
        const [start, length] = [cellAt(at.step), stateRef.current.defaultDuration];
        paintAt([at], start, length);
        preview(HIGHEST_PITCH - Math.floor(at.row));
        return { kind: 'paint', start, length, last: at };
      }
      case 'slice': {
        const step = snapTo(at.step);
        setOverlay({ kind: 'slice', step, from: at.row, to: at.row });
        return { kind: 'slice', step, from: at.row };
      }
      case 'delete':
        eraseAt([at]);
        return { kind: 'delete', last: at };
      case 'mute': {
        // What happens to the first note happens to the rest.
        const muted = note ? !note.muted : true;
        muteAt([at], muted);
        return { kind: 'mute', last: at, muted };
      }
      default:
        return null;
    }
  };

  const onGridPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const { x, y } = relative(e);
    const step = stepAtX(x, stateRef.current.clip.length);
    const at = { step, row: y / ROW_HEIGHT };
    if (!d) {
      // Show where a click would cut.
      if (tool === 'slice') setOverlay({ kind: 'slice', step: snapTo(step), from: at.row, to: at.row });
      return;
    }
    switch (d.kind) {
      case 'marquee': {
        const { from } = d;
        const moved = Math.max(Math.abs(step - from.step) * CELL_WIDTH, Math.abs(at.row - from.row) * ROW_HEIGHT) >= DRAG_THRESHOLD_PX;
        if (!d.moved && !moved) break;
        d.moved = true;
        setOverlay({ kind: 'marquee', from, to: at });
        const [top, bottom] = [Math.min(from.row, at.row), Math.max(from.row, at.row)];
        const [start, end] = [Math.min(from.step, step), Math.max(from.step, step)];
        const inside = stateRef.current.clip.notes.filter(
          (n) => rowOf(n) + 1 > top && rowOf(n) <= bottom && n.start < end && n.start + n.duration > start,
        );
        dispatch({ type: 'selectMany', ids: [...d.keep, ...inside.map((n) => n.id)] });
        break;
      }
      case 'paint':
        paintAt(sweep(d.last, at), d.start, d.length);
        d.last = at;
        break;
      case 'slice':
        setOverlay({ kind: 'slice', step: d.step, from: d.from, to: at.row });
        break;
      case 'delete':
        eraseAt(sweep(d.last, at));
        d.last = at;
        break;
      case 'mute':
        muteAt(sweep(d.last, at), d.muted);
        d.last = at;
        break;
      case 'move': {
        // Whole grid cells from where they were, so notes off the grid keep their feel.
        const deltaStep = snapTo(step - d.downStep);
        const deltaPitch = pitchAtY(y) - d.downPitch;
        if (deltaStep === 0 && deltaPitch === 0 && !d.moved) break;
        d.moved = true;
        dispatch({ type: 'moveNotes', origins: d.origins, deltaStep, deltaPitch });
        // Audition the grabbed note's new pitch, using the same clamp the reducer applies to the group.
        const pitches = d.origins.map((o) => o.pitch);
        const shift = Math.min(HIGHEST_PITCH - Math.max(...pitches), Math.max(LOWEST_PITCH - Math.min(...pitches), deltaPitch));
        const grabbed = d.origins[0]!;
        if (grabbed.pitch + shift !== d.lastPitch) {
          d.lastPitch = grabbed.pitch + shift;
          preview(d.lastPitch, grabbed.velocity);
        }
        break;
      }
      case 'resize':
        // Every selected note grows or shrinks by as much.
        if (!d.moved && Math.abs(step - d.downStep) * CELL_WIDTH < DRAG_THRESHOLD_PX) break;
        d.moved = true;
        dispatch({ type: 'resizeNotes', origins: d.origins, delta: resizedEnd(d.origins[0]!, step - d.downStep) });
        break;
      case 'create': {
        // A plain click keeps the default length; dragging out of the first cell draws the length.
        if (!d.stretched && cellAt(step) === d.start) break;
        d.stretched = true;
        dispatch({ type: 'resizeNote', id: d.id, duration: Math.max(snap, Math.ceil(step / snap - 1e-6) * snap - d.start) });
        break;
      }
      case 'velocity':
        break;
    }
  };

  const deleteNote = (e: { preventDefault(): void; target: EventTarget }) => {
    const noteEl = (e.target as HTMLElement).closest<HTMLElement>('[data-note-id]');
    if (!noteEl) return;
    e.preventDefault();
    drag.current = null;
    dispatch({ type: 'deleteNote', id: noteEl.dataset.noteId! });
  };

  // ── Velocity lane ──────────────────────────────────────────────────

  const noteForLaneX = (x: number): Note | undefined => {
    const { clip: current, selectedIds: sel } = stateRef.current;
    const step = stepAtX(x, current.length);
    const covering = current.notes.filter((n) => step >= n.start && step < n.start + n.duration);
    // Prefer the selected note, then the one that starts closest to the pointer.
    return (
      covering.find((n) => sel.includes(n.id)) ??
      covering.sort((a, b) => Math.abs(step - a.start) - Math.abs(step - b.start))[0]
    );
  };

  const onLanePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const { x, y } = relative(e);
    const note = noteForLaneX(x);
    if (!note) return;
    const { selectedIds: selection, clip: current } = stateRef.current;
    const inSelection = selection.includes(note.id);
    if (!inSelection) dispatch({ type: 'select', id: note.id });
    const others = inSelection ? current.notes.filter((n) => n.id !== note.id && selection.includes(n.id)) : [];
    const origins = [note, ...others];
    dispatch({ type: 'shiftVelocities', origins, delta: velocityAtY(y) - note.velocity });
    drag.current = { kind: 'velocity', origins };
    capture(e);
  };

  const onLanePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d?.kind !== 'velocity') return;
    dispatch({ type: 'shiftVelocities', origins: d.origins, delta: velocityAtY(relative(e).y) - d.origins[0]!.velocity });
  };

  // ── Render ─────────────────────────────────────────────────────────

  const beats = Array.from({ length: clip.length / STEPS_PER_BEAT }, (_, i) => i * STEPS_PER_BEAT);
  const gridLines = {
    backgroundImage: [
      'linear-gradient(to right, rgba(255,255,255,0.28) 1px, transparent 1px)',
      'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px)',
      'linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px)',
    ].join(', '),
    backgroundSize: `${CELL_WIDTH * STEPS_PER_BAR}px 100%, ${CELL_WIDTH * STEPS_PER_BEAT}px 100%, ${CELL_WIDTH * snap}px 100%`,
  };

  return (
    <section
      className="relative flex min-h-0 flex-1"
      aria-label="Notes"
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={onDrop}
    >
      {(dropping || loadingSound !== null) && (
        <div role="status" className="pointer-events-none absolute inset-0 z-40 grid place-items-center border-2 border-accent bg-app/70 text-base font-semibold">
          {dropping ? 'Drop to play this melody with the sound' : `Loading "${loadingSound}"…`}
        </div>
      )}
      <InstrumentPanel
        instrument={instrument}
        importedSounds={importedSounds}
        missing={soundMissing}
        channel={channel}
        error={soundError}
        onChoose={(sound) => void chooseSound(sound)}
        onChange={(next) => dispatch({ type: 'setInstrument', instrument: next })}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-8 shrink-0 items-center gap-3 border-b border-edge bg-panel px-2" role="toolbar" aria-label="Note tools">
          <ToolPicker label="Piano roll tool" tools={PIANO_ROLL_TOOLS} value={tool} onChange={onToolChange} />
          <label className="flex items-center gap-1.5">
            <span className="text-quiet">Snap</span>
            <select
              aria-label="Note snap"
              value={snap}
              onChange={(e) => dispatch({ type: 'setSnap', snap: Number(e.target.value) })}
              className={`${FLAT} bg-panel`}
            >
              {NOTE_SNAP_OPTIONS.map(({ label, steps }) => (
                <option key={label} value={steps}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={FLAT}
            disabled={clip.notes.length === 0}
            title="Move the selected notes, or all of them if none are selected, onto the grid"
            onClick={() => dispatch(quantizeAction(state))}
          >
            Quantize
          </button>
          {/* Not in the title bar, where it could push the notes down in the middle of a drag. */}
          {selectedIds.length > 1 && <span className="truncate text-accent">{selectedIds.length} notes selected</span>}
        </div>
        <div
          ref={scroller}
          className="relative min-h-0 flex-1 overflow-auto bg-app"
        >
          <div className="relative" style={{ width: KEYBOARD_WIDTH + gridWidth }}>
            {/* Ruler */}
            <div className="sticky top-0 z-30 flex bg-lcd" style={{ height: RULER_HEIGHT }}>
              <div className="sticky left-0 z-10 shrink-0 bg-lcd" style={{ width: KEYBOARD_WIDTH }} />
              <div
                data-testid="note-ruler"
                title="Click to choose where Paste puts notes"
                className="relative cursor-pointer border-b border-edge select-none"
                style={{ width: gridWidth, ...gridLines }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  const beat = Math.round(stepAtX(relative(e).x, clip.length) / STEPS_PER_BEAT);
                  dispatch({ type: 'setCursor', step: beat * STEPS_PER_BEAT });
                }}
              >
                <span
                  data-testid="paste-marker"
                  className="pointer-events-none absolute bottom-0 -ml-[5px] h-0 w-0 border-x-[5px] border-t-[8px] border-x-transparent border-t-accent"
                  style={{ left: Math.min(state.cursor, clip.length) * CELL_WIDTH }}
                />
                {beats.map((step) => (
                  <span
                    key={step}
                    className={`pointer-events-none absolute top-1 pl-1.5 font-lcd text-[13px] leading-none ${step % STEPS_PER_BAR === 0 ? 'text-ink' : 'text-quiet'}`}
                    style={{ left: step * CELL_WIDTH }}
                  >
                    {beatLabel(step)}
                  </span>
                ))}
              </div>
            </div>

            {/* Keyboard + note grid */}
            <div className="flex">
              <Keyboard onPress={(pitch) => void engine.noteOn(pitch, DEFAULT_VELOCITY)} onRelease={(pitch) => engine.noteOff(pitch)} />
              <div
                ref={gridArea}
                data-testid="note-grid"
                className={`relative touch-none select-none ${TOOLS[tool].cursor}`}
                style={{ width: gridWidth, height: GRID_HEIGHT }}
                onPointerDown={onGridPointerDown}
                onPointerMove={onGridPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onPointerLeave={() => {
                  if (!drag.current) setOverlay(null);
                }}
                onDoubleClick={(e) => {
                  if (movesThings(tool)) deleteNote(e);
                }}
                onContextMenu={deleteNote}
              >
                {PITCHES_TOP_DOWN.map((pitch) => (
                  <div
                    key={pitch}
                    className={`${isBlackKey(pitch) ? 'bg-[#2b353c]' : 'bg-[#36434b]'} ${pitch % 12 === 0 ? 'border-b border-raised' : ''}`}
                    style={{ height: ROW_HEIGHT }}
                  />
                ))}
                <div className="pointer-events-none absolute inset-0" style={gridLines} />

                {clip.notes.map((note) => (
                  <div
                    key={note.id}
                    data-note-id={note.id}
                    aria-label={`${noteName(note.pitch)} at ${positionLabel(note.start)}, ${Number(note.duration.toFixed(2))} steps, velocity ${note.velocity}${note.muted ? ', muted' : ''}`}
                    data-selected={selectedSet.has(note.id) || undefined}
                    className={`absolute overflow-hidden rounded-sm border text-[11px] leading-none font-semibold ${movesThings(tool) ? 'cursor-grab active:cursor-grabbing' : ''} ${
                      note.muted ? 'opacity-40 grayscale' : ''
                    } ${noteInk(note.velocity)} ${
                      selectedSet.has(note.id) ? 'border-ink ring-1 ring-ink' : 'border-edge'
                    }`}
                    style={{
                      left: note.start * CELL_WIDTH,
                      top: topOfPitch(note.pitch),
                      width: note.duration * CELL_WIDTH - 1,
                      height: ROW_HEIGHT - 1,
                      backgroundColor: noteColor(note.velocity),
                    }}
                  >
                    <span className="pointer-events-none absolute top-[2px] left-1">{noteName(note.pitch)}</span>
                    {movesThings(tool) && (
                      <span
                        className="absolute top-0 right-0 h-full cursor-ew-resize"
                        style={{ width: RESIZE_HANDLE_PX }}
                        aria-hidden
                      />
                    )}
                  </div>
                ))}
                {overlay && !dragCancelled && <NoteOverlay overlay={overlay} />}
              </div>
            </div>

            {/* Velocity lane */}
            <div className="sticky bottom-0 z-30 flex border-t-2 border-edge bg-grid" style={{ height: VELOCITY_LANE_HEIGHT }}>
              <div
                className="sticky left-0 z-10 flex shrink-0 items-center justify-end bg-panel pr-2 text-xs text-quiet"
                style={{ width: KEYBOARD_WIDTH }}
              >
                Velocity
              </div>
              <div
                data-testid="velocity-lane"
                className="relative cursor-ns-resize touch-none select-none"
                style={{ width: gridWidth, ...gridLines }}
                onPointerDown={onLanePointerDown}
                onPointerMove={onLanePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {clip.notes.map((note) => (
                  <div
                    key={note.id}
                    className={`pointer-events-none absolute bottom-0 rounded-t-sm ${selectedSet.has(note.id) ? 'bg-ink' : 'bg-melody'}`}
                    style={{
                      left: note.start * CELL_WIDTH + 2,
                      width: Math.min(note.duration * CELL_WIDTH - 4, CELL_WIDTH - 8),
                      height: (note.velocity / 127) * (VELOCITY_LANE_HEIGHT - 6),
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Playhead line over the grid (sticky ruler, keyboard and lane sit above it), moved by usePlayheadLine. */}
            <div
              ref={playheadLine}
              data-testid="piano-roll-playhead"
              hidden
              className="pointer-events-none absolute top-0 bottom-0 z-[15] w-0.5 bg-go"
              style={{ left: KEYBOARD_WIDTH }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

/** The selection box, or the line where notes will be cut. */
function NoteOverlay({ overlay }: { overlay: Overlay }) {
  if (overlay.kind === 'slice') {
    const [first, last] = [Math.floor(Math.min(overlay.from, overlay.to)), Math.floor(Math.max(overlay.from, overlay.to))];
    return (
      <div
        data-testid="note-slice-line"
        className="pointer-events-none absolute z-10 w-0 border-l-2 border-dashed border-ink"
        style={{ left: overlay.step * CELL_WIDTH - 1, top: first * ROW_HEIGHT, height: (last - first + 1) * ROW_HEIGHT }}
      />
    );
  }
  const { from, to } = overlay;
  return (
    <div
      data-testid="note-selection-box"
      className="pointer-events-none absolute z-10 border border-accent bg-accent/15"
      style={{
        left: Math.min(from.step, to.step) * CELL_WIDTH,
        width: Math.abs(to.step - from.step) * CELL_WIDTH,
        top: Math.min(from.row, to.row) * ROW_HEIGHT,
        height: Math.abs(to.row - from.row) * ROW_HEIGHT,
      }}
    />
  );
}

/** Puts the selected notes on the grid, or all of them if none are selected. */
export function quantizeAction({ clip, selectedIds, snap }: PianoRollState): PianoRollAction {
  return { type: 'quantize', ids: selectedIds.length > 0 ? selectedIds : clip.notes.map((n) => n.id), grid: snap };
}

/**
 * Makes the selected notes touch, or all of them. One selected note counts as
 * none: it has no other to reach, and the note drawn last is always selected.
 */
export function legatoAction({ clip, selectedIds }: PianoRollState): PianoRollAction {
  return { type: 'legato', ids: selectedIds.length > 1 ? selectedIds : clip.notes.map((n) => n.id) };
}

/** Length, velocity and Clear, for the window's title bar. */
export function PianoRollTools({ state, dispatch }: Pick<PianoRollProps, 'state' | 'dispatch'>) {
  const { clip, selectedIds } = state;
  // The slider shows the most recently selected note and sets all selected notes.
  const primary = clip.notes.find((n) => n.id === selectedIds.at(-1)) ?? null;
  return (
    <>
      <label className="flex items-center gap-1.5">
        <span className="text-quiet">Length</span>
        <select
          value={clip.length / STEPS_PER_BAR}
          onChange={(e) => dispatch({ type: 'setBars', bars: Number(e.target.value) })}
          className={`${FLAT} bg-bar`}
        >
          {BAR_OPTIONS.map((bars) => (
            <option key={bars} value={bars}>
              {bars} {bars === 1 ? 'bar' : 'bars'}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1.5">
        <span className="text-quiet">Velocity</span>
        <input
          type="range"
          min={1}
          max={127}
          step={1}
          aria-label="Selected note velocity"
          disabled={!primary}
          value={primary?.velocity ?? DEFAULT_VELOCITY}
          onChange={(e) => dispatch({ type: 'setVelocities', ids: selectedIds, velocity: Number(e.target.value) })}
          className="w-24 accent-accent disabled:opacity-40"
        />
        <span className="w-7 font-lcd">{primary ? primary.velocity : '–'}</span>
      </label>
      <button type="button" className={FLAT} onClick={() => dispatch({ type: 'clear' })}>
        Clear notes
      </button>
    </>
  );
}
