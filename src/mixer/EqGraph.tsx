import { useMemo, useRef, type PointerEvent } from 'react';
import { EFFECTS, eqFilters, responseOf, type EffectSettings } from '../engine';
import { capturePointer } from '../ui/pointer';
import { FOCUS } from '../ui/styles';
import { EQ_BANDS, formatFrequency, formatGain, fromPosition, toPosition } from './effectControls';

const WIDTH = 300;
const HEIGHT = 150;
/** The curve is worked out at this many places across. */
const POINTS = 100;
/** Tops and bottoms out a little past what one band can do. */
const RANGE_DB = 21;
const FREQUENCY = EFFECTS.eq.lowFrequency;
const GAIN = EFFECTS.eq.lowGain;

const xOf = (frequency: number) => toPosition(FREQUENCY, frequency) * WIDTH;
const yOf = (db: number) => HEIGHT / 2 - (Math.min(RANGE_DB, Math.max(-RANGE_DB, db)) / RANGE_DB) * (HEIGHT / 2);

interface EqGraphProps {
  settings: EffectSettings<'eq'>;
  band: number;
  onSelectBand: (band: number) => void;
  onChange: (change: Record<string, number>) => void;
}

/** What the EQ does to every frequency, with a point to drag for each band. */
export function EqGraph({ settings, band, onSelectBand, onChange }: EqGraphProps) {
  const graph = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const curve = useMemo(() => {
    const filters = eqFilters(settings);
    return Array.from({ length: POINTS + 1 }, (_, i) => {
      const db = responseOf(filters, fromPosition(FREQUENCY, i / POINTS));
      return `${((i / POINTS) * WIDTH).toFixed(1)} ${yOf(db).toFixed(1)}`;
    }).join('L');
  }, [settings]);

  const move = (e: PointerEvent, index: number) => {
    const box = graph.current?.getBoundingClientRect();
    if (!dragging.current || !box) return;
    const { frequency, gain } = EQ_BANDS[index]!;
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const db = (0.5 - (e.clientY - box.top) / box.height) * 2 * RANGE_DB;
    onChange({
      [frequency]: fromPosition(FREQUENCY, x),
      // Half a dB from the middle counts as the middle, so a band is easy to put back.
      [gain]: Math.abs(db) < 0.5 ? 0 : Math.min(GAIN.max, Math.max(GAIN.min, db)),
    });
  };

  return (
    <div ref={graph} role="group" aria-label="EQ curve" className="relative shrink-0 rounded border border-edge bg-lcd select-none" style={{ width: WIDTH, height: HEIGHT }}>
      <svg aria-hidden width={WIDTH} height={HEIGHT} className="absolute inset-0 overflow-hidden">
        {[100, 1000, 10000].map((f) => (
          <g key={f}>
            <path d={`M${xOf(f)} 0V${HEIGHT}`} className="stroke-panel" />
            <text x={xOf(f) + 3} y={HEIGHT - 4} fontSize={10} className="fill-quiet">
              {f < 1000 ? f : `${f / 1000}k`}
            </text>
          </g>
        ))}
        {[-12, 0, 12].map((db) => (
          <path key={db} d={`M0 ${yOf(db)}H${WIDTH}`} className={db === 0 ? 'stroke-raised' : 'stroke-panel'} />
        ))}
        <path d={`M${curve}`} fill="none" strokeWidth={2} className="stroke-accent" />
      </svg>
      {EQ_BANDS.map(({ label, frequency, gain }, index) => (
        <button
          key={label}
          type="button"
          aria-label={`${label}: ${formatFrequency(settings[frequency])}, ${formatGain(settings[gain])}`}
          aria-pressed={index === band}
          title={`${label}. Drag to change it, double-click for 0 dB.`}
          onClick={() => onSelectBand(index)}
          onDoubleClick={() => onChange({ [gain]: 0 })}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            dragging.current = true;
            onSelectBand(index);
            capturePointer(e);
          }}
          onPointerMove={(e) => move(e, index)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          className={`absolute flex h-5 w-5 -translate-1/2 cursor-move touch-none items-center justify-center rounded-full border border-edge text-[11px] font-bold text-on-accent ${index === band ? 'z-10 bg-accent' : 'bg-quiet'} ${FOCUS}`}
          style={{ left: xOf(settings[frequency]), top: yOf(settings[gain]) }}
        >
          {index + 1}
        </button>
      ))}
    </div>
  );
}
