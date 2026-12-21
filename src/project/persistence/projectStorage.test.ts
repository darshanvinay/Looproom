import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialProject, projectReducer } from '../projectState';
import { serializeProject } from './projectDocument';
import { loadProject, restoreProject, saveProject } from './projectStorage';
import { createLocalProjectStore } from './projectStore';
import { createMemoryStore } from './testing/memoryStore';

const withBpm = (bpm: number) => projectReducer(createInitialProject(), { type: 'sequencer', action: { type: 'setBpm', bpm } });
const textWithBpm = (bpm: number) => serializeProject(withBpm(bpm));

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

function fakeStorage() {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
  return { items, storage: storage as Storage };
}

describe('local store', () => {
  it('saves and loads a project, keeping slots apart', async () => {
    const store = createLocalProjectStore(() => fake.storage);
    const fake = fakeStorage();
    await saveProject(store, 'saved', withBpm(90));
    await saveProject(store, 'autosave', withBpm(100));
    expect(await loadProject(store, 'saved')).toEqual({ status: 'loaded', project: withBpm(90) });
    expect(await loadProject(store, 'autosave')).toEqual({ status: 'loaded', project: withBpm(100) });
    expect(await loadProject(store, 'recovery')).toEqual({ status: 'missing' });
  });

  it('has written by the time the call returns, so closing the page cannot cut it off', () => {
    const { items, storage } = fakeStorage();
    void createLocalProjectStore(() => storage).write('autosave', 'x');
    expect([...items.values()]).toEqual(['x']);
  });

  it('rejects instead of throwing when storage is blocked or full', async () => {
    const blocked = createLocalProjectStore(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(await loadProject(blocked, 'saved')).toEqual({ status: 'unavailable' });
    await expect(saveProject(blocked, 'saved', withBpm(90))).rejects.toThrow('denied');
  });
});

describe('restoreProject', () => {
  it('starts a new project when nothing is stored', async () => {
    expect(await restoreProject(createMemoryStore())).toEqual({ project: createInitialProject(), notice: null });
  });

  it('prefers the autosave, then the manual save', async () => {
    const both = createMemoryStore({ autosave: textWithBpm(100), saved: textWithBpm(90) });
    expect((await restoreProject(both)).project.sequencer.bpm).toBe(100);
    const manual = createMemoryStore({ saved: textWithBpm(90) });
    expect(await restoreProject(manual)).toEqual({ project: withBpm(90), notice: null });
  });

  it('falls back from an unreadable autosave, says so, and keeps a copy of it', async () => {
    const store = createMemoryStore({ autosave: '{broken', saved: textWithBpm(90) });
    const { project, notice } = await restoreProject(store);
    expect(project.sequencer.bpm).toBe(90);
    expect(notice).toMatch(/last saved project/);
    expect(store.slots.get('recovery')).toBe('{broken');
  });

  it('starts a new project when everything stored is unreadable', async () => {
    const { project, notice } = await restoreProject(createMemoryStore({ autosave: '{', saved: '[]' }));
    expect(project).toEqual(createInitialProject());
    expect(notice).toMatch(/could not be read/);
  });

  it('starts a new project, with a warning, when storage is unavailable', async () => {
    const store = createMemoryStore();
    store.read.mockRejectedValue(new Error('denied'));
    const { project, notice } = await restoreProject(store);
    expect(project).toEqual(createInitialProject());
    expect(notice).toMatch(/unavailable/);
  });
});
