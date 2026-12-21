import { useEffect, useRef, type RefObject } from 'react';
import type { AudioEngine } from '../engine';
import { CELL_WIDTH } from './geometry';
import type { PianoRollState } from './pianoRollState';

/**
 * The slice of the engine the piano roll uses. Taking a Pick instead of the
 * class lets tests pass a plain fake, same as the sequencer.
 */
export type PianoRollEngine = Pick<
  AudioEngine,
  | 'setMelody'
  | 'setMelodyInstrument'
  | 'previewNote'
  | 'noteOn'
  | 'noteOff'
  | 'loadSample'
  | 'previewSample'
  | 'bpm'
  | 'auditionInstrument'
  | 'playheadPosition'
>;

/** Push the clip and its instrument to the engine whenever they change. */
export function useMelodySync(engine: PianoRollEngine, state: PianoRollState): void {
  const { clip, instrument } = state;
  useEffect(() => engine.setMelody(clip), [engine, clip]);
  useEffect(() => engine.setMelodyInstrument(instrument), [engine, instrument]);
}

/**
 * Moves the playhead line every animation frame, straight on the DOM node.
 * The line glides continuously, so doing it through React state would
 * re-render the whole roll 60 times a second.
 *
 * The engine's position is unwrapped (it keeps counting across loops); it's
 * wrapped here to this clip's length, which is what keeps a 2-bar melody and
 * a 1-bar drum pattern showing the same musical time.
 */
export function usePlayheadLine(
  engine: PianoRollEngine,
  clipLength: number,
  enabled: boolean,
  line: RefObject<HTMLElement | null>,
): void {
  const lengthRef = useRef(clipLength);
  lengthRef.current = clipLength;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const el = line.current;
      const position = enabledRef.current ? engine.playheadPosition : null;
      if (el) {
        if (position === null) {
          el.hidden = true;
        } else {
          el.hidden = false;
          const x = (position % lengthRef.current) * CELL_WIDTH;
          el.style.transform = `translateX(${x}px)`;
          el.dataset.step = String(Math.floor(position % lengthRef.current));
        }
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [engine, line]);
}
