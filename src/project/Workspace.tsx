import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Arrangement } from '../arrangement/Arrangement';
import { arrangementEnd, freeTrackAt, newClipId, type ArrangementAction } from '../arrangement/arrangementState';
import { snapFloor } from '../arrangement/geometry';
import { usePlaybackEnd, type ArrangementEngine } from '../arrangement/useArrangementEngine';
import { useClipCommands } from '../arrangement/useClipCommands';
import { inPane, menuItem, shortcutList, type Command, type Pane } from '../commands/commands';
import { isMacPlatform } from '../commands/shortcuts';
import { useShortcuts } from '../commands/useShortcuts';
import { useProjectHistory } from '../history/useProjectHistory';
import type { Clipboard } from '../clipboard/clipboard';
import { clipboardCommands } from '../clipboard/clipboardCommands';
import type { AssetLibrary } from '../assets/assetLibrary';
import { filesFromDrop } from '../assets/importFiles';
import { useAssets } from '../assets/useAssets';
import { assetUrl, type AudioEngine, type PlaybackMode, type TrackSource } from '../engine';
import { ChannelSelect } from '../mixer/ChannelSelect';
import type { ReductionEngine } from '../mixer/CompressorGraph';
import type { MeterEngine } from '../mixer/LevelMeter';
import { Mixer } from '../mixer/Mixer';
import { PianoRoll, PianoRollTools, legatoAction, quantizeAction } from '../pianoRoll/PianoRoll';
import type { PianoRollAction } from '../pianoRoll/pianoRollState';
import { Sequencer } from '../sequencer/Sequencer';
import type { SequencerAction } from '../sequencer/sequencerState';
import { useTransport } from '../sequencer/useSequencerEngine';
import { createInstrument, droppedSound, isMissingSample, type Sound } from '../sounds/sound';
import { Menu } from '../ui/Menu';
import { FLAT } from '../ui/styles';
import { PIANO_ROLL_TOOLS, PLAYLIST_TOOLS, TOOLS, type ToolId } from '../ui/tools';
import { Browser } from './Browser';
import { EditorWindow } from './EditorWindow';
import { projectsUsing, type OpenedProject } from './persistence/projectLibrary';
import type { ProjectStore } from './persistence/projectStore';
import { useOpenElsewhere } from './persistence/useOpenElsewhere';
import { useProjectPersistence, type AutosaveStatus } from './persistence/useProjectPersistence';
import { useProjectDialogs } from './ProjectDialogs';
import {
  lengthInSteps,
  newPatternId,
  samplesUsed,
  trackSourceOf,
  type LibraryPattern,
} from './projectState';
import { Toolbar, type EditorId } from './Toolbar';
import { useProjectSync, type ProjectEngine } from './useProjectSync';
import { useSoundDragActive, useSoundDrop } from './useSoundDrop';

const AUTOSAVE_LABELS: Record<AutosaveStatus, string> = {
  saved: 'Changes autosaved',
  pending: 'Autosaving…',
  failed: 'Autosave failed',
};

/** One line at the bottom of the screen about what the open window does. */
const HINTS: Record<EditorId | 'playlist', string> = {
  playlist: 'Double-click a clip to open it. Drag it to move it, or below the last track to play it at the same time. Drag sounds here from the browser or Finder.',
  pianoRoll: 'Click to draw a note, right-click to delete it. Drag a sound or an audio file here to play the melody with it.',
  channelRack: 'Click a step to turn it on or off. Click a name to hear that sound.',
  mixer: 'Click a channel to see its effects and what plays through it. Double-click its name to rename it, or a fader or knob to reset it.',
};

/** Mouse gestures, listed in Help with the shortcuts. */
const MOUSE_TIPS = [
  ['Double-click', 'Open a clip in its editor, or add one on empty space'],
  ['Shift-click', 'Select several clips or notes'],
] as const;

