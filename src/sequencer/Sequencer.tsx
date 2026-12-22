import { useState, type Dispatch, type ReactNode } from 'react';
import { SoundPanel } from '../ui/SoundPanel';
import { INSTRUMENTS, type InstrumentDefinition } from './instruments';
import type { SequencerAction, SequencerState } from './sequencerState';
import { TrackRow } from './TrackRow';
import { usePlayhead, type SequencerEngine } from './useSequencerEngine';

interface SequencerProps {
  engine: SequencerEngine;
  /** Owned by the project, which also keeps the engine in sync with it (useProjectSync). */
  state: SequencerState;
  dispatch: Dispatch<SequencerAction>;
  /** Whether this pattern is what's playing, so the steps can follow along. */
  playing: boolean;
  /** Picks the mixer channel of a drum sound. */
  channelOf?: (drum: InstrumentDefinition) => ReactNode;
}

/** The channel rack: one row of steps per drum, and the selected drum's sound. */
export function Sequencer({ engine, state, dispatch, playing, channelOf }: SequencerProps) {
  const playheadStep = usePlayhead(engine, playing);
  const [selectedId, setSelectedId] = useState(INSTRUMENTS[0]!.id);
  const selected = INSTRUMENTS.find((i) => i.id === selectedId)!;
  const setVolume = (instrument: string, volume: number) => dispatch({ type: 'setVolume', instrument, volume });

  return (
    <section className="flex min-h-0 flex-1" aria-label="Steps">
      <SoundPanel
        name={selected.label}
        colorClass="bg-drums"
        sound={selected.label}
        volumeLabel="Selected sound volume"
        volume={state.volumes[selected.id] ?? 0}
        onVolumeChange={(volume) => setVolume(selected.id, volume)}
        channel={channelOf?.(selected)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2 overflow-auto p-4">
        {INSTRUMENTS.map((instrument) => (
          <TrackRow
            key={instrument.id}
            instrument={instrument}
            steps={state.pattern.tracks[instrument.id] ?? []}
            volume={state.volumes[instrument.id] ?? 0}
            playheadStep={playheadStep}
            selected={instrument.id === selectedId}
            onToggle={(step) => dispatch({ type: 'toggleStep', instrument: instrument.id, step })}
            onVolumeChange={(volume) => setVolume(instrument.id, volume)}
            onSelect={() => {
              setSelectedId(instrument.id);
              void engine.previewInstrument(instrument.id);
            }}
          />
        ))}
      </div>
    </section>
  );
}
