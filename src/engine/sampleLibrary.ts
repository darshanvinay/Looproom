/**
 * Loads audio files and caches the decoded AudioBuffers by URL.
 *
 * - Decoding is expensive (it produces raw PCM: a 1 s stereo sample at
 *   48 kHz is ~384 KB of Float32 data), so each URL is decoded once and the
 *   same AudioBuffer is shared by every instrument that uses it. Sharing is
 *   safe: AudioBuffers are read-only as far as playback is concerned.
 * - Concurrent requests for the same URL share one in-flight promise, so
 *   two instruments using the same kick don't download it twice.
 * - Failed loads are not cached, so a retry can succeed.
 * - Sounds the user imported have `asset:<id>` addresses. Their bytes come from
 *   the `readAsset` function the app passes in, so the engine doesn't know
 *   where they are stored; everything above applies to them unchanged.
 */

const ASSET_SCHEME = 'asset:';

/** The address to load an imported sound by, anywhere a sample URL is accepted. */
export function assetUrl(id: string): string {
  return ASSET_SCHEME + id;
}

/** The id in an `asset:` address, or null for any other address. */
export function assetIdOf(url: string): string | null {
  return url.startsWith(ASSET_SCHEME) ? url.slice(ASSET_SCHEME.length) : null;
}

/** Returns an imported sound's file contents. Rejects if it is missing. */
export type AssetReader = (id: string) => Promise<ArrayBuffer>;

export class SampleLoadError extends Error {
  constructor(
    readonly url: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`Failed to load sample "${url}": ${message}`, options);
    this.name = 'SampleLoadError';
  }
}

/** The subset of BaseAudioContext we need. Keeps the class easy to test. */
export type AudioDecoder = Pick<BaseAudioContext, 'decodeAudioData'>;

export class SampleLibrary {
  private readonly cache = new Map<string, Promise<AudioBuffer>>();

  constructor(
    private readonly decoder: AudioDecoder,
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
    private readonly readAsset?: AssetReader,
  ) {}

  load(url: string): Promise<AudioBuffer> {
    const cached = this.cache.get(url);
    if (cached) return cached;

    const promise = this.readAndDecode(url);
    this.cache.set(url, promise);
    // On failure, forget the promise so the next load() retries. Only delete
    // if it is still *our* promise (remove() + load() may have replaced it).
    promise.catch(() => {
      if (this.cache.get(url) === promise) this.cache.delete(url);
    });
    return promise;
  }

  has(url: string): boolean {
    return this.cache.has(url);
  }

  /**
   * Drop a sample from the cache. Instruments that already hold the buffer
   * keep working; the memory is freed once nothing references it.
   */
  remove(url: string): void {
    this.cache.delete(url);
  }

  clear(): void {
    this.cache.clear();
  }

  private async readAndDecode(url: string): Promise<AudioBuffer> {
    const assetId = assetIdOf(url);
    const data = assetId === null ? await this.fetchRemote(url) : await this.readLocal(url, assetId);
    try {
      // Use the promise form; the callback form is legacy.
      return await this.decoder.decodeAudioData(data);
    } catch (cause) {
      throw new SampleLoadError(url, 'could not decode audio data', { cause });
    }
  }

  private async readLocal(url: string, assetId: string): Promise<ArrayBuffer> {
    if (!this.readAsset) throw new SampleLoadError(url, 'imported sounds are not available');
    try {
      return await this.readAsset(assetId);
    } catch (cause) {
      throw new SampleLoadError(url, 'the imported sound could not be read', { cause });
    }
  }

  private async fetchRemote(url: string): Promise<ArrayBuffer> {
    let response: Response;
    try {
      response = await this.fetchFn(url);
    } catch (cause) {
      throw new SampleLoadError(url, 'network error', { cause });
    }
    if (!response.ok) {
      throw new SampleLoadError(url, `HTTP ${response.status}`);
    }
    return response.arrayBuffer();
  }
}
