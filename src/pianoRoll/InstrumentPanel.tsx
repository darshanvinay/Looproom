import type { ReactNode } from 'react';
import { INSTRUMENT_LIMITS, SYNTH_PRESETS, noteName, type InstrumentConfig } from '../engine';
import { INSTRUMENTS } from '../sequencer/instruments';
import type { Sound } from '../sounds/sound';
import { Dial, SoundPanel } from '../ui/SoundPanel';
import { FOCUS, LCD } from '../ui/styles';

/** An imported sound that can be chosen. */
export interface SampleChoice {
  url: string;
  name: string;
}

interface InstrumentPanelProps {
  instrument: InstrumentConfig;
  importedSounds: readonly SampleChoice[];
  /** Its imported sound is gone from the library. */
  missing: boolean;
  /** Why the last chosen sound couldn't be used. */
  error: string | null;
  /** Picks its mixer channel. */
  channel?: ReactNode;
  onChoose: (sound: Sound) => void;
  onChange: (instrument: InstrumentConfig) => void;
}

/** The melody's sound: which one it is, and its settings. */
export function InstrumentPanel({ instrument, importedSounds, missing, error, channel, onChoose, onChange }: InstrumentPanelProps) {
  const samples = [
    { label: 'Samples', choices: INSTRUMENTS.map((i) => ({ url: i.sampleUrl, name: i.label })) },
    { label: 'Imported', choices: importedSounds },
  ];
  const sampleUrl = instrument.type === 'sampler' ? instrument.settings.zones[0]?.sample : undefined;
  const value = instrument.type === 'synth' ? `preset:${instrument.presetId}` : `sample:${sampleUrl}`;
  const listed =
    instrument.type === 'synth'
      ? SYNTH_PRESETS.some((p) => p.id === instrument.presetId)
      : samples.some((s) => s.choices.some((c) => c.url === sampleUrl));

  const choose = (next: string) => {
    const [kind, id] = [next.slice(0, next.indexOf(':')), next.slice(next.indexOf(':') + 1)];
    if (kind === 'preset') return onChoose({ kind, id });
    const choice = samples.flatMap((s) => s.choices).find((c) => c.url === id);
    if (choice) onChoose({ kind: 'sample', ...choice });
  };

  return (
    <SoundPanel
      name="Melody"
      colorClass="bg-melody"
      sound={
        <select
          aria-label="Melody sound"
          value={value}
          onChange={(e) => choose(e.target.value)}
          className={`h-8 w-full truncate px-1.5 ${LCD} ${FOCUS}`}
        >
          {!listed && <option value={value}>{instrument.name}</option>}
          <optgroup label="Instruments">
            {SYNTH_PRESETS.map(({ id, name }) => (
              <option key={id} value={`preset:${id}`}>
                {name}
              </option>
            ))}
          </optgroup>
          {samples.map(
            ({ label, choices }) =>
              choices.length > 0 && (
                <optgroup key={label} label={label}>
                  {choices.map((c) => (
                    <option key={c.url} value={`sample:${c.url}`}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
      }
      message={
        error ?? (missing ? `"${instrument.name}" is missing, so this melody is silent. Import the file again or pick another sound.` : null)
      }
      volumeLabel="Piano roll volume"
      volume={instrument.volume}
      onVolumeChange={(volume) => onChange({ ...instrument, volume })}
      channel={channel}
      options={instrument.type === 'sampler' && <SamplerOptions instrument={instrument} onChange={onChange} />}
    >
      {instrument.type === 'synth' ? (
        <SynthDials instrument={instrument} onChange={onChange} />
      ) : (
        <SamplerDials instrument={instrument} onChange={onChange} />
      )}
    </SoundPanel>
  );
}

type Of<Type extends InstrumentConfig['type']> = {
  instrument: Extract<InstrumentConfig, { type: Type }>;
  onChange: (instrument: InstrumentConfig) => void;
};

function SynthDials({ instrument, onChange }: Of<'synth'>) {
  const { settings } = instrument;
  const { envelope, brightness } = settings;
  const setEnvelope = (change: Partial<typeof envelope>) =>
    onChange({ ...instrument, settings: { ...settings, envelope: { ...envelope, ...change } } });
  const [darkest, brightest] = INSTRUMENT_LIMITS.brightness;
  return (
    <>
      <Dial
        label="Bright"
        value={(brightness - darkest) / (brightest - darkest)}
        onChange={(v) => onChange({ ...instrument, settings: { ...settings, brightness: darkest + v * (brightest - darkest) } })}
      />
      <TimeDial label="Attack" seconds={envelope.attack} onChange={(attack) => setEnvelope({ attack })} />
      <TimeDial label="Decay" seconds={envelope.decay} onChange={(decay) => setEnvelope({ decay })} />
      <Dial label="Sustain" value={envelope.sustain} onChange={(sustain) => setEnvelope({ sustain })} />
      <TimeDial label="Release" seconds={envelope.release} onChange={(release) => setEnvelope({ release })} />
    </>
  );
}

function SamplerDials({ instrument, onChange }: Of<'sampler'>) {
  const { settings } = instrument;
  const set = (change: Partial<typeof settings>) => onChange({ ...instrument, settings: { ...settings, ...change } });
  return (
    <>
      <TimeDial label="Attack" seconds={settings.attack} onChange={(attack) => set({ attack })} />
      <TimeDial label="Release" seconds={settings.release} onChange={(release) => set({ release })} />
    </>
  );
}

/** C1 to C8: a sample's own note outside this would be out of the piano roll's reach. */
const ROOT_PITCHES = Array.from({ length: 85 }, (_, i) => 108 - i);

function SamplerOptions({ instrument, onChange }: Of<'sampler'>) {
  const { settings } = instrument;
  const rootPitch = settings.zones[0]?.rootPitch;
  return (
    <div className="flex flex-col gap-2 text-xs">
      <label className="flex items-center justify-between gap-2" title="The key that plays the sound at its original pitch">
        <span className="text-quiet">Root note</span>
        <select
          value={rootPitch}
          onChange={(e) =>
            onChange({
              ...instrument,
              settings: { ...settings, zones: settings.zones.map((z) => ({ ...z, rootPitch: Number(e.target.value) })) },
            })
          }
          className={`h-7 px-1.5 ${LCD} ${FOCUS}`}
        >
          {ROOT_PITCHES.map((pitch) => (
            <option key={pitch} value={pitch}>
              {noteName(pitch)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2" title="Off: the sound stops when the note ends">
        <input
          type="checkbox"
          checked={settings.oneShot}
          onChange={(e) => onChange({ ...instrument, settings: { ...settings, oneShot: e.target.checked } })}
          className="accent-accent"
        />
        Always play to the end
      </label>
    </div>
  );
}

/** Times feel even on a logarithmic scale: 1 to 10 ms is as big a step as 1 to 10 s. */
function TimeDial({ label, seconds, onChange }: { label: string; seconds: number; onChange: (seconds: number) => void }) {
  const [min, max] = INSTRUMENT_LIMITS.time;
  return (
    <Dial
      label={label}
      value={Math.log(seconds / min) / Math.log(max / min)}
      text={seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`}
      onChange={(v) => onChange(Math.min(max, min * (max / min) ** v))}
    />
  );
}
