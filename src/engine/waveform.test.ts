import { expect, it } from 'vitest';
import { waveformPeaks } from './waveform';

it('gives the loudest point of each part, whichever way it swings', () => {
  expect(waveformPeaks(new Float32Array([0, 0.5, -0.75, 0.25, 0, 0]), 3)).toEqual([0.5, 0.75, 0]);
  expect(waveformPeaks(new Float32Array(100_000).fill(-2), 4)).toEqual([1, 1, 1, 1]);
  expect(waveformPeaks(new Float32Array(0), 2)).toEqual([0, 0]);
});
