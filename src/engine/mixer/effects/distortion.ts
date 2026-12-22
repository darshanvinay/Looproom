import { Crossfade, sectionOf } from './crossfade';
import { decibelsToGain, type Effect } from './effect';
import type { EffectSettings } from './effectConfig';
import { highCut } from './filters';
import { FilterStage } from './filterStage';
import { SmoothParam } from './smoothParam';

type Settings = EffectSettings<'distortion'>;
type Shape = Settings['shape'];

/** Levels the shaping curve covers. Every shape is as good as flat by then. */
const CURVE_RANGE = 4;
const CURVE_POINTS = 4097;
/** A shaper cuts off everything above 1, so the dry sound goes through it this much quieter. */
const DRY_HEADROOM = 16;
/** Below what anyone hears. Removes the constant offset an uneven shape adds. */
const OFFSET_FILTER = { type: 'highpass', frequency: 10, gain: 0, Q: -3 } as const;

/** Uneven, as tape is: one side flattens sooner, which adds the warmer even harmonics. */
const TAPE_BIAS = 0.35;
const SHAPES: Record<Shape, (x: number) => number> = {
  soft: Math.tanh,
  tape: (x) => (Math.tanh(x + TAPE_BIAS) - Math.tanh(TAPE_BIAS)) / (1 - Math.tanh(TAPE_BIAS) ** 2),
  hard: (x) => Math.min(1, Math.max(-1, x)),
};

/**
 *   input ─► drive ─► shaper ─► offset filter ─► tone ─► wet ─┐
 *        └─► quieter ─► straight shaper ─► dry ───────────────┴─► output
 *
 * Shapers run at four times the sample rate, or the harmonics they add would
 * fold back as harsh tones that aren't in key. That delays the sound a little,
 * so the dry side takes the same route through a shaper that changes nothing:
 * otherwise mixing the two would hollow the sound out.
 */
export class Distortion implements Effect<'distortion'> {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly drive: SmoothParam;
  private readonly tone: FilterStage;
  private readonly wet: SmoothParam;
  private readonly dry: SmoothParam;
  private readonly shaper: Crossfade;
  private shape: Shape;
  private readonly nodes: readonly AudioNode[];

  constructor(
    private readonly context: BaseAudioContext,
    settings: Settings,
  ) {
    const levels = levelsFor(settings);
    this.input = context.createGain();
    this.output = context.createGain();
    const drive = context.createGain();
    const offsetFilter = new FilterStage(context, OFFSET_FILTER);
    this.tone = new FilterStage(context, highCut(settings.tone));
    const wet = context.createGain();
    const quieter = context.createGain();
    quieter.gain.value = 1 / DRY_HEADROOM;
    const straight = createShaper(context, (x) => x / CURVE_RANGE);
    const dry = context.createGain();

    this.drive = new SmoothParam(drive.gain, context, levels.drive);
    this.wet = new SmoothParam(wet.gain, context, levels.wet);
    this.dry = new SmoothParam(dry.gain, context, levels.dry);

    this.input.connect(drive);
    this.shape = settings.shape;
    this.shaper = new Crossfade(context, drive, offsetFilter.node, sectionOf(createShaper(context, SHAPES[this.shape])));
    offsetFilter.node.connect(this.tone.node);
    this.tone.node.connect(wet);
    wet.connect(this.output);
    this.input.connect(quieter);
    quieter.connect(straight);
    straight.connect(dry);
    dry.connect(this.output);
    this.nodes = [this.input, drive, offsetFilter.node, this.tone.node, wet, quieter, straight, dry, this.output];
  }

  update(settings: Settings): void {
    const { drive, wet, dry } = levelsFor(settings);
    this.drive.set(drive);
    this.wet.set(wet);
    this.dry.set(dry);
    this.tone.update(highCut(settings.tone));
    if (settings.shape === this.shape) return;
    this.shape = settings.shape;
    // A shaper's curve can be set only once.
    this.shaper.replace(sectionOf(createShaper(this.context, SHAPES[this.shape])));
  }

  dispose(): void {
    this.shaper.dispose();
    for (const node of this.nodes) node.disconnect();
  }
}

function levelsFor({ drive, mix, output }: Settings) {
  const level = decibelsToGain(output);
  return {
    drive: decibelsToGain(drive) / CURVE_RANGE,
    // Takes back half of the drive, in dB, so turning it up changes the sound more than the volume.
    wet: mix * level * decibelsToGain(-drive / 2),
    dry: (1 - mix) * level * DRY_HEADROOM,
  };
}

function createShaper(context: BaseAudioContext, shape: (x: number) => number): WaveShaperNode {
  const shaper = context.createWaveShaper();
  const middle = (CURVE_POINTS - 1) / 2;
  shaper.curve = Float32Array.from({ length: CURVE_POINTS }, (_, i) => shape(((i - middle) / middle) * CURVE_RANGE));
  shaper.oversample = '4x';
  return shaper;
}
