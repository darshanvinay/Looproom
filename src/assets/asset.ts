/**
 * What the app knows about an imported sound, apart from the audio itself.
 * Plain data and pure functions: no storage, no Web Audio, no React.
 */

export type AssetId = string;

export const CATEGORIES = ['Kicks', 'Snares', 'Hi-hats', 'Percussion', '808s', 'Vocals', 'Effects', 'Loops', 'Other'] as const;
export type AssetCategory = (typeof CATEGORIES)[number];

export type AudioMimeType = 'audio/wav' | 'audio/mpeg';

export interface AssetMetadata {
  /** Derived from the file's contents, so the same file always gets the same id. */
  id: AssetId;
  /** What the user sees. Starts as the file name without its extension; can be renamed. */
  name: string;
  fileName: string;
  /** The imported folder it came from, e.g. "Trap Kit/Kicks", or '' for a loose file. */
  folder: string;
  mimeType: AudioMimeType;
  /** Bytes. */
  size: number;
  category: AssetCategory;
  /** ISO 8601. */
  importedAt: string;
}

/** Decoded audio takes several times this much memory, so there has to be a limit. */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

const EXTENSION = /\.(wav|wave|mp3)$/i;

/** By name only: tells sounds apart from the readmes and artwork in a sample pack. */
export function looksLikeAudio(fileName: string): boolean {
  // "._Kick.wav" is macOS bookkeeping found in zipped packs, not a sound.
  return EXTENSION.test(fileName) && !fileName.startsWith('.');
}

/**
 * Identify a file by its first bytes. File names and the browser's MIME type
 * can both be wrong. Null if it's neither WAV nor MP3.
 */
export function detectMimeType(data: ArrayBuffer): AudioMimeType | null {
  const bytes = new Uint8Array(data, 0, Math.min(12, data.byteLength));
  const text = String.fromCharCode(...bytes);
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WAVE') return 'audio/wav';
  if (text.startsWith('ID3')) return 'audio/mpeg';
  // An MPEG frame: 11 sync bits, then a layer field that says "layer III".
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe6) === 0xe2) return 'audio/mpeg';
  return null;
}

/** In order: "808 kick" is an 808, and "hat loop" is a loop. */
const CATEGORY_WORDS: readonly [AssetCategory, RegExp][] = [
  ['Loops', /\bloops?\b|\d\s?bpm\b/],
  ['808s', /\b808s?\b|\bsub ?bass\b/],
  ['Hi-hats', /\bhi ?hats?\b|\bhats?\b|\bhh\b/],
  ['Kicks', /\bkicks?\b|\bbd\b/],
  ['Snares', /\bsnares?\b|\bclaps?\b|\brims?(hots?)?\b|\bsd\b/],
  ['Percussion', /\bperc(ussions?)?s?\b|\bdrums?\b|\btoms?\b|\bcymbals?\b|\bcrash\b|\bride\b|\bshakers?\b|\bcongas?\b|\bbongos?\b/],
  ['Vocals', /\bvocals?\b|\bvox\b|\bvoices?\b|\bacapp?ella\b/],
  ['Effects', /\bfx\b|\bsfx\b|\beffects?\b|\brisers?\b|\bimpacts?\b|\bsweeps?\b|\btransitions?\b/],
];

/** A guess from the file name, else from the folders it was in, nearest first. */
export function guessCategory(fileName: string, folder = ''): AssetCategory {
  const places = [fileName.replace(EXTENSION, ''), ...folder.split('/').reverse()];
  for (const place of places) {
    // "TrapKick_01" -> "trap kick 01"
    const words = place
      .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
      .replace(/[_\-.()[\]]+/g, ' ')
      .toLowerCase();
    const match = CATEGORY_WORDS.find(([, pattern]) => pattern.test(words));
    if (match) return match[0];
  }
  return 'Other';
}

export function createMetadata(
  file: { fileName: string; folder: string; size: number; mimeType: AudioMimeType },
  id: AssetId,
  now: Date,
): AssetMetadata {
  const { fileName, folder, size, mimeType } = file;
  return {
    id,
    name: fileName.replace(EXTENSION, '').trim() || fileName,
    fileName,
    folder,
    mimeType,
    size,
    category: guessCategory(fileName, folder),
    importedAt: now.toISOString(),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
