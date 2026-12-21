import { Knob } from '../ui/Knob';
import { FOCUS, RAISED } from '../ui/styles';
import type { InstrumentDefinition } from './instruments';
import { STEPS_PER_BEAT } from './instruments';

interface TrackRowProps {
  instrument: InstrumentDefinition;
  steps: readonly boolean[];
  volume: number;
  playheadStep: number | null;
  selected: boolean;
  onToggle: (step: number) => void;
  onVolumeChange: (volume: number) => void;
  /** Clicking the name plays the sound and selects it. */
  onSelect: () => void;
}

export function TrackRow({
  instrument,
  steps,
  volume,
  playheadStep,
  selected,
  onToggle,
  onVolumeChange,
  onSelect,
}: TrackRowProps) {
  const { label } = instrument;
  return (
    <div className="flex min-w-[640px] items-center gap-2.5" role="group" aria-label={label}>
      <Knob label={`${label} volume`} value={volume} onChange={onVolumeChange} />
      <button
        type="button"
        className={`h-10 w-26 shrink-0 px-3 text-left font-semibold ${RAISED} ${FOCUS} ${selected ? 'ring-2 ring-accent' : ''}`}
        onClick={onSelect}
        aria-label={`Preview ${label}`}
        aria-current={selected || undefined}
        title={`Hear and select ${label}`}
      >
        {label}
      </button>

      <div className="grid flex-1 grid-cols-16 gap-1">
        {steps.map((on, step) => {
          const isCurrent = step === playheadStep;
          const evenBeat = Math.floor(step / STEPS_PER_BEAT) % 2 === 0;
          return (
            <button
              key={step}
              type="button"
              aria-label={`${label} step ${step + 1}`}
              aria-pressed={on}
              data-current={isCurrent || undefined}
              onClick={() => onToggle(step)}
              className={[
                'h-10 rounded border border-edge shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] hover:brightness-115',
                FOCUS,
                on ? 'bg-accent' : evenBeat ? 'bg-[#6b7780]' : 'bg-[#7c5f5b]',
                isCurrent ? 'ring-2 ring-go' : '',
              ].join(' ')}
            />
          );
        })}
      </div>
    </div>
  );
}
