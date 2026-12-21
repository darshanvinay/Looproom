import { capturePointer } from '../ui/pointer';
import { isBlackKey, noteName } from '../engine';
import { KEYBOARD_WIDTH, PITCHES_TOP_DOWN, ROW_HEIGHT } from './geometry';

/** Vertical piano keyboard, highest note on top. A key plays for as long as it's pressed. */
export function Keyboard({ onPress, onRelease }: { onPress: (pitch: number) => void; onRelease: (pitch: number) => void }) {
  return (
    <div
      className="sticky left-0 z-20 shrink-0 border-r border-edge bg-panel"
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
            onPointerDown={(e) => {
              // Captured, so letting go outside the key still ends the note.
              capturePointer(e);
              onPress(pitch);
            }}
            onPointerUp={() => onRelease(pitch)}
            onPointerCancel={() => onRelease(pitch)}
            className={[
              'flex w-full items-center justify-end pr-1.5 text-[11px] leading-none select-none',
              black
                ? 'bg-[#20272b] text-quiet hover:bg-raised'
                : 'bg-ink text-[#46515a] hover:bg-white',
              isC ? 'border-b border-raised font-bold text-on-accent' : 'border-b border-quiet',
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
