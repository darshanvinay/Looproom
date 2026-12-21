import { STEPS_PER_BAR } from '../pianoRoll/pianoRollState';

/** Where a sound held over empty space would start. Its length isn't known until it has loaded. */
export function SoundDropMarker({ start, stepWidth }: { start: number; stepWidth: number }) {
  return (
    <div
      data-testid="sound-drop"
      className="pointer-events-none absolute inset-y-px z-20 flex min-w-24 items-center rounded-[3px] border-2 border-dashed border-accent bg-accent/20 px-2 text-xs font-semibold whitespace-nowrap"
      style={{ left: start * stepWidth, width: STEPS_PER_BAR * stepWidth }}
    >
      Place here
    </div>
  );
}
