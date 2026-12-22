/**
 * A cable from one node's output to one other node. Everything that can be
 * rerouted goes through one of these, because plain `connect()` adds a
 * connection: forgetting the old one would play the sound twice.
 */
export class Patch {
  private target: AudioNode | null = null;

  constructor(private readonly from: AudioNode) {}

  /** Move the cable. Does nothing if it's already there; null unplugs it. */
  connectTo(target: AudioNode | null): void {
    if (target === this.target) return;
    if (this.target) this.from.disconnect(this.target);
    this.target = target;
    if (target) this.from.connect(target);
  }
}
