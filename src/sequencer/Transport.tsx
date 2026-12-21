import { useState, type ReactNode } from 'react';
import { MAX_BPM, MIN_BPM } from '../engine';

interface TransportProps {
  playing: boolean;
  /** False when there's nothing to play. */
  canPlay?: boolean;
  bpm: number;
  onPlay: () => void;
  onStop: () => void;
  onBpmChange: (bpm: number) => void;
  /** Shows the Clear button when given. */
  onClear?: () => void;
  /** Extra controls, after BPM. */
  children?: ReactNode;
}

export function Transport({
  playing,
  canPlay = true,
  bpm,
  onPlay,
  onStop,
  onBpmChange,
  onClear,
  children,
}: TransportProps) {
  // What's typed in the BPM box. Kept separately so a half-typed value like
  // "9" (on the way to "95") doesn't get clamped to the minimum mid-edit.
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);

  const commitDraft = () => {
    if (bpmDraft === null) return;
    const value = Number(bpmDraft);
    if (bpmDraft.trim() !== '' && Number.isFinite(value)) onBpmChange(value);
    setBpmDraft(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={onPlay}
        disabled={playing || !canPlay}
        className="rounded-md bg-emerald-600 px-5 py-2 font-bold hover:bg-emerald-500 disabled:opacity-40 disabled:hover:bg-emerald-600"
      >
        ▶ Play
      </button>
      <button
        type="button"
        onClick={onStop}
        disabled={!playing}
        className="rounded-md bg-neutral-700 px-5 py-2 font-bold hover:bg-neutral-600 disabled:opacity-40 disabled:hover:bg-neutral-700"
      >
        ■ Stop
      </button>

      <label className="ml-4 flex items-center gap-2">
        <span className="text-neutral-400">BPM</span>
        <input
          type="number"
          inputMode="numeric"
          min={MIN_BPM}
          max={MAX_BPM}
          value={bpmDraft ?? String(bpm)}
          onChange={(e) => {
            setBpmDraft(e.target.value);
            const value = Number(e.target.value);
            // Apply live once the number is in range; out-of-range waits for blur/Enter.
            if (e.target.value !== '' && value >= MIN_BPM && value <= MAX_BPM) onBpmChange(value);
          }}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitDraft();
          }}
          className="w-20 rounded-md bg-neutral-800 px-2 py-2 tabular-nums"
        />
      </label>

      {children}

      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="ml-auto rounded-md px-3 py-2 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
        >
          Clear
        </button>
      )}
    </div>
  );
}
