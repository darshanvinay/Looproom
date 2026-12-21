import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_FILE_BYTES } from './asset';
import { AssetLibrary } from './assetLibrary';
import { createMemoryAssetStore, wavFile } from './testing/memoryAssetStore';

let store: ReturnType<typeof createMemoryAssetStore>;
let library: AssetLibrary;
beforeEach(() => {
  store = createMemoryAssetStore();
  library = new AssetLibrary(store, {});
});
const loose = (...files: File[]) => files.map((file) => ({ file, folder: '' }));

describe('importing', () => {
  it('stores the original bytes and separate metadata', async () => {
    const file = wavFile('Kick.wav');
    const { added, duplicates, rejected } = await library.import([{ file, folder: 'Kit' }]);
    expect([duplicates, rejected]).toEqual([[], []]);
    expect(added).toMatchObject([{ name: 'Kick', folder: 'Kit', size: file.size, mimeType: 'audio/wav' }]);
    expect(await library.list()).toEqual(added);
    expect(await library.readAudio(added[0]!.id)).toEqual(await file.arrayBuffer());
    expect(store.audio.get(added[0]!.id)!.type).toBe('audio/wav');
  });

  it('gives the same contents the same id, whatever the file is called', async () => {
    const first = await library.import(loose(wavFile('a.wav', 'same'), wavFile('b.wav', 'same'), wavFile('a.wav', 'other')));
    expect(first.added).toHaveLength(2);
    expect(first.duplicates.map((d) => d.name)).toEqual(['a']);
    const again = await library.import(loose(wavFile('c.wav', 'same')));
    expect(again.added).toEqual([]);

    const { id } = first.added[0]!;
    await library.remove(id);
    expect((await library.import(loose(wavFile('a.wav', 'same')))).added[0]!.id).toBe(id);
  });

  it('explains rejected files and imports the rest', async () => {
    const huge = wavFile('huge.wav');
    Object.defineProperty(huge, 'size', { value: MAX_FILE_BYTES + 1 });
    const unreadable = wavFile('gone.wav');
    unreadable.arrayBuffer = () => Promise.reject(new DOMException('', 'NotFoundError'));
    const { added, rejected } = await library.import(
      loose(new File(['x'], 'a.txt'), new File([], 'empty.wav'), huge, new File(['nope'], 'fake.mp3'), unreadable, wavFile('ok.wav')),
    );
    expect(added.map((a) => a.name)).toEqual(['ok']);
    expect(rejected.map((r) => r.reason)).toEqual([
      'Only WAV and MP3 files can be imported.',
      'The file is empty.',
      'The file is larger than 100.0 MB.',
      'This is not a WAV or MP3 file.',
      'The file could not be read.',
    ]);
  });

  it('stops when storage is full, keeping what was already added', async () => {
    const onProgress = vi.fn((done: number) => {
      if (done === 1) store.state.failure = 'full';
    });
    const result = await library.import(loose(wavFile('1.wav'), wavFile('2.wav'), wavFile('3.wav')), onProgress);
    expect(result.added.map((a) => a.name)).toEqual(['1']);
    expect(result.rejected).toEqual(['2.wav', '3.wav'].map((fileName) => ({ fileName, reason: 'Browser storage is full.' })));
    store.state.failure = null;
    expect(await library.list()).toHaveLength(1);
  });

  it('asks the browser to keep the sounds, and copes if it refuses', async () => {
    const persist = vi.fn(async () => Promise.reject(new Error('no')));
    library = new AssetLibrary(store, { persist });
    await library.import(loose(new File(['x'], 'a.txt')));
    expect(persist).not.toHaveBeenCalled();
    await library.import(loose(wavFile('1.wav')));
    expect(persist).toHaveBeenCalledTimes(1);
  });
});

describe('managing', () => {
  it('renames without touching the audio or the id', async () => {
    const [asset] = (await library.import(loose(wavFile('Kick.wav')))).added;
    const renamed = await library.rename(asset!, '  Big kick ');
    expect(renamed).toEqual({ ...asset, name: 'Big kick' });
    expect(await library.list()).toEqual([renamed]);
    expect(await library.rename(renamed, '   ')).toBe(renamed);
  });

  it('deletes both parts, after which reading rejects', async () => {
    const [asset] = (await library.import(loose(wavFile('Kick.wav')))).added;
    await library.remove(asset!.id);
    expect([store.metadata.size, store.audio.size]).toEqual([0, 0]);
    await expect(library.readAudio(asset!.id)).rejects.toThrow(/no longer in your library/);
  });

  it("reports usage, with or without the browser's estimate", async () => {
    const { added } = await library.import(loose(wavFile('1.wav'), wavFile('2.wav')));
    const used = added[0]!.size * 2;
    expect(await library.usage(added)).toEqual({ used, available: null });
    library = new AssetLibrary(store, { estimate: async () => ({ quota: 1000, usage: 400 }) });
    expect(await library.usage(added)).toEqual({ used, available: 600 });
    library = new AssetLibrary(store, { estimate: () => Promise.reject(new Error()) });
    expect(await library.usage(added)).toEqual({ used, available: null });
  });
});
