import { Crossfade, sectionOf, type Section } from './crossfade';
import { mixLevels, type Effect } from './effect';
import type { EffectSettings } from './effectConfig';
import { lowCut } from './filters';
import { FilterStage } from './filterStage';
import { renderRoom, type RoomSettings } from './room';
import { SmoothParam } from './smoothParam';

type Settings = EffectSettings<'reverb'>;

/** Working out a room takes a moment, so while a knob turns, only where it rests counts. */
export const ROOM_DELAY_MS = 80;

/**
 *   input ─► low cut ─► room ─► wet ─┐
 *        └─► dry ────────────────────┴─► output
 */
export class Reverb implements Effect<'reverb'> {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly lowCut: FilterStage;
  private readonly wetNode: GainNode;
  private readonly dryNode: GainNode;
  private readonly wet: SmoothParam;
  private readonly dry: SmoothParam;
  private readonly room: Crossfade;
  private buffer: AudioBuffer;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly context: BaseAudioContext,
    private settings: Settings,
  ) {
    const { wet, dry } = mixLevels(settings.mix);
    this.input = context.createGain();
    this.output = context.createGain();
    this.lowCut = new FilterStage(context, lowCut(settings.lowCut));
    this.wetNode = context.createGain();
    this.dryNode = context.createGain();
    this.wet = new SmoothParam(this.wetNode.gain, context, wet);
    this.dry = new SmoothParam(this.dryNode.gain, context, dry);
    this.input.connect(this.dryNode);
    this.dryNode.connect(this.output);
    this.input.connect(this.lowCut.node);
    this.wetNode.connect(this.output);
    this.buffer = roomBuffer(context, settings);
    this.room = new Crossfade(context, this.lowCut.node, this.wetNode, convolver(context, this.buffer));
  }

  update(settings: Settings): void {
    const { wet, dry } = mixLevels(settings.mix);
    this.wet.set(wet);
    this.dry.set(dry);
    this.lowCut.update(lowCut(settings.lowCut));
    const same = sameRoom(settings, this.settings);
    this.settings = settings;
    if (same) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.buffer = roomBuffer(this.context, this.settings);
      this.silence();
    }, ROOM_DELAY_MS);
  }

  silence(): void {
    this.room.replace(convolver(this.context, this.buffer));
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.room.dispose();
    for (const node of [this.input, this.lowCut.node, this.dryNode, this.wetNode, this.output]) node.disconnect();
  }
}

const sameRoom = (a: RoomSettings, b: RoomSettings) =>
  a.size === b.size && a.decay === b.decay && a.preDelay === b.preDelay && a.damping === b.damping;

function roomBuffer(context: BaseAudioContext, settings: RoomSettings): AudioBuffer {
  const sides = renderRoom(settings, context.sampleRate);
  const buffer = context.createBuffer(2, sides[0].length, context.sampleRate);
  sides.forEach((samples, side) => buffer.copyToChannel(samples, side));
  return buffer;
}

function convolver(context: BaseAudioContext, buffer: AudioBuffer): Section {
  const node = context.createConvolver();
  // The room has its level already. This has to be set before the buffer.
  node.normalize = false;
  node.buffer = buffer;
  return sectionOf(node);
}