const MAC = isMacPlatform();
/** What the tool in use does, for the bottom of the screen. */
const TOOL_HINTS: Record<ToolId, string> = {
  select: 'Drag over empty space to select. Drag to move, or drag an edge to resize.',
  pencil: 'Click to draw. Drag while drawing to set the length.',
  paint: 'Drag to repeat along the grid.',
  slice: 'Click to cut in two. Drag up or down to cut several.',
  delete: 'Click or drag over what you want to delete.',
  mute: 'Click to mute or unmute. Drag to do several.',
  slip: 'Drag a clip to move the music inside it. The clip stays where it is.',
};

const EDIT_MENU = ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'duplicateClips', 'duplicateNotes', 'deleteClips', 'deleteNotes', 'quantize', 'legato', 'loopSelection'];

const EDITOR_HEIGHTS: Record<EditorId, number> = { pianoRoll: 420, channelRack: 300, mixer: 400 };
const EDITOR_FOR: Record<TrackSource, 'channelRack' | 'pianoRoll'> = { drums: 'channelRack', melody: 'pianoRoll' };

export type WorkspaceEngine = ProjectEngine &
  ArrangementEngine &
  MeterEngine &
  ReductionEngine &
  Pick<AudioEngine, 'silenceEffects' | 'setPlaybackMode' | 'setMetronomeEnabled' | 'previewSample' | 'stopPreview' | 'unloadSample' | 'samplePeaks'>;

/**
 * Clicking a button with the mouse doesn't focus it, so Space keeps meaning
 * play/stop afterwards. Tabbing to a button still works as usual.
 */
function keepSpaceForTransport(e: MouseEvent) {
  const button = (e.target as HTMLElement).closest('button');
  if (!button) return;
  if (button.draggable) {
    // Preventing the default would also prevent dragging it, so take the focus away afterwards.
    const done = () => {
      button.blur();
      window.removeEventListener('mouseup', done);
      window.removeEventListener('dragend', done);
    };
    window.addEventListener('mouseup', done);
    window.addEventListener('dragend', done);
    return;
  }
  e.preventDefault();
  // Still commit whatever was being typed, e.g. a BPM value.
  (document.activeElement as HTMLElement | null)?.blur();
}

interface WorkspaceProps {
  engine: WorkspaceEngine;
  store: ProjectStore;
  /** The user's imported sounds. */
  assetLibrary: AssetLibrary;
  clipboard: Clipboard;
  /** What to start with. Read once, on mount. */
  opened: OpenedProject;
  /** Work on another project instead. Expects a fresh workspace for it, so nothing is left from this one. */
  onOpenProject: (next: OpenedProject) => void;
}

