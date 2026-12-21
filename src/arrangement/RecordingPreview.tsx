import { memo, useEffect, useState } from 'react';
import type { Recording } from '../project/projectState';
import { STEPS_PER_BEAT } from '../sequencer/instruments';

export type LoadPeaks = (sample: string, buckets: number) => Promise<number[]>;

/** Detail of the drawing: enough to see each beat, without a huge shape for a whole song. */
const bucketsFor = (seconds: number) => Math.min(10_000, Math.max(100, Math.ceil(seconds * 25)));
const HEIGHT = 100;

interface RecordingPreviewProps {
  recording: Recording;
  /** The clip's length in steps. */
  length: number;
  /** Where in the recording the clip begins, in steps. */
  offset: number;
  bpm: number;
  loadPeaks: LoadPeaks;
}

/** The recording's waveform, in scale with the timeline and cut off where the clip ends. */
export const RecordingPreview = memo(function RecordingPreview({ recording, length, offset, bpm, loadPeaks }: RecordingPreviewProps) {
  const { sample, seconds } = recording;
  const buckets = bucketsFor(seconds);
  const [outline, setOutline] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    loadPeaks(sample, buckets).then(
      (peaks) => {
        if (current) setOutline(outlinePath(peaks));
      },
      () => {}, // the browser panel says when a sound is missing
    );
    return () => void (current = false);
  }, [sample, buckets, loadPeaks]);

  const steps = (seconds * bpm * STEPS_PER_BEAT) / 60;
  if (!outline || steps <= 0) return null;
  return (
    <svg
      viewBox={`${(buckets * offset) / steps} 0 ${(buckets * length) / steps} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="absolute inset-x-0 top-5 h-[calc(100%-1.5rem)] w-full fill-audio"
      data-testid="waveform"
      aria-hidden
    >
      <path d={outline} />
    </svg>
  );
});

/** One shape: along the top of the peaks and back along the bottom. */
function outlinePath(peaks: readonly number[]): string {
  const middle = HEIGHT / 2;
  // Never quite flat, so silence still shows as a line.
  const height = (peak: number) => Math.max(1, peak * middle);
  const top = peaks.map((p, x) => `${x} ${(middle - height(p)).toFixed(1)}`);
  const bottom = peaks.map((p, x) => `${x} ${(middle + height(p)).toFixed(1)}`).reverse();
  return `M${[...top, ...bottom].join('L')}Z`;
}
