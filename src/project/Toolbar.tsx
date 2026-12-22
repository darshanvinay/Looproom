import { useRef, type ReactNode } from 'react';
import { usePositionReadout } from '../arrangement/useArrangementEngine';
import type { AudioEngine, PlaybackMode } from '../engine';
import { Icon, type IconName } from '../ui/Icon';
import { isSoundDrag } from '../sounds/sound';
import { isFileDrag } from '../ui/pointer';
import { FLAT, FOCUS, LCD, RAISED, RAISED_ON } from '../ui/styles';
import type { LibraryPattern } from './projectState';
import { TempoField } from './TempoField';

/** The windows that open under the playlist. */
export type EditorId = 'pianoRoll' | 'channelRack' | 'mixer';

const EDITOR_TABS: readonly { id: EditorId; label: string; icon: IconName }[] = [
  { id: 'pianoRoll', label: 'Piano roll', icon: 'pianoRoll' },
  { id: 'channelRack', label: 'Channel rack', icon: 'channelRack' },
  { id: 'mixer', label: 'Mixer', icon: 'mixer' },
];

interface ToolbarProps {
  engine: Pick<AudioEngine, 'playheadPosition'>;
  /** File, Edit and Help. */
  menus: ReactNode;
  projectName: string;
  /** There are changes since the last save. */
  unsaved: boolean;
  onRenameProject: () => void;
  mode: PlaybackMode;
  onModeChange: (mode: PlaybackMode) => void;
  playing: boolean;
  /** False when there's nothing to play. */
  canPlay: boolean;
  onPlay: () => void;
  onStop: () => void;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  /** Where the position display rests when stopped, in steps. */
  restPosition: number;
  metronome: boolean;
  onMetronomeChange: (on: boolean) => void;
  patterns: readonly LibraryPattern[];
  currentPatternId: string;
  onOpenPattern: (id: string) => void;
  editor: EditorId | null;
  onShowPlaylist: () => void;
  onToggleEditor: (id: EditorId) => void;
}

export function Toolbar(props: ToolbarProps) {
  const { engine, mode, playing, canPlay, patterns, editor } = props;
  const readout = useRef<HTMLOutputElement>(null);
  usePositionReadout(engine, props.restPosition, readout);

  const modeButton = (id: PlaybackMode, label: string, title: string) => (
    <button
      type="button"
      aria-pressed={mode === id}
      title={title}
      onClick={() => props.onModeChange(id)}
      className={`h-[17px] w-12 rounded-sm text-xs leading-none font-bold ${FOCUS} ${
        mode === id ? 'bg-accent text-on-accent' : 'bg-lcd text-quiet hover:text-ink'
      }`}
    >
      {label}
    </button>
  );
  const transportButton = `flex h-[34px] w-10 items-center justify-center disabled:opacity-45 ${RAISED} ${FOCUS}`;
  const tab = (on: boolean) =>
    `flex h-[34px] items-center gap-2 px-3 font-semibold whitespace-nowrap ${FOCUS} ${on ? RAISED_ON : RAISED}`;

  return (
    <header className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3.5 gap-y-2 border-b-2 border-edge bg-bar px-2.5 py-2">
      <div className="flex items-center gap-0.5">
        <h1 className="mr-2 text-lg font-bold">Looproom</h1>
        {props.menus}
        <button
          type="button"
          aria-label={`Project: ${props.projectName}${props.unsaved ? ', unsaved changes' : ''}`}
          title={`${props.projectName}${props.unsaved ? ' (unsaved changes)' : ''}. Click to rename.`}
          onClick={props.onRenameProject}
          className={`${FLAT} ${FOCUS} flex max-w-44 items-center gap-1.5 text-quiet`}
        >
          <span className="truncate">{props.projectName}</span>
          {props.unsaved && <span className="size-1.5 shrink-0 rounded-full bg-accent" />}
        </button>
      </div>

      <div className="flex items-center gap-1.5" role="group" aria-label="Transport">
        <div className="flex flex-col gap-0.5" role="group" aria-label="What plays">
          {modeButton('pattern', 'PAT', 'Pattern: loop the open beat and melody')}
          {modeButton('song', 'SONG', 'Song: play the playlist')}
        </div>
        <button
          type="button"
          aria-label="Play"
          title={canPlay ? 'Play (Space)' : 'Add a clip to the playlist to play the song'}
          onClick={props.onPlay}
          disabled={playing || !canPlay}
          className={`${transportButton} text-go`}
        >
          <svg aria-hidden width={15} height={15} viewBox="0 0 16 16">
            <path d="M4 2l10 6-10 6z" fill="currentColor" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Stop"
          title={playing ? 'Stop (Space)' : 'Silence echoes and reverb'}
          onClick={props.onStop}
          className={transportButton}
        >
          <svg aria-hidden width={15} height={15} viewBox="0 0 16 16">
            <path d="M3 3h10v10H3z" fill="currentColor" />
          </svg>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <TempoField bpm={props.bpm} onChange={props.onBpmChange} />
        <output
          ref={readout}
          aria-label="Position (bar.beat.sixteenth)"
          title="Bar . beat . sixteenth"
          className={`h-8 w-24 text-center font-lcd text-lg leading-[30px] ${LCD}`}
        />
        <button
          type="button"
          aria-label="Metronome"
          aria-pressed={props.metronome}
          title="Metronome"
          onClick={() => props.onMetronomeChange(!props.metronome)}
          className={`flex h-8 w-9 items-center justify-center ${FOCUS} ${props.metronome ? RAISED_ON : RAISED}`}
        >
          <Icon name="metronome" />
        </button>
      </div>

      <select
        aria-label="Current pattern"
        title="Current pattern"
        value={props.currentPatternId}
        onChange={(e) => props.onOpenPattern(e.target.value)}
        className={`h-8 px-2 font-semibold ${RAISED} ${FOCUS}`}
      >
        {/* Recordings have no editor to open. */}
        {patterns.filter((p) => p.source !== 'audio').map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>

      <nav aria-label="Windows" className="ml-auto flex flex-wrap gap-1">
        <button
          type="button"
          aria-current={editor === null ? 'page' : undefined}
          onClick={props.onShowPlaylist}
          className={tab(editor === null)}
        >
          <Icon name="playlist" />
          Playlist
        </button>
        {EDITOR_TABS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            aria-current={editor === id ? 'page' : undefined}
            onClick={() => props.onToggleEditor(id)}
            // Holding a sound over the tab opens the window, so it can be dropped there.
            onDragEnter={(e) => {
              if (id === 'pianoRoll' && editor !== id && (isSoundDrag(e.dataTransfer) || isFileDrag(e))) props.onToggleEditor(id);
            }}
            className={tab(editor === id)}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </nav>
    </header>
  );
}
