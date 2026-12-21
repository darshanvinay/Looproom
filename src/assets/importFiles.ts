import { looksLikeAudio } from './asset';
import type { ImportFile } from './assetLibrary';

/** Turning what the browser hands over (a file picker or a drop) into files to import. */

/** From a file input. With `webkitdirectory` set, each file knows its path in the chosen folder. Not every browser has it. */
export function filesFromInput(files: Iterable<File>): ImportFile[] {
  return withoutPackExtras(Array.from(files, (file) => ({ file, folder: parentOf(file.webkitRelativePath ?? '') })));
}

/** From a drop, including everything inside dropped folders where the browser supports it. */
export async function filesFromDrop(data: DataTransfer): Promise<ImportFile[]> {
  // Read synchronously: the DataTransfer is emptied once the event handler returns.
  const items = Array.from(data.items ?? []).filter((item) => item.kind === 'file');
  const entries = items.map((item) => item.webkitGetAsEntry?.() ?? null);
  if (entries.length === 0 || entries.includes(null)) return filesFromInput(data.files);
  const found: ImportFile[] = [];
  for (const entry of entries) await collect(entry!, '', found);
  return withoutPackExtras(found);
}

/** Readmes and artwork inside a folder are skipped quietly; a file picked by itself is not. */
function withoutPackExtras(files: ImportFile[]): ImportFile[] {
  return files.filter(({ file, folder }) => folder === '' || looksLikeAudio(file.name));
}

function parentOf(path: string): string {
  return path.split('/').slice(0, -1).join('/');
}

async function collect(entry: FileSystemEntry, folder: string, found: ImportFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    found.push({ file, folder });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const path = folder ? `${folder}/${entry.name}` : entry.name;
  for (;;) {
    // Returns the contents in batches (100 in Chrome), then an empty one at the end.
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return;
    for (const child of batch) await collect(child, path, found);
  }
}
