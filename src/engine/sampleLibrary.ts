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
 */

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
  ) {}

  load(url: string): Promise<AudioBuffer> {
    const cached = this.cache.get(url);
    if (cached) return cached;

    const promise = this.fetchAndDecode(url);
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

  private async fetchAndDecode(url: string): Promise<AudioBuffer> {
    let response: Response;
    try {
      response = await this.fetchFn(url);
    } catch (cause) {
      throw new SampleLoadError(url, 'network error', { cause });
    }
    if (!response.ok) {
      throw new SampleLoadError(url, `HTTP ${response.status}`);
    }
    const data = await response.arrayBuffer();
    try {
      // Use the promise form; the callback form is legacy.
      return await this.decoder.decodeAudioData(data);
    } catch (cause) {
      throw new SampleLoadError(url, 'could not decode audio data', { cause });
    }
  }
}
