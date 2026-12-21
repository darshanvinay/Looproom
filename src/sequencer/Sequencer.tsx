import type { Dispatch } from 'react';
import { INSTRUMENTS } from './instruments';
import type { SequencerAction, SequencerState } from './sequencerState';
import { TrackRow } from './TrackRow';
import { Transport } from './Transport';
import { usePlayhead, useSpaceBar, useTransport, type SequencerEngine } from './useSequencerEngine';

const ACCENTS: Record<string, string> = {
  kick: 'bg-orange-500 hover:bg-orange-400',
  snare: 'bg-sky-500 hover:bg-sky-400',
  hat: 'bg-lime-400 hover:bg-lime-300',
  bass: 'bg-fuchsia-500 hover:bg-fuchsia-400',
};

interface SequencerProps {
  engine: SequencerEngine;
  /** Owned by the project, which also keeps the engine in sync with it (useProjectSync). */
  state: SequencerState;
  dispatch: Dispatch<SequencerAction>;
}

export function Sequencer({ engine, state, dispatch }: SequencerProps) {
  const { playing, play, stop, toggle } = useTransport(engine);
  const playheadStep = usePlayhead(engine, playing);

  useSpaceBar(toggle);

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
