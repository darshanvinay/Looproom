import { describe, expect, it } from 'vitest';
import { createMetadata, detectMimeType, formatBytes, guessCategory, looksLikeAudio } from './asset';

const bytes = (...values: (string | number)[]) =>
  new Uint8Array(values.flatMap((v) => (typeof v === 'number' ? [v] : [...v].map((c) => c.charCodeAt(0))))).buffer;

describe('detectMimeType', () => {
  it.each([
    ['WAV', bytes('RIFF', 1, 2, 3, 4, 'WAVE'), 'audio/wav'],
    ['MP3 with tags', bytes('ID3', 4, 0), 'audio/mpeg'],
    ['bare MP3 (MPEG-1)', bytes(0xff, 0xfb, 0x90), 'audio/mpeg'],
    ['bare MP3 (MPEG-2)', bytes(0xff, 0xf3, 0x90), 'audio/mpeg'],
    ['AAC, which has similar sync bits', bytes(0xff, 0xf1, 0x50), null],
    ['another RIFF format', bytes('RIFF', 1, 2, 3, 4, 'AVI '), null],
    ['text', bytes('hello world!'), null],
    ['nothing', bytes(), null],
  ])('%s', (_name, data, expected) => expect(detectMimeType(data)).toBe(expected));
});

it('picks sounds out of a sample pack by name', () => {
  expect(['Kick.WAV', 'loop.mp3', 'a.wave'].every(looksLikeAudio)).toBe(true);
  expect(['readme.txt', 'cover.jpg', '._Kick.wav', 'wav'].some(looksLikeAudio)).toBe(false);
});

describe('guessCategory', () => {
  it.each([
    ['TrapKick_01.wav', '', 'Kicks'],
    ['808 Kick.wav', '', '808s'],
    ['open-hat.wav', '', 'Hi-hats'],
    ['Clap (2).wav', '', 'Snares'],
    ['hat loop 140bpm.wav', '', 'Loops'],
    ['01.wav', 'My Pack/Snares', 'Snares'],
    ['01.wav', 'Vocal Kit/One Shots', 'Vocals'],
    ['Whatever.wav', '', 'Other'],
    ['Sidekick.wav', '', 'Other'],
  ])('%s in "%s" is %s', (file, folder, expected) => expect(guessCategory(file, folder)).toBe(expected));
});

it('creates metadata that survives JSON', () => {
  const metadata = createMetadata(
    { fileName: 'Deep.808.wav', folder: 'Kit', size: 1234, mimeType: 'audio/wav' },
    'abc',
    new Date('2026-12-21T12:00:00Z'),
  );
  expect(metadata).toEqual({
    id: 'abc',
    name: 'Deep.808',
    fileName: 'Deep.808.wav',
    folder: 'Kit',
    mimeType: 'audio/wav',
    size: 1234,
    category: '808s',
    importedAt: '2026-12-21T12:00:00.000Z',
  });
  expect(JSON.parse(JSON.stringify(metadata))).toEqual(metadata);
});

it('formats sizes', () => {
  expect([500, 2048, 5.5 * 1024 ** 2, 3 * 1024 ** 3].map(formatBytes)).toEqual(['500 B', '2 KB', '5.5 MB', '3.0 GB']);
});
