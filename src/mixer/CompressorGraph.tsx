import { useEffect, useRef } from 'react';
import { reductionFor, type AudioEngine, type CompressorCurve } from '../engine';

export type ReductionEngine = Pick<AudioEngine, 'reductionOf'>;

const SIZE = 110;
/** Quietest level shown. */
const FLOOR_DB = -60;
/** What the bar shows at full height. */
const MOST_DB = 24;

const at = (db: number) => ((db - FLOOR_DB) / -FLOOR_DB) * SIZE;

interface CompressorGraphProps {
  engine: ReductionEngine;
  channelId: string;
  effectId: string;
  settings: CompressorCurve;
}

/** How loud a sound comes out (up) for how loud it goes in (across), and how much it's being turned down now. */
export function CompressorGraph({ engine, channelId, effectId, settings }: CompressorGraphProps) {
  const bar = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);

  // Straight on the DOM, like the level meters.
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const reduction = engine.reductionOf(channelId, effectId) ?? 0;
      if (bar.current) bar.current.style.transform = `scaleY(${Math.min(1, reduction / MOST_DB)})`;
      const written = `${reduction < 0.05 ? '' : '-'}${reduction.toFixed(1)} dB`;
      if (text.current && text.current.textContent !== written) text.current.textContent = written;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [engine, channelId, effectId]);

  const curve = Array.from({ length: -FLOOR_DB + 1 }, (_, i) => {
    const level = FLOOR_DB + i;
    return `${at(level).toFixed(1)} ${(SIZE - Math.max(0, at(level - reductionFor(level, settings)))).toFixed(1)}`;
  }).join('L');

  return (
    <div className="flex items-end gap-3">
      <svg role="img" aria-label="Compressor curve" width={SIZE} height={SIZE} className="shrink-0 rounded border border-edge bg-lcd">
        <path d={`M0 ${SIZE}L${SIZE} 0`} className="stroke-raised" />
        <path d={`M${at(settings.threshold)} 0V${SIZE}`} strokeDasharray="3 3" className="stroke-raised" />
        <path d={`M${curve}`} fill="none" strokeWidth={2} className="stroke-accent" />
      </svg>
      <div className="flex flex-col items-start gap-1 text-xs text-quiet">
        <div aria-hidden className="relative h-20 w-3 overflow-hidden rounded-sm bg-lcd">
          <div ref={bar} data-testid="reduction" className="absolute inset-0 origin-top bg-accent" style={{ transform: 'scaleY(0)' }} />
        </div>
        Turned down by
        <span ref={text} className="font-lcd text-ink" />
      </div>
    </div>
  );
}
