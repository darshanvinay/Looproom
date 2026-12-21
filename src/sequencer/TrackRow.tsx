import type { InstrumentDefinition } from './instruments';
import { STEPS_PER_BEAT } from './instruments';

interface TrackRowProps {
  instrument: InstrumentDefinition;
  steps: readonly boolean[];
  volume: number;
  playheadStep: number | null;
  /** Tailwind classes for an active cell. */
  accentClass: string;
  onToggle: (step: number) => void;
  onVolumeChange: (volume: number) => void;
  onPreview: () => void;
}

export function TrackRow({
  instrument,
  steps,
  volume,
  playheadStep,
  accentClass,
  onToggle,
  onVolumeChange,
  onPreview,
}: TrackRowProps) {
  return (
    <div className="flex items-center gap-3" role="group" aria-label={instrument.label}>
      <button
        type="button"
        className="flex w-24 shrink-0 items-center justify-between rounded-md bg-neutral-800 px-3 py-2 text-left font-semibold hover:bg-neutral-700"
        onClick={onPreview}
        aria-label={`Preview ${instrument.label}`}
        title={`Preview ${instrument.label}`}
      >
        {instrument.label}
        <span aria-hidden className="text-xs text-neutral-400">
          ▶
        </span>
      </button>

      <div className="grid flex-1 grid-cols-16 gap-1">
        {steps.map((on, step) => {
          const isCurrent = step === playheadStep;
          const beatStart = step % STEPS_PER_BEAT === 0 && step > 0;
          return (
            <button
              key={step}
              type="button"
              aria-label={`${instrument.label} step ${step + 1}`}
              aria-pressed={on}
              data-current={isCurrent || undefined}
              onClick={() => onToggle(step)}
              className={[
                'h-10 rounded-sm transition-colors duration-75',
                beatStart ? 'ml-2' : '',
                on
                  ? accentClass
                  : Math.floor(step / STEPS_PER_BEAT) % 2 === 0
                    ? 'bg-neutral-800 hover:bg-neutral-700'
                    : 'bg-neutral-800/60 hover:bg-neutral-700',
                isCurrent ? 'ring-2 ring-white brightness-150' : '',
              ].join(' ')}
            />
          );
        })}
      </div>

      <label className="flex w-36 shrink-0 items-center gap-2 text-xs text-neutral-400">
        <span className="sr-only">{instrument.label} volume</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          className="w-24 accent-neutral-300"
        />
        <span className="w-8 text-right tabular-nums">{Math.round(volume * 100)}</span>
      </label>
    </div>
  );
}
