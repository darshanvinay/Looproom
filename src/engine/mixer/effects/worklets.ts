import compressorUrl from './compressorWorklet.ts?worker&url';

/** Code that runs on the audio thread. It has to be loaded into each context before nodes can use it. */

export const COMPRESSOR = 'looproom-compressor';

const loading = new WeakMap<BaseAudioContext, Promise<boolean>>();
const loaded = new WeakSet<BaseAudioContext>();

export const workletsReady = (context: BaseAudioContext) => loaded.has(context);

/** False if this browser can't, and the reason is in the console. Loading twice does nothing. */
export function loadWorklets(context: BaseAudioContext): Promise<boolean> {
  const started = loading.get(context);
  if (started) return started;
  const load = async () => {
    // Missing where the page isn't served securely, and in tests.
    if (!context.audioWorklet) return false;
    try {
      await context.audioWorklet.addModule(compressorUrl);
      loaded.add(context);
      return true;
    } catch (error) {
      console.error('The compressor could not be loaded, so it lets sound through unchanged.', error);
      return false;
    }
  };
  const promise = load();
  loading.set(context, promise);
  return promise;
}
