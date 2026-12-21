import { describe, expect, it, vi } from 'vitest';
import { SampleLibrary, SampleLoadError, assetUrl, type AudioDecoder } from './sampleLibrary';

function okResponse(bytes = 8): Response {
  return new Response(new ArrayBuffer(bytes), { status: 200 });
}

function makeDecoder() {
  const decodeAudioData = vi.fn(async (data: ArrayBuffer) => ({ bytes: data.byteLength }) as unknown as AudioBuffer);
  return { decoder: { decodeAudioData } as unknown as AudioDecoder, decodeAudioData };
}

describe('SampleLibrary', () => {
  it('fetches, decodes and returns an AudioBuffer', async () => {
    const { decoder } = makeDecoder();
    const fetchFn = vi.fn(async () => okResponse(16));
    const library = new SampleLibrary(decoder, fetchFn);
    await expect(library.load('/kick.wav')).resolves.toEqual({ bytes: 16 });
    expect(fetchFn).toHaveBeenCalledWith('/kick.wav');
  });

  it('decodes each URL once and returns the same buffer afterwards', async () => {
    const { decoder, decodeAudioData } = makeDecoder();
    const fetchFn = vi.fn(async () => okResponse());
    const library = new SampleLibrary(decoder, fetchFn);
    const first = await library.load('/kick.wav');
    const second = await library.load('/kick.wav');
    expect(second).toBe(first);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
  });

  it('shares one in-flight request between concurrent loads', async () => {
    const { decoder } = makeDecoder();
    const fetchFn = vi.fn(async () => okResponse());
    const library = new SampleLibrary(decoder, fetchFn);
    const [a, b] = await Promise.all([library.load('/hat.wav'), library.load('/hat.wav')]);
    expect(a).toBe(b);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rejects with SampleLoadError on HTTP errors and does not cache the failure', async () => {
    const { decoder } = makeDecoder();
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(okResponse());
    const library = new SampleLibrary(decoder, fetchFn);

    const error = await library.load('/missing.wav').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SampleLoadError);
    expect((error as SampleLoadError).message).toContain('HTTP 404');
    expect(library.has('/missing.wav')).toBe(false);

    await expect(library.load('/missing.wav')).resolves.toBeDefined(); // retry works
  });

  it('wraps network and decode failures', async () => {
    const networkFail = new SampleLibrary(makeDecoder().decoder, async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(networkFail.load('/a.wav')).rejects.toThrow(/network error/);

    const badDecoder = { decodeAudioData: async () => Promise.reject(new Error('EncodingError')) };
    const decodeFail = new SampleLibrary(badDecoder as unknown as AudioDecoder, async () => okResponse());
    const error = await decodeFail.load('/b.txt').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SampleLoadError);
    expect((error as SampleLoadError).cause).toBeInstanceOf(Error);
  });

  it('can forget samples', async () => {
    const { decoder } = makeDecoder();
    const fetchFn = vi.fn(async () => okResponse());
    const library = new SampleLibrary(decoder, fetchFn);
    await library.load('/kick.wav');
    library.remove('/kick.wav');
    expect(library.has('/kick.wav')).toBe(false);
    await library.load('/kick.wav');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  describe('imported sounds', () => {
    const noFetch = vi.fn(async () => okResponse());

    it('reads them through the reader, never the network, and shares and caches them', async () => {
      const { decoder, decodeAudioData } = makeDecoder();
      const readAsset = vi.fn(async (_id: string) => new ArrayBuffer(20));
      const library = new SampleLibrary(decoder, noFetch, readAsset);
      const [a, b] = await Promise.all([library.load(assetUrl('abc')), library.load(assetUrl('abc'))]);
      expect(a).toEqual({ bytes: 20 });
      expect(b).toBe(a);
      expect(await library.load(assetUrl('abc'))).toBe(a);
      expect(readAsset.mock.calls).toEqual([['abc']]);
      expect(decodeAudioData).toHaveBeenCalledTimes(1);
      expect(noFetch).not.toHaveBeenCalled();
    });

    it('reports a missing sound as SampleLoadError, and recovers once it is back', async () => {
      const readAsset = vi
        .fn(async (_id: string) => new ArrayBuffer(20))
        .mockRejectedValueOnce(new Error('gone'));
      const library = new SampleLibrary(makeDecoder().decoder, noFetch, readAsset);
      const error = await library.load(assetUrl('abc')).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SampleLoadError);
      expect((error as SampleLoadError).cause).toEqual(new Error('gone'));
      await expect(library.load(assetUrl('abc'))).resolves.toEqual({ bytes: 20 });
    });

    it('fails clearly when no reader was given', async () => {
      const library = new SampleLibrary(makeDecoder().decoder, noFetch);
      await expect(library.load(assetUrl('abc'))).rejects.toThrow(SampleLoadError);
    });
  });
});
