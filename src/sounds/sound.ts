import type { AssetMetadata } from '../assets/asset';
import {
  DEFAULT_PRESET,
  SYNTH_PRESETS,
  assetIdOf,
  createSamplerSettings,
  samplesOf,
  type InstrumentConfig,
  type SynthPreset,
} from '../engine';

/**
 * A sound the user can pick from the browser and give to a melody: a synth
 * preset, or a sample (built in or imported) to play through the sampler.
 * Pure functions, apart from reading and writing a drag.
 */
export type Sound = { kind: 'preset'; id: string } | { kind: 'sample'; url: string; name: string };

export const DEFAULT_MELODY_VOLUME = 0.7;

export function createInstrument(id: string, preset: SynthPreset = DEFAULT_PRESET): InstrumentConfig {
  return {
    id,
    name: preset.name,
    volume: DEFAULT_MELODY_VOLUME,
    type: 'synth',
    presetId: preset.id,
    settings: preset.settings,
  };
}

/** The instrument with another sound. It stays the same instrument: its id and volume are kept. */
export function withSound({ id, volume }: InstrumentConfig, sound: Sound): InstrumentConfig {
  if (sound.kind === 'sample') {
    return { id, volume, name: sound.name, type: 'sampler', settings: createSamplerSettings(sound.url) };
  }
  const preset = SYNTH_PRESETS.find((p) => p.id === sound.id) ?? DEFAULT_PRESET;
  return { ...createInstrument(id, preset), volume };
}

/** Whether it uses an imported sound that is no longer in the library. */
export function isMissingSound(instrument: InstrumentConfig, assets: readonly AssetMetadata[]): boolean {
  return samplesOf(instrument).some((sample) => {
    const id = assetIdOf(sample);
    return id !== null && !assets.some((a) => a.id === id);
  });
}

const DRAG_TYPE = 'application/x-looproom-sound';

export function dragSound(data: DataTransfer, sound: Sound): void {
  data.setData(DRAG_TYPE, JSON.stringify(sound));
  data.effectAllowed = 'copy';
}

/** Works while the drag is still going on, when the sound itself can't be read yet. */
export function isSoundDrag(data: DataTransfer): boolean {
  return data.types.includes(DRAG_TYPE);
}

export function droppedSound(data: DataTransfer): Sound | null {
  const text = data.getData(DRAG_TYPE);
  return text ? (JSON.parse(text) as Sound) : null;
}
