import { glide } from '../../glide';

/** Well after a glide has finished, so nothing audible is cut. */
export const SETTLE_MS = 50;
/**
 * How long nodes run unheard after they are connected. Some, such as an
 * oversampling shaper, give out nothing for the first few milliseconds and
 * then start in the middle of a wave, which is a click if it can be heard.
 */
export const WARM_UP_MS = 20;

interface Branch {
  node: AudioNode;
  fade: GainNode;
}

/**
 * A node that can be replaced while sound runs through it:
 *
 *   source -> node -> fade -> destination
 *
 * For settings the browser can't change on a node in place. The new node warms up
 * unheard, then fades in while the old one fades out and is disconnected.
 */
export class Crossfade {
  private current: Branch;
  /** Warming up. */
  private next: { branch: Branch; timer: ReturnType<typeof setTimeout> } | null = null;
  private readonly leaving = new Map<Branch, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly context: BaseAudioContext,
    private readonly source: AudioNode,
    private readonly destination: AudioNode,
    node: AudioNode,
  ) {
    this.current = this.add(node, 1);
  }

  replace(node: AudioNode): void {
    this.dropNext();
    const branch = this.add(node, 0);
    this.next = { branch, timer: setTimeout(() => this.switchTo(branch), WARM_UP_MS) };
  }

  dispose(): void {
    this.dropNext();
    for (const [branch, timer] of this.leaving) {
      clearTimeout(timer);
      this.remove(branch);
    }
    this.remove(this.current);
  }

  private switchTo(branch: Branch): void {
    const old = this.current;
    this.current = branch;
    this.next = null;
    glide(branch.fade.gain, 1, this.context);
    glide(old.fade.gain, 0, this.context);
    this.leaving.set(old, setTimeout(() => this.remove(old), SETTLE_MS));
  }

  private dropNext(): void {
    if (!this.next) return;
    clearTimeout(this.next.timer);
    this.remove(this.next.branch);
    this.next = null;
  }

  private add(node: AudioNode, level: number): Branch {
    const fade = this.context.createGain();
    fade.gain.value = level;
    this.source.connect(node);
    node.connect(fade);
    fade.connect(this.destination);
    return { node, fade };
  }

  private remove(branch: Branch): void {
    this.leaving.delete(branch);
    this.source.disconnect(branch.node);
    branch.node.disconnect();
    branch.fade.disconnect();
  }
}
