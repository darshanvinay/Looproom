import { secondsPerBeat } from '../../timing';
import { Crossfade, type Section } from './crossfade';
import { mixLevels, type Effect } from './effect';
import type { EffectSettings } from './effectConfig';
import { highCut, lowCut } from './filters';
import { FilterStage } from './filterStage';
import { SmoothParam } from './smoothParam';

type Settings = EffectSettings<'delay'>;

/** Note lengths in beats. D is dotted, half as long again; T is a triplet, three in the time of two. */
const BEATS: Record<Exclude<Settings['time'], 'free'>, number> = {
  '1/32': 1 / 8,
  '1/16': 1 / 4,
  '1/8T': 1 / 3,
  '1/16D': 3 / 8,
  '1/8': 1 / 2,
  '1/4T': 2 / 3,
  '1/8D': 3 / 4,
  '1/4': 1,
  '1/4D': 3 / 2,
  '1/2': 2,
};

export function delaySeconds({ time, freeTime }: Pick<Settings, 'time' | 'freeTime'>, bpm: number): number {
  return time === 'free' ? freeTime : BEATS[time] * secondsPerBeat(bpm);
}

/**
 *   input ─► echoes ─► wet ─┐
 *        └─► dry ───────────┴─► output
 *
 * Moving the time of echoes that are sounding would bend their pitch, so
 * another time, or another tempo, gets new echoes that replace the old ones.
 */
export class Delay implements Effect<'delay'> {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly wetNode: GainNode;
  private readonly dryNode: GainNode;
  private readonly wet: SmoothParam;
  private readonly dry: SmoothParam;
  private readonly echoes: Crossfade<Echoes>;
  private seconds: number;

  constructor(
    private readonly context: BaseAudioContext,
    private settings: Settings,
    bpm: number,
  ) {
    const { wet, dry } = mixLevels(settings.mix);
    this.input = context.createGain();
    this.output = context.createGain();
    this.wetNode = context.createGain();
    this.dryNode = context.createGain();
    this.wet = new SmoothParam(this.wetNode.gain, context, wet);
    this.dry = new SmoothParam(this.dryNode.gain, context, dry);
    this.input.connect(this.dryNode);
    this.dryNode.connect(this.output);
    this.wetNode.connect(this.output);
    this.seconds = delaySeconds(settings, bpm);
    this.echoes = new Crossfade(context, this.input, this.wetNode, new Echoes(context, settings, this.seconds));
  }

  update(settings: Settings, bpm: number): void {
    const seconds = delaySeconds(settings, bpm);
    const rebuild = seconds !== this.seconds || settings.pingPong !== this.settings.pingPong;
    this.settings = settings;
    this.seconds = seconds;
    const { wet, dry } = mixLevels(settings.mix);
    this.wet.set(wet);
    this.dry.set(dry);
    if (rebuild) this.silence();
    else for (const echoes of this.echoes.sections) echoes.update(settings);
  }

  silence(): void {
    this.echoes.replace(new Echoes(this.context, this.settings, this.seconds));
  }

  dispose(): void {
    this.echoes.dispose();
    for (const node of [this.input, this.dryNode, this.wetNode, this.output]) node.disconnect();
  }
}

interface Line {
  delay: DelayNode;
  filters: readonly [FilterStage, FilterStage];
  feedback: SmoothParam;
  feedbackNode: GainNode;
}

/**
 * Delay lines that feed themselves:
 *
 *   normal:     in ─► line ─► out,  line ─► feedback ─► line
 *   ping-pong:  in (mono) ─► line A ─► left,   A ─► feedback ─► B
 *                            line B ─► right,  B ─► feedback ─► A
 *
 * Each line filters what comes out, so every echo is duller than the last. The
 * feedback stays below 1, and it is the only loop in the mixer.
 */
class Echoes implements Section {
  readonly input: GainNode;
  readonly output: AudioNode;
  private readonly lines: readonly Line[];

  constructor(context: BaseAudioContext, settings: Settings, seconds: number) {
    this.input = context.createGain();
    const line = (): Line => {
      const delay = context.createDelay(seconds);
      delay.delayTime.value = seconds;
      const filters = [new FilterStage(context, lowCut(settings.lowCut)), new FilterStage(context, highCut(settings.highCut))] as const;
      const feedbackNode = context.createGain();
      delay.connect(filters[0].node);
      filters[0].node.connect(filters[1].node);
      filters[1].node.connect(feedbackNode);
      return { delay, filters, feedbackNode, feedback: new SmoothParam(feedbackNode.gain, context, settings.feedback) };
    };
    const first = line();
    this.input.connect(first.delay);
    if (settings.pingPong === 'off') {
      first.feedbackNode.connect(first.delay);
      this.output = context.createGain();
      first.filters[1].node.connect(this.output);
      this.lines = [first];
      return;
    }
    this.input.channelCount = 1;
    this.input.channelCountMode = 'explicit';
    const second = line();
    first.feedbackNode.connect(second.delay);
    second.feedbackNode.connect(first.delay);
    this.output = context.createChannelMerger(2);
    first.filters[1].node.connect(this.output, 0, 0);
    second.filters[1].node.connect(this.output, 0, 1);
    this.lines = [first, second];
  }

  update(settings: Settings): void {
    for (const { filters, feedback } of this.lines) {
      filters[0].update(lowCut(settings.lowCut));
      filters[1].update(highCut(settings.highCut));
      feedback.set(settings.feedback);
    }
  }

  dispose(): void {
    this.input.disconnect();
    for (const { delay, filters, feedbackNode } of this.lines) {
      for (const node of [delay, filters[0].node, filters[1].node, feedbackNode]) node.disconnect();
    }
    this.output.disconnect();
  }
}
