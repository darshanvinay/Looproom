import { useRef, type PointerEvent } from 'react';
import { capturePointer } from './pointer';

interface KnobProps {
  label: string;
  /** 0..1 */
  value: number;
  /** The value in its own unit, e.g. "20 ms". A percentage if left out. */
  text?: string;
  onChange: (value: number) => void;
  size?: number;
  /** Double-click. */
  onReset?: () => void;
  /** Fill from the middle, for something that goes both ways, such as pan. */
  fromCentre?: boolean;
}

/** Pointer travel for the full range. */
const DRAG_RANGE_PX = 150;

const point = (value: number, radius: number) => {
  const angle = ((135 + 270 * value) * Math.PI) / 180;
  return `${12 + radius * Math.cos(angle)} ${12 + radius * Math.sin(angle)}`;
};

/**
 * A rotary control from 0 to 1: drag up or down. The range input inside it is
 * invisible and only there for the keyboard and screen readers.
 */
export function Knob({ label, value, text, onChange, size = 28, onReset, fromCentre = false }: KnobProps) {
  const drag = useRef<{ y: number; value: number } | null>(null);
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current) return;
    const next = drag.current.value + (drag.current.y - e.clientY) / DRAG_RANGE_PX;
    onChange(Math.min(1, Math.max(0, Math.round(next * 100) / 100)));
  };
  const from = fromCentre ? Math.min(0.5, value) : 0;
  const to = fromCentre ? Math.max(0.5, value) : value;
  return (
    <div
      title={`${label}: ${text ?? Math.round(value * 100)}. Drag up or down${onReset ? ', double-click to reset' : ''}.`}
      onDoubleClick={onReset}
      className="relative shrink-0 cursor-ns-resize touch-none rounded-full has-focus-visible:ring-2 has-focus-visible:ring-accent"
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { y: e.clientY, value };
        capturePointer(e);
      }}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <svg aria-hidden width={size} height={size} viewBox="0 0 24 24">
        <path d={`M${point(0, 10)}A10 10 0 1 1 ${point(1, 10)}`} fill="none" strokeWidth={2.5} className="stroke-lcd" />
        <path
          d={`M${point(from, 10)}A10 10 0 ${to - from > 2 / 3 ? 1 : 0} 1 ${point(to, 10)}`}
          fill="none"
          strokeWidth={2.5}
          className="stroke-accent"
        />
        <circle cx={12} cy={12} r={7} className="fill-raised-hi" />
        <path d={`M12 12L${point(value, 6)}`} strokeWidth={2} className="stroke-ink" />
      </svg>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        aria-label={label}
        aria-valuetext={text}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
    </div>
  );
}
