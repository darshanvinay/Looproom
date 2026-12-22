import { useCallback, useEffect, useState } from 'react';
import type { AudioEngine } from '../engine';
import type { SequencerState } from './sequencerState';

/**
 * The slice of the engine's public API the sequencer UI uses. Components take
 * this instead of the concrete class so tests can pass a plain fake.
 */
export type SequencerEngine = Pick<
  AudioEngine,
  | 'start'
  | 'stop'
  | 'isPlaying'
  | 'playheadStep'
  | 'setPattern'
  | 'setBpm'
  | 'setInstrumentVolume'
  | 'previewInstrument'
>;

/** Push pattern, tempo and volumes to the engine whenever they change. */
export function useEngineSync(engine: SequencerEngine, state: SequencerState): void {
  const { pattern, bpm, volumes } = state;
  useEffect(() => engine.setPattern(pattern), [engine, pattern]);
  useEffect(() => engine.setBpm(bpm), [engine, bpm]);
  useEffect(() => {
    for (const [id, volume] of Object.entries(volumes)) engine.setInstrumentVolume(id, volume);
  }, [engine, volumes]);
}

/** Play/Stop. `playing` mirrors the engine after each call. */
export function useTransport(engine: SequencerEngine) {
  const [playing, setPlaying] = useState(engine.isPlaying);

  const play = useCallback(async (fromStep?: number) => {
    await engine.start(fromStep);
    // A Stop pressed while start() was resuming audio wins.
    setPlaying(engine.isPlaying);
  }, [engine]);

  const stop = useCallback(() => {
    engine.stop();
    setPlaying(false);
  }, [engine]);

  /** Re-read the engine, for when playback stopped by itself. */
  const refresh = useCallback(() => setPlaying(engine.isPlaying), [engine]);

  return { playing, play, stop, refresh };
}

/**
 * The step currently audible, read from the engine once per animation frame
 * while playing. Re-renders only when the step changes.
 */
export function usePlayhead(engine: SequencerEngine, playing: boolean): number | null {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    if (!playing) {
      setStep(null);
      return;
    }
    let frame = 0;
    const read = () => {
      setStep(engine.playheadStep);
      frame = requestAnimationFrame(read);
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [engine, playing]);
  return step;
}
