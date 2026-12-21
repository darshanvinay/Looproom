import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialProject, projectReducer } from '../projectState';
import { contentOf, serializeProject } from './projectDocument';
import {
  createProject,
  discardChanges,
  freeName,
  isDiscarded,
  listProjects,
  newInfo,
  openLastProject,
  openProject,
  projectsUsing,
  recoverChanges,
} from './projectLibrary';
import { createLocalProjectStore } from './projectStore';
import { createFakeStorage, createMemoryStore } from './testing/memoryStore';

const withBpm = (bpm: number) => projectReducer(createInitialProject(), { type: 'sequencer', action: { type: 'setBpm', bpm } });
const at = (bpm: number) => serializeProject(withBpm(bpm));
const saved = (name: string) => ({ ...newInfo(name), savedAt: new Date().toISOString() });

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

describe('local store', () => {
  it('keeps projects and slots apart', async () => {
    const store = createMemoryStore();
    const [a, b] = [newInfo('A'), newInfo('B')];
    await store.write(a, 'autosave', 'a1');
    await store.write(a, 'saved', 'a2');
    await store.write(b, 'autosave', 'b1');
    expect(await store.read(a.id, 'autosave')).toBe('a1');
    expect(await store.read(b.id, 'saved')).toBeNull();
    await store.clear(a.id, 'autosave');
    expect(await store.list()).toEqual([
      { info: a, slots: ['saved'] },
      { info: b, slots: ['autosave'] },
    ]);
    await store.remove(a.id);
    expect([...store.items.keys()].some((k) => k.includes(a.id))).toBe(false);
    expect(await store.read(b.id, 'autosave')).toBe('b1');
  });

  it('has written by the time the call returns, so closing the page cannot cut it off', () => {
    const store = createMemoryStore();
    const info = newInfo('A');
    void store.write(info, 'autosave', 'x');
    expect(store.items.get(`looproom:projects:${info.id}:autosave`)).toBe('x');
    expect(store.items.get(`looproom:projects:${info.id}:info`)).toContain('"A"');
  });

  it('rejects instead of throwing when storage is blocked', async () => {
    const blocked = createLocalProjectStore(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    await expect(blocked.write(newInfo('A'), 'saved', 'x')).rejects.toThrow('denied');
    expect((await openLastProject(blocked)).notice).toMatch(/unavailable/);
  });

  it('still lists a project whose info is damaged', async () => {
    const store = createMemoryStore();
    store.items.set('looproom:projects:x:info', '{');
    store.items.set('looproom:projects:x:saved', at(90));
    const [entry] = await store.list();
    expect(entry).toMatchObject({ info: { id: 'x', name: 'Untitled project' }, slots: ['saved'] });
    expect(await openProject(store, 'x')).toMatchObject({ ok: true });
  });

  it('remembers the last project of each tab, and of any tab for a new one', async () => {
    const shared = createFakeStorage();
    const tab = () => {
      const own = createFakeStorage();
      return createLocalProjectStore(() => shared, () => own);
    };
    const [one, two] = [tab(), tab()];
    await one.setLastOpened('a');
    await two.setLastOpened('b');
    expect(await one.lastOpened()).toBe('a');
    expect(await tab().lastOpened()).toBe('b');
  });
});

describe('opening', () => {
  it('prefers the working copy, and knows what was saved', async () => {
    const store = createMemoryStore();
    const info = saved('A');
    await store.write(info, 'saved', at(90));
    await store.write(info, 'autosave', at(100));
    const result = await openProject(store, info.id);
    expect(result).toEqual({ ok: true, opened: { info, project: withBpm(100), savedContent: contentOf(withBpm(90)), notice: null } });
  });

  it('falls back from an unreadable working copy, says so, and keeps it', async () => {
    const store = createMemoryStore();
    const info = saved('A');
    await store.write(info, 'saved', at(90));
    await store.write(info, 'autosave', '{broken');
    expect(await openProject(store, info.id)).toMatchObject({
      ok: true,
      opened: { project: { sequencer: { bpm: 90 } }, notice: expect.stringMatching(/last save/) },
    });
    expect(await store.read(info.id, 'recovery')).toBe('{broken');
  });

  it('starts a new project beside one that cannot be read', async () => {
    const store = createMemoryStore();
    const info = saved('A');
    await store.write(info, 'saved', '[]');
    await store.setLastOpened(info.id);
    const { info: next, project, notice } = await openLastProject(store);
    expect(next.id).not.toBe(info.id);
    expect(project).toEqual(createInitialProject());
    expect(notice).toMatch(/"A" could not be read/);
    expect(await store.read(info.id, 'saved')).toBe('[]');
  });

  it('gives new projects their own id and a free name', async () => {
    const store = createMemoryStore();
    const first = await createProject(store);
    await store.write(first.info, 'autosave', at(90));
    const second = await createProject(store);
    expect(second.info.id).not.toBe(first.info.id);
    expect(second.info.name).toBe('Untitled project 2');
    expect(freeName('A', ['A', 'A 2'])).toBe('A 3');
  });
});

describe('importing the single project of older versions', () => {
  it('brings over every copy, once, and leaves the originals', async () => {
    const store = createMemoryStore({ autosave: at(100), saved: at(90), recovery: at(80) });
    const { info, project } = await openLastProject(store);
    expect(project.sequencer.bpm).toBe(100);
    expect(info.savedAt).not.toBeNull();
    expect(await store.read(info.id, 'recovery')).toBe(at(80));
    expect(store.items.get('looproom:project:saved')).toBe(at(90));
    await openLastProject(store);
    expect(await store.list()).toHaveLength(1);
  });

  it('gives one project when started twice at the same time', async () => {
    const store = createMemoryStore({ autosave: at(100) });
    await Promise.all([openLastProject(store), openLastProject(store)]);
    expect(await store.list()).toHaveLength(1);
  });

  it('opens the project even when there is no room to copy it, and tries again next time', async () => {
    const store = createMemoryStore({ autosave: at(100), saved: at(90) });
    store.write.mockImplementationOnce(async () => {}).mockRejectedValueOnce(new Error('full'));
    const { project, notice } = await openLastProject(store);
    expect(project.sequencer.bpm).toBe(100);
    expect(notice).toMatch(/full/);
    expect(await store.list()).toHaveLength(0);
    expect((await openLastProject(store)).notice).toBeNull();
    expect(await store.list()).toHaveLength(1);
  });

  it('says so when it cannot be read', async () => {
    const { project, notice } = await openLastProject(createMemoryStore({ autosave: '{', saved: '[]' }));
    expect(project).toEqual(createInitialProject());
    expect(notice).toMatch(/could not be read/);
  });
});

describe('discarding and recovering', () => {
  it('swaps the working and recovery copies', async () => {
    const store = createMemoryStore();
    const info = saved('A');
    await store.write(info, 'saved', at(90));
    await store.write(info, 'autosave', at(100));
    await discardChanges(store, info, withBpm(100));
    expect(await openProject(store, info.id)).toMatchObject({ opened: { project: withBpm(90) } });
    await store.write(info, 'autosave', at(110));
    expect(await recoverChanges(store, info, at(100))).toBeNull();
    expect(await store.read(info.id, 'autosave')).toBe(at(100));
    expect(await store.read(info.id, 'recovery')).toBe(at(110));
  });

  it('keeps only the last project that was never saved', async () => {
    const store = createMemoryStore();
    const [a, b, c] = [newInfo('A'), newInfo('B'), saved('C')];
    await store.write(c, 'saved', at(90));
    await discardChanges(store, c, withBpm(91));
    await discardChanges(store, a, withBpm(100));
    await discardChanges(store, b, withBpm(110));
    const left = await listProjects(store);
    expect(left.map((p) => p.info.name).sort()).toEqual(['B', 'C']);
    expect(left.filter(isDiscarded)).toHaveLength(1);
    expect(await store.read(c.id, 'recovery')).toBe(at(91));
  });
});

it('finds the other projects that use a sound, in any of their versions', async () => {
  const store = createMemoryStore();
  const using = serializeProject(
    projectReducer(createInitialProject(), { type: 'addRecording', id: 'r', name: 'Loop', content: { sample: 'asset:abc', seconds: 1 } }),
  );
  const [open, other, unrelated] = [saved('Open'), saved('Other'), saved('Unrelated')];
  await store.write(open, 'saved', using);
  await store.write(other, 'saved', using);
  await store.write(other, 'autosave', at(90));
  await store.write(unrelated, 'saved', at(90));
  expect(await projectsUsing(store, 'asset:abc', open.id)).toEqual(['Other']);
  expect(await projectsUsing(store, 'asset:ab', open.id)).toEqual([]);
});
