import { expect, it } from 'vitest';
import { filesFromDrop, filesFromInput } from './importFiles';

const file = (name: string, path = '') => Object.defineProperty(new File(['x'], name), 'webkitRelativePath', { value: path });
const summary = (files: { file: File; folder: string }[]) => files.map((f) => [f.file.name, f.folder]);

it('keeps the folder of files picked with a folder, and skips the rest of a pack', () => {
  const picked = [file('Kick.wav', 'Kit/Kicks/Kick.wav'), file('readme.txt', 'Kit/readme.txt'), file('loose.txt')];
  // A file picked by itself is kept, so the user is told why it can't be imported.
  expect(summary(filesFromInput(picked))).toEqual([['Kick.wav', 'Kit/Kicks'], ['loose.txt', '']]);
});

const fileEntry = (name: string) => ({ isFile: true, name, file: (ok: (f: File) => void) => ok(file(name)) });
const folderEntry = (name: string, batches: unknown[][]) => ({
  isFile: false,
  name,
  createReader: () => {
    const left = [...batches];
    return { readEntries: (ok: (entries: unknown[]) => void) => ok(left.shift() ?? []) };
  },
});
const drop = (entries: unknown[]) =>
  ({
    items: entries.map((entry) => ({ kind: 'file', webkitGetAsEntry: () => entry })),
    files: [file('plain.wav')],
  }) as unknown as DataTransfer;

it('walks dropped folders, including ones listed in several batches', async () => {
  const kicks = folderEntry('Kicks', [[fileEntry('1.wav')], [fileEntry('2.wav'), fileEntry('cover.jpg')]]);
  const files = await filesFromDrop(drop([folderEntry('Kit', [[kicks]]), fileEntry('top.mp3')]));
  expect(summary(files)).toEqual([['1.wav', 'Kit/Kicks'], ['2.wav', 'Kit/Kicks'], ['top.mp3', '']]);
});

it('falls back to plain files where folders are not supported', async () => {
  expect(summary(await filesFromDrop(drop([null])))).toEqual([['plain.wav', '']]);
});
