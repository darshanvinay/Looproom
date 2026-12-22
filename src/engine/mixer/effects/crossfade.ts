import { glide } from '../../glide';

/** Well after a glide has finished, so nothing audible is cut. */
export const SETTLE_MS = 50;
/**
 * How long nodes run unheard after they are connected. Some, such as an
 * oversampling shaper, give out nothing for the first few milliseconds and
 * then start in the middle of a wave, which is a click if it can be heard.
 */
export const WARM_UP_MS = 20;

/** One node, or several connected ones, with a way in and a way out. */
export interface Section {
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** Disconnect what is inside, and the way out. */
  dispose(): void;
}

export const sectionOf = (node: AudioNode): Section => ({ input: node, output: node, dispose: () => node.disconnect() });

interface Branch<S> {
  section: S;
  /** Lets sound in gently. An echo or a reverb would play a sudden start back as a click. */
  entry: GainNode;
  fade: GainNode;
}

/**
 * A section that can be replaced while sound runs through it:
 *
 *   source -> entry -> section -> fade -> destination
 *
 * For settings that can't be changed in place. The new section warms up
 * unheard, then fades in while the old one fades out and is disconnected.
 */
export class Crossfade<S extends Section = Section> {
  private current: Branch<S>;
  /** Warming up. */
  private next: { branch: Branch<S>; timer: ReturnType<typeof setTimeout> } | null = null;
  private readonly leaving = new Map<Branch<S>, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly context: BaseAudioContext,
    private readonly source: AudioNode,
    private readonly destination: AudioNode,
    section: S,
  ) {
    this.current = this.add(section, 1);
  }

  /** The one that is heard, and the one that is about to be. */
  get sections(): readonly S[] {
    return this.next ? [this.current.section, this.next.branch.section] : [this.current.section];
  }

  replace(section: S): void {
    this.dropNext();
    const branch = this.add(section, 0);
    glide(branch.entry.gain, 1, this.context);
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

  private switchTo(branch: Branch<S>): void {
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

  private add(section: S, level: number): Branch<S> {
    const entry = this.context.createGain();
    const fade = this.context.createGain();
    entry.gain.value = level;
    fade.gain.value = level;
    this.source.connect(entry);
    entry.connect(section.input);
    section.output.connect(fade);
    fade.connect(this.destination);
    return { section, entry, fade };
  }

  private remove(branch: Branch<S>): void {
    this.leaving.delete(branch);
    this.source.disconnect(branch.entry);
    branch.entry.disconnect();
    branch.section.dispose();
    branch.fade.disconnect();
  }
}