/** Owns the open project. The playlist is always there; one editor at a time opens under it. */
export function Workspace({ engine, store, assetLibrary, clipboard, opened, onOpenProject }: WorkspaceProps) {
  const history = useProjectHistory(opened.project);
  const { project, dispatch } = history;
  useProjectSync(engine, project);
  const assets = useAssets(assetLibrary);

  const [mode, setMode] = useState<PlaybackMode>('song');
  const [editor, setEditor] = useState<EditorId | null>(null);
  const [expanded, setExpanded] = useState(false);
  /** Which part of the screen was used last. Delete and Escape go there. */
  const [activePane, setActivePane] = useState<'playlist' | 'editor'>('playlist');
  const [currentSource, setCurrentSource] = useState<TrackSource>('drums');
  const [metronome, setMetronome] = useState(false);
  const [playlistTool, setPlaylistTool] = useState<ToolId>('select');
  const [pianoRollTool, setPianoRollTool] = useState<ToolId>('pencil');
  /** A recording picked last, which Pencil and Paint then use on melody tracks. */
  const [recordingId, setRecordingId] = useState<string | null>(null);

  const { arrangement, patterns, openPatternIds } = project;
  const importedSounds = useMemo(() => assets.assets.map((a) => ({ url: assetUrl(a.id), name: a.name })), [assets.assets]);
  const importDropped = async (data: DataTransfer): Promise<Sound | null> => {
    const result = await assets.importFiles(filesFromDrop(data));
    const asset = result?.added[0] ?? result?.duplicates[0];
    return asset ? { kind: 'sample', url: assetUrl(asset.id), name: asset.name } : null;
  };
  // Not while the library is loading: nothing is missing until we know what's there.
  const silentPatternIds = useMemo(
    () =>
      new Set(
        patterns
          .filter((p) => assets.status === 'ready' && samplesUsed(p).some((s) => isMissingSample(s, assets.assets)))
          .map((p) => p.id),
      ),
    [patterns, assets.status, assets.assets],
  );
  const currentPatternId = openPatternIds[currentSource];

  const dispatchSequencer = useCallback((action: SequencerAction) => dispatch({ type: 'sequencer', action }), [dispatch]);
  const dispatchPianoRoll = useCallback((action: PianoRollAction) => dispatch({ type: 'pianoRoll', action }), [dispatch]);
  const dispatchArrangement = useCallback((action: ArrangementAction) => dispatch({ type: 'arrangement', action }), [dispatch]);
  const clipCommands = useClipCommands(arrangement, dispatchArrangement);

  // ── Playback ───────────────────────────────────────────────────────

  const { playing, play, stop, refresh } = useTransport(engine);
  usePlaybackEnd(engine, refresh);
  useEffect(() => engine.setPlaybackMode(mode), [engine, mode]);
  useEffect(() => engine.setMetronomeEnabled(metronome), [engine, metronome]);

  /** Echoes and reverb ring out after Stop. Pressing it again cuts them off. */
  const stopOrSilence = () => {
    if (!engine.isPlaying) engine.silenceEffects();
    stop();
  };
  const changeMode = (next: PlaybackMode) => {
    if (next === mode) return;
    stop();
    setMode(next);
  };
  /** Opening or closing a window picks what Play plays, but never interrupts what is playing. */
  const suggestMode = (next: PlaybackMode) => {
    if (!playing) changeMode(next);
  };

  const { loop, cursor, clips } = arrangement;
  const songEnd = arrangementEnd(clips);
  const canPlay = mode === 'pattern' || songEnd > 0;
  const playFrom = (step: number) => {
    if (!canPlay) return;
    if (mode === 'pattern') {
      void play();
      return;
    }
    let from = step;
    if (loop.enabled && (from < loop.start || from >= loop.end)) from = loop.start;
    else if (!loop.enabled && from >= songEnd) from = 0;
    void play(from);
  };
  const seek = (step: number) => {
    dispatchArrangement({ type: 'setCursor', step });
    if (engine.isPlaying && mode === 'song') {
      stop();
      playFrom(step);
    }
  };

  // ── Saving and loading ─────────────────────────────────────────────

  const { dialog, ...dialogs } = useProjectDialogs();
  const files = useProjectPersistence(store, opened, project, dialogs, (next) => {
    stop();
    onOpenProject(next);
  });
  const { info, notice, autosaveStatus } = files;
  const openElsewhere = useOpenElsewhere(info.id);
  useEffect(() => void (document.title = `${info.name} - Looproom`), [info.name]);

  // ── Windows ────────────────────────────────────────────────────────

  const showEditor = (id: EditorId) => {
    setEditor(id);
    if (id === 'mixer') return;
    setCurrentSource(id === 'channelRack' ? 'drums' : 'melody');
    suggestMode('pattern');
  };
  const closeEditor = () => {
    setEditor(null);
    setExpanded(false);
    setActivePane('playlist');
    suggestMode('song');
  };
  const openPattern = (id: string) => {
    const pattern = patterns.find((p) => p.id === id);
    if (!pattern) return;
    if (pattern.source === 'audio') {
      setRecordingId(id);
      return;
    }
    if (pattern.source === 'melody') setRecordingId(null);
    dispatch({ type: 'openPattern', id });
    showEditor(EDITOR_FOR[pattern.source]);
  };
  const addPattern = (source: TrackSource, copy: boolean) =>
    dispatch({ type: 'addPattern', id: newPatternId(), source, copy });
  const addClip = (pattern: LibraryPattern) => {
    const source = trackSourceOf(pattern);
    const length = lengthInSteps(pattern, project.sequencer.bpm);
    const start = snapFloor(cursor, arrangement.snap);
    // With no track free there, the first one takes it at its next free space.
    const track =
      freeTrackAt(arrangement, source, start, length) ?? arrangement.tracks.find((t) => t.source === source);
    if (!track) return;
    dispatchArrangement({
      type: 'addClip',
      clip: { id: newClipId(), trackId: track.id, patternId: pattern.id, start, length },
    });
  };

  const { dropSound, status: soundStatus } = useSoundDrop({
    engine,
    project,
    dispatch,
    onOpenPianoRoll: () => {
      showEditor('pianoRoll');
      setActivePane('editor');
    },
  });
  const recordingExists = patterns.some((p) => p.id === recordingId);
  const soundDragged = useSoundDragActive();
  const loadPeaks = useCallback((sample: string, buckets: number) => engine.samplePeaks(sample, buckets), [engine]);

  const patternName = (source: TrackSource) => patterns.find((p) => p.id === openPatternIds[source])?.name ?? '';
  const patternTools = (source: TrackSource) => (
    <div className="flex">
      <button type="button" className={FLAT} title="New empty pattern" onClick={() => addPattern(source, false)}>
        New
      </button>
      <button type="button" className={FLAT} title="Copy this pattern" onClick={() => addPattern(source, true)}>
        Duplicate
      </button>
    </div>
  );
  const windowProps = { expanded, onExpandedChange: setExpanded, onClose: closeEditor };

  // ── Commands ───────────────────────────────────────────────────────

  const pane: Pane = activePane === 'editor' && editor ? editor : 'playlist';
  const { hasSelection } = clipCommands;
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  const editing = clipboardCommands({ clipboard, project, projectId: info.id, dispatch, pane, say: setMessage });
  const { selectedIds: selectedNotes } = project.pianoRoll;
  const canSelect = pane === 'playlist' || pane === 'pianoRoll';
  const anythingSelected = pane === 'playlist' ? hasSelection : pane === 'pianoRoll' && selectedNotes.length > 0;
  const deselect = () => {
    if (pane === 'playlist') dispatchArrangement({ type: 'select', id: null });
    else if (pane === 'pianoRoll') dispatchPianoRoll({ type: 'select', id: null });
  };
  const nudge = (id: string, key: string, help: string, delta: number, rows: number): Command => ({
    id,
    label: help,
    shortcuts: [key],
    pane: 'playlist',
    enabled: hasSelection,
    repeats: true,
    run: () => clipCommands.move(delta, rows),
  });
  const moveNotes = (id: string, key: string, help: string, deltaStep: number, deltaPitch: number): Command => ({
    id,
    label: help,
    shortcuts: [key],
    pane: 'pianoRoll',
    enabled: selectedNotes.length > 0,
    repeats: true,
    run: () => {
      const { notes } = project.pianoRoll.clip;
      dispatchPianoRoll({ type: 'moveNotes', origins: notes.filter((n) => selectedNotes.includes(n.id)), deltaStep, deltaPitch });
    },
  });
  const toolCommands = (
    [
      ['playlist', PLAYLIST_TOOLS, setPlaylistTool],
      ['pianoRoll', PIANO_ROLL_TOOLS, setPianoRollTool],
    ] as const
  ).flatMap(([toolPane, tools, setTool]) =>
    tools.map((id): Command => ({
      id: `${toolPane}-${id}`,
      label: `${TOOLS[id].label} tool`,
      shortcuts: [TOOLS[id].shortcut],
      pane: toolPane,
      run: () => setTool(id),
    })),
  );
  const tool = pane === 'playlist' ? playlistTool : pane === 'pianoRoll' ? pianoRollTool : null;
  const cancel = () => {
    if (history.pointerHeld) history.cancelGesture();
    else if (tool !== null && tool !== 'select') (pane === 'playlist' ? setPlaylistTool : setPianoRollTool)('select');
    else deselect();
  };
  /** Everything with a shortcut. The keyboard, the menus and Help all read this list. */
  const commands: Command[] = [
    { id: 'play', label: 'Play or stop', shortcuts: ['space'], run: () => (engine.isPlaying ? stop() : playFrom(cursor)) },
    { id: 'save', label: 'Save', shortcuts: ['mod+s'], run: () => void files.save() },
    {
      id: 'undo',
      label: history.undoLabel ? `Undo ${history.undoLabel}` : 'Undo',
      help: 'Undo',
      shortcuts: ['mod+z'],
      enabled: history.undoLabel !== null || history.gestureActive,
      repeats: true,
      run: history.undo,
    },
    {
      id: 'redo',
      label: history.redoLabel ? `Redo ${history.redoLabel}` : 'Redo',
      help: 'Redo',
      shortcuts: MAC ? ['mod+shift+z'] : ['mod+shift+z', 'ctrl+y'],
      enabled: history.redoLabel !== null,
      repeats: true,
      run: history.redo,
    },
    { id: 'cut', label: 'Cut', shortcuts: ['mod+x'], enabled: anythingSelected, run: editing.cut },
    { id: 'copy', label: 'Copy', shortcuts: ['mod+c'], enabled: anythingSelected, run: () => void editing.copy() },
    { id: 'paste', label: 'Paste', shortcuts: ['mod+v'], enabled: canSelect, repeats: true, run: editing.paste },
    { id: 'selectAll', label: 'Select all', shortcuts: ['mod+a'], enabled: canSelect, run: editing.selectAll },
    { id: 'duplicateClips', label: 'Duplicate clips', shortcuts: ['mod+d'], pane: 'playlist', enabled: hasSelection, run: clipCommands.duplicate },
    {
      id: 'duplicateNotes',
      label: 'Duplicate notes',
      shortcuts: ['mod+d'],
      pane: 'pianoRoll',
      enabled: selectedNotes.length > 0,
      run: editing.duplicateNotes,
    },
    {
      id: 'deleteClips',
      label: 'Delete clips',
      help: 'Delete what is selected',
      shortcuts: ['delete', 'backspace'],
      pane: 'playlist',
      enabled: hasSelection,
      run: clipCommands.remove,
    },
    {
      id: 'deleteNotes',
      label: 'Delete notes',
      help: 'Delete what is selected',
      shortcuts: ['delete', 'backspace'],
      pane: 'pianoRoll',
      enabled: selectedNotes.length > 0,
      run: () => dispatchPianoRoll({ type: 'deleteNotes', ids: selectedNotes }),
    },
    { id: 'loopSelection', label: 'Loop selection', pane: 'playlist', enabled: hasSelection, run: clipCommands.loopSelection },
    nudge('nudgeLeft', 'arrowleft', 'Nudge clips', -arrangement.snap, 0),
    nudge('nudgeRight', 'arrowright', 'Nudge clips', arrangement.snap, 0),
    nudge('moveUp', 'arrowup', 'Move clips to another track', 0, -1),
    nudge('moveDown', 'arrowdown', 'Move clips to another track', 0, 1),
    moveNotes('notesLeft', 'arrowleft', 'Nudge notes', -project.pianoRoll.snap, 0),
    moveNotes('notesRight', 'arrowright', 'Nudge notes', project.pianoRoll.snap, 0),
    moveNotes('notesUp', 'arrowup', 'Move notes by a semitone', 0, 1),
    moveNotes('notesDown', 'arrowdown', 'Move notes by a semitone', 0, -1),
    moveNotes('notesOctaveUp', 'shift+arrowup', 'Move notes by an octave', 0, 12),
    moveNotes('notesOctaveDown', 'shift+arrowdown', 'Move notes by an octave', 0, -12),
    {
      id: 'quantize',
      label: 'Quantize notes',
      shortcuts: ['q'],
      pane: 'pianoRoll',
      enabled: project.pianoRoll.clip.notes.length > 0,
      run: () => dispatchPianoRoll(quantizeAction(project.pianoRoll)),
    },
    {
      id: 'legato',
      label: 'Connect notes',
      help: 'Stretch each note to the next one',
      // Control on a Mac too: Cmd+L is the browser's address bar.
      shortcuts: ['ctrl+l'],
      pane: 'pianoRoll',
      enabled: project.pianoRoll.clip.notes.length > 1,
      run: () => dispatchPianoRoll(legatoAction(project.pianoRoll)),
    },
    ...toolCommands,
    { id: 'cancel', label: 'Cancel a drag, go back to Select, or deselect', shortcuts: ['escape'], run: cancel },
  ];
  useShortcuts(commands, pane, MAC);

  // The first tool of each is the usual one, whose hint covers the whole window.
  const usual = tool === null || tool === (pane === 'playlist' ? 'select' : 'pencil');
  const hint = usual ? HINTS[pane] : TOOL_HINTS[tool];

  const menus = (
    <>
      <Menu
        label="File"
        items={[
          { label: 'New project', onSelect: () => void files.newProject() },
          { label: 'Open project…', onSelect: () => void files.open() },
          menuItem(commands.find((c) => c.id === 'save')!, MAC),
          { label: 'Save as…', onSelect: () => void files.saveAs() },
          { label: 'Rename project…', onSelect: () => void files.rename() },
          { label: 'Duplicate project', onSelect: () => void files.duplicate() },
          { label: 'Go back to last save', disabled: info.savedAt === null, onSelect: () => void files.revert() },
        ]}
      />
      <Menu
        label="Edit"
        items={commands.filter((c) => EDIT_MENU.includes(c.id) && inPane(c, pane)).map((c) => menuItem(c, MAC))}
      />
      <Menu label="Help">
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 p-2.5 whitespace-nowrap">
          {[...shortcutList(commands, MAC), ...MOUSE_TIPS].map(([keys, action]) => (
            <div key={action} className="contents">
              <dt className="text-quiet">{keys}</dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
      </Menu>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" onMouseDown={keepSpaceForTransport}>
      <Toolbar
        engine={engine}
        menus={menus}
        projectName={info.name}
        unsaved={files.unsaved}
        onRenameProject={() => void files.rename()}
        mode={mode}
        onModeChange={changeMode}
        playing={playing}
        canPlay={canPlay}
        onPlay={() => playFrom(cursor)}
        onStop={stopOrSilence}
        bpm={project.sequencer.bpm}
        onBpmChange={(bpm) => dispatchSequencer({ type: 'setBpm', bpm })}
        restPosition={mode === 'song' ? cursor : 0}
        metronome={metronome}
        onMetronomeChange={setMetronome}
        patterns={patterns}
        currentPatternId={currentPatternId}
        onOpenPattern={openPattern}
        editor={editor}
        onShowPlaylist={closeEditor}
        onToggleEditor={(id) => {
          if (id === editor) {
            closeEditor();
            return;
          }
          showEditor(id);
          setActivePane('editor');
        }}
      />

      <div className="flex min-h-0 flex-1">
        <Browser
          patterns={patterns}
          currentPatternId={currentPatternId}
          onOpenPattern={(id) => {
            const recording = patterns.find((p) => p.id === id && p.source === 'audio');
            if (recording) {
              setRecordingId(id);
              for (const sample of samplesUsed(recording)) void engine.previewSample(sample).catch(() => {});
              return;
            }
            openPattern(id);
            setActivePane('editor');
          }}
          onAddClip={addClip}
          onPreviewInstrument={(id) => void engine.previewInstrument(id)}
          onPreviewPreset={(preset) => void engine.auditionInstrument(createInstrument('audition', preset), preset.demo.pitches, preset.demo.seconds)}
          silentPatternIds={silentPatternIds}
          usersOf={({ id }) =>
            patterns.filter((p) => samplesUsed(p).includes(assetUrl(id))).map((p) => p.name)
          }
          otherProjectsUsing={({ id }) => projectsUsing(store, assetUrl(id), info.id)}
          assets={assets}
          onPreviewAsset={({ id }) => engine.previewSample(assetUrl(id))}
          onAssetRemoved={({ id }) => {
            engine.stopPreview();
            engine.unloadSample(assetUrl(id));
          }}
        />
        <main className="flex min-w-0 flex-1 flex-col">
          <div
            className={`min-h-0 flex-1 ${editor && expanded ? 'hidden' : 'flex'}`}
            onPointerDownCapture={() => setActivePane('playlist')}
            onFocusCapture={() => setActivePane('playlist')}
          >
            <Arrangement
              engine={engine}
              project={project}
              dispatch={dispatch}
              songMode={mode === 'song'}
              tool={playlistTool}
              onToolChange={setPlaylistTool}
              brushIds={{ ...openPatternIds, ...(recordingExists && { melody: recordingId! }) }}
              dragCancelled={history.gestureCancelled}
              onSeek={seek}
              onOpenPattern={openPattern}
              onDropSound={(target, data) => void dropSound(target, droppedSound(data) ?? importDropped(data))}
              soundDragged={soundDragged}
              soundStatus={soundStatus}
              loadPeaks={loadPeaks}
            />
          </div>

          {editor && (
            <div
              className="contents"
              onPointerDownCapture={() => setActivePane('editor')}
              onFocusCapture={() => setActivePane('editor')}
            >
              {editor === 'pianoRoll' && (
                <EditorWindow
                  title={`Piano roll: ${patternName('melody')}`}
                  height={EDITOR_HEIGHTS.pianoRoll}
                  tools={
                    <>
                      {patternTools('melody')}
                      <PianoRollTools state={project.pianoRoll} dispatch={dispatchPianoRoll} />
                    </>
                  }
                  {...windowProps}
                >
                  <PianoRoll
                    engine={engine}
                    state={project.pianoRoll}
                    dispatch={dispatchPianoRoll}
                    showPlayhead={mode === 'pattern'}
                    tool={pianoRollTool}
                    onToolChange={setPianoRollTool}
                    dragCancelled={history.gestureCancelled}
                    dispatchTogether={(actions) => dispatch(actions.map((action) => ({ type: 'pianoRoll', action })), 'instrument')}
                    importedSounds={importedSounds}
                    onImportFiles={importDropped}
                    channel={
                      <ChannelSelect
                        project={project}
                        dispatch={dispatch}
                        source={{ kind: 'melody', id: openPatternIds.melody }}
                        name={patternName('melody')}
                      />
                    }
                    soundMissing={silentPatternIds.has(openPatternIds.melody)}
                  />
                </EditorWindow>
              )}
              {editor === 'channelRack' && (
                <EditorWindow
                  title={`Channel rack: ${patternName('drums')}`}
                  height={EDITOR_HEIGHTS.channelRack}
                  tools={
                    <>
                      {patternTools('drums')}
                      <button type="button" className={FLAT} onClick={() => dispatchSequencer({ type: 'clearPattern' })}>
                        Clear steps
                      </button>
                    </>
                  }
                  {...windowProps}
                >
                  <Sequencer
                    engine={engine}
                    state={project.sequencer}
                    dispatch={dispatchSequencer}
                    playing={playing && mode === 'pattern'}
                    channelOf={({ id, label }) => (
                      <ChannelSelect project={project} dispatch={dispatch} source={{ kind: 'drum', id }} name={label} />
                    )}
                  />
                </EditorWindow>
              )}
              {editor === 'mixer' && (
                <EditorWindow title="Mixer" height={EDITOR_HEIGHTS.mixer} {...windowProps}>
                  <Mixer engine={engine} project={project} dispatch={dispatch} />
                </EditorWindow>
              )}
            </div>
          )}
        </main>
      </div>

      <footer className="flex h-[26px] shrink-0 items-center justify-between gap-4 bg-lcd px-2.5 text-[13px] whitespace-nowrap text-quiet">
        <span className="truncate">{hint}</span>
        <div className="flex gap-3">
          {openElsewhere && (
            <p role="alert" className="text-red-300">
              This project is open in another tab. Edit it in one tab only, or changes may be lost.
            </p>
          )}
          <p aria-live="polite" className="text-ink">
            {message ?? notice}
          </p>
          <p className={autosaveStatus === 'failed' ? 'text-red-300' : ''}>{AUTOSAVE_LABELS[autosaveStatus]}</p>
        </div>
      </footer>
      {dialog}
    </div>
  );
}
