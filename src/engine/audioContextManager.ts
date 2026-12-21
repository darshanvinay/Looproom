/**
 * Owns the single AudioContext for the app.
 *
 * Browser autoplay policy: a context created before the user has interacted
 * with the page starts in the "suspended" state and produces no sound until
 * `resume()` is called from inside a user gesture (click, keydown, ...).
 * So the engine creates the context lazily and calls `resume()` at the start
 * of every user-initiated action that needs sound (e.g. pressing Play).
 *
 * Safari (iOS especially) can also move a running context to "interrupted"
 * (phone call, other app takes audio) or "suspended". While not running,
 * `currentTime` stops advancing, so the scheduler naturally pauses too and
 * picks up where it left off on resume.
 */

/** "interrupted" is Safari-only and not yet in TypeScript's DOM types. */
export type ContextState = AudioContextState | 'interrupted';

type StateListener = (state: ContextState) => void;

export class AudioContextManager {
  private context: AudioContext | null = null;
  private closed = false;
  private readonly listeners = new Set<StateListener>();

  constructor(private readonly createContext: () => AudioContext = () => new AudioContext()) {}

  /** The context, created on first access. */
  get audioContext(): AudioContext {
    if (this.closed) {
      throw new Error('AudioContextManager has been closed.');
    }
    if (!this.context) {
      const context = this.createContext();
      context.onstatechange = () => this.emit(context.state);
      this.context = context;
    }
    return this.context;
  }

  get state(): ContextState {
    if (this.closed) return 'closed';
    return this.context?.state ?? 'suspended';
  }

  /**
   * Make sure audio can play. Call this synchronously at the start of a user
   * gesture handler: some browsers (Safari) only honor resume() if it is
   * called before the handler's first `await`.
   */
  async resume(): Promise<void> {
    const context = this.audioContext;
    if (context.state !== 'running') {
      await context.resume();
    }
  }

  onStateChange(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Close the context and release the audio device. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const context = this.context;
    this.context = null;
    if (context) {
      context.onstatechange = null;
      await context.close();
    }
    this.emit('closed');
    this.listeners.clear();
  }

  private emit(state: ContextState): void {
    for (const listener of this.listeners) listener(state);
  }
}
