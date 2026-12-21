import { useEffect, useState } from 'react';
import { AudioEngine } from './engine';
import { INSTRUMENTS, STEPS_PER_BEAT } from './sequencer/instruments';
import { createLocalProjectStore } from './project/persistence/projectStore';
import { restoreProject, type RestoredProject } from './project/persistence/projectStorage';
import { Workspace } from './project/Workspace';
import { DEFAULT_BPM } from './sequencer/sequencerState';

const store = createLocalProjectStore();

export function App() {
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restored, setRestored] = useState<RestoredProject | null>(null);

  useEffect(() => {
    let current = true;
    void restoreProject(store).then((result) => {
      if (current) setRestored(result);
    });
    return () => void (current = false);
  }, []);

  // One engine per mount; cleanup disposes it and closes the AudioContext.
  useEffect(() => {
    const instance = new AudioEngine({ bpm: DEFAULT_BPM, stepsPerBeat: STEPS_PER_BEAT });
    // loadInstrument registers each instrument synchronously, so the
    // sequencer can set volumes right away; samples arrive a moment later.
    Promise.all(INSTRUMENTS.map((i) => instance.loadInstrument(i.id, i.sampleUrl))).catch((error: unknown) =>
      setLoadError(error instanceof Error ? error.message : String(error)),
    );
    setEngine(instance);
    return () => void instance.dispose();
  }, []);

  return (
    <main className="flex min-h-screen flex-col gap-6 p-8 text-sm">
      <header className="flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Looproom</h1>
        <p className="text-neutral-500">Program a beat, draw a melody, arrange a song · Space to play/stop</p>
      </header>
      {loadError && <p className="rounded-md bg-red-950 px-3 py-2 text-red-300">{loadError}</p>}
      {engine && restored && <Workspace engine={engine} store={store} restored={restored} />}
    </main>
  );
}
