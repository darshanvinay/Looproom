import { useEffect, useReducer } from 'react';
import { INSTRUMENTS, STEP_COUNT } from './instruments';
import { createInitialState, sequencerReducer } from './sequencerState';
import { TrackRow } from './TrackRow';
import { Transport } from './Transport';
import { useEngineSync, usePlayhead, useTransport, type SequencerEngine } from './useSequencerEngine';

const ACCENTS: Record<string, string> = {
  kick: 'bg-orange-500 hover:bg-orange-400',
  snare: 'bg-sky-500 hover:bg-sky-400',
  hat: 'bg-lime-400 hover:bg-lime-300',
  bass: 'bg-fuchsia-500 hover:bg-fuchsia-400',
};

const createState = () => createInitialState(INSTRUMENTS.map((i) => i.id), STEP_COUNT);

export function Sequencer({ engine }: { engine: SequencerEngine }) {
  const [state, dispatch] = useReducer(sequencerReducer, undefined, createState);
  useEngineSync(engine, state);
  const { playing, play, stop, toggle } = useTransport(engine);
  const playheadStep = usePlayhead(engine, playing);

  // Space toggles playback, unless the user is typing in a field.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button')) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggle]);

  return (
    <section className="flex flex-col gap-6">
      <Transport
        playing={playing}
        bpm={state.bpm}
        onPlay={() => void play()}
        onStop={stop}
        onBpmChange={(bpm) => dispatch({ type: 'setBpm', bpm })}
        onClear={() => dispatch({ type: 'clearPattern' })}
      />

      <div className="flex flex-col gap-2">
        {INSTRUMENTS.map((instrument) => (
          <TrackRow
            key={instrument.id}
            instrument={instrument}
            steps={state.pattern.tracks[instrument.id] ?? []}
            volume={state.volumes[instrument.id] ?? 0}
            playheadStep={playheadStep}
            accentClass={ACCENTS[instrument.id] ?? 'bg-neutral-300'}
            onToggle={(step) => dispatch({ type: 'toggleStep', instrument: instrument.id, step })}
            onVolumeChange={(volume) => dispatch({ type: 'setVolume', instrument: instrument.id, volume })}
            onPreview={() => void engine.previewInstrument(instrument.id)}
          />
        ))}
      </div>
    </section>
  );
}
