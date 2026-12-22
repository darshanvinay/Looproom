import { glide } from '../../glide';
import { Patch } from '../patch';
import { WARM_UP_MS } from './crossfade';
import type { EffectConfig } from './effectConfig';
import { EffectSlot } from './effectSlot';

/** The sound is silent by then, see GLIDE_SECONDS. */
export const DIP_MS = 20;

/**
 * A channel's effects in order: source -> entrance -> slot -> slot -> output.
 *
 * Settings and bypass change inside the slots. Adding, removing or moving an
 * effect needs new connections, which would click, so the channel goes quiet
 * for a moment (DIP_MS + WARM_UP_MS) while they are made. So does the entrance,
 * or a delay would hear the sound jump and repeat that as a click. Changes that
 * arrive meanwhile are made together.
 */
export class EffectChain {
  readonly output: GainNode;
  private readonly slots = new Map<string, { slot: EffectSlot; cable: Patch }>();
  private readonly entrance: GainNode;
  private readonly start: Patch;
  /** Effect ids as they should be, and as they are connected. */
  private wanted: readonly string[] = [];
  private connected: readonly string[] = [];
  private phase: 'open' | 'closing' | 'warming up' = 'open';
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly source: AudioNode,
    effects: readonly EffectConfig[],
    bpm: number,
  ) {
    this.output = context.createGain();
    this.entrance = context.createGain();
    source.connect(this.entrance);
    this.start = new Patch(this.entrance);
    this.setSlots(effects, bpm);
    this.connect();
  }

  update(effects: readonly EffectConfig[], bpm: number): void {
    this.setSlots(effects, bpm);
    if (this.phase === 'closing' || sameOrder(this.wanted, this.connected)) return;
    if (this.phase === 'warming up') return this.reconnect(); // already quiet
    this.phase = 'closing';
    glide(this.entrance.gain, 0, this.context);
    glide(this.output.gain, 0, this.context);
    this.timer = setTimeout(() => this.reconnect(), DIP_MS);
  }

  /** Stop echoes and reverb that are still ringing out. */
  silence(): void {
    for (const { slot } of this.slots.values()) slot.silence();
  }

  reductionOf(effectId: string): number | null {
    return this.slots.get(effectId)?.slot.reduction ?? null;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.source.disconnect(this.entrance);
    this.start.connectTo(null);
    for (const { slot } of this.slots.values()) slot.dispose();
    this.slots.clear();
    this.output.disconnect();
  }

  /** Slots that are no longer wanted stay until the connections are changed. */
  private setSlots(effects: readonly EffectConfig[], bpm: number): void {
    this.wanted = effects.map((e) => e.id);
    for (const effect of effects) {
      const existing = this.slots.get(effect.id);
      if (existing) {
        existing.slot.update(effect, bpm);
        continue;
      }
      const slot = new EffectSlot(this.context, effect, bpm);
      this.slots.set(effect.id, { slot, cable: new Patch(slot.output) });
    }
  }

  private reconnect(): void {
    clearTimeout(this.timer);
    this.connect();
    glide(this.entrance.gain, 1, this.context);
    this.phase = 'warming up';
    this.timer = setTimeout(() => {
      this.phase = 'open';
      glide(this.output.gain, 1, this.context);
    }, WARM_UP_MS);
  }

  private connect(): void {
    // All of them first, or two effects changing places would feed each other for a moment.
    for (const { cable } of this.slots.values()) cable.connectTo(null);
    let from = this.start;
    for (const id of this.wanted) {
      const { slot, cable } = this.slots.get(id)!;
      from.connectTo(slot.input);
      from = cable;
    }
    from.connectTo(this.output);
    for (const [id, { slot }] of this.slots) {
      if (this.wanted.includes(id)) continue;
      slot.dispose();
      this.slots.delete(id);
    }
    this.connected = this.wanted;
  }
}

const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
