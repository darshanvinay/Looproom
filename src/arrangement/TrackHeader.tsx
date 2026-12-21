import type { TrackMix } from '../engine';
import type { LibraryPattern } from '../project/projectState';
import type { ArrangementTrack } from './arrangementState';
import { HEADER_WIDTH, TRACK_HEIGHT } from './geometry';
import { TRACK_STYLES } from './trackStyles';

interface TrackHeaderProps {
  track: ArrangementTrack;
  /** Patterns this track can play. */
  patterns: readonly LibraryPattern[];
  openPatternId: string;
  onMixChange: (mix: Partial<TrackMix>) => void;
  onChoosePattern: (id: string) => void;
  onAddClip: () => void;
}

export function TrackHeader({ track, patterns, openPatternId, onMixChange, onChoosePattern, onAddClip }: TrackHeaderProps) {
  const { name, muted, soloed, volume } = track;
  return (
    <div
      role="group"
      aria-label={`${name} track`}
      className="sticky left-0 z-20 flex shrink-0 border-r border-b border-neutral-700 border-b-neutral-800 bg-neutral-900"
      style={{ width: HEADER_WIDTH, height: TRACK_HEIGHT }}
    >
      <div className={`w-1 shrink-0 ${TRACK_STYLES[track.source].stripe}`} />
      <div className="flex min-w-0 flex-1 flex-col justify-between px-3 py-2">
        <div className="flex items-center gap-1">
          <span className="mr-auto truncate font-semibold">{name}</span>
          <MixButton label={`Mute ${name}`} on={muted} onClass="bg-red-500 text-white" onClick={() => onMixChange({ muted: !muted })}>
            M
          </MixButton>
          <MixButton label={`Solo ${name}`} on={soloed} onClass="bg-amber-400 text-black" onClick={() => onMixChange({ soloed: !soloed })}>
            S
          </MixButton>
        </div>
        <div className="flex items-center gap-2 text-xs text-neutral-400">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            aria-label={`${name} track volume`}
            onChange={(e) => onMixChange({ volume: Number(e.target.value) })}
            className="min-w-0 flex-1 accent-neutral-300"
          />
          <span className="w-7 text-right tabular-nums">{Math.round(volume * 100)}</span>
        </div>
        <div className="flex items-center gap-1 text-xs">
          <select
            aria-label={`${name} pattern to add`}
            value={openPatternId}
            onChange={(e) => onChoosePattern(e.target.value)}
            className="min-w-0 flex-1 rounded bg-neutral-800 px-1.5 py-1"
          >
            {patterns.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onAddClip}
            aria-label={`Add ${name} clip`}
            title="Add this pattern at the playhead"
            className="rounded bg-neutral-700 px-2 py-1 font-semibold hover:bg-neutral-600"
          >
            + Add
          </button>
        </div>
      </div>
    </div>
  );
}

interface MixButtonProps {
  label: string;
  on: boolean;
  onClass: string;
  onClick: () => void;
  children: string;
}

function MixButton({ label, on, onClass, onClick, children }: MixButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      className={`h-6 w-6 rounded text-xs font-bold ${on ? onClass : 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'}`}
    >
      {children}
    </button>
  );
}
