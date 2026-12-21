import { isBlackKey, noteName } from '../engine';
import { KEYBOARD_WIDTH, PITCHES_TOP_DOWN, ROW_HEIGHT } from './geometry';

/** Vertical piano keyboard, highest note on top. Clicking a key plays it. */
export function Keyboard({ onPlay }: { onPlay: (pitch: number) => void }) {
  return (
    <div
      className="sticky left-0 z-20 shrink-0 border-r border-neutral-700 bg-neutral-900"
      style={{ width: KEYBOARD_WIDTH }}
      role="group"
      aria-label="Piano keyboard"
    >
      {PITCHES_TOP_DOWN.map((pitch) => {
        const black = isBlackKey(pitch);
        const name = noteName(pitch);
        const isC = pitch % 12 === 0;
        return (
          <button
            key={pitch}
            type="button"
            aria-label={name}
            onPointerDown={() => onPlay(pitch)}
            className={[
              'flex w-full items-center justify-end pr-1.5 text-[10px] leading-none select-none',
              black
                ? 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'
                : 'bg-neutral-200 text-neutral-600 hover:bg-white',
              isC ? 'border-b border-neutral-500 font-bold text-neutral-900' : 'border-b border-neutral-300/30',
            ].join(' ')}
            style={{ height: ROW_HEIGHT, width: black ? '70%' : '100%' }}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
