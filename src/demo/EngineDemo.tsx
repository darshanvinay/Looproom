import { useEffect, useState } from 'react';
import {
  AudioEngine,
  MAX_BPM,
  MIN_BPM,
  stepsFromString,
  type ContextState,
  type Pattern,
} from '../engine';

/**
 * Throwaway test bench for milestone 1. It is NOT the Looproom UI: it exists
 * so the engine can be heard and poked at in a browser. It only talks to the
 * engine through its public API.
 */

const INSTRUMENTS = [
  { id: 'kick', label: 'Kick', url: '/samples/kick.wav' },
  { id: 'snare', label: 'Snare', url: '/samples/snare.wav' },
  { id: 'hat', label: 'Hi-hat', url: '/samples/hat.wav' },
] as const;

const DEMO_PATTERN: Pattern = {
  length: 16,
  tracks: {
    kick: stepsFromString('x---x---x---x---'),
    snare: stepsFromString('----x-------x---'),
    hat: stepsFromString('x-x-x-x-x-x-x-xx'),
  },
};

export function EngineDemo() {
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [contextState, setContextState] = useState<ContextState>('suspended');
  const [playing, setPlaying] = useState(false);
  const [bpm, setBpm] = useState(120);
  const [metronome, setMetronome] = useState(false);
  const [volumes, setVolumes] = useState<Record<string, number>>({ kick: 1, snare: 1, hat: 1 });

  // One engine per mount. The cleanup disposes it, which closes the
  // AudioContext; under StrictMode this runs twice, exercising dispose().
  useEffect(() => {
    const instance = new AudioEngine({ bpm: 120 });
    instance.setPattern(DEMO_PATTERN);
    const unsubscribe = instance.onContextStateChange(setContextState);
    Promise.all(INSTRUMENTS.map((i) => instance.loadInstrument(i.id, i.url))).catch((error: unknown) =>
      setLoadError(String(error)),
    );
    setEngine(instance);
    return () => {
      unsubscribe();
      void instance.dispose();
    };
  }, []);

  if (!engine) return null;

  async function togglePlay() {
    if (!engine) return;
    if (engine.isPlaying) {
      engine.stop();
    } else {
      await engine.start();
    }
    setPlaying(engine.isPlaying);
  }

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-8 font-mono text-sm">
      <header>
        <h1 className="text-2xl font-bold">Looproom engine test bench</h1>
        <p className="text-neutral-400">AudioContext: {contextState}</p>
        {loadError && <p className="text-red-400">{loadError}</p>}
      </header>

      <div className="flex items-center gap-4">
        <button
          className="rounded bg-emerald-600 px-4 py-2 font-bold hover:bg-emerald-500"
          onClick={() => void togglePlay()}
        >
          {playing ? 'Stop' : 'Play'}
        </button>
        <label className="flex items-center gap-2">
          BPM
          <input
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            value={bpm}
            className="w-20 rounded bg-neutral-800 px-2 py-1"
            onChange={(e) => {
              const value = Number(e.target.value);
              if (!Number.isFinite(value) || value < MIN_BPM || value > MAX_BPM) return;
              setBpm(value);
              engine.setBpm(value);
            }}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={metronome}
            onChange={(e) => {
              setMetronome(e.target.checked);
              engine.setMetronomeEnabled(e.target.checked);
            }}
          />
          Metronome
        </label>
      </div>

      <section className="flex flex-col gap-3">
        {INSTRUMENTS.map(({ id, label }) => (
          <div key={id} className="flex items-center gap-3">
            <button
              className="w-20 rounded bg-neutral-800 px-2 py-1 hover:bg-neutral-700"
              onClick={() => void engine.previewInstrument(id)}
            >
              {label}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volumes[id]}
              onChange={(e) => {
                const value = Number(e.target.value);
                setVolumes((v) => ({ ...v, [id]: value }));
                engine.setInstrumentVolume(id, value);
              }}
            />
            <span className="text-neutral-400">{DEMO_PATTERN.tracks[id]!.map((on) => (on ? 'x' : '-')).join('')}</span>
          </div>
        ))}
      </section>
    </main>
  );
}
