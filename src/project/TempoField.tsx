import { useState } from 'react';
import { MAX_BPM, MIN_BPM } from '../engine';
import { LCD } from '../ui/styles';

export function TempoField({ bpm, onChange }: { bpm: number; onChange: (bpm: number) => void }) {
  // What's typed in the box. Kept separately so a half-typed value like "9"
  // (on the way to "95") doesn't get clamped to the minimum mid-edit.
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const value = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(value)) onChange(value);
    setDraft(null);
  };

  return (
    <label className={`flex h-8 items-baseline gap-1 px-2 ${LCD}`}>
      <input
        type="number"
        inputMode="numeric"
        min={MIN_BPM}
        max={MAX_BPM}
        value={draft ?? String(bpm)}
        onChange={(e) => {
          setDraft(e.target.value);
          const value = Number(e.target.value);
          // Apply live once the number is in range; out-of-range waits for blur/Enter.
          if (e.target.value !== '' && value >= MIN_BPM && value <= MAX_BPM) onChange(value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          // Leaving the field commits, and gives the keyboard back to the shortcuts.
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
        className="h-full w-12 bg-transparent font-lcd text-lg outline-none"
      />
      <span className="text-[11px] text-quiet">BPM</span>
    </label>
  );
}
