import { useEffect, useRef } from 'react';
import type { AudioEngine } from '../engine';
import { FOCUS } from '../ui/styles';
import { meterFill } from './decibels';

export type MeterEngine = Pick<AudioEngine, 'watchLevels' | 'levelsOf'>;

/** Meters jump up and fall slowly, or short sounds would be gone before anyone saw them. */
const FALL_PER_SECOND = 0.6;

/**
 * Left and right level of a channel. Drawn straight on the DOM every frame,
 * like the playhead, so the mixer doesn't re-render while music plays.
 */
export function LevelMeter({ engine, channelId, clipLight = false }: { engine: MeterEngine; channelId: string; clipLight?: boolean }) {
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const unwatch = engine.watchLevels();
    const shown = [0, 0];
    let last = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const fall = (Math.max(0, now - last) / 1000) * FALL_PER_SECOND;
      last = now;
      const levels = engine.levelsOf(channelId);
      [levels?.left ?? 0, levels?.right ?? 0].forEach((level, i) => {
        const next = Math.max(meterFill(level), shown[i]! - fall, 0);
        const bar = (i === 0 ? left : right).current;
        if (bar && next !== shown[i]) bar.style.transform = `scaleY(${next})`;
        shown[i] = next;
        if (level > 1 && light.current) light.current.dataset.clipped = 'true';
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      unwatch();
    };
  }, [engine, channelId]);

  return (
    <div className="flex flex-col gap-1">
      {clipLight && (
        <button
          ref={light}
          type="button"
          aria-label="Clear the clip light"
          title="Lights up when the output is too loud and distorts. Click to clear."
          onClick={(e) => delete e.currentTarget.dataset.clipped}
          className={`h-2 w-[13px] rounded-sm bg-lcd data-clipped:bg-red-500 ${FOCUS}`}
        />
      )}
      <div aria-hidden className="flex min-h-0 flex-1 gap-px" data-testid={`meter-${channelId}`}>
        {[left, right].map((bar, i) => (
          <div key={i} className="relative w-1.5 overflow-hidden bg-lcd">
            <div ref={bar} className="absolute inset-0 origin-bottom bg-go" style={{ transform: 'scaleY(0)' }} />
          </div>
        ))}
      </div>
    </div>
  );
}
